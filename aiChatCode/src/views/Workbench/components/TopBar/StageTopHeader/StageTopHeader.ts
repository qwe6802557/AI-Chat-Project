import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { message } from 'ant-design-vue'
import {
  extractWorkspaceDisplayInfo,
  isSshWorkspaceUri,
  normalizeWorkspaceKey,
  parseSshWorkspaceUri,
} from '../../../../../../electron/ipc/workspace-uri'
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

/** 品牌级联主菜单二级面板标识 */
export type LogoSubmenuKey = 'file' | 'zoom' | null

/** 插件管理页签对应的面包屑展示名 */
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

/**
 * 顶部主标题栏核心状态与交互逻辑
 * 负责品牌级联菜单、SSH 主机胶囊浮层、上下文面包屑、会话步进与工具观测入口
 */
export function useStageTopHeader() {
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
      .filter((dir) => normalizeWorkspaceKey(dir, { caseInsensitiveLocal: true }) !== activeKey)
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
    () =>
      currentSessionIndex.value >= 0 && currentSessionIndex.value < agentStore.sessions.length - 1,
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
        message.info(
          `发现新版本 v${info.latestVersion}（当前 v${info.currentVersion}），已打开更新入口`,
        )
        appearanceStore.openSettings('general')
      } else {
        message.success(`ERJ Code v${info.latestVersion} 当前已是最新版本`)
      }
    } catch (err) {
      hideLoading()
      message.error(
        err instanceof Error ? `检查更新失败：${err.message}` : '检查更新失败，请检查网络连接',
      )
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

  return {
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
  }
}
