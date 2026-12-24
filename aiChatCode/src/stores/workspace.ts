import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type {
  GitCommitSummary,
  GitFileDiffResult,
  GitWorktreeInfo,
  WorkspaceGitSummary,
  WorkspaceTreeNode,
} from '../../electron/ipc/protocol'
import {
  isSshWorkspaceUri,
  normalizeWorkspaceKey,
  parseSshWorkspaceUri,
} from '../../electron/ipc/workspace-uri'
import {
  PREVIEW_DIFF_RECORD,
  PREVIEW_FILE_CONTENTS,
  PREVIEW_FILE_TREE,
  PREVIEW_GIT_SUMMARY,
  PREVIEW_SECONDARY_WORKSPACE_ROOT,
  PREVIEW_WORKSPACE_ROOT,
} from '@/demo/preview-fixtures'
import { runtimeBridge } from '@/services/runtime-bridge'
import { useAuthStore } from './auth'
import { useDiffReviewStore } from './diffReview'
import { createWorkspaceEditorActions } from './workspace/editor-tabs'
import { createWorkspaceGitActions } from './workspace/git-worktree'
import {
  HIDDEN_PROJECTS_KEY,
  PINNED_PROJECTS_KEY,
  type EditorRevealTarget,
  type FileOpenLocation,
  type KnownWorkspaceOption,
  type OpenEditorTab,
  createEmptyGitSummary,
  extractFolderName,
  loadRecentFromStorage,
  loadStringListFromStorage,
  normalizePathKey,
  saveRecentToStorage,
} from './workspace/project-storage'

export type { EditorRevealTarget, FileOpenLocation, KnownWorkspaceOption, OpenEditorTab }

export const useWorkspaceStore = defineStore('workspace', () => {
  const workspaceRoot = ref<string>('')
  const activeWorktreeParentRoot = ref<string>('')
  const isPendingRemote = ref(false)
  const recentWorkspaces = ref<string[]>(loadRecentFromStorage())
  const pinnedProjects = ref<string[]>(loadStringListFromStorage(PINNED_PROJECTS_KEY))
  const hiddenProjects = ref<string[]>(loadStringListFromStorage(HIDDEN_PROJECTS_KEY))

  const fileTree = ref<WorkspaceTreeNode[]>([])
  const treeLoading = ref(false)
  const gitSummary = ref<WorkspaceGitSummary>(createEmptyGitSummary())
  const gitBranches = ref<string[]>([])
  const gitFileDiffs = ref<Record<string, GitFileDiffResult>>({})
  const gitCommits = ref<GitCommitSummary[]>([])
  const gitCommitsLoading = ref(false)
  const gitSyncAction = ref<'' | 'fetch' | 'pull' | 'push'>('')
  const gitWorktrees = ref<GitWorktreeInfo[]>([])
  const allWorkspaceFiles = ref<string[]>([])
  const expandedLazyDirs = new Set<string>()
  const activeCommitDiff = ref<GitFileDiffResult | null>(null)

  const openTabs = ref<OpenEditorTab[]>([])
  const activeTabPath = ref<string>('')
  const pendingReveal = ref<EditorRevealTarget | null>(null)

  const persistPinnedProjects = () => {
    try {
      localStorage.setItem(PINNED_PROJECTS_KEY, JSON.stringify(pinnedProjects.value))
    } catch {
      // 忽略本地存储异常
    }
  }

  const persistHiddenProjects = () => {
    try {
      localStorage.setItem(HIDDEN_PROJECTS_KEY, JSON.stringify(hiddenProjects.value))
    } catch {
      // 忽略本地存储异常
    }
  }

  const isProjectHidden = (rootPath: string): boolean => {
    const key = normalizePathKey(rootPath)
    if (!key) return false
    return hiddenProjects.value.some((item) => normalizePathKey(item) === key)
  }

  const unhideProject = (rootPath: string) => {
    const key = normalizePathKey(rootPath)
    if (!key) return
    const next = hiddenProjects.value.filter((item) => normalizePathKey(item) !== key)
    if (next.length !== hiddenProjects.value.length) {
      hiddenProjects.value = next
      persistHiddenProjects()
    }
  }

  const removeProjectFromList = (rootPath: string) => {
    const trimmed = rootPath.trim()
    const key = normalizePathKey(trimmed)
    if (!key) return
    const nextRecent = recentWorkspaces.value.filter((item) => normalizePathKey(item) !== key)
    if (nextRecent.length !== recentWorkspaces.value.length) {
      recentWorkspaces.value = nextRecent
      saveRecentToStorage(nextRecent)
    }
    const nextPinned = pinnedProjects.value.filter(
      (item) => normalizeWorkspaceKey(item) !== normalizeWorkspaceKey(trimmed),
    )
    if (nextPinned.length !== pinnedProjects.value.length) {
      pinnedProjects.value = nextPinned
      persistPinnedProjects()
    }
    if (!isProjectHidden(trimmed)) {
      hiddenProjects.value = [trimmed, ...hiddenProjects.value]
      persistHiddenProjects()
    }
  }

  const isProjectPinned = (rootPath: string): boolean => {
    const key = normalizeWorkspaceKey(rootPath)
    if (!key) return false
    return pinnedProjects.value.some((item) => normalizeWorkspaceKey(item) === key)
  }

  const togglePinProject = (rootPath: string): boolean => {
    const trimmed = rootPath.trim()
    const key = normalizeWorkspaceKey(trimmed)
    if (!key) return false
    const exists = isProjectPinned(trimmed)
    if (exists) {
      pinnedProjects.value = pinnedProjects.value.filter(
        (item) => normalizeWorkspaceKey(item) !== key,
      )
    } else {
      pinnedProjects.value = [trimmed, ...pinnedProjects.value]
    }
    persistPinnedProjects()
    return !exists
  }

  const activeTab = computed(
    () => openTabs.value.find((t) => t.relativePath === activeTabPath.value) || null,
  )

  const primaryProjectRoot = computed(
    () =>
      gitSummary.value.parentRepoRoot ||
      activeWorktreeParentRoot.value ||
      workspaceRoot.value,
  )

  const parsedRemoteWorkspace = computed(() => {
    if (!isSshWorkspaceUri(workspaceRoot.value)) return null
    try {
      return parseSshWorkspaceUri(workspaceRoot.value)
    } catch {
      return null
    }
  })

  const isRemoteWorkspace = computed(() => Boolean(parsedRemoteWorkspace.value))
  const activeSshHostId = computed(() => parsedRemoteWorkspace.value?.hostId ?? null)
  const activeRemotePath = computed(() => parsedRemoteWorkspace.value?.remotePath ?? null)

  const workspaceName = computed(() => {
    const base = primaryProjectRoot.value || workspaceRoot.value
    if (!base) return '未打开工作区'
    return extractFolderName(base)
  })

  const knownWorkspaces = computed<KnownWorkspaceOption[]>(() => {
    const authStore = useAuthStore()
    const candidates = [
      primaryProjectRoot.value,
      ...recentWorkspaces.value,
      ...(authStore.isUiPreviewMode
        ? [PREVIEW_WORKSPACE_ROOT, PREVIEW_SECONDARY_WORKSPACE_ROOT]
        : []),
    ]
    const seen = new Set<string>()
    const result: KnownWorkspaceOption[] = []
    for (const raw of candidates) {
      const clean = raw.trim()
      if (!clean || isProjectHidden(clean)) continue
      const key = normalizePathKey(clean)
      if (seen.has(key)) continue
      seen.add(key)
      result.push({
        rootPath: clean,
        name: extractFolderName(clean),
      })
    }
    return result
  })

  const flattenedFiles = computed<string[]>(() => {
    if (allWorkspaceFiles.value.length > 0) {
      return allWorkspaceFiles.value
    }
    const out: string[] = []
    const walk = (nodes: WorkspaceTreeNode[]) => {
      for (const node of nodes) {
        if (node.type === 'file') out.push(node.relativePath)
        else if (node.children) walk(node.children)
      }
    }
    walk(fileTree.value)
    return out
  })

  const flattenedFolders = computed<string[]>(() => {
    const out: string[] = []
    const walk = (nodes: WorkspaceTreeNode[]) => {
      for (const node of nodes) {
        if (node.type === 'directory') {
          out.push(node.relativePath)
          if (node.children) walk(node.children)
        }
      }
    }
    walk(fileTree.value)
    return out
  })

  const editorActions = createWorkspaceEditorActions({
    workspaceRoot,
    isRemoteWorkspace,
    fileTree,
    treeLoading,
    allWorkspaceFiles,
    expandedLazyDirs,
    openTabs,
    activeTabPath,
    pendingReveal,
    refreshGitStatus: () => gitActions.refreshGitStatus(),
  })

  const openWorkspace = async (
    rootPath: string,
    options?: { recordRecent?: boolean; parentRepoRoot?: string; preserveTabs?: boolean },
  ) => {
    const res = await runtimeBridge.invoke<{ workspaceRoot: string }>({
      type: 'workspace:set-root',
      rootPath,
    })
    const sameRoot =
      Boolean(workspaceRoot.value) &&
      normalizePathKey(workspaceRoot.value) === normalizePathKey(res.workspaceRoot)
    const shouldKeepTabs = Boolean(options?.preserveTabs && sameRoot)

    workspaceRoot.value = res.workspaceRoot
    isPendingRemote.value = false
    activeWorktreeParentRoot.value = options?.parentRepoRoot?.trim() || ''
    if (!shouldKeepTabs) {
      openTabs.value = []
      activeTabPath.value = ''
    }
    if (!sameRoot) {
      expandedLazyDirs.clear()
      allWorkspaceFiles.value = []
      useDiffReviewStore().clearAll()
    }
    gitFileDiffs.value = {}
    activeCommitDiff.value = null

    if (options?.recordRecent !== false) {
      unhideProject(res.workspaceRoot)
      const nextRecent = [
        res.workspaceRoot,
        ...recentWorkspaces.value.filter(
          (p) => normalizePathKey(p) !== normalizePathKey(res.workspaceRoot),
        ),
      ].slice(0, 8)
      recentWorkspaces.value = nextRecent
      saveRecentToStorage(nextRecent)
    }

    await Promise.all([
      editorActions.refreshTree(),
      gitActions.refreshGitStatus(),
      gitActions.refreshGitBranches(),
      gitActions.refreshWorktrees(),
    ])
  }

  const gitActions = createWorkspaceGitActions({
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
    refreshTree: editorActions.refreshTree,
    openFile: editorActions.openFile,
    reloadOpenTabFromDisk: editorActions.reloadOpenTabFromDisk,
    openWorkspace,
  })

  let activeRootSyncPromise: Promise<void> | null = null

  const resyncRuntimeWorkspaceRoot = async (): Promise<void> => {
    const activeRoot = workspaceRoot.value.trim()
    if (!activeRoot || isPendingRemote.value || !runtimeBridge.isElectronRuntimeAvailable()) {
      return
    }
    if (activeRootSyncPromise) {
      return activeRootSyncPromise
    }
    activeRootSyncPromise = (async () => {
      try {
        await runtimeBridge.invoke({ type: 'workspace:set-root', rootPath: activeRoot })
        await Promise.allSettled([editorActions.refreshTree(), gitActions.refreshGitStatus()])
      } catch {
        if (isSshWorkspaceUri(activeRoot)) {
          setPendingRemoteWorkspace(activeRoot)
        }
      } finally {
        activeRootSyncPromise = null
      }
    })()
    return activeRootSyncPromise
  }

  const resetWorkspaceState = () => {
    workspaceRoot.value = ''
    activeWorktreeParentRoot.value = ''
    isPendingRemote.value = false
    fileTree.value = []
    allWorkspaceFiles.value = []
    expandedLazyDirs.clear()
    gitSummary.value = createEmptyGitSummary()
    gitBranches.value = []
    gitFileDiffs.value = {}
    gitCommits.value = []
    gitWorktrees.value = []
    activeCommitDiff.value = null
    openTabs.value = []
    activeTabPath.value = ''
    pendingReveal.value = null
    useDiffReviewStore().clearAll()
  }

  const setPendingRemoteWorkspace = (uri: string) => {
    const clean = uri.trim()
    resetWorkspaceState()
    if (!clean) return
    workspaceRoot.value = clean
    isPendingRemote.value = true
  }

  let lastRemoteRefreshAt = 0

  const refreshRemoteWorkspaceOnFocus = async (minIntervalMs = 5000): Promise<void> => {
    if (!isRemoteWorkspace.value || isPendingRemote.value) return
    const now = Date.now()
    if (now - lastRemoteRefreshAt < minIntervalMs) return
    lastRemoteRefreshAt = now
    await Promise.allSettled([editorActions.refreshTree(), gitActions.refreshGitStatus()])
  }

  const switchWorkspaceProject = async (rootPath: string): Promise<void> => {
    const clean = rootPath.trim()
    if (!clean) return
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      const changedRoot =
        !workspaceRoot.value || normalizePathKey(workspaceRoot.value) !== normalizePathKey(clean)
      if (changedRoot) {
        useDiffReviewStore().clearAll()
      }
      unhideProject(clean)
      workspaceRoot.value = clean
      const nextRecent = [
        clean,
        ...recentWorkspaces.value.filter(
          (p) => normalizePathKey(p) !== normalizePathKey(clean),
        ),
      ].slice(0, 8)
      recentWorkspaces.value = nextRecent
      saveRecentToStorage(nextRecent)

      const isPrimary = normalizePathKey(clean) === normalizePathKey(PREVIEW_WORKSPACE_ROOT)
      const isSecondary = clean.includes('Cloud-Notes-Software')
      gitSummary.value = {
        isGitRepo: true,
        branch: isSecondary ? 'main' : 'master',
        dirtyCount: isPrimary ? PREVIEW_GIT_SUMMARY.dirtyCount : 0,
        fileStatuses: isPrimary ? { ...PREVIEW_GIT_SUMMARY.fileStatuses } : {},
        stagedPaths: isPrimary ? [...(PREVIEW_GIT_SUMMARY.stagedPaths || [])] : [],
        unstagedPaths: isPrimary ? [...(PREVIEW_GIT_SUMMARY.unstagedPaths || [])] : [],
      }
      await gitActions.refreshGitBranches()
      return
    }
    await openWorkspace(clean)
  }

  const pickAndOpenWorkspace = async (): Promise<boolean> => {
    if (!window.erjCodeAPI) return false
    const picked = await window.erjCodeAPI.selectWorkspaceDirectory()
    if (!picked) return false
    await openWorkspace(picked)
    return true
  }

  const hydratePreviewWorkspace = () => {
    workspaceRoot.value = PREVIEW_WORKSPACE_ROOT
    fileTree.value = PREVIEW_FILE_TREE
    gitSummary.value = {
      ...PREVIEW_GIT_SUMMARY,
      fileStatuses: { ...PREVIEW_GIT_SUMMARY.fileStatuses },
      stagedPaths: [...(PREVIEW_GIT_SUMMARY.stagedPaths || [])],
      unstagedPaths: [...(PREVIEW_GIT_SUMMARY.unstagedPaths || [])],
    }
    gitBranches.value = [
      PREVIEW_GIT_SUMMARY.branch || 'master',
      'feat/dual-model-plan',
      'fix/code-gateway-dto',
    ]
    const secondaryPath = 'aiChatCode/electron/runtime/security/workspace-guard.ts'
    openTabs.value = [
      {
        relativePath: PREVIEW_DIFF_RECORD.relativePath,
        name: 'code-gateway.service.ts',
        content: PREVIEW_DIFF_RECORD.afterContent,
        savedContent: PREVIEW_DIFF_RECORD.afterContent,
        isDirty: false,
        viewMode: 'diff',
        diskConflict: null,
      },
      {
        relativePath: secondaryPath,
        name: 'workspace-guard.ts',
        content: PREVIEW_FILE_CONTENTS[secondaryPath] || '',
        savedContent: PREVIEW_FILE_CONTENTS[secondaryPath] || '',
        isDirty: false,
        viewMode: 'code',
        diskConflict: null,
      },
    ]
    activeTabPath.value = PREVIEW_DIFF_RECORD.relativePath
  }

  return {
    workspaceRoot,
    primaryProjectRoot,
    activeWorktreeParentRoot,
    isRemoteWorkspace,
    activeSshHostId,
    activeRemotePath,
    isPendingRemote,
    workspaceName,
    recentWorkspaces,
    pinnedProjects,
    hiddenProjects,
    isProjectPinned,
    togglePinProject,
    isProjectHidden,
    removeProjectFromList,
    knownWorkspaces,
    fileTree,
    treeLoading,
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
    activeTab,
    pendingReveal,
    flattenedFiles,
    flattenedFolders,
    openWorkspace,
    resyncRuntimeWorkspaceRoot,
    setPendingRemoteWorkspace,
    refreshRemoteWorkspaceOnFocus,
    pickAndOpenWorkspace,
    switchWorkspaceProject,
    hydratePreviewWorkspace,
    resetWorkspaceState,
    ...editorActions,
    ...gitActions,
  }
})
