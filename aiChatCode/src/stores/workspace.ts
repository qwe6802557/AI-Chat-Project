import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type {
  FileDiffRecord,
  WorkspaceGitBranchesResult,
  WorkspaceGitSummary,
  WorkspaceSearchMatch,
  WorkspaceSymbolMatch,
  WorkspaceTreeNode,
} from '../../electron/ipc/protocol'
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
  return raw.trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
}

function extractFolderName(raw: string): string {
  const clean = raw.trim().replace(/\\/g, '/').replace(/\/+$/, '')
  return clean.split('/').pop() || clean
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
  const recentWorkspaces = ref<string[]>(loadRecentFromStorage())
  const fileTree = ref<WorkspaceTreeNode[]>([])
  const treeLoading = ref(false)
  const gitSummary = ref<WorkspaceGitSummary>({
    isGitRepo: false,
    branch: '',
    dirtyCount: 0,
    fileStatuses: {},
    stagedPaths: [],
    unstagedPaths: [],
  })
  const gitBranches = ref<string[]>([])

  const openTabs = ref<OpenEditorTab[]>([])
  const activeTabPath = ref<string>('')
  const pendingReveal = ref<EditorRevealTarget | null>(null)
  let revealSeq = 0

  const activeTab = computed(
    () => openTabs.value.find((t) => t.relativePath === activeTabPath.value) || null,
  )

  const workspaceName = computed(() => {
    if (!workspaceRoot.value) return '未打开工作区'
    return extractFolderName(workspaceRoot.value)
  })

  const knownWorkspaces = computed<KnownWorkspaceOption[]>(() => {
    const authStore = useAuthStore()
    const candidates = [
      workspaceRoot.value,
      ...recentWorkspaces.value,
      ...(authStore.isUiPreviewMode
        ? [PREVIEW_WORKSPACE_ROOT, PREVIEW_SECONDARY_WORKSPACE_ROOT]
        : []),
    ]
    const seen = new Set<string>()
    const result: KnownWorkspaceOption[] = []
    for (const raw of candidates) {
      const clean = raw.trim()
      if (!clean) continue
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

  const openWorkspace = async (rootPath: string) => {
    const res = await runtimeBridge.invoke<{ workspaceRoot: string }>({
      type: 'workspace:set-root',
      rootPath,
    })
    workspaceRoot.value = res.workspaceRoot
    openTabs.value = []
    activeTabPath.value = ''

    const nextRecent = [
      res.workspaceRoot,
      ...recentWorkspaces.value.filter(
        (p) => normalizePathKey(p) !== normalizePathKey(res.workspaceRoot),
      ),
    ].slice(0, 8)
    recentWorkspaces.value = nextRecent
    saveRecentToStorage(nextRecent)

    await Promise.all([refreshTree(), refreshGitStatus(), refreshGitBranches()])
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

  const refreshTree = async () => {
    if (!workspaceRoot.value) return
    treeLoading.value = true
    try {
      fileTree.value = await runtimeBridge.invoke<WorkspaceTreeNode[]>({
        type: 'workspace:list-tree',
        maxDepth: 4,
      })
    } finally {
      treeLoading.value = false
    }
  }

  const refreshGitStatus = async () => {
    if (!workspaceRoot.value) return
    gitSummary.value = await runtimeBridge.invoke<WorkspaceGitSummary>({
      type: 'workspace:git-status',
    })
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
    fileTree.value = []
    gitSummary.value = {
      isGitRepo: false,
      branch: '',
      dirtyCount: 0,
      fileStatuses: {},
      stagedPaths: [],
      unstagedPaths: [],
    }
    gitBranches.value = []
    openTabs.value = []
    activeTabPath.value = ''
    pendingReveal.value = null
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
    return res.output || clean
  }

  /**
   * 根据当前变更文件与 Diff 统计生成 Conventional Commit 提交说明草稿
   */
  const generateDraftCommitMessage = (): string => {
    const diffStore = useDiffReviewStore()
    const changed = diffStore.changedFiles
    const gitPaths = Object.keys(gitSummary.value.fileStatuses)
    const primaryPath = changed[0]?.relativePath || gitPaths[0] || ''
    const segments = primaryPath.split('/').filter(Boolean)
    const scope =
      segments.length >= 2
        ? segments[segments.length - 2]
        : segments[0]?.replace(/\.[^.]+$/, '') || 'workspace'
    const fileName = segments[segments.length - 1] || 'changes'

    if (changed.length > 0) {
      const hasAddedOnly = changed.every((c) => !c.existedBefore)
      const prefix = hasAddedOnly ? 'feat' : 'fix'
      const tail =
        changed.length > 1
          ? `update ${fileName} and ${changed.length - 1} more files (+${diffStore.totalAdditions}/-${diffStore.totalDeletions})`
          : `refine ${fileName} (+${changed[0].additions}/-${changed[0].deletions})`
      return `${prefix}(${scope}): ${tail}`
    }
    if (gitPaths.length > 0) {
      return `chore(${scope}): update ${gitPaths.length} modified workspace file${gitPaths.length > 1 ? 's' : ''}`
    }
    return 'chore(workspace): sync local changes'
  }

  return {
    workspaceRoot,
    workspaceName,
    recentWorkspaces,
    knownWorkspaces,
    fileTree,
    treeLoading,
    gitSummary,
    gitBranches,
    openTabs,
    activeTabPath,
    activeTab,
    pendingReveal,
    flattenedFiles,
    flattenedFolders,
    openWorkspace,
    pickAndOpenWorkspace,
    switchWorkspaceProject,
    refreshTree,
    refreshGitStatus,
    refreshGitBranches,
    checkoutGitBranch,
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
    generateDraftCommitMessage,
    hydratePreviewWorkspace,
    resetWorkspaceState,
  }
})
