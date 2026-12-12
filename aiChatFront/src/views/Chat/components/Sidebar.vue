<template>
  <div
    v-if="mobileSidebarOpen"
    class="sidebar-mobile-backdrop"
    aria-hidden="true"
    @click="closeMobileSidebar"
  />
  <aside :class="['sidebar', { 'is-mobile-open': mobileSidebarOpen }]">
    <div class="sidebar-header">
      <a-button
        block
        @click="handleNewChat"
        class="new-chat-btn"
        :disabled="props.isClearing"
      >
        <Plus :size="15" :stroke-width="1.75" />
        <span>{{ props.isClearing ? '清空中...' : '新建对话' }}</span>
      </a-button>
    </div>

    <div class="conversations-list">
      <!-- 首次加载且无本地缓存时的侧边栏骨架屏 -->
      <template v-if="props.isInitialLoading && props.conversations.length === 0">
        <div v-for="i in 5" :key="i" class="sidebar-skeleton-item" aria-hidden="true">
          <span class="skeleton-icon" />
          <span class="skeleton-text" :style="{ width: `${45 + (i * 14) % 45}%` }" />
        </div>
      </template>

      <template v-else>
        <div v-for="group in groupedConversations" :key="group.key" class="conversation-group">
          <div class="conversation-group-label">{{ group.label }}</div>

          <div
            v-for="conversation in group.items"
            :key="conversation.id"
            :class="['conversation-item', { active: conversation.id === props.currentConversationId }]"
            @click="handleConversationClick(conversation.id)"
          >
            <input
              v-if="editingId === conversation.id"
              :ref="el => editInputRef = el as HTMLInputElement"
              v-model="editingTitle"
              class="conversation-title-input"
              @blur="handleEditConfirm"
              @keydown.enter="handleEditConfirm"
              @keydown.escape="handleEditCancel"
              @click.stop
            />

            <div v-else class="conversation-content">
              <span
                v-if="props.activeRunStates?.[conversation.id]"
                :class="[
                  'session-live-dot',
                  props.activeRunStates[conversation.id]?.status === 'awaiting_approval'
                    ? 'is-approval'
                    : 'is-running',
                ]"
                :title="
                  props.activeRunStates[conversation.id]?.status === 'awaiting_approval'
                    ? '等待工具审批'
                    : '后台生成中'
                "
                aria-label="后台运行中"
              />
              <span class="conversation-title">{{ conversation.title }}</span>
              <span
                v-if="conversation.knowledgeBaseIds && conversation.knowledgeBaseIds.length > 0"
                class="kb-session-badge"
                :title="`已关联 ${conversation.knowledgeBaseIds.length} 个知识库`"
              >
                <Database class="kb-badge-icon" :size="11" :stroke-width="1.6" />
                <span class="kb-badge-count">{{ conversation.knowledgeBaseIds.length }} 知识库</span>
              </span>
            </div>

            <a-dropdown
              v-if="editingId !== conversation.id"
              :trigger="['click']"
              placement="bottomRight"
              @click.stop
            >
              <span class="more-btn" aria-label="重命名或删除对话" @click.stop>
                <MoreHorizontal :size="15" :stroke-width="1.6" />
              </span>
              <template #overlay>
                <a-menu @click="handleMenuClick($event, conversation)">
                  <a-menu-item key="rename">
                    <Pencil :size="14" :stroke-width="1.5" />
                    <span class="menu-item-label">重命名</span>
                  </a-menu-item>
                  <a-menu-item key="delete" class="danger-item">
                    <Trash2 :size="14" :stroke-width="1.5" />
                    <span class="menu-item-label">删除</span>
                  </a-menu-item>
                </a-menu>
              </template>
            </a-dropdown>
          </div>
        </div>

        <div v-if="props.conversations.length === 0" class="empty-state">
          <MessageSquare class="empty-icon" :size="20" :stroke-width="1.5" />
          <span class="empty-title">暂无会话</span>
          <span class="empty-description">新建对话后会显示在这里</span>
        </div>
      </template>
    </div>
  </aside>
</template>

<script setup lang="ts">
import { computed, ref, nextTick } from 'vue'
import { Modal } from 'ant-design-vue'
import {
  Database,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-vue-next'
import type { Conversation } from '@/interface/conversation'
import type { ActiveSessionRunUIState } from '@/stores/chatStream'
import { useMobileSidebar } from '@/hooks/useMobileSidebar'

defineOptions({
  name: 'SidebarComponent',
})

interface Props {
  conversations: Conversation[]
  currentConversationId: string
  activeRunStates?: Record<string, ActiveSessionRunUIState>
  isClearing?: boolean
  isInitialLoading?: boolean
}

interface ConversationGroup {
  key: 'today' | 'recent' | 'earlier'
  label: string
  items: Conversation[]
}

const props = withDefaults(defineProps<Props>(), {
  isClearing: false,
  isInitialLoading: false,
})

const emit = defineEmits<{
  'new-chat': []
  'select-conversation': [conversationId: string]
  'rename-conversation': [conversationId: string, title: string]
  'delete-conversation': [conversationId: string]
}>()

const DAY_MS = 86400000
const { mobileSidebarOpen, closeMobileSidebar } = useMobileSidebar()

const editingId = ref<string | null>(null)
const editingTitle = ref('')
const originalTitle = ref('')
const editInputRef = ref<HTMLInputElement | null>(null)

// 按本地日历零点切分「今天 / 近 7 天 / 更早」，仅输出非空分组
const groupedConversations = computed<ConversationGroup[]>(() => {
  const now = new Date()
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const startOfRecent7Days = startOfToday - 6 * DAY_MS

  const todayItems: Conversation[] = []
  const recentItems: Conversation[] = []
  const earlierItems: Conversation[] = []

  for (const conversation of props.conversations) {
    const timestamp = Number(conversation.updatedAt || conversation.createdAt || 0)
    if (Number.isFinite(timestamp) && timestamp >= startOfToday) {
      todayItems.push(conversation)
    } else if (Number.isFinite(timestamp) && timestamp >= startOfRecent7Days) {
      recentItems.push(conversation)
    } else {
      earlierItems.push(conversation)
    }
  }

  const groups: ConversationGroup[] = []
  if (todayItems.length > 0) {
    groups.push({ key: 'today', label: '今天', items: todayItems })
  }
  if (recentItems.length > 0) {
    groups.push({ key: 'recent', label: '近 7 天', items: recentItems })
  }
  if (earlierItems.length > 0) {
    groups.push({ key: 'earlier', label: '更早', items: earlierItems })
  }
  return groups
})

const handleNewChat = () => {
  if (props.isClearing) return
  closeMobileSidebar()
  emit('new-chat')
}

const handleConversationClick = (id: string) => {
  if (editingId.value) return
  closeMobileSidebar()
  emit('select-conversation', id)
}

const handleMenuClick = (e: { key: string }, conversation: Conversation) => {
  if (e.key === 'rename') {
    startEditing(conversation)
  } else if (e.key === 'delete') {
    handleDeleteConversation(conversation)
  }
}

const startEditing = (conversation: Conversation) => {
  editingId.value = conversation.id
  editingTitle.value = conversation.title
  originalTitle.value = conversation.title
  nextTick(() => {
    editInputRef.value?.focus()
    editInputRef.value?.select()
  })
}

const handleEditConfirm = () => {
  if (!editingId.value) return

  const newTitle = editingTitle.value.trim()
  const currentEditingId = editingId.value
  const savedOriginalTitle = originalTitle.value

  if (!newTitle || newTitle === savedOriginalTitle) {
    editingId.value = null
    editingTitle.value = ''
    originalTitle.value = ''
    return
  }

  editingId.value = null
  editingTitle.value = ''
  originalTitle.value = ''

  emit('rename-conversation', currentEditingId, newTitle)
}

const handleEditCancel = () => {
  editingId.value = null
  editingTitle.value = ''
  originalTitle.value = ''
}

const handleDeleteConversation = (conversation: Conversation) => {
  Modal.confirm({
    title: '删除对话',
    content: `确定要删除对话「${conversation.title}」吗？`,
    okText: '删除',
    okType: 'danger',
    cancelText: '取消',
    onOk() {
      emit('delete-conversation', conversation.id)
    },
  })
}
</script>

<style scoped lang="scss">
.sidebar-mobile-backdrop {
  display: none;
}

.sidebar {
  width: 296px;
  background: #ffffff;
  display: flex;
  flex-direction: column;
  border-right: 1px solid #e5e7eb;
  flex-shrink: 0;

  .sidebar-header {
    padding: 14px 16px;
    border-bottom: 1px solid #eceef2;

    .new-chat-btn {
      height: 38px;
      background: #ffffff;
      border: 1px solid #d5dce6;
      color: var(--erj-ink-primary);
      font-weight: 600;
      font-size: 13.5px;
      border-radius: 9px;
      transition: background-color 0.2s var(--erj-ease-spring), border-color 0.2s var(--erj-ease-spring), color 0.2s var(--erj-ease-spring), box-shadow 0.2s var(--erj-ease-spring), transform 0.2s var(--erj-ease-spring);
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 7px;
      box-shadow: var(--erj-shadow-ceramic-btn);

      &:hover:not(:disabled) {
        background: var(--erj-surface);
        border-color: var(--erj-accent-border);
        color: var(--erj-accent);
        box-shadow: var(--erj-shadow-ceramic-btn-hover);
        transform: translateY(-1px);
      }

      &:disabled {
        opacity: 0.6;
        cursor: not-allowed;
      }
    }
  }

  .conversations-list {
    flex: 1;
    overflow-y: auto;
    overflow-x: hidden;
    padding: 10px 10px 16px;
    scrollbar-width: none;
    -ms-overflow-style: none;

    &::-webkit-scrollbar {
      display: none;
      width: 0;
      height: 0;
    }

    .conversation-group {
      margin-bottom: 14px;

      &:last-child {
        margin-bottom: 0;
      }
    }

    .conversation-group-label {
      padding: 4px 10px 6px;
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 0.02em;
      color: var(--erj-ink-subtle);
      user-select: none;
    }

    .conversation-item {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
      padding: 9px 12px;
      margin-bottom: 2px;
      border: 1px solid transparent;
      border-radius: 10px;
      cursor: pointer;
      transition: background-color 0.18s var(--erj-ease-spring), color 0.18s var(--erj-ease-spring);
      color: var(--erj-ink-secondary);
      font-size: 13px;
      position: relative;

      &:hover,
      &:focus-within {
        background: #f4f6fa;
        color: var(--erj-ink-primary);

        .more-btn {
          opacity: 1;
          pointer-events: auto;
        }
      }

      &.active {
        background: #eaf1fb;
        color: #0f172a;
        font-weight: 600;

        .conversation-content {
          align-items: flex-start;
        }

        .conversation-title {
          display: -webkit-box;
          -webkit-line-clamp: 2;
          -webkit-box-orient: vertical;
          white-space: normal;
          line-height: 1.42;
        }

        .more-btn {
          background: rgba(234, 241, 251, 0.94);
        }
      }

      .conversation-content {
        flex: 1;
        min-width: 0;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }

      .conversation-title {
        display: block;
        flex: 1;
        min-width: 0;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .session-live-dot {
        width: 7px;
        height: 7px;
        border-radius: 999px;
        flex-shrink: 0;
        margin-top: 2px;

        &.is-running {
          background: #2563eb;
          box-shadow: 0 0 0 0 rgba(37, 99, 235, 0.45);
          animation: session-dot-pulse 1.8s ease-in-out infinite;
        }

        &.is-approval {
          background: #d97706;
          box-shadow: 0 0 0 0 rgba(217, 119, 6, 0.5);
          animation: session-dot-pulse 1.4s ease-in-out infinite;
        }
      }

      @keyframes session-dot-pulse {
        0%,
        100% {
          transform: scale(1);
          box-shadow: 0 0 0 0 rgba(37, 99, 235, 0.4);
        }
        50% {
          transform: scale(1.15);
          box-shadow: 0 0 0 4px rgba(37, 99, 235, 0);
        }
      }

      .kb-session-badge {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        padding: 2px 5px;
        font-size: 10.5px;
        font-family: var(--erj-font-mono);
        font-weight: 600;
        color: #1d4ed8;
        background: #dbeafe;
        border: none;
        border-radius: 6px;
        flex-shrink: 0;
        white-space: nowrap;

        .kb-badge-icon {
          font-size: 10px;
        }

        .kb-badge-count {
          line-height: 1.2;
        }
      }

      .conversation-title-input {
        flex: 1;
        min-width: 0;
        border: 1px solid var(--erj-accent);
        border-radius: var(--erj-radius-sm);
        padding: 4px 8px;
        font-size: 13px;
        outline: none;
        background: var(--erj-surface);
        color: var(--erj-ink-primary);

        &:focus {
          border-color: var(--erj-accent);
          box-shadow: 0 0 0 2px rgba(37, 99, 235, 0.14);
        }
      }

      .more-btn {
        position: absolute;
        right: 8px;
        top: 50%;
        transform: translateY(-50%);
        display: flex;
        align-items: center;
        justify-content: center;
        width: 24px;
        height: 24px;
        border-radius: var(--erj-radius-sm);
        background: rgba(244, 246, 250, 0.94);
        opacity: 0;
        pointer-events: none;
        transition: opacity 0.16s var(--erj-ease-spring), background-color 0.16s var(--erj-ease-spring);
        flex-shrink: 0;

        &:hover {
          background: #e2e8f0;
        }

        :deep(.anticon) {
          font-size: 14px;
          color: var(--erj-ink-muted);
        }
      }
    }

    .empty-state {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
      padding: 28px 12px;
      color: var(--erj-ink-muted);
      text-align: center;

      .empty-icon {
        font-size: 20px;
        color: var(--erj-ink-subtle);
      }

      .empty-title {
        font-size: 13px;
        font-weight: 600;
        color: var(--erj-ink-primary);
      }

      .empty-description {
        font-size: 12px;
        line-height: 1.5;
      }
    }

    .sidebar-skeleton-item {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 10px 12px;
      margin-bottom: 4px;
      border-radius: var(--erj-radius-md);
      pointer-events: none;

      .skeleton-icon {
        width: 16px;
        height: 16px;
        border-radius: 4px;
        flex-shrink: 0;
        background: linear-gradient(
          90deg,
          rgba(241, 245, 249, 0.9) 25%,
          rgba(226, 232, 240, 0.95) 37%,
          rgba(241, 245, 249, 0.9) 63%
        );
        background-size: 200% 100%;
        animation: shimmer 1.8s cubic-bezier(0.4, 0, 0.6, 1) infinite;
      }

      .skeleton-text {
        height: 14px;
        border-radius: 4px;
        background: linear-gradient(
          90deg,
          rgba(241, 245, 249, 0.9) 25%,
          rgba(226, 232, 240, 0.95) 37%,
          rgba(241, 245, 249, 0.9) 63%
        );
        background-size: 200% 100%;
        animation: shimmer 1.8s cubic-bezier(0.4, 0, 0.6, 1) infinite;
      }
    }
  }
}

.menu-item-label {
  margin-left: 6px;
}

@keyframes shimmer {
  0% {
    background-position: -200% 0;
  }
  100% {
    background-position: 200% 0;
  }
}

:deep(.ant-dropdown-menu) {
  padding: 4px;
  border-radius: var(--erj-radius-md);
  box-shadow: 0 8px 24px -6px rgba(15, 23, 42, 0.14);
  min-width: 120px;

  .ant-dropdown-menu-item {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 12px;
    border-radius: var(--erj-radius-sm);
    font-size: 13px;

    .anticon {
      font-size: 15px;
    }

    &:hover {
      background: var(--erj-surface-subtle);
    }

    &.danger-item {
      color: var(--erj-coral);

      &:hover {
        background: var(--erj-coral-soft);
      }
    }
  }
}

@media (max-width: 768px) {
  .sidebar-mobile-backdrop {
    display: block;
    position: fixed;
    inset: 56px 0 0 0;
    z-index: 55;
    background: rgba(15, 23, 42, 0.36);
    backdrop-filter: blur(2px);
  }

  .sidebar {
    position: fixed;
    top: 56px;
    bottom: 0;
    left: 0;
    z-index: 60;
    width: min(280px, 82vw);
    transform: translateX(-100%);
    transition: transform 0.24s var(--erj-ease-spring);

    &.is-mobile-open {
      transform: translateX(0);
      box-shadow: 0 16px 36px rgba(15, 23, 42, 0.16);
    }
  }
}
</style>
