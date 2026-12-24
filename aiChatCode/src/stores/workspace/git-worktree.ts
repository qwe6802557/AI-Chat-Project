import type { Ref } from 'vue'
import type {
  GitCommitFileEntry,
  GitCommitSummary,
  GitDiffScope,
  GitFileDiffResult,
  GitSyncResult,
  GitWorktreeCreateResult,
  GitWorktreeInfo,
  GitWorktreeMergeResult,
  GitWorktreeMergeStrategy,
  WorkspaceGitBranchesResult,
  WorkspaceGitSummary,
} from '../../../electron/ipc/protocol'
import { PREVIEW_DIFF_RECORD, PREVIEW_FILE_CONTENTS } from '@/demo/preview-fixtures'
import { runtimeBridge } from '@/services/runtime-bridge'
import { useAuthStore } from '../auth'
import { useDiffReviewStore } from '../diffReview'
import {
  type FileOpenLocation,
  type OpenEditorTab,
  assertValidBranchInput,
  normalizePathKey,
} from './project-storage'

export interface WorkspaceGitDeps {
  workspaceRoot: Ref<string>
  activeWorktreeParentRoot: Ref<string>
  isPendingRemote: Ref<boolean>
  gitSummary: Ref<WorkspaceGitSummary>
  gitBranches: Ref<string[]>
  gitFileDiffs: Ref<Record<string, GitFileDiffResult>>
  gitCommits: Ref<GitCommitSummary[]>
  gitCommitsLoading: Ref<boolean>
  gitSyncAction: Ref<'' | 'fetch' | 'pull' | 'push'>
  gitWorktrees: Ref<GitWorktreeInfo[]>
  activeCommitDiff: Ref<GitFileDiffResult | null>
  openTabs: Ref<OpenEditorTab[]>
  activeTabPath: Ref<string>
  refreshTree: () => Promise<void>
  openFile: (
    relativePath: string,
    preferredMode?: 'code' | 'diff',
    location?: FileOpenLocation,
  ) => Promise<void>
  reloadOpenTabFromDisk: (relativePath: string) => Promise<void>
  openWorkspace: (
    rootPath: string,
    options?: { recordRecent?: boolean; parentRepoRoot?: string; preserveTabs?: boolean },
  ) => Promise<void>
}

/**
 * 构建工作区 Git 状态、差异历史、远端同步、提交拟稿与 Worktree 生命周期动作集
 */
export function createWorkspaceGitActions(deps: WorkspaceGitDeps) {
  const {
    workspaceRoot,
    activeWorktreeParentRoot,
    isPendingRemote,
    gitSummary,
    gitBranches,
    gitFileDiffs,
    gitCommits,
    gitCommitsLoading,
    gitSyncAction,
    gitWorktrees,
    activeCommitDiff,
    openTabs,
    activeTabPath,
  } = deps

  const refreshGitBranches = async (): Promise<string[]> => {
    const authStore = useAuthStore()
    if (!workspaceRoot.value) {
      gitBranches.value = []
      return []
    }
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      const defaults = workspaceRoot.value.includes('Cloud-Notes-Software')
        ? ['main', 'feat/offline-sync', 'fix/attachment-sign']
        : ['master', 'feat/dual-model-plan', 'fix/code-gateway-dto']
      const seen = new Set<string>()
      const merged: string[] = []
      const pushUnique = (b: string) => {
        const clean = b.trim()
        if (!clean || seen.has(clean)) return
        seen.add(clean)
        merged.push(clean)
      }
      if (gitSummary.value.branch) pushUnique(gitSummary.value.branch)
      for (const item of defaults) pushUnique(item)
      gitBranches.value = merged
      return merged
    }
    const res = await runtimeBridge.invoke<WorkspaceGitBranchesResult>({
      type: 'workspace:git-branches',
    })
    gitBranches.value = res.branches
    if (res.current) {
      gitSummary.value = {
        ...gitSummary.value,
        isGitRepo: res.isGitRepo,
        branch: res.current,
      }
    }
    return res.branches
  }

  const refreshGitStatus = async () => {
    if (!workspaceRoot.value) return
    const nextSummary = await runtimeBridge.invoke<WorkspaceGitSummary>({
      type: 'workspace:git-status',
    })
    gitSummary.value = nextSummary
    if (nextSummary.isWorktree && nextSummary.parentRepoRoot) {
      activeWorktreeParentRoot.value = nextSummary.parentRepoRoot
    } else if (!nextSummary.isWorktree) {
      activeWorktreeParentRoot.value = ''
    }
    const nextDiffs: Record<string, GitFileDiffResult> = {}
    for (const [relPath, rec] of Object.entries(gitFileDiffs.value)) {
      if (nextSummary.fileStatuses[relPath]) {
        nextDiffs[relPath] = rec
      }
    }
    gitFileDiffs.value = nextDiffs
  }

  const checkoutGitBranch = async (branch: string, create = false): Promise<void> => {
    const clean = assertValidBranchInput(branch)
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      gitSummary.value = {
        ...gitSummary.value,
        isGitRepo: true,
        branch: clean,
      }
      if (!gitBranches.value.includes(clean)) {
        gitBranches.value = [clean, ...gitBranches.value]
      }
      return
    }
    const nextSummary = await runtimeBridge.invoke<WorkspaceGitSummary>({
      type: 'workspace:git-checkout',
      branch: clean,
      create,
    })
    gitSummary.value = nextSummary
    await Promise.all([deps.refreshTree(), refreshGitBranches()])
  }

  const loadGitFileDiff = async (
    relativePath: string,
    scope: GitDiffScope = 'head',
  ): Promise<GitFileDiffResult> => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      const diffStore = useDiffReviewStore()
      const existing = diffStore.getDiffByPath(relativePath)
      const fallbackText = PREVIEW_FILE_CONTENTS[relativePath] || ''
      const previewRes: GitFileDiffResult = {
        relativePath,
        scope,
        status: gitSummary.value.fileStatuses[relativePath] || 'M',
        beforeContent: existing?.beforeContent ?? fallbackText,
        afterContent: existing?.afterContent ?? fallbackText,
        additions: existing?.additions ?? 0,
        deletions: existing?.deletions ?? 0,
        isBinary: false,
        tooLarge: false,
      }
      gitFileDiffs.value = {
        ...gitFileDiffs.value,
        [relativePath]: previewRes,
      }
      return previewRes
    }
    const res = await runtimeBridge.invoke<GitFileDiffResult>({
      type: 'workspace:git-file-diff',
      relativePath,
      scope,
    })
    gitFileDiffs.value = {
      ...gitFileDiffs.value,
      [relativePath]: res,
    }
    return res
  }

  const openGitChangedFile = async (
    relativePath: string,
    scope: GitDiffScope = 'head',
  ): Promise<GitFileDiffResult> => {
    activeCommitDiff.value = null
    const diffRes = await loadGitFileDiff(relativePath, scope)
    const existingTab = openTabs.value.find((t) => t.relativePath === relativePath)
    if (existingTab) {
      activeTabPath.value = relativePath
      existingTab.viewMode = 'diff'
      if (!existingTab.isDirty && !diffRes.isBinary && !diffRes.tooLarge) {
        existingTab.content = diffRes.afterContent
        existingTab.savedContent = diffRes.afterContent
      }
      return diffRes
    }

    if (diffRes.status === 'D' || diffRes.isBinary || diffRes.tooLarge) {
      const name = relativePath.split('/').pop() || relativePath
      openTabs.value.push({
        relativePath,
        name,
        content: diffRes.afterContent,
        savedContent: diffRes.afterContent,
        isDirty: false,
        viewMode: 'diff',
        diskConflict: null,
      })
      activeTabPath.value = relativePath
      return diffRes
    }

    await deps.openFile(relativePath, 'diff')
    return diffRes
  }

  const discardFiles = async (paths: string[]): Promise<void> => {
    if (paths.length === 0) return
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      const removeSet = new Set(paths)
      const nextStatuses: Record<string, string> = {}
      for (const [k, v] of Object.entries(gitSummary.value.fileStatuses)) {
        if (!removeSet.has(k)) nextStatuses[k] = v
      }
      gitSummary.value = {
        ...gitSummary.value,
        dirtyCount: Object.keys(nextStatuses).length,
        fileStatuses: nextStatuses,
        stagedPaths: (gitSummary.value.stagedPaths || []).filter((p) => !removeSet.has(p)),
        unstagedPaths: (gitSummary.value.unstagedPaths || []).filter((p) => !removeSet.has(p)),
      }
      return
    }
    gitSummary.value = await runtimeBridge.invoke<WorkspaceGitSummary>({
      type: 'workspace:git-discard',
      paths,
    })
    const nextDiffs = { ...gitFileDiffs.value }
    for (const p of paths) {
      delete nextDiffs[p]
      await deps.reloadOpenTabFromDisk(p)
    }
    gitFileDiffs.value = nextDiffs
    await deps.refreshTree()
  }

  const refreshGitLog = async (limit = 30): Promise<GitCommitSummary[]> => {
    if (!workspaceRoot.value) {
      gitCommits.value = []
      return []
    }
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      gitCommits.value = [
        {
          hash: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678',
          shortHash: 'a1b2c3d',
          subject: 'feat(code): 升级审阅台真实 Git Diff 与 Worktree 隔离交付',
          author: 'ERJ Developer',
          timestamp: Date.now() - 18 * 60 * 1000,
          unpushed: true,
        },
        {
          hash: '9876543210fedcba9876543210fedcba98765432',
          shortHash: '9876543',
          subject: 'feat(mcp): 完成 MCP Resources/Prompts 面板与结构化日志',
          author: 'ERJ Developer',
          timestamp: Date.now() - 3 * 60 * 60 * 1000,
          unpushed: false,
        },
      ]
      return gitCommits.value
    }
    if (!gitSummary.value.isGitRepo) {
      gitCommits.value = []
      return []
    }
    gitCommitsLoading.value = true
    try {
      gitCommits.value = await runtimeBridge.invoke<GitCommitSummary[]>({
        type: 'workspace:git-log',
        limit,
      })
      return gitCommits.value
    } finally {
      gitCommitsLoading.value = false
    }
  }

  const loadCommitFiles = async (hash: string): Promise<GitCommitFileEntry[]> => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      return [
        {
          relativePath: PREVIEW_DIFF_RECORD.relativePath,
          status: 'M',
          additions: PREVIEW_DIFF_RECORD.additions,
          deletions: PREVIEW_DIFF_RECORD.deletions,
        },
      ]
    }
    return runtimeBridge.invoke<GitCommitFileEntry[]>({
      type: 'workspace:git-commit-files',
      hash,
    })
  }

  const openCommitFileDiff = async (
    hash: string,
    relativePath: string,
  ): Promise<GitFileDiffResult> => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      const res: GitFileDiffResult = {
        relativePath,
        scope: 'commit',
        status: 'M',
        beforeContent: PREVIEW_DIFF_RECORD.beforeContent,
        afterContent: PREVIEW_DIFF_RECORD.afterContent,
        additions: PREVIEW_DIFF_RECORD.additions,
        deletions: PREVIEW_DIFF_RECORD.deletions,
        isBinary: false,
        tooLarge: false,
        commitHash: hash,
      }
      activeCommitDiff.value = res
      return res
    }
    const res = await runtimeBridge.invoke<GitFileDiffResult>({
      type: 'workspace:git-commit-file-diff',
      hash,
      relativePath,
    })
    activeCommitDiff.value = res
    return res
  }

  const clearActiveCommitDiff = () => {
    activeCommitDiff.value = null
  }

  const fetchGitRemote = async (): Promise<GitSyncResult> => {
    gitSyncAction.value = 'fetch'
    try {
      const authStore = useAuthStore()
      if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
        return { output: '预览模式已刷新远端引用', summary: gitSummary.value }
      }
      const res = await runtimeBridge.invoke<GitSyncResult>({
        type: 'workspace:git-fetch',
      })
      gitSummary.value = res.summary
      await Promise.all([refreshGitBranches(), refreshGitLog()])
      return res
    } finally {
      gitSyncAction.value = ''
    }
  }

  const pullGitRemote = async (): Promise<GitSyncResult> => {
    gitSyncAction.value = 'pull'
    try {
      const authStore = useAuthStore()
      if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
        return { output: '预览模式已完成拉取', summary: gitSummary.value }
      }
      const res = await runtimeBridge.invoke<GitSyncResult>({
        type: 'workspace:git-pull',
      })
      gitSummary.value = res.summary
      await Promise.all([deps.refreshTree(), refreshGitBranches(), refreshGitLog()])
      for (const tab of openTabs.value) {
        if (!tab.isDirty) {
          await deps.reloadOpenTabFromDisk(tab.relativePath)
        }
      }
      return res
    } finally {
      gitSyncAction.value = ''
    }
  }

  const pushGitRemote = async (): Promise<GitSyncResult> => {
    gitSyncAction.value = 'push'
    try {
      const authStore = useAuthStore()
      if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
        gitSummary.value = { ...gitSummary.value, ahead: 0 }
        return { output: '预览模式已完成推送', summary: gitSummary.value }
      }
      const res = await runtimeBridge.invoke<GitSyncResult>({
        type: 'workspace:git-push',
      })
      gitSummary.value = res.summary
      await refreshGitLog()
      return res
    } finally {
      gitSyncAction.value = ''
    }
  }

  const refreshWorktrees = async (): Promise<GitWorktreeInfo[]> => {
    if (!workspaceRoot.value || isPendingRemote.value) {
      gitWorktrees.value = []
      return []
    }
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      gitWorktrees.value = [
        {
          path: workspaceRoot.value,
          head: 'a1b2c3d',
          branch: gitSummary.value.branch || 'master',
          isMain: true,
          isCurrent: true,
          isManaged: false,
          isLocked: false,
          prunable: false,
        },
      ]
      return gitWorktrees.value
    }
    if (!gitSummary.value.isGitRepo) {
      gitWorktrees.value = []
      return []
    }
    gitWorktrees.value = await runtimeBridge
      .invoke<GitWorktreeInfo[]>({
        type: 'workspace:git-worktree-list',
      })
      .catch(() => [])
    return gitWorktrees.value
  }

  const createWorktreeDirectory = async (params: {
    branch: string
    baseBranch?: string
    copyEnvFiles?: boolean
  }): Promise<GitWorktreeCreateResult> => {
    const cleanBranch = assertValidBranchInput(params.branch)
    const res = await runtimeBridge.invoke<GitWorktreeCreateResult>({
      type: 'workspace:git-worktree-create',
      branch: cleanBranch,
      baseBranch: params.baseBranch,
      copyEnvFiles: params.copyEnvFiles,
    })
    await deps.openWorkspace(res.worktreePath, {
      recordRecent: false,
      parentRepoRoot: res.parentRepoRoot,
    })
    return res
  }

  const mergeWorktreeBack = async (params: {
    worktreePath: string
    targetBranch: string
    strategy: GitWorktreeMergeStrategy
    commitMessage?: string
    cleanupAfterMerge?: boolean
  }): Promise<GitWorktreeMergeResult> => {
    const res = await runtimeBridge.invoke<GitWorktreeMergeResult>({
      type: 'workspace:git-worktree-merge',
      worktreePath: params.worktreePath,
      targetBranch: params.targetBranch,
      strategy: params.strategy,
      commitMessage: params.commitMessage,
      cleanupAfterMerge: params.cleanupAfterMerge,
    })
    if (res.merged && res.cleanedUp) {
      await deps.openWorkspace(res.parentRepoRoot, { recordRecent: true })
    } else {
      await Promise.all([refreshGitStatus(), refreshGitBranches(), refreshWorktrees()])
    }
    return res
  }

  const removeWorktreeDirectory = async (params: {
    worktreePath: string
    deleteBranch?: boolean
    forceRemove?: boolean
  }): Promise<{ removedPath: string; deletedBranch?: string; parentRepoRoot: string }> => {
    const res = await runtimeBridge.invoke<{
      removedPath: string
      deletedBranch?: string
      parentRepoRoot: string
    }>({
      type: 'workspace:git-worktree-remove',
      worktreePath: params.worktreePath,
      deleteBranch: params.deleteBranch,
      forceRemove: params.forceRemove,
    })
    if (normalizePathKey(workspaceRoot.value) === normalizePathKey(params.worktreePath)) {
      await deps.openWorkspace(res.parentRepoRoot, { recordRecent: true })
    } else {
      await Promise.all([refreshGitBranches(), refreshWorktrees()])
    }
    return res
  }

  const stageFiles = async (paths: string[], stage: boolean): Promise<void> => {
    if (paths.length === 0) return
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode) {
      const staged = new Set(gitSummary.value.stagedPaths || [])
      const unstaged = new Set(gitSummary.value.unstagedPaths || [])
      for (const p of paths) {
        if (stage) {
          staged.add(p)
          unstaged.delete(p)
        } else {
          staged.delete(p)
          unstaged.add(p)
        }
      }
      gitSummary.value = {
        ...gitSummary.value,
        stagedPaths: Array.from(staged),
        unstagedPaths: Array.from(unstaged),
      }
      return
    }
    gitSummary.value = await runtimeBridge.invoke<WorkspaceGitSummary>({
      type: 'workspace:git-stage',
      paths,
      stage,
    })
  }

  const commitChanges = async (commitMessage: string): Promise<string> => {
    const clean = commitMessage.trim()
    if (!clean) throw new Error('请输入 Git 提交说明')
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode) {
      const staged = new Set(gitSummary.value.stagedPaths || [])
      const remainingUnstaged = (gitSummary.value.unstagedPaths || []).filter(
        (p) => !staged.has(p),
      )
      const nextStatuses: Record<string, string> = {}
      for (const p of remainingUnstaged) {
        nextStatuses[p] = gitSummary.value.fileStatuses[p] || 'M'
      }
      gitSummary.value = {
        ...gitSummary.value,
        dirtyCount: remainingUnstaged.length,
        fileStatuses: nextStatuses,
        stagedPaths: [],
        unstagedPaths: remainingUnstaged,
      }
      return `[preview ${gitSummary.value.branch}] ${clean}`
    }
    const res = await runtimeBridge.invoke<{
      output: string
      summary: WorkspaceGitSummary
    }>({
      type: 'workspace:git-commit',
      message: clean,
    })
    gitSummary.value = res.summary
    gitFileDiffs.value = {}
    await refreshGitLog()
    return res.output || clean
  }

  const generateAiCommitMessage = async (params: {
    modelId: string
    byokConfig?: {
      enabled: boolean
      baseUrl: string
      apiKey: string
      modelId: string
    }
  }): Promise<string> => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode) {
      return 'feat(preview): 演示模式示例提交说明'
    }
    const res = await runtimeBridge.invoke<{ message: string }>({
      type: 'workspace:generate-commit-message',
      apiBaseUrl: authStore.apiBaseUrl,
      jwtToken: authStore.token || '',
      userId: authStore.user?.id,
      modelId: params.modelId,
      byokConfig: params.byokConfig?.enabled
        ? {
            enabled: true,
            baseUrl: params.byokConfig.baseUrl.trim(),
            apiKey: params.byokConfig.apiKey.trim(),
            modelId: params.byokConfig.modelId.trim(),
          }
        : undefined,
    })
    const clean = res.message.trim()
    if (!clean) {
      throw new Error('模型未返回有效的提交说明')
    }
    return clean
  }

  return {
    refreshGitBranches,
    refreshGitStatus,
    checkoutGitBranch,
    loadGitFileDiff,
    openGitChangedFile,
    discardFiles,
    refreshGitLog,
    loadCommitFiles,
    openCommitFileDiff,
    clearActiveCommitDiff,
    fetchGitRemote,
    pullGitRemote,
    pushGitRemote,
    refreshWorktrees,
    createWorktreeDirectory,
    mergeWorktreeBack,
    removeWorktreeDirectory,
    stageFiles,
    commitChanges,
    generateAiCommitMessage,
  }
}
