<template>
  <header class="app-header-nav">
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
          :class="['mode-tab', { active: currentMode === 'chat' }]"
          @click="handleSwitchMode('chat')"
        >
          <MessageOutlined class="tab-icon" />
          <span>聊天</span>
        </button>

        <button
          type="button"
          :class="['mode-tab', { active: currentMode === 'image' }]"
          @click="handleSwitchMode('image')"
        >
          <PictureOutlined class="tab-icon" />
          <span>图片</span>
        </button>

        <button
          type="button"
          :class="['mode-tab', { active: currentMode === 'video' }]"
          @click="handleSwitchMode('video')"
        >
          <VideoCameraOutlined class="tab-icon" />
          <span>视频</span>
        </button>

        <button
          type="button"
          :class="['mode-tab', { active: currentMode === 'voice' }]"
          @click="handleSwitchMode('voice')"
        >
          <AudioOutlined class="tab-icon" />
          <span>语音</span>
        </button>

        <button
          type="button"
          :class="['mode-tab', { active: currentMode === 'knowledge' }]"
          @click="handleSwitchMode('knowledge')"
        >
          <DatabaseOutlined class="tab-icon" />
          <span>知识库</span>
        </button>

        <button
          type="button"
          :class="['mode-tab', { active: currentMode === 'workflow' }]"
          @click="handleSwitchMode('workflow')"
        >
          <ApartmentOutlined class="tab-icon" />
          <span>智能编排</span>
        </button>

        <button
          type="button"
          :class="['mode-tab', { active: currentMode === 'models' }]"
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
})

onUnmounted(() => {
  window.removeEventListener('aichat:open-model-manage', handleOpenModelManageEvent)
})

watch(currentMode, () => {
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

const handleSwitchMode = (
  mode: 'chat' | 'models' | 'image' | 'video' | 'voice' | 'knowledge' | 'workflow',
) => {
  closeMobileSidebar()
  if (mode === 'chat' && route.path !== '/chat') {
    router.push('/chat')
  } else if (mode === 'models' && route.path !== '/models') {
    router.push('/models')
  } else if (mode === 'image' && route.path !== '/image') {
    router.push('/image')
  } else if (mode === 'video' && route.path !== '/video') {
    router.push('/video')
  } else if (mode === 'voice' && route.path !== '/voice') {
    router.push('/voice')
  } else if (mode === 'knowledge' && route.path !== '/knowledge') {
    router.push('/knowledge')
  } else if (mode === 'workflow' && route.path !== '/workflow') {
    router.push('/workflow')
  }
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
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 56px;
  padding: 0 20px;
  background: var(--erj-surface);
  border-bottom: 1px solid var(--erj-border);
  user-select: none;
  flex-shrink: 0;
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
  padding: 3px;
  border-radius: 20px;
  gap: 2px;
}

.mode-tab {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 12px;
  font-size: 13px;
  color: var(--erj-ink-muted);
  background: transparent;
  border: none;
  border-radius: 16px;
  cursor: pointer;
  transition: color 0.2s var(--erj-ease-spring), background-color 0.2s var(--erj-ease-spring), box-shadow 0.2s var(--erj-ease-spring);
  outline: none;
  white-space: nowrap;
}

.mode-tab:hover:not(.disabled) {
  color: var(--erj-ink-primary);
}

.mode-tab.active {
  color: var(--erj-ink-primary);
  background: var(--erj-surface);
  font-weight: 500;
  box-shadow: 0 2px 6px rgba(15, 23, 42, 0.06);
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
  padding: 5px 11px;
  background: var(--erj-canvas);
  border: 1px solid var(--erj-border);
  border-radius: var(--erj-radius-full);
  font-family: var(--erj-font-mono);
  font-size: 12px;
  font-weight: 500;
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
  border-radius: var(--erj-radius-md);
  box-shadow:
    0 12px 28px -6px rgba(15, 23, 42, 0.14),
    0 4px 10px -2px rgba(15, 23, 42, 0.06);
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
