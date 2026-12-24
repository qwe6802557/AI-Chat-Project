/**
 * 工作区目录树节点
 */
export interface WorkspaceTreeNode {
  name: string
  path: string
  relativePath: string
  type: 'file' | 'directory'
  hasChildren?: boolean
  children?: WorkspaceTreeNode[]
}

/**
 * 单文件 Git 增删行统计
 */
export interface GitFileLineStats {
  additions: number
  deletions: number
}

/**
 * Git 单文件状态与工作区摘要
 */
export interface WorkspaceGitSummary {
  isGitRepo: boolean
  branch: string
  upstream?: string
  ahead?: number
  behind?: number
  hasRemote?: boolean
  isWorktree?: boolean
  parentRepoRoot?: string
  dirtyCount: number
  totalAdditions?: number
  totalDeletions?: number
  fileStatuses: Record<string, string>
  fileStats?: Record<string, GitFileLineStats>
  stagedPaths?: string[]
  unstagedPaths?: string[]
}

/**
 * Git 工作区单文件对比范围
 */
export type GitDiffScope = 'head' | 'staged' | 'unstaged'

/**
 * Git 单文件完整内容对比载荷（支持工作区与历史提交只读审查）
 */
export interface GitFileDiffResult {
  relativePath: string
  scope: GitDiffScope | 'commit'
  status: string
  beforeContent: string
  afterContent: string
  additions: number
  deletions: number
  isBinary: boolean
  tooLarge: boolean
  reason?: string
  commitHash?: string
}

/**
 * Git 提交历史摘要项
 */
export interface GitCommitSummary {
  hash: string
  shortHash: string
  subject: string
  author: string
  timestamp: number
  unpushed: boolean
}

/**
 * 单次提交中的文件变更条目
 */
export interface GitCommitFileEntry {
  relativePath: string
  status: string
  additions: number
  deletions: number
}

/**
 * Git 远端同步命令返回载荷
 */
export interface GitSyncResult {
  output: string
  summary: WorkspaceGitSummary
}

/**
 * Git Worktree 列表条目
 */
export interface GitWorktreeInfo {
  path: string
  head: string
  branch: string
  isMain: boolean
  isCurrent: boolean
  isManaged: boolean
  isLocked: boolean
  prunable: boolean
}

/**
 * 创建隔离 Worktree 返回结果
 */
export interface GitWorktreeCreateResult {
  worktreePath: string
  parentRepoRoot: string
  branch: string
  baseBranch: string
  copiedEnvFiles: string[]
}

/**
 * Worktree 合并回目标分支的策略
 */
export type GitWorktreeMergeStrategy = 'squash' | 'merge'

/**
 * Worktree 回流合并冲突结构化详情（主仓已自动回滚保持洁净）
 */
export interface GitWorktreeMergeConflict {
  sourceBranch: string
  targetBranch: string
  strategy: GitWorktreeMergeStrategy
  files: string[]
  worktreePath: string
  parentRepoRoot: string
  abortedCleanly: boolean
  isRemote?: boolean
}

/**
 * Worktree 回流合并结果（成功提交或结构化冲突回滚）
 */
export type GitWorktreeMergeResult =
  | {
      merged: true
      targetBranch: string
      sourceBranch: string
      strategy: GitWorktreeMergeStrategy
      commitHash: string
      cleanedUp: boolean
      parentRepoRoot: string
    }
  | {
      merged: false
      targetBranch: string
      sourceBranch: string
      strategy: GitWorktreeMergeStrategy
      cleanedUp: false
      parentRepoRoot: string
      conflict: GitWorktreeMergeConflict
      message: string
    }

/**
 * 绑定至会话的 Worktree 隔离元数据（会话本体仍归属父仓库桶）
 */
export interface SessionWorktreeBinding {
  worktreePath: string
  parentWorkspaceRoot: string
  branch: string
  baseBranch: string
  createdAt: number
  cleanedAt?: number
}

/**
 * 工作区本地 Git 分支列表结果
 */
export interface WorkspaceGitBranchesResult {
  isGitRepo: boolean
  current: string
  branches: string[]
}

/**
 * 工作区全文代码检索命中项
 */
export interface WorkspaceSearchMatch {
  relativePath: string
  line: number
  preview: string
}

/**
 * 工作区代码符号定义检索命中项（供 @symbol 快速引用）
 */
export interface WorkspaceSymbolMatch {
  name: string
  kind: 'function' | 'class' | 'interface' | 'type' | 'const'
  relativePath: string
  line: number
  preview: string
}
