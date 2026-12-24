import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import type { GitWorktreeInfo } from '../../../../../../electron/ipc/protocol'
import {
  extractWorkspaceDisplayInfo,
  formatSshWorkspaceUri,
  isSshWorkspaceUri,
  normalizeWorkspaceKey,
  parseSshWorkspaceUri,
} from '../../../../../../electron/ipc/workspace-uri'
import { useAgentTaskStore } from '@/stores/agentTask'
import { useCloudSyncStore } from '@/stores/cloudSync'
import { useSshStore } from '@/stores/ssh'
import { type McpModalTab, useWorkbenchLayoutStore } from '@/stores/workbenchLayout'
import { useWorkspaceStore } from '@/stores/workspace'

/** 归一化工作区路径键，便于本机/远端去重比较 */
const normalizeKey = (raw: string): string =>
  normalizeWorkspaceKey(raw, { caseInsensitiveLocal: true })

/** 生成默认隔离 Worktree 分支名建议 */
const buildSuggestedWorktreeBranch = (): string => {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `wt/task-${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`
}

/**
 * 新建会话上下文配置栏逻辑
 * 负责运行环境/SSH 主机切换、工作区与不关联项目选择、Git 分支/Worktree 隔离与云端知识库/记忆挂载
 */
export function useNewSessionContextBar() {
  const workspaceStore = useWorkspaceStore()
  const agentStore = useAgentTaskStore()
  const cloudSyncStore = useCloudSyncStore()
  const sshStore = useSshStore()
  const layoutStore = useWorkbenchLayoutStore()

  const envMenuOpen = ref(false)
  const projectMenuOpen = ref(false)
  const branchMenuOpen = ref(false)
  const worktreeMenuOpen = ref(false)
  const kbMenuOpen = ref(false)
  const memoryMenuOpen = ref(false)

  const ctxBarRef = ref<HTMLElement | null>(null)
  const ctxHasLeftOverflow = ref(false)
  const ctxHasRightOverflow = ref(false)
  let ctxBarResizeObserver: ResizeObserver | null = null

  const wtBranchInput = ref('')
  const wtCopyEnv = ref(false)
  const worktreeBusy = ref(false)
  const wtBranchInputRef = ref<HTMLInputElement | null>(null)

  const showManualPathInput = ref(false)
  const manualWorkspacePath = ref('')
  const manualPathInputRef = ref<HTMLInputElement | null>(null)

  const branchQuery = ref('')
  const branchBusy = ref(false)
  const branchInputRef = ref<HTMLInputElement | null>(null)

  const syncCtxBarOverflow = () => {
    const el = ctxBarRef.value
    if (!el) return
    ctxHasLeftOverflow.value = el.scrollLeft > 2
    ctxHasRightOverflow.value = el.scrollLeft + el.clientWidth < el.scrollWidth - 2
  }

  const scrollCtxBar = (delta: number) => {
    ctxBarRef.value?.scrollBy({ left: delta, behavior: 'smooth' })
  }

  const handleCtxBarWheel = (e: WheelEvent) => {
    const el = ctxBarRef.value
    if (!el || el.scrollWidth <= el.clientWidth || e.deltaY === 0) return
    el.scrollLeft += e.deltaY
    syncCtxBarOverflow()
    e.preventDefault()
  }

  watch(
    () => [
      workspaceStore.workspaceRoot,
      workspaceStore.gitSummary.isGitRepo,
      workspaceStore.gitSummary.branch,
      agentStore.isActiveSessionStandalone,
    ],
    () => {
      syncCtxBarOverflow()
    },
    { flush: 'post' },
  )

  onMounted(() => {
    syncCtxBarOverflow()
    requestAnimationFrame(syncCtxBarOverflow)
    if (ctxBarRef.value && typeof ResizeObserver !== 'undefined') {
      ctxBarResizeObserver = new ResizeObserver(syncCtxBarOverflow)
      ctxBarResizeObserver.observe(ctxBarRef.value)
    }
  })

  onBeforeUnmount(() => {
    ctxBarResizeObserver?.disconnect()
    ctxBarResizeObserver = null
  })

  const isRemotePath = (raw: string): boolean => isSshWorkspaceUri(raw)

  const isStandalone = computed(() => agentStore.isActiveSessionStandalone)

  const isRemoteContext = computed(
    () => workspaceStore.isRemoteWorkspace && !isStandalone.value,
  )

  const activeHostLabel = computed(
    () => sshStore.getHostLabel(workspaceStore.activeSshHostId) || 'SSH',
  )

  const activeHostConnected = computed(() =>
    sshStore.isHostConnected(workspaceStore.activeSshHostId),
  )

  const activeHostRecentUris = computed(() => {
    const hostId = workspaceStore.activeSshHostId
    if (!hostId) return []
    const host = sshStore.getHostById(hostId)
    const paths = [
      ...(workspaceStore.activeRemotePath ? [workspaceStore.activeRemotePath] : []),
      ...(host?.config.recentPaths ?? []),
    ]
    const seen = new Set<string>()
    const out: { uri: string; name: string; remotePath: string }[] = []
    for (const p of paths) {
      try {
        const uri = formatSshWorkspaceUri(hostId, p)
        const key = normalizeKey(uri)
        if (seen.has(key)) continue
        seen.add(key)
        const info = extractWorkspaceDisplayInfo(uri)
        out.push({ uri, name: info.name, remotePath: info.compactPath })
      } catch {
        // 跳过格式异常的历史路径
      }
    }
    return out
  })

  const isCurrentProject = (rootPath: string): boolean =>
    normalizeKey(rootPath) === normalizeKey(workspaceStore.workspaceRoot)

  const compactPath = (rootPath: string): string => {
    const info = extractWorkspaceDisplayInfo(rootPath)
    const norm =
      info.isRemote && info.hostId
        ? `${sshStore.getHostLabel(info.hostId)}:${info.compactPath}`
        : info.compactPath
    return norm.length > 34 ? `...${norm.slice(-31)}` : norm
  }

  const trimmedBranchQuery = computed(() => branchQuery.value.trim())

  const filteredBranches = computed(() => {
    const q = trimmedBranchQuery.value.toLowerCase()
    const list = workspaceStore.gitBranches
    if (!q) return list
    return list.filter((b) => b.toLowerCase().includes(q))
  })

  const canCreateBranch = computed(() => {
    const q = trimmedBranchQuery.value
    if (!q) return false
    return !workspaceStore.gitBranches.some((b) => b === q)
  })

  const selectLocalEnvironment = async () => {
    envMenuOpen.value = false
    if (!workspaceStore.isRemoteWorkspace) return
    const localRecent = workspaceStore.recentWorkspaces.find((dir) => !isSshWorkspaceUri(dir))
    if (localRecent) {
      try {
        await workspaceStore.switchWorkspaceProject(localRecent)
        await agentStore.refreshSessions()
        message.success(`已切换回本机工作区：${workspaceStore.workspaceName}`)
      } catch (err) {
        message.error(err instanceof Error ? err.message : '切换回本机工作区失败')
      }
      return
    }
    await handleAddWorkspace()
  }

  const openSshManager = (tab: 'browse' | 'config' | 'logs', create = false) => {
    envMenuOpen.value = false
    layoutStore.openSshModal({ tab, create })
  }

  const handlePickSshHost = (hostId: string) => {
    envMenuOpen.value = false
    layoutStore.openSshModal({ hostId, tab: 'browse' })
  }

  const handleBrowseRemoteDir = () => {
    projectMenuOpen.value = false
    layoutStore.openSshModal({ hostId: workspaceStore.activeSshHostId, tab: 'browse' })
  }

  const openManualWorkspaceInput = async () => {
    projectMenuOpen.value = true
    showManualPathInput.value = true
    manualWorkspacePath.value = ''
    await nextTick()
    manualPathInputRef.value?.focus()
  }

  const handleAddWorkspace = async () => {
    if (typeof window !== 'undefined' && window.erjCodeAPI) {
      projectMenuOpen.value = false
      try {
        const ok = await workspaceStore.pickAndOpenWorkspace()
        if (ok) {
          agentStore.setActiveSessionStandalone(false)
          await agentStore.refreshSessions()
          message.success(`已打开工作区：${workspaceStore.workspaceName}`)
        }
      } catch (err) {
        message.error(err instanceof Error ? err.message : '打开本地目录失败')
      }
      return
    }
    await openManualWorkspaceInput()
  }

  const handleAddWorkspaceFromEnv = async () => {
    envMenuOpen.value = false
    await handleAddWorkspace()
  }

  const onProjectMenuOpenChange = (open: boolean) => {
    if (!open) {
      showManualPathInput.value = false
      manualWorkspacePath.value = ''
    }
  }

  const handleSelectStandalone = () => {
    projectMenuOpen.value = false
    agentStore.setActiveSessionStandalone(true)
  }

  const handleSelectProject = async (rootPath: string) => {
    projectMenuOpen.value = false
    const wasStandalone = isStandalone.value
    agentStore.setActiveSessionStandalone(false)
    if (!wasStandalone && isCurrentProject(rootPath)) return
    if (isCurrentProject(rootPath)) {
      message.success(`已关联项目：${workspaceStore.workspaceName}`)
      return
    }
    if (isSshWorkspaceUri(rootPath)) {
      const parsed = parseSshWorkspaceUri(rootPath)
      if (parsed && !sshStore.isHostConnected(parsed.hostId)) {
        workspaceStore.setPendingRemoteWorkspace(rootPath)
        await agentStore.refreshSessions().catch(() => undefined)
        return
      }
    }
    try {
      await workspaceStore.switchWorkspaceProject(rootPath)
      await agentStore.refreshSessions()
      message.success(`已切换项目：${workspaceStore.workspaceName}`)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '切换工作区项目失败')
    }
  }

  const submitManualWorkspace = async () => {
    const target = manualWorkspacePath.value.trim()
    if (!target) return
    try {
      await workspaceStore.switchWorkspaceProject(target)
      agentStore.setActiveSessionStandalone(false)
      await agentStore.refreshSessions()
      showManualPathInput.value = false
      manualWorkspacePath.value = ''
      projectMenuOpen.value = false
      message.success(`已新增并切换工作区：${workspaceStore.workspaceName}`)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '新增工作区失败')
    }
  }

  const onBranchMenuOpenChange = async (open: boolean) => {
    if (!open) {
      branchQuery.value = ''
      return
    }
    void workspaceStore.refreshGitBranches().catch(() => undefined)
    await nextTick()
    branchInputRef.value?.focus()
  }

  const handleCheckoutBranch = async (branch: string, create: boolean) => {
    if (branchBusy.value) return
    if (!create && branch === workspaceStore.gitSummary.branch) {
      branchMenuOpen.value = false
      return
    }
    branchBusy.value = true
    try {
      await workspaceStore.checkoutGitBranch(branch, create)
      branchMenuOpen.value = false
      branchQuery.value = ''
      message.success(create ? `已新建并切换至分支 ${branch}` : `已切换至分支 ${branch}`)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '切换 Git 分支失败')
    } finally {
      branchBusy.value = false
    }
  }

  const handleBranchEnter = () => {
    if (filteredBranches.value.length === 1) {
      void handleCheckoutBranch(filteredBranches.value[0], false)
    } else if (canCreateBranch.value) {
      void handleCheckoutBranch(trimmedBranchQuery.value, true)
    }
  }

  const linkedWorktrees = computed(() =>
    workspaceStore.gitWorktrees.filter((item) => !item.isMain),
  )

  const onWorktreeMenuOpenChange = async (open: boolean) => {
    if (!open) return
    void workspaceStore.refreshWorktrees().catch(() => undefined)
    if (!workspaceStore.gitSummary.isWorktree && !wtBranchInput.value.trim()) {
      wtBranchInput.value = buildSuggestedWorktreeBranch()
    }
    await nextTick()
    wtBranchInputRef.value?.focus()
    wtBranchInputRef.value?.select()
  }

  const handleCreateWorktree = async () => {
    const branch = wtBranchInput.value.trim()
    if (!branch || worktreeBusy.value) return
    worktreeBusy.value = true
    try {
      const binding = await agentStore.createWorktreeSession({
        branch,
        baseBranch: workspaceStore.gitSummary.branch || undefined,
        copyEnvFiles: wtCopyEnv.value,
      })
      worktreeMenuOpen.value = false
      wtBranchInput.value = ''
      message.success(`已创建并进入隔离 Worktree：${binding.branch}`)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '创建 Worktree 失败')
    } finally {
      worktreeBusy.value = false
    }
  }

  const handleSwitchExistingWorktree = async (wt: GitWorktreeInfo) => {
    if (wt.isCurrent || worktreeBusy.value) {
      worktreeMenuOpen.value = false
      return
    }
    worktreeBusy.value = true
    try {
      const parentRoot = workspaceStore.primaryProjectRoot || workspaceStore.workspaceRoot
      await workspaceStore.openWorkspace(wt.path, {
        recordRecent: false,
        parentRepoRoot: parentRoot,
      })
      agentStore.activeWorktree = {
        worktreePath: wt.path,
        parentWorkspaceRoot: parentRoot,
        branch: wt.branch,
        baseBranch: workspaceStore.gitBranches[0] || 'master',
        createdAt: Date.now(),
      }
      worktreeMenuOpen.value = false
      message.success(`已切换至隔离 Worktree：${wt.branch}`)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '切换 Worktree 失败')
    } finally {
      worktreeBusy.value = false
    }
  }

  const handleExitWorktree = async () => {
    if (worktreeBusy.value) return
    worktreeBusy.value = true
    try {
      await agentStore.exitWorktreeToMainRepo()
      worktreeMenuOpen.value = false
      message.success('已切换回主仓库工作区')
    } catch (err) {
      message.error(err instanceof Error ? err.message : '切回主仓库失败')
    } finally {
      worktreeBusy.value = false
    }
  }

  const onKbMenuOpenChange = (open: boolean) => {
    if (!open) return
    void cloudSyncStore.loadWorkspacePrefs().catch(() => undefined)
    void cloudSyncStore.loadKnowledgeBases().catch(() => undefined)
  }

  const onMemoryMenuOpenChange = (open: boolean) => {
    if (!open) return
    void cloudSyncStore.loadWorkspacePrefs().catch(() => undefined)
  }

  const handleToggleKb = async (kbId: string) => {
    try {
      await cloudSyncStore.toggleBoundKb(kbId)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '切换默认知识库失败')
    }
  }

  const toggleMemoryPref = async (key: 'memoryAutoRecall' | 'memoryAutoExtract') => {
    try {
      await cloudSyncStore.updateWorkspacePrefs({
        [key]: !cloudSyncStore.workspacePrefs[key],
      })
    } catch (err) {
      message.error(err instanceof Error ? err.message : '更新云端记忆策略失败')
    }
  }

  const handleExtractSessionNow = async () => {
    memoryMenuOpen.value = false
    try {
      const res = await cloudSyncStore.extractActiveSessionMemory(true)
      if (res.queued) {
        message.success('已提交脱敏记忆沉淀任务')
      } else {
        message.success(`已沉淀 ${res.extractedCount ?? 0} 条云端编码记忆`)
      }
    } catch (err) {
      message.error(err instanceof Error ? err.message : '沉淀会话记忆失败')
    }
  }

  const openCloudModal = (tab: McpModalTab) => {
    kbMenuOpen.value = false
    memoryMenuOpen.value = false
    layoutStore.openMcpModal(tab)
  }

  watch(
    () => layoutStore.viewMode,
    (mode) => {
      if (mode !== 'plugins') return
      kbMenuOpen.value = false
      memoryMenuOpen.value = false
      envMenuOpen.value = false
      projectMenuOpen.value = false
      branchMenuOpen.value = false
      worktreeMenuOpen.value = false
    },
  )

  return {
    workspaceStore,
    agentStore,
    cloudSyncStore,
    sshStore,
    envMenuOpen,
    projectMenuOpen,
    branchMenuOpen,
    worktreeMenuOpen,
    kbMenuOpen,
    memoryMenuOpen,
    ctxBarRef,
    ctxHasLeftOverflow,
    ctxHasRightOverflow,
    wtBranchInput,
    wtCopyEnv,
    worktreeBusy,
    wtBranchInputRef,
    showManualPathInput,
    manualWorkspacePath,
    manualPathInputRef,
    branchQuery,
    branchBusy,
    branchInputRef,
    isStandalone,
    isRemoteContext,
    activeHostLabel,
    activeHostConnected,
    activeHostRecentUris,
    trimmedBranchQuery,
    filteredBranches,
    canCreateBranch,
    linkedWorktrees,
    syncCtxBarOverflow,
    scrollCtxBar,
    handleCtxBarWheel,
    isRemotePath,
    isCurrentProject,
    compactPath,
    selectLocalEnvironment,
    openSshManager,
    handlePickSshHost,
    handleBrowseRemoteDir,
    handleAddWorkspace,
    handleAddWorkspaceFromEnv,
    onProjectMenuOpenChange,
    handleSelectStandalone,
    handleSelectProject,
    submitManualWorkspace,
    onBranchMenuOpenChange,
    handleCheckoutBranch,
    handleBranchEnter,
    onWorktreeMenuOpenChange,
    handleCreateWorktree,
    handleSwitchExistingWorktree,
    handleExitWorktree,
    onKbMenuOpenChange,
    onMemoryMenuOpenChange,
    handleToggleKb,
    toggleMemoryPref,
    handleExtractSessionNow,
    openCloudModal,
  }
}
