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
        <Menu :size="16" :stroke-width="1.6" aria-hidden="true" />
      </button>

      <button type="button" class="brand-title" aria-label="返回对话工作台" @click="router.push('/chat')">
        <BrandLogoMark size="sm" />
        <span class="brand-version-pill">v1.5</span>
      </button>
    </div>

    <div ref="navCenterRef" class="nav-center">
      <nav class="mode-switcher" aria-label="工作台主导航">
        <button
          type="button"
          :class="['mode-tab', { active: displayMode === 'chat', loading: pendingMode === 'chat' }]"
          @mouseenter="prefetchWorkbenchRoute('chat')"
          @focus="prefetchWorkbenchRoute('chat')"
          @click="handleSwitchMode('chat')"
        >
          <span>聊天</span>
        </button>

        <button
          type="button"
          :class="['mode-tab', { active: displayMode === 'image', loading: pendingMode === 'image' }]"
          @mouseenter="prefetchWorkbenchRoute('image')"
          @focus="prefetchWorkbenchRoute('image')"
          @click="handleSwitchMode('image')"
        >
          <span>图片</span>
        </button>

        <button
          type="button"
          :class="['mode-tab', { active: displayMode === 'video', loading: pendingMode === 'video' }]"
          @mouseenter="prefetchWorkbenchRoute('video')"
          @focus="prefetchWorkbenchRoute('video')"
          @click="handleSwitchMode('video')"
        >
          <span>视频</span>
        </button>

        <button
          type="button"
          :class="['mode-tab', { active: displayMode === 'voice', loading: pendingMode === 'voice' }]"
          @mouseenter="prefetchWorkbenchRoute('voice')"
          @focus="prefetchWorkbenchRoute('voice')"
          @click="handleSwitchMode('voice')"
        >
          <span>语音</span>
        </button>

        <button
          type="button"
          :class="['mode-tab', { active: displayMode === 'knowledge', loading: pendingMode === 'knowledge' }]"
          @mouseenter="prefetchWorkbenchRoute('knowledge')"
          @focus="prefetchWorkbenchRoute('knowledge')"
          @click="handleSwitchMode('knowledge')"
        >
          <span>知识库</span>
        </button>

        <button
          type="button"
          :class="['mode-tab', { active: displayMode === 'workflow', loading: pendingMode === 'workflow' }]"
          @mouseenter="prefetchWorkbenchRoute('workflow')"
          @focus="prefetchWorkbenchRoute('workflow')"
          @click="handleSwitchMode('workflow')"
        >
          <span>智能编排</span>
        </button>

        <button
          type="button"
          :class="['mode-tab', { active: displayMode === 'models', loading: pendingMode === 'models' }]"
          @mouseenter="prefetchWorkbenchRoute('models')"
          @focus="prefetchWorkbenchRoute('models')"
          @click="handleSwitchMode('models')"
        >
          <span>模型广场</span>
        </button>
      </nav>
    </div>

    <div class="nav-right">
      <div v-if="creditsRemaining !== undefined" class="credits-badge">
        <span class="credits-indicator-dot" aria-hidden="true" />
        <span class="credits-value">{{ formattedCredits }} 积分</span>
      </div>

      <a-dropdown v-model:open="userMenuOpen" placement="bottomRight">
        <div class="user-profile-badge">
          <a-avatar :size="24" class="user-avatar">
            {{ userInitial }}
          </a-avatar>
          <span class="user-name-tag">{{ displayName }}</span>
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
                <User class="menu-lucide-icon" :size="15" :stroke-width="1.5" />
                <span class="menu-item-label">个人账户</span>
              </a-menu-item>
              <a-menu-item key="api-keys" @click="handleOpenApiKeys">
                <KeyRound class="menu-lucide-icon" :size="15" :stroke-width="1.5" />
                <span class="menu-item-label">API 密钥</span>
              </a-menu-item>
              <a-menu-item v-if="isAdmin" key="model-manage" @click="userMenuOpen = false; showModelManageModal = true">
                <SlidersHorizontal class="menu-lucide-icon" :size="15" :stroke-width="1.5" />
                <span class="menu-item-label">模型管理</span>
                <span class="menu-role-pill">超管</span>
              </a-menu-item>
              <a-menu-item key="smart-assistant" @click="userMenuOpen = false; showAssistantModal = true">
                <Bot class="menu-lucide-icon" :size="15" :stroke-width="1.5" />
                <span class="menu-item-label">智能助理</span>
              </a-menu-item>
              <a-menu-item key="mobile" @click="handleDownloadMobile">
                <Smartphone class="menu-lucide-icon" :size="15" :stroke-width="1.5" />
                <span class="menu-item-label">下载手机端</span>
              </a-menu-item>
              <a-menu-item key="clear" class="danger-menu-item" @click="handleClearConversations">
                <Trash2 class="menu-lucide-icon" :size="15" :stroke-width="1.5" />
                <span class="menu-item-label">清空对话</span>
              </a-menu-item>
              <a-menu-item key="about" @click="showAboutModal = true">
                <HelpCircle class="menu-lucide-icon" :size="15" :stroke-width="1.5" />
                <span class="menu-item-label">更新与帮助</span>
              </a-menu-item>
              <a-menu-divider />
              <a-menu-item key="logout" class="danger-menu-item" @click="handleLogout">
                <LogOut class="menu-lucide-icon" :size="15" :stroke-width="1.5" />
                <span class="menu-item-label">退出登录</span>
              </a-menu-item>
            </a-menu>
          </div>
        </template>
      </a-dropdown>
    </div>

    <!-- 个人账户中心弹窗 -->
    <AccountModal v-model:open="showAccountModal" :initial-tab="accountModalInitialTab" />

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
  Bot,
  HelpCircle,
  KeyRound,
  LogOut,
  Menu,
  SlidersHorizontal,
  Smartphone,
  Trash2,
  User,
} from 'lucide-vue-next'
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
const userMenuOpen = ref(false)
const accountModalInitialTab = ref<'overview' | 'ledger' | 'api-keys' | 'profile'>('overview')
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
  userMenuOpen.value = false
  accountModalInitialTab.value = 'overview'
  showAccountModal.value = true
}

const handleOpenApiKeys = () => {
  userMenuOpen.value = false
  accountModalInitialTab.value = 'api-keys'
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
    async onOk() {
      // 先清空认证态并离开工作台，待 KeepAlive 组件卸载后再重置本地偏好，避免卸载前触发受保护接口 401
      authStore.clearAuth()
      await router.push('/login')
      conversationStore.resetLocalState()
      modelPreferencesStore.resetLocalState()
      message.success('已成功退出登录')
    },
  })
}
</script>

<style scoped>
.app-header-nav {
  position: relative;
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  height: 56px;
  padding: 0 24px;
  background: #ffffff;
  border-bottom: 1px solid #e5e7eb;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.02);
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
  justify-self: start;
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
  gap: 8px;
  background: transparent;
  border: none;
  padding: 0;
}

.brand-version-pill {
  display: inline-flex;
  align-items: center;
  height: 19px;
  padding: 0 6px;
  border-radius: 9999px;
  background: #f1f5f9;
  color: #64748b;
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 10.5px;
  font-weight: 600;
  line-height: 1;
}

.nav-center {
  display: flex;
  align-items: center;
  justify-self: center;
}

.mode-switcher {
  display: flex;
  align-items: center;
  background: transparent;
  padding: 0;
  gap: 14px;
}

.mode-tab {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 32px;
  padding: 0 14px;
  font-size: 13.5px;
  font-weight: 500;
  color: var(--erj-ink-muted);
  background: transparent;
  border: 1px solid transparent;
  border-radius: var(--erj-radius-full);
  cursor: pointer;
  transition: color 0.18s var(--erj-ease-spring), background-color 0.18s var(--erj-ease-spring), border-color 0.18s var(--erj-ease-spring), box-shadow 0.18s var(--erj-ease-spring);
  outline: none;
  white-space: nowrap;
}

.mode-tab:hover:not(.disabled):not(.active) {
  color: var(--erj-ink-primary);
  background: rgba(241, 245, 249, 0.8);
}

.mode-tab.active {
  color: #ffffff;
  background: linear-gradient(180deg, #2563eb 0%, #1d4ed8 100%);
  border-color: rgba(29, 78, 216, 0.85);
  box-shadow: 0 1px 2px rgba(29, 78, 216, 0.2), 0 4px 12px -3px rgba(37, 99, 235, 0.34), inset 0 1px 0 rgba(255, 255, 255, 0.22);
  font-weight: 600;
}

.mode-tab.loading {
  color: var(--erj-accent);
}

.mode-tab.disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.nav-right {
  display: flex;
  align-items: center;
  gap: 10px;
  justify-self: end;
}

.credits-badge {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 32px;
  padding: 0 13px;
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  border-radius: var(--erj-radius-full);
  box-shadow: var(--erj-shadow-ceramic-btn);
  font-family: var(--erj-font-mono);
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--erj-ink-primary);
  white-space: nowrap;
}

.credits-indicator-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--erj-mint-bright);
  box-shadow: 0 0 0 3px rgba(16, 185, 129, 0.16);
  flex-shrink: 0;
}

.user-profile-badge {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 32px;
  padding: 0 12px 0 4px;
  border-radius: var(--erj-radius-full);
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  box-shadow: var(--erj-shadow-subtle);
  cursor: pointer;
  transition: background-color 0.18s var(--erj-ease-spring), border-color 0.18s var(--erj-ease-spring);
}

.user-profile-badge:hover {
  background: var(--erj-surface-code);
  border-color: var(--erj-border-strong);
}

.user-avatar {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-secondary);
  border: 1px solid var(--erj-border);
  font-size: 11.5px;
  font-weight: 600;
}

.user-name-tag {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--erj-ink-primary);
  max-width: 140px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.menu-lucide-icon {
  flex-shrink: 0;
  vertical-align: middle;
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
    display: flex;
    justify-content: space-between;
    padding: 0 10px;
    gap: 8px;
  }

  .brand-version-pill {
    display: none;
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
