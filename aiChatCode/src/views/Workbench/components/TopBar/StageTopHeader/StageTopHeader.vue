<template>
  <header
    :class="[
      'stage-top-header',
      {
        'is-macos': isMacDesktop,
        'has-win-controls': hasWinControls,
      },
    ]"
  >
    <div class="header-left">
      <div class="nav-cluster">
        <div class="brand-menu-anchor">
          <button
            ref="brandBtnRef"
            type="button"
            :class="['brand-menu-btn', { 'is-open': brandMenuOpen }]"
            title="ERJ Code 菜单"
            aria-haspopup="menu"
            :aria-expanded="brandMenuOpen"
            @click="toggleBrandMenu"
          >
            <ErjBrandLogo compact :show-text="false" />
            <ChevronDown :size="11" :stroke-width="1.75" class="brand-caret" />
            <span v-if="updateStore.hasUpdate" class="brand-update-dot" aria-hidden="true" />
          </button>

          <Teleport to="body">
            <Transition name="erj-menu-fade">
              <div
                v-if="brandMenuOpen"
                ref="brandMenuRootRef"
                class="logo-menu-layer"
                :style="brandMenuStyle"
                role="menu"
                aria-label="ERJ Code 主菜单"
                @mouseenter="cancelCloseSubmenu"
                @mouseleave="scheduleCloseSubmenu(140)"
              >
                <div class="logo-menu-card primary-card">
                  <button
                    type="button"
                    :class="['logo-menu-row', { active: activeSubmenu === 'file' }]"
                    role="menuitem"
                    aria-haspopup="menu"
                    :aria-expanded="activeSubmenu === 'file'"
                    @mouseenter="openSubmenu('file')"
                    @focus="openSubmenu('file')"
                    @click="openSubmenu('file')"
                  >
                    <span class="menu-row-label">文件</span>
                    <ChevronRight :size="13" :stroke-width="1.65" class="menu-row-arrow" />
                  </button>

                  <button
                    type="button"
                    :class="['logo-menu-row', { active: activeSubmenu === 'zoom' }]"
                    role="menuitem"
                    aria-haspopup="menu"
                    :aria-expanded="activeSubmenu === 'zoom'"
                    @mouseenter="openSubmenu('zoom')"
                    @focus="openSubmenu('zoom')"
                    @click="openSubmenu('zoom')"
                  >
                    <span class="menu-row-label">缩放</span>
                    <ChevronRight :size="13" :stroke-width="1.65" class="menu-row-arrow" />
                  </button>

                  <div class="logo-menu-divider" role="separator" />

                  <div
                    class="logo-menu-version mono-num"
                    @mouseenter="scheduleCloseSubmenu(80)"
                  >
                    版本 {{ updateStore.currentVersion }}
                  </div>

                  <button
                    type="button"
                    class="logo-menu-row"
                    role="menuitem"
                    @mouseenter="scheduleCloseSubmenu(80)"
                    @click="handleCheckUpdates"
                  >
                    <span class="menu-row-label">检查更新</span>
                    <span v-if="menuUpdateHint" class="menu-row-kbd mono-num">{{ menuUpdateHint }}</span>
                  </button>
                </div>

                <!-- 二级浮层：仅在悬停/聚焦时平滑淡入淡出 -->
                <Transition name="erj-submenu-fade">
                  <div
                    v-if="activeSubmenu"
                    :class="['logo-menu-card', 'sub-card', `sub-${activeSubmenu}`]"
                    role="menu"
                    :aria-label="activeSubmenu === 'file' ? '文件菜单' : '缩放菜单'"
                    @mouseenter="cancelCloseSubmenu"
                  >
                    <template v-if="activeSubmenu === 'file'">
                      <button
                        type="button"
                        class="logo-menu-row"
                        role="menuitem"
                        :disabled="agentStore.isRunning && !authStore.isUiPreviewMode"
                        @click="handleNewSession"
                      >
                        <span class="menu-row-label">新建会话</span>
                        <span class="menu-row-kbd mono-num">Ctrl+N</span>
                      </button>

                      <button
                        type="button"
                        class="logo-menu-row"
                        role="menuitem"
                        @click="handlePickWorkspace"
                      >
                        <span class="menu-row-label">打开项目</span>
                        <span class="menu-row-kbd mono-num">Ctrl+O</span>
                      </button>

                      <button
                        type="button"
                        class="logo-menu-row"
                        role="menuitem"
                        @click="handleOpenSshModal"
                      >
                        <span class="menu-row-label">连接 SSH 远程主机...</span>
                      </button>

                      <button
                        type="button"
                        class="logo-menu-row"
                        role="menuitem"
                        @click="handleOpenCommandPalette"
                      >
                        <span class="menu-row-label">打开命令面板</span>
                        <span class="menu-row-kbd mono-num">Ctrl+Shift+P</span>
                      </button>

                      <template v-if="otherRecentWorkspaces.length > 0">
                        <div class="logo-menu-divider" role="separator" />
                        <div class="logo-menu-section-label">最近项目</div>
                        <button
                          v-for="dir in otherRecentWorkspaces"
                          :key="dir"
                          type="button"
                          class="logo-menu-row recent-row"
                          role="menuitem"
                          :title="dir"
                          @click="handleOpenRecent(dir)"
                        >
                          <span class="menu-row-label recent-name">{{ extractDirName(dir) }}</span>
                        </button>
                      </template>
                    </template>

                    <template v-else-if="activeSubmenu === 'zoom'">
                      <button
                        type="button"
                        class="logo-menu-row"
                        role="menuitem"
                        @click="handleZoomAction('in')"
                      >
                        <span class="menu-row-label">放大</span>
                        <span class="menu-row-kbd mono-num">Ctrl+=</span>
                      </button>

                      <button
                        type="button"
                        class="logo-menu-row"
                        role="menuitem"
                        @click="handleZoomAction('out')"
                      >
                        <span class="menu-row-label">缩小</span>
                        <span class="menu-row-kbd mono-num">Ctrl+-</span>
                      </button>

                      <button
                        type="button"
                        class="logo-menu-row"
                        role="menuitem"
                        @click="handleZoomAction('reset')"
                      >
                        <span class="menu-row-label">重置缩放</span>
                        <span class="menu-row-kbd mono-num">
                          {{ zoomPercentLabel }}
                        </span>
                      </button>
                    </template>
                  </div>
                </Transition>
              </div>
            </Transition>
          </Teleport>
        </div>

        <button
          type="button"
          :class="['ghost-icon-btn', { active: !layoutStore.leftHubCollapsed }]"
          title="展开 / 收起左侧边栏"
          @click="layoutStore.toggleLeftHubCollapsed()"
        >
          <PanelLeft :size="14" :stroke-width="1.5" />
        </button>

        <button
          type="button"
          class="ghost-icon-btn"
          :disabled="!canGoPrevSession"
          title="上一个会话"
          @click="stepSession(-1)"
        >
          <ArrowLeft :size="13.5" :stroke-width="1.5" />
        </button>

        <button
          type="button"
          class="ghost-icon-btn"
          :disabled="!canGoNextSession"
          title="下一个会话"
          @click="stepSession(1)"
        >
          <ArrowRight :size="14" :stroke-width="1.5" />
        </button>
      </div>

      <div class="breadcrumb-line" :title="breadcrumbTitle">
        <button
          v-if="showSshCapsule"
          ref="sshCapsuleRef"
          type="button"
          :class="['ssh-capsule', `st-${activeSshStatus}`, { active: sshPopoverOpen }]"
          :title="`SSH 主机：${activeSshLabel}`"
          @click="toggleSshPopover"
        >
          <span :class="['ssh-capsule-dot', `st-${activeSshStatus}`]" aria-hidden="true" />
          <span class="ssh-capsule-label mono-num">{{ activeSshLabel }}</span>
        </button>
        <span class="crumb-root">{{ breadcrumbRootLabel }}</span>
        <span v-if="activeContextLabel" class="crumb-sep">/</span>
        <span v-if="activeContextLabel" class="crumb-leaf">{{ activeContextLabel }}</span>
      </div>

      <Teleport to="body">
        <div
          v-if="sshPopoverOpen && showSshCapsule"
          ref="sshPopoverRef"
          class="ssh-popover-card"
          :style="sshPopoverStyle"
          role="dialog"
          aria-label="SSH 主机状态"
        >
          <div class="ssh-pop-head">
            <span :class="['ssh-capsule-dot', `st-${activeSshStatus}`]" aria-hidden="true" />
            <span class="ssh-pop-title">{{ activeSshLabel }}</span>
            <span class="ssh-pop-state">{{ activeSshStatusText }}</span>
          </div>
          <div class="ssh-pop-meta mono-num">
            <div v-if="activeSshEndpoint">{{ activeSshEndpoint }}</div>
            <div v-if="workspaceStore.activeRemotePath" :title="workspaceStore.activeRemotePath">
              {{ workspaceStore.activeRemotePath }}
            </div>
            <div v-if="activeSshHost?.nodeVersion">
              Node {{ activeSshHost.nodeVersion }}
              <template v-if="typeof activeSshHost.rttMs === 'number'">
                · RTT {{ activeSshHost.rttMs }} ms
              </template>
            </div>
          </div>
          <div class="ssh-pop-divider" />
          <button
            type="button"
            class="ssh-pop-row"
            @click="openActiveSshModal('browse')"
          >
            切换远端目录...
          </button>
          <button
            v-if="activeSshHost?.status === 'connected'"
            type="button"
            class="ssh-pop-row is-danger"
            @click="handleDisconnectActiveSsh"
          >
            断开连接
          </button>
          <button
            type="button"
            class="ssh-pop-row"
            @click="openActiveSshModal('config')"
          >
            管理 SSH 主机
          </button>
        </div>
      </Teleport>
    </div>

    <div class="header-center">
      <button
        type="button"
        class="command-trigger"
        title="工作区文件检索与命令面板 (Ctrl+K)"
        @click="layoutStore.openSearchModal()"
      >
        <Search :size="13" :stroke-width="1.5" class="command-trigger-icon" />
        <span class="command-trigger-text">检索文件或输入 &gt; 命令</span>
        <kbd class="command-trigger-kbd mono-num">Ctrl+K</kbd>
      </button>
    </div>

    <div class="header-right">
      <button
        v-if="topBarUpdatePillText"
        type="button"
        :class="['update-pill-btn', { 'is-ready': updateStore.status === 'downloaded' }]"
        :title="topBarUpdatePillTitle"
        @click="handleOpenUpdateEntry"
      >
        <span class="update-pill-dot" aria-hidden="true" />
        <span class="mono-num">{{ topBarUpdatePillText }}</span>
      </button>

      <button
        v-if="activeSession"
        type="button"
        :class="['ghost-icon-btn', { active: Boolean(activeSession.pinned) }]"
        :title="activeSession.pinned ? '取消置顶当前会话' : '置顶当前会话'"
        @click="handleToggleActivePin"
      >
        <PinOff v-if="activeSession.pinned" :size="14" :stroke-width="1.5" />
        <Pin v-else :size="14" :stroke-width="1.5" />
      </button>

      <button
        type="button"
        :class="['ghost-icon-btn', { active: terminalStore.dockVisible }]"
        title="显示 / 隐藏集成终端 (Ctrl+J)"
        @click="terminalStore.toggleDock()"
      >
        <SquareTerminal :size="14" :stroke-width="1.5" />
      </button>

      <button
        type="button"
        :class="['ghost-icon-btn', { active: layoutStore.viewMode === 'split' }]"
        :title="layoutStore.viewMode === 'split' ? '返回全景视图 (Alt+1)' : '分屏代码审查与 Git 交付 (Alt+2)'"
        @click="toggleSplitMode"
      >
        <Columns2 :size="14" :stroke-width="1.5" />
        <span
          v-if="
            (diffStore.changedFiles.length > 0 || workspaceStore.gitSummary.dirtyCount > 0) &&
            layoutStore.viewMode !== 'split'
          "
          class="icon-dot"
          aria-hidden="true"
        />
      </button>

      <button
        v-if="layoutStore.viewMode === 'overview'"
        type="button"
        :class="['ghost-icon-btn', { active: layoutStore.rightOverviewVisible }]"
        title="显示 / 隐藏上下文检查器"
        @click="layoutStore.toggleRightOverview()"
      >
        <PanelRight :size="14" :stroke-width="1.5" />
        <span
          v-if="
            !layoutStore.rightOverviewVisible &&
            (diffStore.changedFiles.length > 0 || agentStore.concurrentMissions.length > 0)
          "
          class="icon-dot"
          aria-hidden="true"
        />
      </button>

      <button
        ref="toolsBtnRef"
        type="button"
        :class="['ghost-icon-btn', 'tools-trigger-btn', { active: telemetryStore.open }]"
        aria-label="工具观测"
        aria-haspopup="dialog"
        :aria-expanded="telemetryStore.open"
        @mouseenter="showToolsTooltip"
        @mouseleave="hideToolsTooltip"
        @focus="showToolsTooltip"
        @blur="hideToolsTooltip"
        @click="handleToggleToolsPopover"
      >
        <SlidersHorizontal :size="14" :stroke-width="1.5" />
        <span
          v-if="telemetryStore.hasUnreadError && !telemetryStore.open"
          class="icon-dot is-error"
          aria-hidden="true"
        />
      </button>

      <Teleport to="body">
        <Transition name="erj-tools-tip-fade">
          <div
            v-if="toolsTooltipVisible && !telemetryStore.open"
            ref="toolsTooltipRef"
            class="tools-hover-tooltip"
            :style="toolsTooltipStyle"
            role="tooltip"
          >
            工具观测（概览 / 请求 / 错误 / 积分换算）
          </div>
        </Transition>
      </Teleport>

      <button
        type="button"
        class="ghost-icon-btn"
        :title="appearanceStore.isDark ? '切换为浅色主题（系统设置 Ctrl+,）' : '切换为深色主题（系统设置 Ctrl+,）'"
        @click="toggleQuickTheme"
      >
        <Sun v-if="appearanceStore.isDark" :size="14" :stroke-width="1.5" />
        <Moon v-else :size="14" :stroke-width="1.5" />
      </button>

      <WindowControls />
    </div>

    <UsageToolsPopover :anchor-el="toolsBtnRef" />
  </header>
</template>

<script setup lang="ts">
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Columns2,
  Moon,
  PanelLeft,
  PanelRight,
  Pin,
  PinOff,
  Search,
  SlidersHorizontal,
  SquareTerminal,
  Sun,
} from 'lucide-vue-next'
import ErjBrandLogo from '@/components/ErjBrandLogo.vue'
import WindowControls from '@/components/WindowControls.vue'
import UsageToolsPopover from '../../Telemetry/UsageToolsPopover.vue'
import { useStageTopHeader } from './StageTopHeader'

const {
  authStore,
  appearanceStore,
  updateStore,
  workspaceStore,
  telemetryStore,
  agentStore,
  diffStore,
  terminalStore,
  layoutStore,
  brandBtnRef,
  brandMenuRootRef,
  sshCapsuleRef,
  sshPopoverRef,
  toolsBtnRef,
  toolsTooltipRef,
  brandMenuOpen,
  activeSubmenu,
  sshPopoverOpen,
  toolsTooltipVisible,
  toolsTooltipStyle,
  isMacDesktop,
  hasWinControls,
  menuUpdateHint,
  topBarUpdatePillText,
  topBarUpdatePillTitle,
  brandMenuStyle,
  zoomPercentLabel,
  otherRecentWorkspaces,
  activeSession,
  showSshCapsule,
  activeSshHost,
  activeSshLabel,
  activeSshStatus,
  activeSshStatusText,
  activeSshEndpoint,
  sshPopoverStyle,
  breadcrumbRootLabel,
  activeContextLabel,
  breadcrumbTitle,
  canGoPrevSession,
  canGoNextSession,
  showToolsTooltip,
  hideToolsTooltip,
  extractDirName,
  cancelCloseSubmenu,
  openSubmenu,
  scheduleCloseSubmenu,
  toggleBrandMenu,
  handleToggleToolsPopover,
  toggleSshPopover,
  handleToggleActivePin,
  stepSession,
  toggleSplitMode,
  toggleQuickTheme,
  handleNewSession,
  handleOpenCommandPalette,
  handleZoomAction,
  handleOpenUpdateEntry,
  handleCheckUpdates,
  handlePickWorkspace,
  handleOpenSshModal,
  openActiveSshModal,
  handleDisconnectActiveSsh,
  handleOpenRecent,
} = useStageTopHeader()
</script>

<style scoped lang="scss" src="./StageTopHeader.scss"></style>
<style lang="scss" src="./StageTopHeader.global.scss"></style>
