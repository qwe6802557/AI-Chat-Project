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
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { message } from 'ant-design-vue'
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
import {
  extractWorkspaceDisplayInfo,
  isSshWorkspaceUri,
  normalizeWorkspaceKey,
  parseSshWorkspaceUri,
} from '../../../../../electron/ipc/workspace-uri'
import ErjBrandLogo from '@/components/ErjBrandLogo.vue'
import WindowControls from '@/components/WindowControls.vue'
import UsageToolsPopover from '../Telemetry/UsageToolsPopover.vue'
import { useAgentTaskStore } from '@/stores/agentTask'
import { useAppearanceStore } from '@/stores/appearance'
import { useAppUpdateStore } from '@/stores/appUpdate'
import { useAuthStore } from '@/stores/auth'
import { useDiffReviewStore } from '@/stores/diffReview'
import { useSshStore } from '@/stores/ssh'
import { useTelemetryStore } from '@/stores/telemetry'
import { useTerminalStore } from '@/stores/terminal'
import { useWorkbenchLayoutStore } from '@/stores/workbenchLayout'
import { useWorkspaceStore } from '@/stores/workspace'

const authStore = useAuthStore()
const appearanceStore = useAppearanceStore()
const updateStore = useAppUpdateStore()
const workspaceStore = useWorkspaceStore()
const sshStore = useSshStore()
const telemetryStore = useTelemetryStore()
const agentStore = useAgentTaskStore()
const diffStore = useDiffReviewStore()
const terminalStore = useTerminalStore()
const layoutStore = useWorkbenchLayoutStore()

type LogoSubmenuKey = 'file' | 'zoom' | null

const brandBtnRef = ref<HTMLButtonElement | null>(null)
const brandMenuRootRef = ref<HTMLElement | null>(null)
const brandMenuOpen = ref(false)
const activeSubmenu = ref<LogoSubmenuKey>(null)
let submenuCloseTimer: ReturnType<typeof setTimeout> | null = null
const menuPos = ref({ top: 40, left: 8 })
const sshCapsuleRef = ref<HTMLButtonElement | null>(null)
const sshPopoverRef = ref<HTMLElement | null>(null)
const sshPopoverOpen = ref(false)
const sshPopoverPos = ref({ top: 40, left: 160 })
const toolsBtnRef = ref<HTMLButtonElement | null>(null)
const toolsTooltipRef = ref<HTMLElement | null>(null)
const toolsTooltipVisible = ref(false)
const toolsTooltipPos = ref({ top: 44, left: 0, right: 12 })

const toolsTooltipStyle = computed(() => ({
  top: `${toolsTooltipPos.value.top}px`,
  left: toolsTooltipPos.value.left > 0 ? `${toolsTooltipPos.value.left}px` : 'auto',
  right: toolsTooltipPos.value.left > 0 ? 'auto' : `${toolsTooltipPos.value.right}px`,
}))

const syncToolsTooltipPos = () => {
  const anchor = toolsBtnRef.value
  if (!anchor || typeof window === 'undefined') return
  const rect = anchor.getBoundingClientRect()
  const tipWidth = toolsTooltipRef.value?.offsetWidth || 256
  const idealLeft = rect.left + rect.width / 2 - tipWidth / 2
  const maxLeft = Math.max(10, window.innerWidth - tipWidth - 10)
  toolsTooltipPos.value = {
    top: Math.round(rect.bottom + 8),
    left: Math.round(Math.min(Math.max(10, idealLeft), maxLeft)),
    right: 10,
  }
}

const showToolsTooltip = async () => {
  if (telemetryStore.open) return
  toolsTooltipVisible.value = true
  syncToolsTooltipPos()
  await nextTick()
  syncToolsTooltipPos()
}

const hideToolsTooltip = () => {
  toolsTooltipVisible.value = false
}

const isMacDesktop = computed(
  () => typeof window !== 'undefined' && window.erjCodeAPI?.platform === 'darwin',
)
const hasWinControls = computed(
  () =>
    typeof window !== 'undefined' &&
    Boolean(window.erjCodeAPI?.windowMinimize && window.erjCodeAPI.platform !== 'darwin'),
)

const menuUpdateHint = computed(() => {
  if (updateStore.status === 'downloaded') return '待安装'
  if (updateStore.status === 'downloading') return `${updateStore.downloadPercent}%`
  if (updateStore.status === 'verifying') return '校验中'
  if (updateStore.hasUpdate && updateStore.latestInfo) {
    return `v${updateStore.latestInfo.latestVersion}`
  }
  return ''
})

const topBarUpdatePillText = computed(() => {
  if (updateStore.status === 'downloaded') return '重启更新'
  if (updateStore.status === 'verifying') return '校验中'
  if (updateStore.status === 'downloading') return `更新 ${updateStore.downloadPercent}%`
  if (updateStore.hasUpdate && updateStore.latestInfo) {
    return `v${updateStore.latestInfo.latestVersion} 可用`
  }
  return ''
})

const topBarUpdatePillTitle = computed(() => {
  if (updateStore.status === 'downloaded') {
    return '新版本安装包已校验就绪，点击打开更新面板执行安装并重启'
  }
  if (updateStore.hasUpdate && updateStore.latestInfo) {
    return `发现 ERJ Code v${updateStore.latestInfo.latestVersion}，点击查看更新内容`
  }
  return '查看应用更新状态'
})

const brandMenuStyle = computed(() => ({
  top: `${menuPos.value.top}px`,
  left: `${menuPos.value.left}px`,
}))

const zoomPercentLabel = computed(() => {
  const pct = Math.round(layoutStore.zoomFactor * 100)
  return pct === 100 ? 'Ctrl+0' : `${pct}%`
})

const otherRecentWorkspaces = computed(() => {
  const activeKey = normalizeWorkspaceKey(workspaceStore.workspaceRoot, {
    caseInsensitiveLocal: true,
  })
  return workspaceStore.recentWorkspaces
    .filter(
      (dir) => normalizeWorkspaceKey(dir, { caseInsensitiveLocal: true }) !== activeKey,
    )
    .slice(0, 4)
})

const extractDirName = (dir: string): string => {
  const info = extractWorkspaceDisplayInfo(dir)
  if (info.isRemote && info.hostId) {
    return `${info.name} · ${sshStore.getHostLabel(info.hostId)}`
  }
  return info.name
}

const cancelCloseSubmenu = () => {
  if (submenuCloseTimer) {
    clearTimeout(submenuCloseTimer)
    submenuCloseTimer = null
  }
}

const openSubmenu = (key: Exclude<LogoSubmenuKey, null>) => {
  cancelCloseSubmenu()
  activeSubmenu.value = key
}

const scheduleCloseSubmenu = (delayMs = 140) => {
  cancelCloseSubmenu()
  submenuCloseTimer = setTimeout(() => {
    activeSubmenu.value = null
    submenuCloseTimer = null
  }, delayMs)
}

const closeBrandMenu = () => {
  cancelCloseSubmenu()
  brandMenuOpen.value = false
  activeSubmenu.value = null
}

const toggleBrandMenu = () => {
  if (brandMenuOpen.value) {
    closeBrandMenu()
    return
  }
  const rect = brandBtnRef.value?.getBoundingClientRect()
  if (rect) {
    menuPos.value = {
      top: Math.round(rect.bottom + 6),
      left: Math.round(rect.left),
    }
  }
  brandMenuOpen.value = true
  activeSubmenu.value = null
  closeSshPopover()
  telemetryStore.closePanel()
}

const closeSshPopover = () => {
  sshPopoverOpen.value = false
}

const handleToggleToolsPopover = () => {
  hideToolsTooltip()
  closeBrandMenu()
  closeSshPopover()
  telemetryStore.togglePanel()
}

const toggleSshPopover = () => {
  if (sshPopoverOpen.value) {
    closeSshPopover()
    return
  }
  const rect = sshCapsuleRef.value?.getBoundingClientRect()
  if (rect) {
    sshPopoverPos.value = {
      top: Math.round(rect.bottom + 6),
      left: Math.round(rect.left),
    }
  }
  sshPopoverOpen.value = true
  closeBrandMenu()
  telemetryStore.closePanel()
}

const handleDocumentPointerDown = (e: PointerEvent) => {
  const target = e.target as Node | null
  if (brandMenuOpen.value) {
    if (
      !target ||
      (!brandBtnRef.value?.contains(target) && !brandMenuRootRef.value?.contains(target))
    ) {
      closeBrandMenu()
    }
  }
  if (sshPopoverOpen.value) {
    if (
      !target ||
      (!sshCapsuleRef.value?.contains(target) && !sshPopoverRef.value?.contains(target))
    ) {
      closeSshPopover()
    }
  }
}

const handleDocumentKeydown = (e: KeyboardEvent) => {
  if (e.key === 'Escape') {
    if (brandMenuOpen.value) {
      e.preventDefault()
      closeBrandMenu()
    }
    if (sshPopoverOpen.value) {
      e.preventDefault()
      closeSshPopover()
    }
  }
}

onMounted(() => {
  window.addEventListener('pointerdown', handleDocumentPointerDown)
  window.addEventListener('keydown', handleDocumentKeydown)
  telemetryStore.ensureSubscribed()
  void updateStore.syncCurrentVersion()
})

onBeforeUnmount(() => {
  cancelCloseSubmenu()
  telemetryStore.disposeSubscription()
  window.removeEventListener('pointerdown', handleDocumentPointerDown)
  window.removeEventListener('keydown', handleDocumentKeydown)
})

const activeSession = computed(
  () => agentStore.sessions.find((s) => s.id === agentStore.activeSessionId) || null,
)

const showSshCapsule = computed(
  () => workspaceStore.isRemoteWorkspace && !agentStore.isActiveSessionStandalone,
)

const activeSshHost = computed(() => sshStore.getHostById(workspaceStore.activeSshHostId))

const activeSshLabel = computed(
  () => sshStore.getHostLabel(workspaceStore.activeSshHostId) || 'SSH',
)

const activeSshStatus = computed(() => activeSshHost.value?.status || 'disconnected')

const activeSshStatusText = computed(() => {
  const st = activeSshStatus.value
  if (st === 'connected') return '已连接'
  if (st === 'connecting') return '连接中'
  if (st === 'error') return '异常'
  return '未连接'
})

const activeSshEndpoint = computed(() => {
  const cfg = activeSshHost.value?.config
  if (!cfg) return ''
  const prefix = cfg.user ? `${cfg.user}@` : ''
  return `${prefix}${cfg.hostName}:${cfg.port}`
})

const sshPopoverStyle = computed(() => ({
  top: `${sshPopoverPos.value.top}px`,
  left: `${sshPopoverPos.value.left}px`,
}))

const breadcrumbRootLabel = computed(() => {
  if (layoutStore.viewMode === 'plugins') {
    return '插件'
  }
  if (agentStore.isActiveSessionStandalone) {
    return activeSession.value ? '会话' : '不关联项目'
  }
  return workspaceStore.workspaceName
})

const PLUGIN_TAB_LABELS: Record<string, string> = {
  'ppt-studio': 'ERJ PPT 引擎',
  mcp: 'MCP 服务',
  resources: '资源与提示词',
  logs: '运行日志',
  skills: '工程技能',
  rules: '作用域规则',
  hooks: '生命周期 Hooks',
  tools: '内置工具',
  'cloud-kb': '云端知识库',
  'cloud-memory': '长期记忆',
}

const activeContextLabel = computed(() => {
  if (layoutStore.viewMode === 'plugins') {
    if (layoutStore.pluginManageTab) {
      return PLUGIN_TAB_LABELS[layoutStore.pluginManageTab] || ''
    }
    return layoutStore.pluginViewSegment === 'installed' ? '已安装' : '市场'
  }
  if (activeSession.value?.title) {
    return activeSession.value.title
  }
  if (agentStore.isActiveSessionStandalone || layoutStore.viewMode !== 'split') {
    return ''
  }
  return workspaceStore.activeTab?.name || ''
})

const breadcrumbTitle = computed(() =>
  activeContextLabel.value
    ? `${breadcrumbRootLabel.value} / ${activeContextLabel.value}`
    : breadcrumbRootLabel.value,
)

const handleToggleActivePin = async () => {
  if (!activeSession.value) return
  try {
    await agentStore.togglePinSession(activeSession.value)
  } catch (err) {
    message.error(err instanceof Error ? err.message : '更新置顶状态失败')
  }
}

const currentSessionIndex = computed(() =>
  agentStore.sessions.findIndex((s) => s.id === agentStore.activeSessionId),
)

const canGoPrevSession = computed(
  () => currentSessionIndex.value >= 0 && currentSessionIndex.value < agentStore.sessions.length - 1,
)

const canGoNextSession = computed(() => currentSessionIndex.value > 0)

const stepSession = async (direction: -1 | 1) => {
  const idx = currentSessionIndex.value
  if (idx < 0) return
  const target = agentStore.sessions[idx - direction]
  if (!target) return
  try {
    await agentStore.selectSession(target.id, target.workspaceRoot)
  } catch (err) {
    message.error(err instanceof Error ? err.message : '切换会话失败')
  }
}

const toggleSplitMode = () => {
  if (layoutStore.viewMode === 'split') {
    layoutStore.switchToOverview()
  } else {
    layoutStore.switchToSplit('editor')
  }
}

const toggleQuickTheme = () => {
  appearanceStore.setThemePreference(appearanceStore.isDark ? 'light' : 'dark')
}

const handleNewSession = () => {
  closeBrandMenu()
  if (agentStore.isRunning && !authStore.isUiPreviewMode) {
    message.info('当前任务正在执行中，请先停止或等待完成')
    return
  }
  agentStore.createNewSession()
  layoutStore.switchToOverview()
}

const handleOpenCommandPalette = () => {
  closeBrandMenu()
  layoutStore.openCommandPalette()
}

const handleZoomAction = async (action: 'in' | 'out' | 'reset') => {
  closeBrandMenu()
  const next =
    action === 'in'
      ? await layoutStore.zoomIn()
      : action === 'out'
        ? await layoutStore.zoomOut()
        : await layoutStore.resetZoom()
  message.info(`界面缩放：${Math.round(next * 100)}%`)
}

const handleOpenUpdateEntry = () => {
  appearanceStore.openSettings('general')
}

const handleCheckUpdates = async () => {
  closeBrandMenu()
  if (authStore.isUiPreviewMode) {
    message.info(`ERJ Code v${updateStore.currentVersion}（离线预览模式无法连接云端更新服务）`)
    return
  }
  if (updateStore.isDownloading || updateStore.status === 'downloaded') {
    appearanceStore.openSettings('general')
    return
  }
  const hideLoading = message.loading('正在检查更新...', 0)
  try {
    const info = await updateStore.checkForUpdates()
    hideLoading()
    if (!info) return
    if (info.hasUpdate) {
      message.info(`发现新版本 v${info.latestVersion}（当前 v${info.currentVersion}），已打开更新入口`)
      appearanceStore.openSettings('general')
    } else {
      message.success(`ERJ Code v${info.latestVersion} 当前已是最新版本`)
    }
  } catch (err) {
    hideLoading()
    message.error(err instanceof Error ? `检查更新失败：${err.message}` : '检查更新失败，请检查网络连接')
  }
}

const handlePickWorkspace = async () => {
  closeBrandMenu()
  try {
    const ok = await workspaceStore.pickAndOpenWorkspace()
    if (ok) {
      await agentStore.refreshSessions()
    } else if (authStore.isUiPreviewMode) {
      message.info('当前处于离线 UI 预览模式，在桌面端可切换任意本地仓库')
    }
  } catch (err) {
    message.error(err instanceof Error ? err.message : '打开工作区失败')
  }
}

const handleOpenSshModal = () => {
  closeBrandMenu()
  layoutStore.openSshModal({ tab: 'browse' })
}

const openActiveSshModal = (tab: 'browse' | 'config' | 'logs') => {
  closeSshPopover()
  layoutStore.openSshModal({ hostId: workspaceStore.activeSshHostId, tab })
}

const handleDisconnectActiveSsh = async () => {
  const hostId = workspaceStore.activeSshHostId
  closeSshPopover()
  if (!hostId) return
  try {
    await sshStore.disconnectHost(hostId)
    message.info(`已断开与 ${sshStore.getHostLabel(hostId)} 的连接`)
  } catch (err) {
    message.error(err instanceof Error ? err.message : '断开 SSH 连接失败')
  }
}

const handleOpenRecent = async (dir: string) => {
  closeBrandMenu()
  if (isSshWorkspaceUri(dir)) {
    const parsed = parseSshWorkspaceUri(dir)
    if (parsed && !sshStore.isHostConnected(parsed.hostId)) {
      workspaceStore.setPendingRemoteWorkspace(dir)
      await agentStore.refreshSessions().catch(() => undefined)
      return
    }
  }
  try {
    await workspaceStore.openWorkspace(dir)
    await agentStore.refreshSessions()
  } catch (err) {
    message.error(err instanceof Error ? err.message : '打开历史工作区失败')
  }
}
</script>

<style scoped>
.stage-top-header {
  width: 100%;
  height: 38px;
  padding: 0 10px 0 8px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: center;
  gap: 12px;
  background: var(--erj-bg-chrome);
  border-bottom: 1px solid var(--erj-border-subtle);
  flex-shrink: 0;
  overflow: hidden;
  user-select: none;
  -webkit-app-region: drag;
}

.stage-top-header.is-macos {
  padding-left: 76px;
}

.stage-top-header.has-win-controls {
  padding-right: 0;
}

:root[data-theme='dark'] .stage-top-header {
  border-bottom-color: transparent;
}

.header-left {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 10px;
  overflow: hidden;
}

.header-center {
  display: flex;
  align-items: center;
  justify-content: center;
}

.command-trigger {
  height: 26px;
  width: clamp(200px, 26vw, 320px);
  padding: 0 8px 0 10px;
  border: 1px solid var(--erj-border-default);
  border-radius: var(--erj-radius-sm);
  background: var(--erj-bg-well);
  color: var(--erj-ink-muted);
  font-size: 12px;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  cursor: pointer;
  -webkit-app-region: no-drag;
  transition:
    background-color 0.11s var(--erj-ease-fast),
    border-color 0.11s var(--erj-ease-fast),
    color 0.11s var(--erj-ease-fast);
}

.command-trigger:hover {
  background: var(--erj-bg-elevated);
  border-color: var(--erj-border-strong);
  color: var(--erj-ink-primary);
}

.command-trigger-icon {
  color: var(--erj-ink-subtle);
  flex-shrink: 0;
}

.command-trigger-text {
  flex: 1;
  min-width: 0;
  text-align: left;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.command-trigger-kbd {
  padding: 1px 5px;
  border-radius: var(--erj-radius-xs);
  border: 1px solid var(--erj-border-subtle);
  background: var(--erj-bg-chrome);
  color: var(--erj-ink-subtle);
  font-size: 10.5px;
  line-height: 1.3;
  flex-shrink: 0;
}

.nav-cluster {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
  -webkit-app-region: no-drag;
}

.brand-menu-anchor {
  display: inline-flex;
  align-items: center;
}

.brand-menu-btn {
  position: relative;
  height: 27px;
  padding: 0 7px 0 6px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
  transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
}

.brand-menu-btn:hover,
.brand-menu-btn.is-open {
  background: var(--erj-surface-subtle);
  border-color: var(--erj-border-hairline);
  color: var(--erj-ink-primary);
}

.brand-caret {
  opacity: 0.72;
}

.brand-update-dot {
  position: absolute;
  top: 4px;
  right: 4px;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--erj-accent);
}

.update-pill-btn {
  height: 22px;
  padding: 0 8px;
  border-radius: 9999px;
  border: 1px solid var(--erj-border-hairline);
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
  font-size: 11px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  white-space: nowrap;
  transition: border-color 0.14s ease, background-color 0.14s ease;
}

.update-pill-btn:hover {
  border-color: var(--erj-accent);
}

.update-pill-btn.is-ready {
  border-color: var(--erj-accent);
  color: var(--erj-accent);
}

.update-pill-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--erj-accent);
  flex-shrink: 0;
}

.breadcrumb-line {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  max-width: min(520px, 46vw);
  font-size: 12px;
  overflow: hidden;
}

.ssh-capsule {
  height: 22px;
  padding: 0 7px;
  border-radius: 6px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
  font-size: 11px;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
  max-width: 140px;
  cursor: pointer;
  -webkit-app-region: no-drag;
  transition: background-color 0.14s ease, border-color 0.14s ease;
}

.ssh-capsule:hover,
.ssh-capsule.active {
  background: var(--erj-pill-active);
  border-color: var(--erj-border-strong);
}

.ssh-capsule-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ssh-capsule-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex-shrink: 0;
  background: var(--erj-ink-subtle);
}

.ssh-capsule-dot.st-connected {
  background: var(--erj-mint);
}

.ssh-capsule-dot.st-connecting,
.ssh-capsule-dot.st-disconnected {
  background: var(--erj-amber);
}

.ssh-capsule-dot.st-error {
  background: var(--erj-coral);
}

.crumb-root {
  color: var(--erj-ink-muted);
  white-space: nowrap;
  flex-shrink: 0;
}

.crumb-sep {
  color: var(--erj-ink-subtle);
  flex-shrink: 0;
}

.crumb-leaf {
  flex: 1;
  min-width: 0;
  color: var(--erj-ink-primary);
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.header-right {
  justify-self: end;
  height: 100%;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}

.header-right button {
  -webkit-app-region: no-drag;
}

.ghost-icon-btn {
  position: relative;
  width: 26px;
  height: 26px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.ghost-icon-btn:hover:not(:disabled) {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.ghost-icon-btn.active {
  background: var(--erj-bg-hover);
  color: var(--erj-ink-primary);
}

.ghost-icon-btn:disabled {
  opacity: 0.32;
  cursor: default;
}

.tools-trigger-btn {
  border-radius: 9999px;
}

:root[data-theme='dark'] .tools-trigger-btn:hover:not(:disabled),
:root[data-theme='dark'] .tools-trigger-btn.active {
  background: rgba(255, 255, 255, 0.09);
  color: var(--erj-ink-primary);
}

.icon-dot {
  position: absolute;
  top: 5px;
  right: 5px;
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: var(--erj-accent);
}

.icon-dot.is-error {
  background: var(--erj-coral);
}
</style>

<style>
/* 左上角 Logo 级联主菜单（Teleport 至 body 防止顶栏裁剪，1:1 对齐 Antigravity 浮动层级） */
.logo-menu-layer {
  position: fixed;
  z-index: 1200;
  display: flex;
  align-items: flex-start;
  user-select: none;
  transform-origin: top left;
}

.erj-menu-fade-enter-active {
  transition: opacity 0.14s var(--erj-ease-fast), transform 0.14s var(--erj-ease-fast);
}

.erj-menu-fade-leave-active {
  transition: opacity 0.12s var(--erj-ease-fast), transform 0.12s var(--erj-ease-fast);
}

.erj-menu-fade-enter-from,
.erj-menu-fade-leave-to {
  opacity: 0;
  transform: translateY(-4px) scale(0.985);
}

.erj-submenu-fade-enter-active {
  transition: opacity 0.14s var(--erj-ease-fast), transform 0.14s var(--erj-ease-fast);
}

.erj-submenu-fade-leave-active {
  transition: opacity 0.13s var(--erj-ease-fast), transform 0.13s var(--erj-ease-fast);
}

.erj-submenu-fade-enter-from,
.erj-submenu-fade-leave-to {
  opacity: 0;
  transform: translateX(-5px);
}

.logo-menu-card {
  padding: 5px;
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-border-strong);
  background: var(--erj-bg-elevated);
  box-shadow: var(--erj-shadow-popover);
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.logo-menu-card.primary-card {
  width: 174px;
}

.logo-menu-card.sub-card {
  min-width: 224px;
  margin-left: 4px;
}

.logo-menu-card.sub-card.sub-zoom {
  min-width: 180px;
  margin-top: 35px;
}

.logo-menu-row {
  width: 100%;
  height: 30px;
  padding: 0 9px;
  border: none;
  border-radius: var(--erj-radius-sm);
  background: transparent;
  color: var(--erj-ink-primary);
  font-size: 12.5px;
  font-weight: 450;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.11s var(--erj-ease-fast), color 0.11s var(--erj-ease-fast);
}

.logo-menu-row:hover:not(:disabled),
.logo-menu-row.active {
  background: var(--erj-pill-active);
  color: var(--erj-ink-primary);
}

.logo-menu-row:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.menu-row-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.menu-row-arrow {
  color: var(--erj-ink-muted);
  flex-shrink: 0;
}

.menu-row-kbd {
  font-size: 12px;
  color: var(--erj-ink-muted);
  flex-shrink: 0;
}

.logo-menu-divider {
  height: 1px;
  margin: 5px -5px;
  background: var(--erj-border-hairline);
}

.logo-menu-version {
  padding: 6px 11px 4px;
  font-size: 12.5px;
  color: var(--erj-ink-muted);
  line-height: 1.4;
}

.logo-menu-section-label {
  padding: 4px 11px 2px;
  font-size: 11px;
  color: var(--erj-ink-subtle);
}

.logo-menu-row.recent-row {
  height: 30px;
  font-size: 12.5px;
  color: var(--erj-ink-secondary);
}

.ssh-popover-card {
  position: fixed;
  z-index: 1080;
  width: 248px;
  padding: 8px;
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-border-strong);
  background: var(--erj-bg-elevated);
  box-shadow: var(--erj-shadow-popover);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.ssh-pop-head {
  padding: 2px 4px;
  display: flex;
  align-items: center;
  gap: 6px;
}

.ssh-pop-title {
  flex: 1;
  min-width: 0;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--erj-ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ssh-pop-state {
  font-size: 11px;
  color: var(--erj-ink-muted);
}

.ssh-pop-meta {
  padding: 0 4px 4px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 11px;
  color: var(--erj-ink-muted);
  word-break: break-all;
}

.ssh-pop-divider {
  height: 1px;
  background: var(--erj-border-hairline);
  margin: 2px 0;
}

.ssh-pop-row {
  width: 100%;
  height: 28px;
  padding: 0 8px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--erj-ink-primary);
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}

.ssh-pop-row:hover {
  background: var(--erj-surface-subtle);
}

.ssh-pop-row.is-danger:hover {
  background: var(--erj-coral-soft);
  color: var(--erj-diff-del-ink);
}

/* 工具观测触发图标自定义圆角悬浮提示框（对齐参考图暗底微描边质感，双主题自适应） */
.tools-hover-tooltip {
  position: fixed;
  z-index: 1280;
  padding: 6px 11px;
  border-radius: 8px;
  border: 1px solid var(--erj-border-default);
  background: var(--erj-bg-elevated);
  color: var(--erj-ink-primary);
  box-shadow: var(--erj-shadow-popover);
  font-family: var(--erj-font-body);
  font-size: 12px;
  font-weight: 500;
  line-height: 1.25;
  white-space: nowrap;
  pointer-events: none;
  user-select: none;
}

:root[data-theme='dark'] .tools-hover-tooltip {
  border-color: rgba(255, 255, 255, 0.12);
  background: #1b1a22;
  color: #f4f4f6;
  box-shadow:
    0 8px 24px -4px rgba(0, 0, 0, 0.64),
    0 2px 6px rgba(0, 0, 0, 0.42);
}

.erj-tools-tip-fade-enter-active {
  transition: opacity 0.14s var(--erj-ease-fast), transform 0.14s var(--erj-ease-fast);
}

.erj-tools-tip-fade-leave-active {
  transition: opacity 0.1s var(--erj-ease-fast), transform 0.1s var(--erj-ease-fast);
}

.erj-tools-tip-fade-enter-from,
.erj-tools-tip-fade-leave-to {
  opacity: 0;
  transform: translateY(-2px);
}
</style>
