import type { ComputedRef, Ref } from 'vue'
import type {
  FileDiffRecord,
  WorkspaceSearchMatch,
  WorkspaceSymbolMatch,
  WorkspaceTreeNode,
} from '../../../electron/ipc/protocol'
import { PREVIEW_FILE_CONTENTS } from '@/demo/preview-fixtures'
import { runtimeBridge } from '@/services/runtime-bridge'
import { useAuthStore } from '../auth'
import {
  type EditorRevealTarget,
  type FileOpenLocation,
  type OpenEditorTab,
  findTreeNode,
} from './project-storage'

export interface WorkspaceEditorDeps {
  workspaceRoot: Ref<string>
  isRemoteWorkspace: ComputedRef<boolean>
  fileTree: Ref<WorkspaceTreeNode[]>
  treeLoading: Ref<boolean>
  allWorkspaceFiles: Ref<string[]>
  expandedLazyDirs: Set<string>
  openTabs: Ref<OpenEditorTab[]>
  activeTabPath: Ref<string>
  pendingReveal: Ref<EditorRevealTarget | null>
  refreshGitStatus: () => Promise<void>
}

/**
 * 构建目录树懒加载、代码检索、编辑器标签页读写与文件 CRUD 动作集
 */
export function createWorkspaceEditorActions(deps: WorkspaceEditorDeps) {
  const {
    workspaceRoot,
    isRemoteWorkspace,
    fileTree,
    treeLoading,
    allWorkspaceFiles,
    expandedLazyDirs,
    openTabs,
    activeTabPath,
    pendingReveal,
    refreshGitStatus,
  } = deps

  let revealSeq = 0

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
      closeTab(relativePath)
    }
  }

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
        const nextName = cleanNew.includes('/')
          ? cleanNew.slice(cleanNew.lastIndexOf('/') + 1)
          : cleanNew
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
          .map((n) => (n.children ? { ...n, children: removeFromList(n.children) } : n))
      fileTree.value = removeFromList(fileTree.value)
      allWorkspaceFiles.value = allWorkspaceFiles.value.filter(
        (p) => p !== cleanRel && !p.startsWith(`${cleanRel}/`),
      )
    }
  }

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

  return {
    expandDirectoryNode,
    refreshTree,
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
    searchWorkspaceSymbols,
    searchWorkspaceText,
    createEntry,
    renameEntry,
    deleteEntry,
    revealEntryInExplorer,
  }
}
