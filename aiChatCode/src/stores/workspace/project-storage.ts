import type {
  FileDiffRecord,
  WorkspaceGitSummary,
  WorkspaceTreeNode,
} from '../../../electron/ipc/protocol'
import {
  extractWorkspaceDisplayInfo,
  normalizeWorkspaceKey,
} from '../../../electron/ipc/workspace-uri'

export const RECENT_WORKSPACES_KEY = 'erj_code_recent_workspaces'
export const PINNED_PROJECTS_KEY = 'erj_code_pinned_projects'
export const HIDDEN_PROJECTS_KEY = 'erj_code_hidden_projects'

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

export interface KnownWorkspaceOption {
  rootPath: string
  name: string
}

export function createEmptyGitSummary(): WorkspaceGitSummary {
  return {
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
}

export function loadStringListFromStorage(storageKey: string): string[] {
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

export function loadRecentFromStorage(): string[] {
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

export function saveRecentToStorage(list: string[]): void {
  try {
    localStorage.setItem(RECENT_WORKSPACES_KEY, JSON.stringify(list.slice(0, 8)))
  } catch {
    // 忽略存储异常
  }
}

export function normalizePathKey(raw: string): string {
  return normalizeWorkspaceKey(raw, { caseInsensitiveLocal: true })
}

export function extractFolderName(raw: string): string {
  return extractWorkspaceDisplayInfo(raw).name
}

const SAFE_BRANCH_INPUT_RE = /^[A-Za-z0-9._/-]{1,120}$/

export function assertValidBranchInput(raw: string): string {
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

export function findTreeNode(
  nodes: WorkspaceTreeNode[],
  relativePath: string,
): WorkspaceTreeNode | null {
  for (const node of nodes) {
    if (node.relativePath === relativePath) return node
    if (node.children?.length) {
      const hit = findTreeNode(node.children, relativePath)
      if (hit) return hit
    }
  }
  return null
}
