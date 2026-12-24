import { computed, nextTick, onBeforeUnmount, reactive, ref } from 'vue'
import { message } from 'ant-design-vue'
import type {
  ProjectContextAction,
  ProjectMenuTarget,
} from '../ProjectContextMenu.vue'
import type { SessionContextAction } from '../SessionContextMenu.vue'
import { buildSafeMarkdownFilename, formatSessionAsMarkdown } from '@/utils/session-export'
import type { LocalSessionSummary } from '../../../../../../electron/ipc/protocol'
import {
  isSshWorkspaceUri,
  normalizeWorkspaceKey as normalizeCanonicalWorkspaceKey,
  parseSshWorkspaceUri,
} from '../../../../../../electron/ipc/workspace-uri'
import { DEFAULT_CLOUD_API_BASE, DEFAULT_LOCAL_API_BASE } from '@/api/request'
import { useAgentTaskStore } from '@/stores/agentTask'
import { useAppearanceStore } from '@/stores/appearance'
import { useAuthStore } from '@/stores/auth'
import { useEcosystemStore } from '@/stores/ecosystem'
import { usePluginsStore } from '@/stores/plugins'
import { useSshStore } from '@/stores/ssh'
import { useTelemetryStore } from '@/stores/telemetry'
import { useWorkbenchLayoutStore } from '@/stores/workbenchLayout'
import { useWorkspaceStore } from '@/stores/workspace'

/** ProjectCapabilityHub 组件 Props 契约 */
export interface ProjectCapabilityHubProps {
  width?: number
}

/** 单个项目组默认折叠展示的历史会话条数上限 */
export const DEFAULT_PROJECT_SESSION_LIMIT = 8

const normalizeWorkspaceKey = (raw: string): string =>
  normalizeCanonicalWorkspaceKey(raw, { caseInsensitiveLocal: true })

const formatAge = (timestamp: number): string => {
  const diffMin = Math.max(1, Math.round((Date.now() - timestamp) / 60_000))
  if (diffMin < 60) return `${diffMin}m`
  const diffHr = Math.round(diffMin / 60)
  if (diffHr < 24) return `${diffHr}h`
  return `${Math.round(diffHr / 24)}d`
}

/**
 * 左侧项目与会话能力导航栏逻辑
 * 负责项目分组排序/置顶/移除、会话行内重命名、右键/按钮浮层菜单、Worktree 派生、Markdown 导出及账户节点切换
 */
export function useProjectCapabilityHub(props: ProjectCapabilityHubProps) {
  const authStore = useAuthStore()
  const appearanceStore = useAppearanceStore()
  const agentStore = useAgentTaskStore()
  const ecosystemStore = useEcosystemStore()
  const pluginsStore = usePluginsStore()
  const sshStore = useSshStore()
  const telemetryStore = useTelemetryStore()
  const workspaceStore = useWorkspaceStore()
  const layoutStore = useWorkbenchLayoutStore()

  const collapsedGroups = reactive<Record<string, boolean>>({})
  const expandedGroups = reactive<Record<string, boolean>>({})
  const standaloneExpanded = ref(false)
  const archivedSectionExpanded = ref(false)

  const renamingSessionId = ref<string | null>(null)
  const renamingTitle = ref('')
  const renameInputRef = ref<HTMLInputElement | HTMLInputElement[] | null>(null)
  let renameSettling = false

  const contextMenu = reactive<{
    open: boolean
    x: number
    y: number
    session: LocalSessionSummary | null
    triggerEl: HTMLElement | null
  }>({
    open: false,
    x: 0,
    y: 0,
    session: null,
    triggerEl: null,
  })

  const projectMenu = reactive<{
    open: boolean
    x: number
    y: number
    project: ProjectMenuTarget | null
    triggerEl: HTMLElement | null
  }>({
    open: false,
    x: 0,
    y: 0,
    project: null,
    triggerEl: null,
  })

  const pendingRemoveProject = ref<ProjectMenuTarget | null>(null)
  const projectPlusTooltip = reactive({ visible: false, left: 0, top: 0 })

  const panelStyle = computed(() => {
    if (layoutStore.leftHubCollapsed) return { width: '48px' }
    if (props.width) return { width: `${props.width}px` }
    return undefined
  })

  const accountInitial = computed(() => {
    const name = (authStore.user?.username || 'ERJ').trim()
    return name.charAt(0).toUpperCase() || 'E'
  })

  const isCloud = computed(() => authStore.apiBaseUrl === DEFAULT_CLOUD_API_BASE)
  const isLocal = computed(() => authStore.apiBaseUrl === DEFAULT_LOCAL_API_BASE)

  const formattedCredits = computed(() =>
    Number(authStore.credits.remaining || 0).toLocaleString('en-US'),
  )

  const compactCredits = computed(() => {
    const n = Number(authStore.credits.remaining || 0)
    if (n >= 1_000_000) return `${(Math.floor(n / 100_000) / 10).toFixed(1).replace(/\.0$/, '')}M`
    if (n >= 10_000) return `${(Math.floor(n / 100) / 10).toFixed(1).replace(/\.0$/, '')}K`
    return n.toLocaleString('en-US')
  })

  const toggleGroup = (workspaceRoot: string) => {
    collapsedGroups[workspaceRoot] = !collapsedGroups[workspaceRoot]
  }

  const resolveRemoteMeta = (workspaceRoot: string) => {
    if (!isSshWorkspaceUri(workspaceRoot)) return null
    try {
      const parsed = parseSshWorkspaceUri(workspaceRoot)
      if (!parsed) return null
      return {
        hostId: parsed.hostId,
        label: sshStore.getHostLabel(parsed.hostId),
        connected: sshStore.isHostConnected(parsed.hostId),
      }
    } catch {
      return null
    }
  }

  const isCurrentWorkspace = (workspaceRoot: string): boolean => {
    const current = workspaceStore.primaryProjectRoot || workspaceStore.workspaceRoot
    return (
      Boolean(current) &&
      normalizeWorkspaceKey(workspaceRoot) === normalizeWorkspaceKey(current)
    )
  }

  const displayProjectGroups = computed(() => {
    const seen = new Set<string>()
    const groups = agentStore.groupedSessionsByProject.map((group) => {
      seen.add(normalizeWorkspaceKey(group.workspaceRoot))
      // 已置顶会话固定展示在顶部「已置顶」分区，避免跨区重复与双重高亮
      return {
        ...group,
        pinned: workspaceStore.isProjectPinned(group.workspaceRoot),
        remote: resolveRemoteMeta(group.workspaceRoot),
        sessions: group.sessions.filter((item) => !item.pinned),
      }
    })
    for (const ws of workspaceStore.knownWorkspaces) {
      const key = normalizeWorkspaceKey(ws.rootPath)
      if (seen.has(key)) continue
      seen.add(key)
      groups.push({
        projectName: ws.name,
        workspaceRoot: ws.rootPath,
        pinned: workspaceStore.isProjectPinned(ws.rootPath),
        remote: resolveRemoteMeta(ws.rootPath),
        sessions: [],
      })
    }
    return groups
      .filter((group) => !workspaceStore.isProjectHidden(group.workspaceRoot))
      .sort((a, b) => Number(b.pinned) - Number(a.pinned))
  })

  const contextMenuProjectPinned = computed(() => {
    const root = contextMenu.session?.workspaceRoot?.trim()
    return root ? workspaceStore.isProjectPinned(root) : false
  })

  const contextMenuCanForkWorktree = computed(() => {
    const root = contextMenu.session?.workspaceRoot?.trim()
    if (!root || isSshWorkspaceUri(root)) return false
    return isCurrentWorkspace(root) && workspaceStore.gitSummary.isGitRepo
  })

  const visibleStandaloneSessions = computed<LocalSessionSummary[]>(() => {
    if (standaloneExpanded.value) return agentStore.standaloneSessions
    return agentStore.standaloneSessions.slice(0, DEFAULT_PROJECT_SESSION_LIMIT)
  })

  const getVisibleProjectSessions = (group: {
    workspaceRoot: string
    sessions: LocalSessionSummary[]
  }): LocalSessionSummary[] => {
    if (expandedGroups[group.workspaceRoot]) return group.sessions
    return group.sessions.slice(0, DEFAULT_PROJECT_SESSION_LIMIT)
  }

  const toggleExpandAll = (workspaceRoot: string) => {
    expandedGroups[workspaceRoot] = !expandedGroups[workspaceRoot]
  }

  const handleTogglePin = async (item: LocalSessionSummary) => {
    try {
      await agentStore.togglePinSession(item)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '更新置顶状态失败')
    }
  }

  const handleArchiveToggle = async (item: LocalSessionSummary) => {
    try {
      const nextArchived = !item.archived
      await agentStore.setSessionArchived(item, nextArchived)
      message.success(nextArchived ? '已归档会话' : '已取消归档')
    } catch (err) {
      message.error(err instanceof Error ? err.message : '更新归档状态失败')
    }
  }

  const handleDeleteSession = async (item: LocalSessionSummary) => {
    try {
      await agentStore.deleteSession(item.id, item.workspaceRoot)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '删除会话失败')
    }
  }

  const openSessionMenu = (event: MouseEvent, item: LocalSessionSummary) => {
    contextMenu.open = true
    contextMenu.triggerEl = null
    contextMenu.x = event.clientX
    contextMenu.y = event.clientY
    contextMenu.session = item
  }

  const openSessionMenuFromButton = (event: MouseEvent, item: LocalSessionSummary) => {
    const btn = event.currentTarget as HTMLElement | null
    if (
      contextMenu.open &&
      contextMenu.session?.id === item.id &&
      contextMenu.triggerEl === btn
    ) {
      closeSessionMenu()
      return
    }
    const rect = btn?.getBoundingClientRect()
    contextMenu.open = true
    contextMenu.triggerEl = btn
    contextMenu.x = rect ? rect.right + 4 : event.clientX
    contextMenu.y = rect ? rect.top : event.clientY
    contextMenu.session = item
  }

  const closeSessionMenu = () => {
    contextMenu.open = false
    contextMenu.triggerEl = null
  }

  const toProjectMenuTarget = (group: {
    workspaceRoot: string
    projectName: string
    pinned: boolean
    remote: { label: string; connected: boolean } | null
  }): ProjectMenuTarget => ({
    workspaceRoot: group.workspaceRoot,
    projectName: group.projectName,
    pinned: group.pinned,
    isRemote: Boolean(group.remote),
  })

  const showProjectPlusTooltip = (event: Event) => {
    const el = event.currentTarget as HTMLElement | null
    if (!el) return
    const rect = el.getBoundingClientRect()
    projectPlusTooltip.left = rect.left + rect.width / 2
    projectPlusTooltip.top = rect.top - 6
    projectPlusTooltip.visible = true
  }

  const hideProjectPlusTooltip = () => {
    projectPlusTooltip.visible = false
  }

  onBeforeUnmount(() => {
    hideProjectPlusTooltip()
  })

  const openProjectMenu = (
    event: MouseEvent,
    group: {
      workspaceRoot: string
      projectName: string
      pinned: boolean
      remote: { label: string; connected: boolean } | null
    },
  ) => {
    hideProjectPlusTooltip()
    projectMenu.open = true
    projectMenu.triggerEl = null
    projectMenu.x = event.clientX
    projectMenu.y = event.clientY
    projectMenu.project = toProjectMenuTarget(group)
  }

  const openProjectMenuFromButton = (
    event: MouseEvent,
    group: {
      workspaceRoot: string
      projectName: string
      pinned: boolean
      remote: { label: string; connected: boolean } | null
    },
  ) => {
    hideProjectPlusTooltip()
    const btn = event.currentTarget as HTMLElement | null
    if (
      projectMenu.open &&
      projectMenu.project?.workspaceRoot === group.workspaceRoot &&
      projectMenu.triggerEl === btn
    ) {
      closeProjectMenu()
      return
    }
    const rect = btn?.getBoundingClientRect()
    projectMenu.open = true
    projectMenu.triggerEl = btn
    projectMenu.x = rect ? rect.left : event.clientX
    projectMenu.y = rect ? rect.bottom + 6 : event.clientY
    projectMenu.project = toProjectMenuTarget(group)
  }

  const closeProjectMenu = () => {
    projectMenu.open = false
    projectMenu.triggerEl = null
  }

  const confirmRemoveProject = () => {
    const target = pendingRemoveProject.value
    pendingRemoveProject.value = null
    if (!target) return
    workspaceStore.removeProjectFromList(target.workspaceRoot)
    message.success('已从项目栏移除项目')
  }

  const handleNewSessionInProject = async (group: {
    workspaceRoot: string
    remote: { label: string; connected: boolean } | null
  }) => {
    hideProjectPlusTooltip()
    collapsedGroups[group.workspaceRoot] = false
    if (!isCurrentWorkspace(group.workspaceRoot)) {
      if (group.remote && !group.remote.connected) {
        workspaceStore.setPendingRemoteWorkspace(group.workspaceRoot)
        message.info('该远程项目尚未连接 SSH 主机，请先完成连接后再新建会话')
        return
      }
      try {
        await workspaceStore.switchWorkspaceProject(group.workspaceRoot)
      } catch (err) {
        message.error(err instanceof Error ? err.message : '切换项目工作区失败')
        return
      }
    }
    agentStore.createNewSession({ standalone: false })
    layoutStore.switchToOverview()
  }

  const writeClipboardText = async (text: string, okHint: string) => {
    try {
      await navigator.clipboard.writeText(text)
      message.success(okHint)
    } catch {
      message.error('写入剪贴板失败')
    }
  }

  const handleProjectMenuAction = async (
    action: ProjectContextAction,
    project: ProjectMenuTarget,
  ) => {
    try {
      switch (action) {
        case 'toggle-pin': {
          const pinned = workspaceStore.togglePinProject(project.workspaceRoot)
          message.success(pinned ? '已置顶项目' : '已取消置顶项目')
          break
        }
        case 'copy-name': {
          await writeClipboardText(project.projectName, '已复制项目名称')
          break
        }
        case 'settings': {
          if (!isCurrentWorkspace(project.workspaceRoot)) {
            const remote = resolveRemoteMeta(project.workspaceRoot)
            if (remote && !remote.connected) {
              workspaceStore.setPendingRemoteWorkspace(project.workspaceRoot)
            } else {
              await workspaceStore.switchWorkspaceProject(project.workspaceRoot)
            }
          }
          appearanceStore.openSettings('general')
          break
        }
        case 'reveal-in-folder': {
          if (!window.erjCodeAPI?.revealInFolder) {
            message.info('在文件资源管理器中显示仅在桌面客户端可用')
            break
          }
          const res = await window.erjCodeAPI.revealInFolder(project.workspaceRoot)
          if (!res.opened) {
            message.error(res.error || '打开文件资源管理器失败')
          }
          break
        }
        case 'remove': {
          pendingRemoveProject.value = project
          break
        }
      }
    } catch (err) {
      message.error(err instanceof Error ? err.message : '项目操作失败')
    }
  }

  const beginInlineRename = async (item: LocalSessionSummary) => {
    renameSettling = false
    renamingSessionId.value = item.id
    renamingTitle.value = item.title
    await nextTick()
    const rawRef = renameInputRef.value
    const inputEl = Array.isArray(rawRef) ? rawRef[0] : rawRef
    if (inputEl) {
      inputEl.focus()
      inputEl.select()
    }
  }

  const cancelRename = () => {
    renameSettling = true
    renamingSessionId.value = null
    renamingTitle.value = ''
  }

  const commitRename = async (item: LocalSessionSummary) => {
    if (renameSettling || renamingSessionId.value !== item.id) return
    renameSettling = true
    const trimmed = renamingTitle.value.trim()
    renamingSessionId.value = null
    if (!trimmed || trimmed === item.title) return
    try {
      await agentStore.renameSession(item, trimmed)
      message.success('已重命名会话')
    } catch (err) {
      message.error(err instanceof Error ? err.message : '重命名失败')
    }
  }

  const handleSelectSession = async (item: LocalSessionSummary) => {
    try {
      await agentStore.selectSession(item.id, item.workspaceRoot)
      if (layoutStore.viewMode === 'plugins') {
        layoutStore.switchToOverview()
      }
    } catch (err) {
      message.error(err instanceof Error ? err.message : '加载任务会话失败')
    }
  }

  const handleSessionRowClick = (item: LocalSessionSummary) => {
    if (renamingSessionId.value === item.id) return
    void handleSelectSession(item)
  }

  /** 分发会话右键/更多菜单指令 */
  const handleContextMenuAction = async (
    action: SessionContextAction,
    item: LocalSessionSummary,
  ) => {
    try {
      switch (action) {
        case 'rename': {
          await beginInlineRename(item)
          break
        }
        case 'toggle-pin': {
          await handleTogglePin(item)
          break
        }
        case 'toggle-pin-project': {
          if (!item.workspaceRoot?.trim()) break
          const pinned = workspaceStore.togglePinProject(item.workspaceRoot)
          message.success(pinned ? '已置顶整个项目' : '已取消置顶该项目')
          break
        }
        case 'toggle-unread': {
          const nextUnread = !item.unread
          await agentStore.setSessionUnread(item, nextUnread)
          message.success(nextUnread ? '已标为未读' : '已标为已读')
          break
        }
        case 'copy-title': {
          await writeClipboardText(item.title, '已复制会话标题')
          break
        }
        case 'copy-id': {
          await writeClipboardText(item.id, '已复制会话 ID')
          break
        }
        case 'copy-last-reply': {
          const detail = await agentStore.loadSessionDetail(item)
          const lastAssistant = detail?.messages
            .slice()
            .reverse()
            .find((m) => m.role === 'assistant' && m.content.trim())
          if (!lastAssistant) {
            message.info('该会话暂无可复制的助手回复')
            break
          }
          await writeClipboardText(lastAssistant.content, '已复制最后一条回复')
          break
        }
        case 'copy-markdown': {
          const detail = await agentStore.loadSessionDetail(item)
          if (!detail) {
            message.info('未找到可导出的会话内容')
            break
          }
          await writeClipboardText(formatSessionAsMarkdown(detail), '已复制完整对话 Markdown')
          break
        }
        case 'fork-session': {
          const forked = await agentStore.forkSession(item)
          if (forked) {
            layoutStore.switchToOverview()
            message.success(`已创建分支会话：${forked.title}`)
          }
          break
        }
        case 'fork-worktree': {
          const branchName = `fork-${Date.now().toString(36)}`
          const wt = await workspaceStore.createWorktreeDirectory({
            branch: branchName,
            baseBranch: workspaceStore.gitSummary.branch || undefined,
            copyEnvFiles: true,
          })
          const forked = await agentStore.forkSession(item, {
            title: `${item.title} · ${wt.branch}`,
            worktree: {
              worktreePath: wt.worktreePath,
              parentWorkspaceRoot: wt.parentRepoRoot,
              branch: wt.branch,
              baseBranch: wt.baseBranch,
              createdAt: Date.now(),
            },
          })
          if (forked) {
            agentStore.activeWorktree = forked.worktree ?? null
            layoutStore.switchToOverview()
            message.success(`已基于 Worktree 分支 ${wt.branch} 创建独立会话`)
          }
          break
        }
        case 'export-markdown': {
          const detail = await agentStore.loadSessionDetail(item)
          if (!detail) {
            message.info('未找到可导出的会话内容')
            break
          }
          const md = formatSessionAsMarkdown(detail)
          const defaultFileName = buildSafeMarkdownFilename(detail.title)
          if (!window.erjCodeAPI?.saveMarkdownFile) {
            message.info('文件另存为仅在桌面客户端可用，请使用「复制 → 复制完整对话 (Markdown)」')
            break
          }
          const saved = await window.erjCodeAPI.saveMarkdownFile({
            defaultFileName,
            content: md,
          })
          if (saved.saved) {
            message.success(`已导出 Markdown：${saved.filePath || defaultFileName}`)
          }
          break
        }
        case 'copy-path': {
          const filePath = await agentStore.getSessionFilePath(item)
          await writeClipboardText(filePath, '已复制对话文件路径')
          break
        }
        case 'split-right': {
          layoutStore.openSecondarySessionPane({
            direction: 'horizontal',
            sessionId: item.id,
            workspaceRoot: item.workspaceRoot,
            title: item.title,
          })
          break
        }
        case 'split-down': {
          layoutStore.openSecondarySessionPane({
            direction: 'vertical',
            sessionId: item.id,
            workspaceRoot: item.workspaceRoot,
            title: item.title,
          })
          break
        }
        case 'replace-with-new': {
          if (layoutStore.secondarySessionPane?.sessionId === item.id) {
            layoutStore.closeSecondarySessionPane()
          }
          const hasRoot = Boolean(item.workspaceRoot?.trim())
          if (hasRoot && !isCurrentWorkspace(item.workspaceRoot)) {
            await workspaceStore.switchWorkspaceProject(item.workspaceRoot)
          }
          agentStore.createNewSession({ standalone: !hasRoot })
          layoutStore.switchToOverview()
          break
        }
        case 'toggle-archive': {
          await handleArchiveToggle(item)
          break
        }
        case 'delete': {
          await handleDeleteSession(item)
          break
        }
      }
    } catch (err) {
      message.error(err instanceof Error ? err.message : '操作失败')
    }
  }

  const handleProjectHeadClick = async (workspaceRoot: string, hasSessions: boolean) => {
    if (hasSessions) {
      toggleGroup(workspaceRoot)
    }
    if (agentStore.messages.length === 0) {
      agentStore.setActiveSessionStandalone(false)
    }
    if (!isCurrentWorkspace(workspaceRoot)) {
      const remote = resolveRemoteMeta(workspaceRoot)
      if (remote && !remote.connected) {
        workspaceStore.setPendingRemoteWorkspace(workspaceRoot)
        await agentStore.refreshSessions().catch(() => undefined)
        return
      }
      try {
        await workspaceStore.switchWorkspaceProject(workspaceRoot)
        await agentStore.refreshSessions()
      } catch (err) {
        message.error(err instanceof Error ? err.message : '切换项目工作区失败')
      }
    }
  }

  const handleNewTask = () => {
    agentStore.createNewSession()
    layoutStore.switchToOverview()
  }

  const handleNewStandaloneTask = () => {
    agentStore.createNewSession({ standalone: true })
    layoutStore.switchToOverview()
  }

  const sessionBadgeTitle = (sessionId: string): string => {
    const st = agentStore.getSessionBadgeStatus(sessionId)
    if (st === 'awaiting_approval') return '等待工具授权审批'
    if (st === 'running') return '后台任务运行中'
    if (st === 'unread') return '后台任务已完成'
    return ''
  }

  const handleOpenSshModal = () => {
    layoutStore.openSshModal({ tab: 'browse' })
  }

  const handlePickWorkspace = async () => {
    try {
      const ok = await workspaceStore.pickAndOpenWorkspace()
      if (ok) {
        await agentStore.refreshSessions()
        message.success(`已打开工作区：${workspaceStore.workspaceName}`)
      } else if (authStore.isUiPreviewMode) {
        message.info('离线 UI 预览模式下展示模拟工作区；在桌面端可打开任意本地 Git 仓库')
      }
    } catch (err) {
      message.error(err instanceof Error ? err.message : '打开本地目录失败')
    }
  }

  const switchNode = async (url: string) => {
    authStore.switchApiBaseUrl(url)
    message.success(`已切换后端节点：${url}`)
    await Promise.allSettled([authStore.refreshAccount(), agentStore.loadModels()])
  }

  const handleExitPreview = () => {
    workspaceStore.resetWorkspaceState()
    agentStore.resetPreviewSession()
    ecosystemStore.resetPreviewEcosystem()
    authStore.exitUiPreview()
  }

  return {
    DEFAULT_PROJECT_SESSION_LIMIT,
    DEFAULT_CLOUD_API_BASE,
    DEFAULT_LOCAL_API_BASE,
    authStore,
    appearanceStore,
    agentStore,
    pluginsStore,
    telemetryStore,
    layoutStore,
    collapsedGroups,
    expandedGroups,
    standaloneExpanded,
    archivedSectionExpanded,
    renamingSessionId,
    renamingTitle,
    renameInputRef,
    contextMenu,
    projectMenu,
    pendingRemoveProject,
    projectPlusTooltip,
    panelStyle,
    accountInitial,
    isCloud,
    isLocal,
    formattedCredits,
    compactCredits,
    displayProjectGroups,
    contextMenuProjectPinned,
    contextMenuCanForkWorktree,
    visibleStandaloneSessions,
    formatAge,
    getVisibleProjectSessions,
    toggleExpandAll,
    handleArchiveToggle,
    openSessionMenu,
    openSessionMenuFromButton,
    closeSessionMenu,
    showProjectPlusTooltip,
    hideProjectPlusTooltip,
    openProjectMenu,
    openProjectMenuFromButton,
    closeProjectMenu,
    confirmRemoveProject,
    handleNewSessionInProject,
    handleProjectMenuAction,
    cancelRename,
    commitRename,
    handleSessionRowClick,
    handleContextMenuAction,
    handleProjectHeadClick,
    handleNewTask,
    handleNewStandaloneTask,
    sessionBadgeTitle,
    handleOpenSshModal,
    handlePickWorkspace,
    switchNode,
    handleExitPreview,
  }
}
