<template>
  <header class="app-header-nav">
    <!-- 路由异步加载时的极细顶部钴蓝进度反馈条 -->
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

      <AppMatrixSwitcher />

      <button type="button" class="brand-title" aria-label="返回对话工作台" @click="router.push('/chat')">
        <BrandLogoMark size="sm" />
        <span class="brand-version-pill">v1.5</span>
      </button>
    </div>

    <div ref="navCenterRef" class="nav-center">
      <nav class="mode-switcher" aria-label="工作台主导航">
        <button
          v-for="item in WORKBENCH_NAV_ITEMS"
          :key="item.mode"
          type="button"
          :class="['mode-tab', { active: displayMode === item.mode, loading: pendingMode === item.mode }]"
          @mouseenter="prefetchWorkbenchRoute(item.mode)"
          @focus="prefetchWorkbenchRoute(item.mode)"
          @click="handleSwitchMode(item.mode)"
        >
          <span>{{ item.label }}</span>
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
              <a-menu-item
                v-if="isAdmin"
                key="model-manage"
                @click="userMenuOpen = false; showModelManageModal = true"
              >
                <SlidersHorizontal class="menu-lucide-icon" :size="15" :stroke-width="1.5" />
                <span class="menu-item-label">模型管理</span>
                <span class="menu-role-pill">超管</span>
              </a-menu-item>
              <a-menu-item
                key="smart-assistant"
                @click="userMenuOpen = false; showAssistantModal = true"
              >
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

    <AccountModal v-model:open="showAccountModal" :initial-tab="accountModalInitialTab" />
    <ModelManageModal v-if="isAdmin" v-model:open="showModelManageModal" />
    <AssistantChannelModal v-model:open="showAssistantModal" />
    <AboutModal v-model:open="showAboutModal" />
  </header>
</template>

<script setup lang="ts">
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
import AboutModal from '@/views/Chat/components/AboutModal.vue'
import AccountModal from '@/views/Chat/components/AccountModal'
import AssistantChannelModal from '../AssistantChannelModal'
import BrandLogoMark from '../BrandLogoMark.vue'
import ModelManageModal from '../ModelManageModal'
import AppMatrixSwitcher from './components/AppMatrixSwitcher'
import {
  useAppHeaderNav,
  WORKBENCH_NAV_ITEMS,
  type AppHeaderActiveMode,
} from './AppHeaderNav'

defineOptions({
  name: 'AppHeaderNav',
})

const props = defineProps<{
  activeMode?: AppHeaderActiveMode
}>()

const {
  router,
  showAccountModal,
  userMenuOpen,
  accountModalInitialTab,
  showAboutModal,
  showModelManageModal,
  showAssistantModal,
  navCenterRef,
  pendingMode,
  toggleMobileSidebar,
  isAdmin,
  displayMode,
  hasSidebar,
  displayName,
  userInitial,
  userEmail,
  creditsRemaining,
  formattedCredits,
  prefetchWorkbenchRoute,
  handleSwitchMode,
  handleOpenAccount,
  handleOpenApiKeys,
  handleClearConversations,
  handleDownloadMobile,
  handleLogout,
} = useAppHeaderNav(props)
</script>

<style scoped lang="scss" src="./AppHeaderNav.scss"></style>
