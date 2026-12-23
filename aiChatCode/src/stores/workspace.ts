import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type {
  FileDiffRecord,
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
  WorkspaceSearchMatch,
  WorkspaceSymbolMatch,
  WorkspaceTreeNode,
} from '../../electron/ipc/protocol'
import {
  extractWorkspaceDisplayInfo,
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

const RECENT_WORKSPACES_KEY = 'erj_code_recent_workspaces'
const PINNED_PROJECTS_KEY = 'erj_code_pinned_projects'
const HIDDEN_PROJECTS_KEY = 'erj_code_hidden_projects'

function loadStringListFromStorage(storageKey: string): string[] {
  try {
    const raw = localStorage.getItem(storageKey)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
  } catch {
    return []
  }
}

export interface OpenEditorTab {
  relativePath: string
  name: string
  content: string
  savedContent: string
  isDirty: boolean
  viewMode: 'code' | 'diff'
  /** 若用户有未保存修改且 Agent 改写了磁盘，则挂载非破坏性冲突提示 */
  diskConflict?: FileDiffRecord | null
}

/**
 * 编辑器行定位跳转指令（seq 递增确保同文件同行的重复点击也能重新滚动与高亮）
 */
export interface EditorRevealTarget {
  relativePath: string
  line: number
  endLine?: number
  column?: number
  seq: number
}

export interface FileOpenLocation {
  line?: number
  endLine?: number
  column?: number
}

function loadRecentFromStorage(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_WORKSPACES_KEY)
    const parsed = raw ? (JSON.parse(raw) as unknown) : []
    return Array.isArray(parsed)
      ? parsed.filter((v): v is string => typeof v === 'string').slice(0, 8)
      : []
  } catch {
    return []
  }
}

function saveRecentToStorage(list: string[]): void {
  try {
    localStorage.setItem(RECENT_WORKSPACES_KEY, JSON.stringify(list.slice(0, 8)))
  } catch {
    // 忽略存储异常
  }
}

function normalizePathKey(raw: string): string {
  return normalizeWorkspaceKey(raw, { caseInsensitiveLocal: true })
}

function extractFolderName(raw: string): string {
  return extractWorkspaceDisplayInfo(raw).name
}

const SAFE_BRANCH_INPUT_RE = /^[A-Za-z0-9._/-]{1,120}$/

function assertValidBranchInput(raw: string): string {
  const clean = raw.trim()
  if (
    !clean ||
    !SAFE_BRANCH_INPUT_RE.test(clean) ||
    clean.startsWith('-') ||
    clean.startsWith('/') ||
    clean.endsWith('/') ||
    clean.endsWith('.lock') ||
    clean.includes('..') ||
    clean.includes('@{')
  ) {
    throw new Error('请输入合法的 Git 分支名称（仅支持字母、数字、.、_、-、/）')
  }
  return clean
}

export interface KnownWorkspaceOption {
  rootPath: string
  name: string
}

export const useWorkspaceStore = defineStore('workspace', () => {
  const workspaceRoot = ref<string>('')
  const activeWorktreeParentRoot = ref<string>('')
  const isPendingRemote = ref(false)
  const recentWorkspaces = ref<string[]>(loadRecentFromStorage())
  const pinnedProjects = ref<string[]>(loadStringListFromStorage(PINNED_PROJECTS_KEY))
  const hiddenProjects = ref<string[]>(loadStringListFromStorage(HIDDEN_PROJECTS_KEY))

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

  // 仅从侧栏项目列表移除并记录隐藏状态，保留磁盘源码与会话文件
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
  const fileTree = ref<WorkspaceTreeNode[]>([])
  const treeLoading = ref(false)
  const gitSummary = ref<WorkspaceGitSummary>({
    isGitRepo: false,
    branch: '',
    upstream: undefined,
    ahead: 0,
    behind: 0,
    hasRemote: false,
    isWorktree: false,
    parentRepoRoot: undefined,
    dirtyCount: 0,
    totalAdditions: 0,
    totalDeletions: 0,
    fileStatuses: {},
    fileStats: {},
    stagedPaths: [],
    unstagedPaths: [],
  })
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
  let revealSeq = 0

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

  const searchWorkspaceSymbols = async (query: string): Promise<WorkspaceSymbolMatch[]> => {
    const authStore = useAuthStore()
    const needle = query.trim().toLowerCase()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      const symbolRe =
        /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?(function|class|interface|type|const)\s+([A-Za-z_$][A-Za-z0-9_$]*)/
      const hits: WorkspaceSymbolMatch[] = []
      for (const [relPath, text] of Object.entries(PREVIEW_FILE_CONTENTS)) {
        const lines = text.split(/\r?\n/)
        for (let i = 0; i < lines.length; i += 1) {
          const m = lines[i]?.match(symbolRe)
          if (!m) continue
          const kind = m[1] as WorkspaceSymbolMatch['kind']
          const name = m[2]
          if (needle && !name.toLowerCase().includes(needle)) continue
          hits.push({
            name,
            kind,
            relativePath: relPath,
            line: i + 1,
            preview: lines[i].trim().slice(0, 120),
          })
          if (hits.length >= 12) return hits
        }
      }
      return hits
    }
    if (!workspaceRoot.value) return []
    return runtimeBridge.invoke<WorkspaceSymbolMatch[]>({
      type: 'workspace:search-symbols',
      query,
      maxResults: 20,
    })
  }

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
      refreshTree(),
      refreshGitStatus(),
      refreshGitBranches(),
      refreshWorktrees(),
    ])
  }

  let activeRootSyncPromise: Promise<void> | null = null

  /**
   * Runtime 重连后幂等重建工作区根目录与 MCP defaultCwd（合并并发调用，避免与终端/生态初始化竞态）
   */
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
        await Promise.allSettled([refreshTree(), refreshGitStatus()])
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

  /**
   * 登记尚未建连的 SSH 远端工作区（冷启动恢复或点击离线会话时展示历史记录与重连横幅，不阻塞启动）
   */
  const setPendingRemoteWorkspace = (uri: string) => {
    const clean = uri.trim()
    resetWorkspaceState()
    if (!clean) return
    workspaceRoot.value = clean
    isPendingRemote.value = true
  }

  let lastRemoteRefreshAt = 0

  /**
   * 窗口重新获得焦点时轻量化刷新已连接的远程工作区目录与 Git 状态（替代远端 inotify）
   */
  const refreshRemoteWorkspaceOnFocus = async (minIntervalMs = 5000): Promise<void> => {
    if (!isRemoteWorkspace.value || isPendingRemote.value) return
    const now = Date.now()
    if (now - lastRemoteRefreshAt < minIntervalMs) return
    lastRemoteRefreshAt = now
    await Promise.allSettled([refreshTree(), refreshGitStatus()])
  }

  /**
   * 刷新当前工作区的本地 Git 分支列表（离线预览沙盒提供仿真分支集合）
   */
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

  /**
   * 切换或登记指定项目工作区（支持 Electron 真实目录切换与预览沙盒热切换）
   */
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
      await refreshGitBranches()
      return
    }
    await openWorkspace(clean)
  }

  /**
   * 切换现有 Git 分支或基于当前 HEAD 创建并切换新分支
   */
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
    await Promise.all([refreshTree(), refreshGitBranches()])
  }

  const pickAndOpenWorkspace = async (): Promise<boolean> => {
    if (!window.erjCodeAPI) return false
    const picked = await window.erjCodeAPI.selectWorkspaceDirectory()
    if (!picked) return false
    await openWorkspace(picked)
    return true
  }

  const findTreeNode = (
    nodes: WorkspaceTreeNode[],
    relativePath: string,
  ): WorkspaceTreeNode | null => {
    for (const node of nodes) {
      if (node.relativePath === relativePath) return node
      if (node.children?.length) {
        const hit = findTreeNode(node.children, relativePath)
        if (hit) return hit
      }
    }
    return null
  }

  const expandDirectoryNode = async (relativePath: string): Promise<void> => {
    if (!workspaceRoot.value || !relativePath) return
    const target = findTreeNode(fileTree.value, relativePath)
    if (!target || target.type !== 'directory') return
    if (Array.isArray(target.children)) {
      expandedLazyDirs.add(relativePath)
      return
    }
    expandedLazyDirs.add(relativePath)
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      target.children = []
      target.hasChildren = false
      return
    }
    const children = await runtimeBridge.invoke<WorkspaceTreeNode[]>({
      type: 'workspace:list-tree',
      relativePath,
      maxDepth: 2,
    })
    target.children = children
    target.hasChildren = children.length > 0
  }

  const refreshTree = async () => {
    if (!workspaceRoot.value) return
    treeLoading.value = true
    try {
      const [tree, files] = await Promise.all([
        runtimeBridge.invoke<WorkspaceTreeNode[]>({
          type: 'workspace:list-tree',
          maxDepth: 3,
        }),
        runtimeBridge.invoke<string[]>({
          type: 'workspace:list-files',
          maxResults: 12000,
        }),
      ])
      fileTree.value = tree
      allWorkspaceFiles.value = files
      const pendingPaths = Array.from(expandedLazyDirs).sort(
        (a, b) => a.split('/').length - b.split('/').length,
      )
      for (const relPath of pendingPaths) {
        const node = findTreeNode(fileTree.value, relPath)
        if (node && node.type === 'directory' && node.children === undefined) {
          const children = await runtimeBridge.invoke<WorkspaceTreeNode[]>({
            type: 'workspace:list-tree',
            relativePath: relPath,
            maxDepth: 2,
          })
          node.children = children
          node.hasChildren = children.length > 0
        }
      }
    } finally {
      treeLoading.value = false
    }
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

  /**
   * 按需加载指定文件的真实 Git Diff（支持 head / staged / unstaged 三态）
   */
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

  /**
   * 打开 Git 变更文件并自动加载真实 Git Diff（兼容已删除文件的虚拟只读 Diff 视图）
   */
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

    await openFile(relativePath, 'diff')
    return diffRes
  }

  /**
   * 丢弃指定路径的未提交变更（已跟踪还原至 HEAD，未跟踪删除文件）
   */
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
      await reloadOpenTabFromDisk(p)
    }
    gitFileDiffs.value = nextDiffs
    await refreshTree()
  }

  /**
   * 刷新近期提交历史列表
   */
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

  /**
   * 读取单次历史提交涉及的文件清单
   */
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

  /**
   * 读取并打开某次历史提交的只读单文件 Diff
   */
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

  /**
   * 远端 Fetch（更新引用并刷新 ahead/behind 遥测）
   */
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

  /**
   * 严格 fast-forward Pull（禁止静默合入或冲突覆盖）
   */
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
      await Promise.all([refreshTree(), refreshGitBranches(), refreshGitLog()])
      for (const tab of openTabs.value) {
        if (!tab.isDirty) {
          await reloadOpenTabFromDisk(tab.relativePath)
        }
      }
      return res
    } finally {
      gitSyncAction.value = ''
    }
  }

  /**
   * 安全 Push（首次推送自动 -u，严禁隐式 force）
   */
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

  /**
   * 刷新当前仓库的 Worktree 列表
   */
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

  /**
   * 创建托管于应用数据隔离目录的新 Worktree 并立即切换进入
   */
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
    await openWorkspace(res.worktreePath, {
      recordRecent: false,
      parentRepoRoot: res.parentRepoRoot,
    })
    return res
  }

  /**
   * 将当前或指定 Worktree 安全合并回目标分支，并在清理后自动切回主仓
   */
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
      await openWorkspace(res.parentRepoRoot, { recordRecent: true })
    } else {
      await Promise.all([refreshGitStatus(), refreshGitBranches(), refreshWorktrees()])
    }
    return res
  }

  /**
   * 卸载并删除指定 Worktree（前置释放句柄，删除当前目录时自动切回主仓）
   */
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
      await openWorkspace(res.parentRepoRoot, { recordRecent: true })
    } else {
      await Promise.all([refreshGitBranches(), refreshWorktrees()])
    }
    return res
  }

  const triggerReveal = (relativePath: string, location?: FileOpenLocation) => {
    if (!location?.line || location.line <= 0) return
    revealSeq += 1
    const line = Math.floor(location.line)
    const endLine =
      location.endLine && location.endLine >= line ? Math.floor(location.endLine) : undefined
    const column =
      location.column && location.column > 0 ? Math.floor(location.column) : undefined
    pendingReveal.value = {
      relativePath,
      line,
      endLine,
      column,
      seq: revealSeq,
    }
  }

  const openFile = async (
    relativePath: string,
    preferredMode: 'code' | 'diff' = 'code',
    location?: FileOpenLocation,
  ) => {
    const existing = openTabs.value.find((t) => t.relativePath === relativePath)
    if (existing) {
      activeTabPath.value = relativePath
      existing.viewMode = preferredMode
      triggerReveal(relativePath, location)
      return
    }
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode) {
      const previewContent = PREVIEW_FILE_CONTENTS[relativePath]
      if (previewContent === undefined) {
        throw new Error(`预览沙盒未内置文件: ${relativePath}`)
      }
      const name = relativePath.split('/').pop() || relativePath
      openTabs.value.push({
        relativePath,
        name,
        content: previewContent,
        savedContent: previewContent,
        isDirty: false,
        viewMode: preferredMode,
        diskConflict: null,
      })
      activeTabPath.value = relativePath
      triggerReveal(relativePath, location)
      return
    }
    const res = await runtimeBridge.invoke<{ relativePath: string; content: string }>({
      type: 'workspace:read-file',
      relativePath,
    })
    const name = res.relativePath.split('/').pop() || res.relativePath
    const matchedExisting = openTabs.value.find((t) => t.relativePath === res.relativePath)
    if (matchedExisting) {
      activeTabPath.value = matchedExisting.relativePath
      matchedExisting.viewMode = preferredMode
      triggerReveal(matchedExisting.relativePath, location)
      return
    }
    openTabs.value.push({
      relativePath: res.relativePath,
      name,
      content: res.content,
      savedContent: res.content,
      isDirty: false,
      viewMode: preferredMode,
      diskConflict: null,
    })
    activeTabPath.value = res.relativePath
    triggerReveal(res.relativePath, location)
  }

  /**
   * 按回复中的文件路径引用（支持相对路径、简写文件名、file:/// URI 与行号）解析并打开分屏编辑器定位
   */
  const openFileByReference = async (
    rawPath: string,
    options?: FileOpenLocation & {
      hintPaths?: string[]
      preferredMode?: 'code' | 'diff'
    },
  ): Promise<string> => {
    const preferredMode = options?.preferredMode ?? 'code'
    const location: FileOpenLocation | undefined = options?.line
      ? { line: options.line, endLine: options.endLine, column: options.column }
      : undefined

    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      const needle = rawPath.trim().replace(/\\/g, '/').replace(/^\.\/+/, '').toLowerCase()
      const previewKeys = Object.keys(PREVIEW_FILE_CONTENTS)
      const exact = previewKeys.find((k) => k.toLowerCase() === needle)
      const suffixMatches = exact
        ? [exact]
        : previewKeys.filter((k) => k.toLowerCase().endsWith(`/${needle}`))
      if (suffixMatches.length !== 1) {
        throw new Error(`预览沙盒未找到唯一匹配文件: ${rawPath}`)
      }
      await openFile(suffixMatches[0], preferredMode, location)
      return suffixMatches[0]
    }

    const resolved = await runtimeBridge.invoke<{ relativePath: string }>({
      type: 'workspace:resolve-file',
      rawPath,
      hintPaths: options?.hintPaths,
    })
    await openFile(resolved.relativePath, preferredMode, location)
    return resolved.relativePath
  }

  const updateTabContent = (relativePath: string, content: string) => {
    const tab = openTabs.value.find((t) => t.relativePath === relativePath)
    if (!tab) return
    tab.content = content
    tab.isDirty = tab.content !== tab.savedContent
  }

  const saveTab = async (relativePath: string) => {
    const tab = openTabs.value.find((t) => t.relativePath === relativePath)
    if (!tab) return
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode) {
      tab.savedContent = tab.content
      tab.isDirty = false
      tab.diskConflict = null
      return
    }
    await runtimeBridge.invoke({
      type: 'workspace:write-file',
      relativePath: tab.relativePath,
      content: tab.content,
    })
    tab.savedContent = tab.content
    tab.isDirty = false
    tab.diskConflict = null
    await refreshGitStatus()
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

  const resetWorkspaceState = () => {
    workspaceRoot.value = ''
    activeWorktreeParentRoot.value = ''
    isPendingRemote.value = false
    fileTree.value = []
    allWorkspaceFiles.value = []
    expandedLazyDirs.clear()
    gitSummary.value = {
      isGitRepo: false,
      branch: '',
      upstream: undefined,
      ahead: 0,
      behind: 0,
      hasRemote: false,
      isWorktree: false,
      parentRepoRoot: undefined,
      dirtyCount: 0,
      totalAdditions: 0,
      totalDeletions: 0,
      fileStatuses: {},
      fileStats: {},
      stagedPaths: [],
      unstagedPaths: [],
    }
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

  const closeTab = (relativePath: string) => {
    const idx = openTabs.value.findIndex((t) => t.relativePath === relativePath)
    if (idx === -1) return
    openTabs.value.splice(idx, 1)
    if (activeTabPath.value === relativePath) {
      activeTabPath.value = openTabs.value[Math.max(0, idx - 1)]?.relativePath || ''
    }
  }

  const setTabViewMode = (relativePath: string, mode: 'code' | 'diff') => {
    const tab = openTabs.value.find((t) => t.relativePath === relativePath)
    if (tab) tab.viewMode = mode
  }

  /**
   * 响应 Agent 磁盘改写事件：未脏直接热更新并切至 Diff；已脏则弹出冲突提示保护手改
   */
  const handleAgentDiskChange = (diff: FileDiffRecord) => {
    const existing = openTabs.value.find((t) => t.relativePath === diff.relativePath)
    if (!existing) {
      const name = diff.relativePath.split('/').pop() || diff.relativePath
      openTabs.value.push({
        relativePath: diff.relativePath,
        name,
        content: diff.afterContent,
        savedContent: diff.afterContent,
        isDirty: false,
        viewMode: 'diff',
        diskConflict: null,
      })
      activeTabPath.value = diff.relativePath
      return
    }

    if (!existing.isDirty) {
      existing.content = diff.afterContent
      existing.savedContent = diff.afterContent
      existing.viewMode = 'diff'
      existing.diskConflict = null
      activeTabPath.value = diff.relativePath
    } else {
      existing.diskConflict = diff
    }
  }

  const acceptDiskConflict = (relativePath: string) => {
    const tab = openTabs.value.find((t) => t.relativePath === relativePath)
    if (!tab || !tab.diskConflict) return
    tab.content = tab.diskConflict.afterContent
    tab.savedContent = tab.diskConflict.afterContent
    tab.isDirty = false
    tab.viewMode = 'diff'
    tab.diskConflict = null
  }

  const dismissDiskConflict = (relativePath: string) => {
    const tab = openTabs.value.find((t) => t.relativePath === relativePath)
    if (tab) tab.diskConflict = null
  }

  const reloadOpenTabFromDisk = async (relativePath: string) => {
    const tab = openTabs.value.find((t) => t.relativePath === relativePath)
    if (!tab) return
    try {
      const res = await runtimeBridge.invoke<{ relativePath: string; content: string }>({
        type: 'workspace:read-file',
        relativePath,
      })
      tab.content = res.content
      tab.savedContent = res.content
      tab.isDirty = false
      tab.viewMode = 'code'
      tab.diskConflict = null
    } catch {
      // 文件回滚删除后直接关闭对应标签
      closeTab(relativePath)
    }
  }

  /**
   * 跨文件全文代码检索（离线预览模式支持在内置源码中检索，Electron 模式走本地 Runtime）
   */
  const searchWorkspaceText = async (
    query: string,
    maxResults = 36,
  ): Promise<WorkspaceSearchMatch[]> => {
    const needle = query.trim().toLowerCase()
    if (!needle) return []
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode) {
      const matches: WorkspaceSearchMatch[] = []
      for (const [relativePath, content] of Object.entries(PREVIEW_FILE_CONTENTS)) {
        const lines = content.split(/\r?\n/)
        for (let i = 0; i < lines.length; i += 1) {
          const line = lines[i] || ''
          if (line.toLowerCase().includes(needle)) {
            matches.push({
              relativePath,
              line: i + 1,
              preview: line.trim().slice(0, 140),
            })
            if (matches.length >= maxResults) return matches
          }
        }
      }
      return matches
    }
    if (!workspaceRoot.value) return []
    return runtimeBridge.invoke<WorkspaceSearchMatch[]>({
      type: 'workspace:search-text',
      query,
      maxResults,
    })
  }

  /**
   * Git 暂存 / 取消暂存指定路径
   */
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

  /**
   * 提交当前暂存区改动（若暂存区为空则提示先暂存）
   */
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

  /**
   * 同步工作区文件树中的新建文件或文件夹，新建文件完成后自动打开到编辑器
   */
  const createEntry = async (
    entryType: 'file' | 'directory',
    relativePath: string,
  ): Promise<string> => {
    const cleanRel = relativePath.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
    if (!cleanRel || cleanRel === '.') {
      throw new Error('请输入有效的文件或文件夹名称')
    }
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      const parentRel = cleanRel.includes('/') ? cleanRel.slice(0, cleanRel.lastIndexOf('/')) : ''
      const name = cleanRel.includes('/') ? cleanRel.slice(cleanRel.lastIndexOf('/') + 1) : cleanRel
      const targetList = parentRel
        ? findTreeNode(fileTree.value, parentRel)?.children || []
        : fileTree.value
      if (targetList.some((n) => n.relativePath === cleanRel)) {
        throw new Error(`目标已存在: ${cleanRel}`)
      }
      const newNode: WorkspaceTreeNode = {
        name,
        path: `${workspaceRoot.value}/${cleanRel}`,
        relativePath: cleanRel,
        type: entryType,
        ...(entryType === 'directory' ? { hasChildren: false, children: [] } : {}),
      }
      targetList.push(newNode)
      if (entryType === 'file') {
        allWorkspaceFiles.value = [...allWorkspaceFiles.value, cleanRel]
      }
      return cleanRel
    }

    const res = await runtimeBridge.invoke<{ relativePath: string }>({
      type: 'workspace:create-entry',
      entryType,
      relativePath: cleanRel,
    })
    const parentRel = res.relativePath.includes('/')
      ? res.relativePath.slice(0, res.relativePath.lastIndexOf('/'))
      : ''
    if (parentRel) {
      expandedLazyDirs.add(parentRel)
    }
    await Promise.all([refreshTree(), refreshGitStatus()])
    if (entryType === 'file') {
      await openFile(res.relativePath, 'code')
    }
    return res.relativePath
  }

  /**
   * 重命名工作区文件或目录，同步更新已打开标签页路径
   */
  const renameEntry = async (
    oldRelativePath: string,
    newRelativePath: string,
  ): Promise<{ oldRelativePath: string; newRelativePath: string }> => {
    const cleanOld = oldRelativePath.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
    const cleanNew = newRelativePath.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
    if (!cleanOld || !cleanNew || cleanOld === '.' || cleanNew === '.') {
      throw new Error('请输入有效的目标名称')
    }
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      const node = findTreeNode(fileTree.value, cleanOld)
      if (node) {
        const nextName = cleanNew.includes('/') ? cleanNew.slice(cleanNew.lastIndexOf('/') + 1) : cleanNew
        node.name = nextName
        node.relativePath = cleanNew
        node.path = `${workspaceRoot.value}/${cleanNew}`
      }
      for (const tab of openTabs.value) {
        if (tab.relativePath === cleanOld) {
          tab.relativePath = cleanNew
          tab.name = cleanNew.includes('/') ? cleanNew.slice(cleanNew.lastIndexOf('/') + 1) : cleanNew
        } else if (tab.relativePath.startsWith(`${cleanOld}/`)) {
          tab.relativePath = `${cleanNew}${tab.relativePath.slice(cleanOld.length)}`
        }
      }
      if (activeTabPath.value === cleanOld) {
        activeTabPath.value = cleanNew
      } else if (activeTabPath.value.startsWith(`${cleanOld}/`)) {
        activeTabPath.value = `${cleanNew}${activeTabPath.value.slice(cleanOld.length)}`
      }
      return { oldRelativePath: cleanOld, newRelativePath: cleanNew }
    }

    const res = await runtimeBridge.invoke<{
      oldRelativePath: string
      newRelativePath: string
    }>({
      type: 'workspace:rename-entry',
      oldRelativePath: cleanOld,
      newRelativePath: cleanNew,
    })
    for (const tab of openTabs.value) {
      if (tab.relativePath === res.oldRelativePath) {
        tab.relativePath = res.newRelativePath
        tab.name = res.newRelativePath.split('/').pop() || res.newRelativePath
      } else if (tab.relativePath.startsWith(`${res.oldRelativePath}/`)) {
        tab.relativePath = `${res.newRelativePath}${tab.relativePath.slice(res.oldRelativePath.length)}`
      }
    }
    if (activeTabPath.value === res.oldRelativePath) {
      activeTabPath.value = res.newRelativePath
    } else if (activeTabPath.value.startsWith(`${res.oldRelativePath}/`)) {
      activeTabPath.value = `${res.newRelativePath}${activeTabPath.value.slice(res.oldRelativePath.length)}`
    }
    await Promise.all([refreshTree(), refreshGitStatus()])
    return res
  }

  /**
   * 删除工作区文件或目录，同步关闭受影响的编辑器标签
   */
  const deleteEntry = async (relativePath: string): Promise<void> => {
    const cleanRel = relativePath.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
    if (!cleanRel || cleanRel === '.') {
      throw new Error('禁止删除工作区根目录')
    }
    const authStore = useAuthStore()
    if (!authStore.isUiPreviewMode && runtimeBridge.isElectronRuntimeAvailable()) {
      await runtimeBridge.invoke({
        type: 'workspace:delete-entry',
        relativePath: cleanRel,
      })
    }
    const affected = openTabs.value
      .map((t) => t.relativePath)
      .filter((p) => p === cleanRel || p.startsWith(`${cleanRel}/`))
    for (const p of affected) {
      closeTab(p)
    }
    expandedLazyDirs.delete(cleanRel)
    if (!authStore.isUiPreviewMode && runtimeBridge.isElectronRuntimeAvailable()) {
      await Promise.all([refreshTree(), refreshGitStatus()])
    } else {
      const removeFromList = (list: WorkspaceTreeNode[]): WorkspaceTreeNode[] =>
        list
          .filter((n) => n.relativePath !== cleanRel)
          .map((n) =>
            n.children ? { ...n, children: removeFromList(n.children) } : n,
          )
      fileTree.value = removeFromList(fileTree.value)
      allWorkspaceFiles.value = allWorkspaceFiles.value.filter(
        (p) => p !== cleanRel && !p.startsWith(`${cleanRel}/`),
      )
    }
  }

  /**
   * 在系统资源管理器中定位工作区内的本地文件或目录
   */
  const revealEntryInExplorer = async (relativePath: string): Promise<void> => {
    if (isRemoteWorkspace.value || !workspaceRoot.value) {
      throw new Error('仅支持在系统资源管理器中定位本地文件')
    }
    if (!window.erjCodeAPI?.revealInFolder) {
      throw new Error('当前环境不支持打开系统资源管理器')
    }
    const sep = workspaceRoot.value.includes('\\') ? '\\' : '/'
    const cleanRoot = workspaceRoot.value.replace(/[\\/]+$/, '')
    const cleanRel = relativePath.replace(/^[\\/]+/, '').replace(/[\\/]+/g, sep)
    const absPath = cleanRel ? `${cleanRoot}${sep}${cleanRel}` : cleanRoot
    const res = await window.erjCodeAPI.revealInFolder(absPath)
    if (!res.opened) {
      throw new Error(res.error || '无法在文件资源管理器中打开')
    }
  }

  /**
   * 调用当前激活的大模型根据真实 Git diff 生成单行中文 Conventional Commit 提交说明
   */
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
    refreshTree,
    expandDirectoryNode,
    refreshGitStatus,
    refreshGitBranches,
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
    openFile,
    openFileByReference,
    updateTabContent,
    saveTab,
    closeTab,
    setTabViewMode,
    handleAgentDiskChange,
    acceptDiskConflict,
    dismissDiskConflict,
    reloadOpenTabFromDisk,
    searchWorkspaceText,
    searchWorkspaceSymbols,
    stageFiles,
    commitChanges,
    createEntry,
    renameEntry,
    deleteEntry,
    revealEntryInExplorer,
    generateAiCommitMessage,
    hydratePreviewWorkspace,
    resetWorkspaceState,
  }
})
