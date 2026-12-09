<template>
  <header class="app-header-nav">
    <!-- 路由异步加载时的极细顶部钴蓝进度反馈条，消除点击无响应体感 -->
    <div v-if="pendingMode" class="nav-loading-bar" aria-hidden="true" />
    <div class="nav-left">
      <button
        v-if="hasSidebar"
        type="button"
        class="mobile-sidebar-trigger"
        aria-label="切换历史会话列表"
        @click="toggleMobileSidebar"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M4 7h16M4 12h16M4 17h12" />
        </svg>
      </button>

      <button type="button" class="brand-title" aria-label="返回对话工作台" @click="router.push('/chat')">
        <BrandLogoMark size="sm" />
      </button>
    </div>

    <div ref="navCenterRef" class="nav-center">
      <div class="mode-switcher">
        <button
          type="button"
          :class="['mode-tab', { active: displayMode === 'chat', loading: pendingMode === 'chat' }]"
          @mouseenter="prefetchWorkbenchRoute('chat')"
          @focus="prefetchWorkbenchRoute('chat')"
          @click="handleSwitchMode('chat')"
        >
          <MessageOutlined class="tab-icon" />
          <span>聊天</span>
        </button>

        <button
          type="button"
          :class="['mode-tab', { active: displayMode === 'image', loading: pendingMode === 'image' }]"
          @mouseenter="prefetchWorkbenchRoute('image')"
          @focus="prefetchWorkbenchRoute('image')"
          @click="handleSwitchMode('image')"
        >
          <PictureOutlined class="tab-icon" />
          <span>图片</span>
        </button>

        <button
          type="button"
          :class="['mode-tab', { active: displayMode === 'video', loading: pendingMode === 'video' }]"
          @mouseenter="prefetchWorkbenchRoute('video')"
          @focus="prefetchWorkbenchRoute('video')"
          @click="handleSwitchMode('video')"
        >
          <VideoCameraOutlined class="tab-icon" />
          <span>视频</span>
        </button>

        <button
          type="button"
          :class="['mode-tab', { active: displayMode === 'voice', loading: pendingMode === 'voice' }]"
          @mouseenter="prefetchWorkbenchRoute('voice')"
          @focus="prefetchWorkbenchRoute('voice')"
          @click="handleSwitchMode('voice')"
        >
          <AudioOutlined class="tab-icon" />
          <span>语音</span>
        </button>

        <button
          type="button"
          :class="['mode-tab', { active: displayMode === 'knowledge', loading: pendingMode === 'knowledge' }]"
          @mouseenter="prefetchWorkbenchRoute('knowledge')"
          @focus="prefetchWorkbenchRoute('knowledge')"
          @click="handleSwitchMode('knowledge')"
        >
          <DatabaseOutlined class="tab-icon" />
          <span>知识库</span>
        </button>

        <button
          type="button"
          :class="['mode-tab', { active: displayMode === 'workflow', loading: pendingMode === 'workflow' }]"
          @mouseenter="prefetchWorkbenchRoute('workflow')"
          @focus="prefetchWorkbenchRoute('workflow')"
          @click="handleSwitchMode('workflow')"
        >
          <ApartmentOutlined class="tab-icon" />
          <span>智能编排</span>
        </button>

        <button
          type="button"
          :class="['mode-tab', { active: displayMode === 'models', loading: pendingMode === 'models' }]"
          @mouseenter="prefetchWorkbenchRoute('models')"
          @focus="prefetchWorkbenchRoute('models')"
          @click="handleSwitchMode('models')"
        >
          <AppstoreOutlined class="tab-icon" />
          <span>模型广场</span>
        </button>
      </div>
    </div>

    <div class="nav-right">
      <div v-if="creditsRemaining !== undefined" class="credits-badge">
        <ThunderboltFilled class="credits-icon" />
        <span class="credits-value">{{ formattedCredits }} 积分</span>
      </div>

      <a-dropdown placement="bottomRight">
        <div class="user-profile-badge">
          <a-avatar size="small" class="user-avatar">
            {{ userInitial }}
          </a-avatar>
          <span class="user-name-tag">{{ displayName }}</span>
          <DownOutlined class="dropdown-arrow" />
        </div>
        <template #overlay>
          <div class="user-dropdown-panel">
            <div class="user-dropdown-summary">
              <a-avatar :size="32" class="summary-avatar">
                {{ userInitial }}
              </a-avatar>
              <div class="summary-meta">
                <div class="summary-name-row">
                  <span class="summary-name">{{ displayName }}</span>
                  <span v-if="isAdmin" class="summary-role-tag">超管</span>
                </div>
                <span v-if="userEmail" class="summary-email">{{ userEmail }}</span>
                <span class="summary-credits">当前余额 {{ formattedCredits }} 积分</span>
              </div>
            </div>
            <a-menu class="user-dropdown-menu">
              <a-menu-item key="account" @click="handleOpenAccount">
                <UserOutlined />
                <span class="menu-item-label">个人账户</span>
              </a-menu-item>
              <a-menu-item v-if="isAdmin" key="model-manage" @click="showModelManageModal = true">
                <ControlOutlined />
                <span class="menu-item-label">模型管理</span>
                <span class="menu-role-pill">超管</span>
              </a-menu-item>
              <a-menu-item key="smart-assistant" @click="showAssistantModal = true">
                <ApiOutlined />
                <span class="menu-item-label">智能助理</span>
              </a-menu-item>
              <a-menu-item key="mobile" @click="handleDownloadMobile">
                <MobileOutlined />
                <span class="menu-item-label">下载手机端</span>
              </a-menu-item>
              <a-menu-item key="clear" class="danger-menu-item" @click="handleClearConversations">
                <DeleteOutlined />
                <span class="menu-item-label">清空对话</span>
              </a-menu-item>
              <a-menu-item key="about" @click="showAboutModal = true">
                <QuestionCircleOutlined />
                <span class="menu-item-label">更新与帮助</span>
              </a-menu-item>
              <a-menu-divider />
              <a-menu-item key="logout" class="danger-menu-item" @click="handleLogout">
                <LogoutOutlined />
                <span class="menu-item-label">退出登录</span>
              </a-menu-item>
            </a-menu>
          </div>
        </template>
      </a-dropdown>
    </div>

    <!-- 个人账户中心弹窗 -->
    <AccountModal v-model:open="showAccountModal" />

    <!-- 模型管理控制台弹窗 (超管) -->
    <ModelManageModal v-if="isAdmin" v-model:open="showModelManageModal" />

    <!-- 智能助理接入通道弹窗 -->
    <AssistantChannelModal v-model:open="showAssistantModal" />

    <!-- 更新与帮助弹窗 -->
    <AboutModal v-model:open="showAboutModal" />
  </header>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Modal, message } from 'ant-design-vue'
import {
  MessageOutlined,
  AppstoreOutlined,
  PictureOutlined,
  VideoCameraOutlined,
  AudioOutlined,
  DownOutlined,
  UserOutlined,
  ControlOutlined,
  ApiOutlined,
  DeleteOutlined,
  QuestionCircleOutlined,
  LogoutOutlined,
  ThunderboltFilled,
  MobileOutlined,
  DatabaseOutlined,
  ApartmentOutlined,
} from '@ant-design/icons-vue'
import { useAuthStore, useConversationStore, useModelPreferencesStore } from '@/stores'
import { useMobileSidebar } from '@/hooks/useMobileSidebar'
import { resolveApiAssetUrl } from '@/utils/common'
import {
  WORKBENCH_ROUTE_PATHS,
  prefetchWorkbenchRoute,
  scheduleIdleWorkbenchPrefetch,
  type WorkbenchRouteMode,
} from '@/router/prefetch'
import AboutModal from '@/views/Chat/components/AboutModal.vue'
import AccountModal from '@/views/Chat/components/AccountModal.vue'
import BrandLogoMark from './BrandLogoMark.vue'
import ModelManageModal from './ModelManageModal.vue'
import AssistantChannelModal from './AssistantChannelModal.vue'

defineOptions({
  name: 'AppHeaderNav',
})

const props = defineProps<{
  activeMode?: 'chat' | 'models' | 'image' | 'video' | 'audio' | 'voice' | 'knowledge' | 'workflow'
}>()

const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()
const conversationStore = useConversationStore()
const modelPreferencesStore = useModelPreferencesStore()
const showAccountModal = ref(false)
const showAboutModal = ref(false)
const showModelManageModal = ref(false)
const showAssistantModal = ref(false)
const navCenterRef = ref<HTMLElement | null>(null)
const pendingMode = ref<WorkbenchRouteMode | null>(null)
let navigationSeq = 0
let cancelIdlePrefetch: (() => void) | null = null
const { toggleMobileSidebar, closeMobileSidebar } = useMobileSidebar()

const isAdmin = computed(() => {
  return authStore.isAdmin || authStore.userProfile?.role === 'admin' || authStore.getUserAccount().role === 'admin'
})

const currentMode = computed(() => {
  if (props.activeMode) return props.activeMode
  if (route.path.startsWith('/models')) return 'models'
  if (route.path.startsWith('/image')) return 'image'
  if (route.path.startsWith('/video')) return 'video'
  if (route.path.startsWith('/voice')) return 'voice'
  if (route.path.startsWith('/knowledge')) return 'knowledge'
  if (route.path.startsWith('/workflow')) return 'workflow'
  return 'chat'
})

/** 点击后 0ms 乐观高亮目标 Tab，导航完成或出错时自动回归真实路由状态 */
const displayMode = computed(() => pendingMode.value ?? currentMode.value)

const hasSidebar = computed(() => {
  return ['chat', 'image', 'video', 'voice'].includes(currentMode.value)
})

const scrollActiveTabIntoView = async () => {
  await nextTick()
  const activeTab = navCenterRef.value?.querySelector('.mode-tab.active') as HTMLElement | null
  activeTab?.scrollIntoView?.({ inline: 'center', block: 'nearest' })
}

const handleOpenModelManageEvent = () => {
  if (isAdmin.value) {
    showModelManageModal.value = true
  }
}

onMounted(() => {
  void scrollActiveTabIntoView()
  window.addEventListener('aichat:open-model-manage', handleOpenModelManageEvent)
  cancelIdlePrefetch = scheduleIdleWorkbenchPrefetch(
    currentMode.value === 'audio' ? 'voice' : currentMode.value,
  )
})

onUnmounted(() => {
  window.removeEventListener('aichat:open-model-manage', handleOpenModelManageEvent)
  cancelIdlePrefetch?.()
  cancelIdlePrefetch = null
})

watch(currentMode, () => {
  pendingMode.value = null
  closeMobileSidebar()
  void scrollActiveTabIntoView()
})

const displayName = computed(() => {
  const profile = authStore.userProfile
  if (!profile) return '未知用户'
  return profile.username || '用户'
})

const userInitial = computed(() => {
  const name = authStore.userProfile?.username || 'U'
  return name.charAt(0).toUpperCase()
})

const userEmail = computed(() => {
  return authStore.userProfile?.email || ''
})

const creditsRemaining = computed(() => {
  return authStore.userProfile?.credits?.remaining ?? 0
})

const formattedCredits = computed(() => {
  return creditsRemaining.value.toLocaleString('en-US')
})

const handleSwitchMode = (mode: WorkbenchRouteMode) => {
  closeMobileSidebar()
  const targetPath = WORKBENCH_ROUTE_PATHS[mode]
  if (!targetPath || route.path === targetPath) {
    pendingMode.value = null
    return
  }

  // 立即更新乐观高亮并触发预加载，消除异步 chunk 下载期的“点击无响应”错觉
  pendingMode.value = mode
  prefetchWorkbenchRoute(mode)
  const seq = ++navigationSeq

  void Promise.resolve(router.push(targetPath))
    .catch(() => {
      // 忽略重复导航或被新点击取消的导航异常
    })
    .finally(() => {
      if (seq === navigationSeq) {
        pendingMode.value = null
      }
    })
}

const handleOpenAccount = () => {
  showAccountModal.value = true
}

const handleClearConversations = () => {
  const count = conversationStore.conversations.length
  if (count === 0) {
    message.info('暂无对话可清空')
    return
  }

  Modal.confirm({
    title: '清空对话',
    content: `确定要清空所有对话吗？这将删除全部 ${count} 个会话（包括已归档的会话）。此操作不可恢复。`,
    okText: '清空全部',
    okType: 'danger',
    cancelText: '取消',
    async onOk() {
      const userId = authStore.userProfile?.id
      const result = await conversationStore.clearAllConversations(userId)
      if (result) {
        conversationStore.createConversation()
        message.success(`已清空 ${result.deletedCount} 个对话`)
      } else {
        message.error('清空对话失败')
      }
    },
  })
}

const mobileDownloadUrl = computed(() => resolveApiAssetUrl('/downloads/aichat-latest.apk'))

const handleDownloadMobile = () => {
  window.open(mobileDownloadUrl.value, '_blank')
}

const handleLogout = () => {
  Modal.confirm({
    title: '退出登录',
    content: '确定要退出登录吗？',
    okText: '退出',
    okType: 'danger',
    cancelText: '取消',
    onOk() {
      conversationStore.resetLocalState()
      modelPreferencesStore.resetLocalState()
      authStore.clearAuth()
      message.success('已成功退出登录')
      router.push('/login')
    },
  })
}
</script>

<style scoped>
.app-header-nav {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 56px;
  padding: 0 20px;
  background: var(--erj-surface);
  border-bottom: 1px solid var(--erj-border);
  box-shadow: 0 1px 3px rgba(11, 18, 32, 0.03);
  user-select: none;
  flex-shrink: 0;
  z-index: 12;
}

.nav-loading-bar {
  position: absolute;
  left: 0;
  right: 0;
  bottom: -1px;
  height: 2px;
  background: linear-gradient(90deg, transparent 0%, var(--erj-accent) 45%, #60a5fa 55%, transparent 100%);
  background-size: 200% 100%;
  animation: nav-bar-sweep 0.9s linear infinite;
  pointer-events: none;
  z-index: 2;
}

@keyframes nav-bar-sweep {
  0% {
    background-position: 100% 0;
  }
  100% {
    background-position: -100% 0;
  }
}

.nav-left {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.mobile-sidebar-trigger {
  display: none;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  color: var(--erj-ink-secondary);
  cursor: pointer;
  flex-shrink: 0;
}

.mobile-sidebar-trigger svg {
  width: 16px;
  height: 16px;
}

.brand-title {
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  background: transparent;
  border: none;
  padding: 0;
}

.nav-center {
  display: flex;
  align-items: center;
}

.mode-switcher {
  display: flex;
  align-items: center;
  background: var(--erj-surface-subtle);
  border: 1px solid rgba(220, 227, 236, 0.8);
  padding: 3px;
  border-radius: 12px;
  gap: 2px;
}

.mode-tab {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 12px;
  font-size: 13px;
  font-weight: 500;
  color: var(--erj-ink-muted);
  background: transparent;
  border: 1px solid transparent;
  border-radius: 9px;
  cursor: pointer;
  transition: color 0.2s var(--erj-ease-spring), background-color 0.2s var(--erj-ease-spring), border-color 0.2s var(--erj-ease-spring), box-shadow 0.2s var(--erj-ease-spring);
  outline: none;
  white-space: nowrap;
}

.mode-tab:hover:not(.disabled) {
  color: var(--erj-ink-primary);
}

.mode-tab.active {
  color: var(--erj-accent-hover);
  background: var(--erj-surface);
  border-color: rgba(191, 219, 254, 0.72);
  font-weight: 600;
  box-shadow: 0 1px 3px rgba(11, 18, 32, 0.07), var(--erj-highlight-inset);
}

.mode-tab.loading {
  color: var(--erj-accent);
}

.mode-tab.disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.tab-icon {
  font-size: 14px;
}

.nav-right {
  display: flex;
  align-items: center;
  gap: 12px;
}

.credits-badge {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 12px;
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  border-radius: var(--erj-radius-full);
  box-shadow: var(--erj-shadow-subtle);
  font-family: var(--erj-font-mono);
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--erj-ink-primary);
  white-space: nowrap;
}

.credits-icon {
  font-size: 12px;
  color: var(--erj-accent);
}

.user-profile-badge {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 10px 4px 5px;
  border-radius: var(--erj-radius-full);
  border: 1px solid transparent;
  cursor: pointer;
  transition: background-color 0.2s var(--erj-ease-spring), border-color 0.2s var(--erj-ease-spring);
}

.user-profile-badge:hover {
  background: var(--erj-surface-subtle);
  border-color: var(--erj-border);
}

.user-avatar {
  background: var(--erj-accent-soft);
  color: var(--erj-accent);
  border: 1px solid var(--erj-accent-border);
  font-size: 12px;
  font-weight: 600;
}

.user-name-tag {
  font-size: 13px;
  font-weight: 500;
  color: var(--erj-ink-primary);
  max-width: 140px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.dropdown-arrow {
  font-size: 10px;
  color: var(--erj-ink-subtle);
}

.menu-item-label {
  margin-left: 8px;
}

.danger-menu-item {
  color: var(--erj-coral);
}

.user-dropdown-panel {
  min-width: 216px;
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  border-radius: var(--erj-radius-lg);
  box-shadow: var(--erj-shadow-floating), var(--erj-highlight-inset);
  overflow: hidden;
}

.user-dropdown-summary {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px;
  background: var(--erj-surface-subtle);
  border-bottom: 1px solid var(--erj-border);
}

.summary-avatar {
  background: var(--erj-accent-soft);
  color: var(--erj-accent);
  border: 1px solid var(--erj-accent-border);
  font-weight: 700;
  flex-shrink: 0;
}

.summary-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1;
}

.summary-name-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.summary-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--erj-ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.summary-role-tag,
.menu-role-pill {
  display: inline-flex;
  align-items: center;
  font-family: var(--erj-font-mono);
  font-size: 10px;
  font-weight: 600;
  line-height: 1.4;
  padding: 0 5px;
  border-radius: 4px;
  background: var(--erj-accent-soft);
  color: var(--erj-accent);
  border: 1px solid var(--erj-accent-border);
  flex-shrink: 0;
}

.menu-role-pill {
  margin-left: auto;
}

.summary-email {
  font-size: 11px;
  color: var(--erj-ink-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.summary-credits {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 11px;
  color: var(--erj-ink-secondary);
}

:deep(.user-dropdown-menu) {
  min-width: 100%;
  border: none;
  box-shadow: none;
  border-radius: 0;
  padding: 4px;
  background: transparent;
}

:deep(.user-dropdown-menu .ant-dropdown-menu-item) {
  display: flex;
  align-items: center;
  border-radius: 6px;
}

@media (max-width: 960px) {
  .brand-title :deep(.brand-wordmark) {
    display: none;
  }
}

@media (max-width: 768px) {
  .app-header-nav {
    padding: 0 10px;
    gap: 8px;
  }

  .mobile-sidebar-trigger {
    display: inline-flex;
  }

  .nav-center {
    flex: 1;
    min-width: 0;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .nav-center::-webkit-scrollbar {
    display: none;
  }

  .mode-tab {
    padding: 4px 8px;
    font-size: 12px;
    gap: 4px;
  }

  .nav-right {
    gap: 8px;
    flex-shrink: 0;
  }

  .credits-badge,
  .user-name-tag {
    display: none;
  }
}
</style>
