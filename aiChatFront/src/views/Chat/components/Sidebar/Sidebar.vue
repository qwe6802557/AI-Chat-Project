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
              :ref="setEditInputRef"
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
import {
  Database,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-vue-next'
import { useSidebar, type SidebarProps } from './Sidebar'

defineOptions({
  name: 'SidebarComponent',
})

const props = withDefaults(defineProps<SidebarProps>(), {
  isClearing: false,
  isInitialLoading: false,
})

const emit = defineEmits<{
  'new-chat': []
  'select-conversation': [conversationId: string]
  'rename-conversation': [conversationId: string, title: string]
  'delete-conversation': [conversationId: string]
}>()

const {
  mobileSidebarOpen,
  closeMobileSidebar,
  editingId,
  editingTitle,
  setEditInputRef,
  groupedConversations,
  handleNewChat,
  handleConversationClick,
  handleMenuClick,
  handleEditConfirm,
  handleEditCancel,
} = useSidebar(props, emit)
</script>

<style scoped lang="scss" src="./Sidebar.scss"></style>
