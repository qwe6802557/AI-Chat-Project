import type {
  ChatCreditChargeSummary,
  CodeCompletionUsage,
  SharedBrandLogoInfo,
  SharedBrandPresetSummary,
  SharedBrandPresetsResponse,
  SharedCodeMemoryRecallResponse,
  SharedCoreProfile,
  SharedDailyMemoryPage,
  SharedKnowledgeBaseSummary,
  SharedKnowledgeChunkContext,
  SharedKnowledgeDocumentSummary,
  SharedMemoryCategory,
  SharedMemoryItem,
  SharedMemorySource,
  SharedPptStylePreference,
  SharedPresentationEditorData,
  SharedPresentationSlidesSummary,
  SharedPresentationSummary,
  SharedPresentationThemeId,
  SharedPresentationThemeSummary,
  SharedRagChunkHit,
  UserCreditsSnapshot,
} from '@erj/shared'

export type {
  SharedBrandLogoInfo,
  SharedBrandPresetSummary,
  SharedBrandPresetsResponse,
  SharedCodeMemoryRecallResponse,
  SharedCoreProfile,
  SharedDailyMemoryPage,
  SharedKnowledgeBaseSummary,
  SharedKnowledgeChunkContext,
  SharedKnowledgeDocumentSummary,
  SharedMemoryCategory,
  SharedMemoryItem,
  SharedMemorySource,
  SharedPptStylePreference,
  SharedPresentationEditorData,
  SharedPresentationSlidesSummary,
  SharedPresentationSummary,
  SharedPresentationThemeId,
  SharedPresentationThemeSummary,
  SharedRagChunkHit,
}

/**
 * 插件中心用户级偏好（控制显式插件开关与 PPT 默认视觉风格）
 */
export interface PluginPrefsState {
  enabledPluginIds: string[]
  pptStyle: SharedPptStylePreference
  updatedAt: number
}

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

/**
 * 结构化架构规划蓝图（Plan 模式产出，支持一键批准交接至 Agent 执行）
 */
export interface ProposedExecutionPlan {
  summary: string
  targetFiles: string[]
  steps: string[]
  verificationCommand?: string
  status: 'pending' | 'executing' | 'completed'
}

/**
 * 扩展上下文引用载荷（支持 @file / @folder / @symbol / @diff / @terminal / @mcp-resource / @kb）
 */
export type ContextMentionKind =
  | 'file'
  | 'folder'
  | 'symbol'
  | 'diff'
  | 'terminal'
  | 'mcp-resource'
  | 'kb'

export interface ContextMentionPayload {
  kind: ContextMentionKind
  label: string
  value: string
  inlineContent?: string
}

/**
 * 工作区级云端知识库绑定与记忆策略配置（存于 <userData>/workspace-cloud-prefs.json）
 */
export interface WorkspaceCloudPrefs {
  workspaceRoot: string
  boundKnowledgeBaseIds: string[]
  memoryAutoRecall: boolean
  memoryAutoExtract: boolean
  includeGlobalChatMemory: boolean
  updatedAt: number
}

/**
 * 对话流内联溯源与分屏预览使用的云端 RAG 命中切片结构
 */
export interface CloudRagCitationItem {
  chunkId: string
  documentId: string
  documentTitle: string
  knowledgeBaseId: string
  knowledgeBaseName: string
  chunkIndex: number
  content: string
  score: number
  hitSource: string
  highlights?: Array<{ start: number; end: number }>
  pageNumber?: number | null
}

/**
 * Agent 运行模式：自主编码 / 架构规划（只读） / 快速问答（只读）
 */
export type AgentExecutionMode = 'agent' | 'plan' | 'ask'

/**
 * 本地执行权限档位：严格确认 / 受控审批 / Turbo（完全访问）
 */
export type ExecutionPermissionMode = 'strict' | 'balanced' | 'turbo'

/**
 * 用户自有 OpenAI 兼容 API Key (BYOK) 推理路由配置
 */
export interface ByokProviderConfig {
  enabled: boolean
  baseUrl: string
  apiKey: string
  modelId: string
}

/**
 * MCP 传输协议类型（显式区分三类协议，禁止隐式降级）
 */
export type McpTransportType = 'stdio' | 'streamable-http' | 'sse'

/**
 * 本地持久化 MCP 服务配置
 */
export interface McpServerConfig {
  id: string
  name: string
  transport: McpTransportType
  command?: string
  args?: string[]
  env?: Record<string, string>
  cwd?: string
  url?: string
  headers?: Record<string, string>
  enabled: boolean
  autoApproveReadOnly?: boolean
  timeoutMs?: number
}

export type McpServerSaveInput = Omit<McpServerConfig, 'id'> & { id?: string }

/**
 * MCP 工具注解提示（遵循协议规范，仅作为行为提示而非安全保证）
 */
export interface McpToolAnnotations {
  title?: string
  readOnlyHint?: boolean
  destructiveHint?: boolean
  idempotentHint?: boolean
  openWorldHint?: boolean
}

/**
 * MCP 动态发现并桥接至 ToolRegistryService 的工具描述符
 */
export interface McpToolDescriptor {
  qualifiedName: string
  serverId: string
  serverName: string
  originalName: string
  title: string
  description: string
  inputSchema: Record<string, unknown>
  annotations?: McpToolAnnotations
}

/**
 * MCP 服务端声明能力摘要
 */
export interface McpServerCapabilitiesSummary {
  tools: boolean
  resources: boolean
  prompts: boolean
  logging: boolean
}

/**
 * MCP 固定资源元数据描述符
 */
export interface McpResourceDescriptor {
  serverId: string
  serverName: string
  uri: string
  name: string
  title?: string
  description?: string
  mimeType?: string
  size?: number
}

/**
 * MCP URI 模板资源元数据描述符
 */
export interface McpResourceTemplateDescriptor {
  serverId: string
  serverName: string
  uriTemplate: string
  name: string
  title?: string
  description?: string
  mimeType?: string
}

/**
 * MCP 单条资源读取结果块
 */
export interface McpResourceContentItem {
  uri: string
  mimeType?: string
  text?: string
  isBinary?: boolean
  byteLength?: number
  truncated?: boolean
}

/**
 * MCP 资源按需读取返回结果
 */
export interface McpResourceContentResult {
  serverId: string
  serverName: string
  uri: string
  items: McpResourceContentItem[]
}

/**
 * MCP 提示词模板参数定义
 */
export interface McpPromptArgumentDescriptor {
  name: string
  description?: string
  required?: boolean
}

/**
 * MCP 提示词模板元数据描述符
 */
export interface McpPromptDescriptor {
  serverId: string
  serverName: string
  name: string
  title?: string
  description?: string
  arguments: McpPromptArgumentDescriptor[]
}

/**
 * MCP 提示词渲染消息项与聚合结果
 */
export interface McpPromptRenderedMessage {
  role: 'user' | 'assistant'
  text: string
}

export interface McpPromptRenderedResult {
  serverId: string
  serverName: string
  name: string
  description?: string
  messages: McpPromptRenderedMessage[]
  combinedText: string
}

/**
 * MCP 结构化运行日志条目
 */
export type McpLogLevel = 'debug' | 'info' | 'warn' | 'error'
export type McpLogSource = 'lifecycle' | 'rpc' | 'protocol' | 'stderr'

export interface McpLogEntry {
  id: string
  timestamp: number
  serverId: string
  serverName: string
  level: McpLogLevel
  source: McpLogSource
  message: string
  detail?: string
  durationMs?: number
}

/**
 * MCP 服务实时运行状态快照
 */
export interface McpServerRuntimeState {
  config: McpServerConfig
  status: 'disconnected' | 'connecting' | 'connected' | 'error'
  error?: string
  protocolVersion?: string
  serverInfo?: {
    name?: string
    version?: string
  }
  capabilities?: McpServerCapabilitiesSummary
  tools: McpToolDescriptor[]
  resources: McpResourceDescriptor[]
  resourceTemplates: McpResourceTemplateDescriptor[]
  prompts: McpPromptDescriptor[]
  stderrTail: string[]
  connectedAt?: number
}

/**
 * 渐进式技能作用域与发现元数据
 */
export type SkillScope = 'workspace' | 'global'

export interface DiscoveredSkillSummary {
  name: string
  description: string
  scope: SkillScope
  relativePath: string
  mode?: AgentExecutionMode
  tags?: string[]
  resourceFiles: string[]
}

export interface SkillDiagnostic {
  relativePath: string
  scope: SkillScope
  reason: string
}

export interface SkillCatalogSnapshot {
  workspaceRoot: string
  skills: DiscoveredSkillSummary[]
  diagnostics: SkillDiagnostic[]
}

export interface SkillDetailResult {
  summary: DiscoveredSkillSummary
  body: string
  resourceFiles: string[]
}

/**
 * 分层作用域规则引擎（Rules）元数据与持久化契约
 */
export type RuleScope = 'workspace' | 'global'
export type RuleTriggerMode = 'always_on' | 'glob' | 'manual'

export interface DiscoveredRuleSummary {
  /** 全局唯一稳定标识（scope:relativePath 归一化） */
  id: string
  name: string
  title: string
  description: string
  scope: RuleScope
  trigger: RuleTriggerMode
  globs: string[]
  relativePath: string
  enabled: boolean
  /** 兼容根目录 AGENTS.md/CLAUDE.md 或只读外部规则目录时为 true */
  readonly: boolean
  legacy?: boolean
  charCount: number
}

export interface RuleDiagnostic {
  relativePath: string
  scope: RuleScope
  reason: string
}

export interface RuleCatalogSnapshot {
  workspaceRoot: string
  rules: DiscoveredRuleSummary[]
  diagnostics: RuleDiagnostic[]
  totalEnabledAlwaysChars: number
}

export interface RuleDetailResult {
  summary: DiscoveredRuleSummary
  body: string
  rawContent: string
}

export interface RuleSaveInput {
  /** 更新已有可写规则时传入原 id */
  id?: string
  scope: RuleScope
  fileName: string
  title: string
  description: string
  trigger: RuleTriggerMode
  globs?: string[]
  body: string
}

/**
 * 工具生命周期 Hooks 引擎元数据、工作区信任指纹与执行轨迹契约
 */
export type HookEventType = 'SessionStart' | 'PreToolUse' | 'PostToolUse' | 'Stop'
export type HookScope = 'global' | 'workspace'
export type HookExecutionStatus = 'passed' | 'blocked' | 'error' | 'timeout'

export interface HookDefinition {
  id: string
  name: string
  event: HookEventType
  scope: HookScope
  enabled: boolean
  /** 仅 PreToolUse / PostToolUse 生效：正则或竖线分隔工具名（如 edit_file|write_file，空或 * 匹配全部） */
  toolMatcher?: string
  /** 可选路径 Glob 过滤（仅针对含路径参数的工具生效） */
  pathGlob?: string
  command: string
  timeoutMs?: number
  /** 超时或非阻断异常时是否放行（默认 true，false 表示安全闭合阻断） */
  failOpen?: boolean
  description?: string
}

export type HookSaveInput = Omit<HookDefinition, 'id'> & { id?: string }

export interface WorkspaceHookTrustState {
  workspaceRoot: string
  hasWorkspaceHooks: boolean
  trusted: boolean
  configHash: string
  pendingHooks: HookDefinition[]
}

export interface HookDiagnostic {
  scope: HookScope
  sourcePath: string
  reason: string
}

export interface HookCatalogSnapshot {
  workspaceRoot: string
  globalHooks: HookDefinition[]
  workspaceHooks: HookDefinition[]
  trustState: WorkspaceHookTrustState
  diagnostics: HookDiagnostic[]
}

export interface HookExecutionLogEntry {
  id: string
  timestamp: number
  event: HookEventType
  hookId: string
  hookName: string
  scope: HookScope
  sessionId?: string
  toolName?: string
  targetPath?: string
  status: HookExecutionStatus
  exitCode?: number
  durationMs: number
  stdout?: string
  stderr?: string
  reason?: string
}

export interface HookDryRunInput {
  hookId: string
  toolName?: string
  targetPath?: string
  sampleArgs?: Record<string, unknown>
}

/**
 * 工具调用风险级别与权限决策
 */
export type ToolRiskLevel = 'low' | 'medium' | 'high' | 'critical'
export type PermissionDecision = 'auto' | 'ask' | 'deny'

/**
 * 子代理委派运行模式：只读探索 / 独立 Worktree 隔离写入
 */
export type SubagentMode = 'research' | 'worker'

/**
 * 子代理内部单步工具轨迹
 */
export interface SubagentChildStep {
  id: string
  name: string
  title: string
  status: 'calling' | 'executing' | 'success' | 'error' | 'rejected'
  summary?: string
  durationMs?: number
  changedFilePath?: string
}

/**
 * 挂载于父工具步骤的子代理执行实时快照
 */
export interface SubagentExecutionSnapshot {
  subagentId: string
  role: string
  task: string
  mode: SubagentMode
  status: 'running' | 'done' | 'error' | 'stopped'
  currentStep: number
  maxSteps: number
  worktreeBranch?: string
  worktreePath?: string
  changedFiles?: string[]
  childSteps: SubagentChildStep[]
  usage?: CodeCompletionUsage | null
  error?: string
}

/**
 * Runtime 当前活跃运行中的会话快照（供多会话并发状态对账）
 */
export interface ActiveAgentRunSnapshot {
  sessionId: string
  workspaceRoot: string
  executionWorkspaceRoot: string
  mode: AgentExecutionMode
  status: 'running' | 'awaiting_approval'
  currentStep: number
  startedAt: number
  hasPendingApproval: boolean
}

/**
 * 本地工具调用进度项
 */
export interface LocalToolStep {
  id: string
  name: string
  title: string
  status:
    | 'calling'
    | 'pending_approval'
    | 'executing'
    | 'success'
    | 'error'
    | 'rejected'
  args: Record<string, unknown>
  summary?: string
  outputPreview?: string
  error?: string
  durationMs?: number
  riskLevel?: ToolRiskLevel
  riskReason?: string
  approvalId?: string
  changedFilePath?: string
  additions?: number
  deletions?: number
  source?: 'builtin' | 'mcp' | 'skill' | 'subagent' | 'hook' | 'cloud'
  serverId?: string
  serverName?: string
  originalToolName?: string
  mcpReadOnlyHint?: boolean
  subagent?: SubagentExecutionSnapshot
  cloudCitations?: CloudRagCitationItem[]
}

/**
 * Checkpoint 文件差异快照
 */
export interface FileDiffRecord {
  turnId: string
  filePath: string
  relativePath: string
  existedBefore: boolean
  beforeContent: string
  afterContent: string
  additions: number
  deletions: number
  patch: string
  updatedAt: number
}

/**
 * 助手消息时间线分段（支持多轮思考过程、旁白文本与工具调用批按真实发生顺序交错呈现）
 * - reasoning 段记录单轮推理正文与独立生命周期状态，避免跨轮思考回流至顶部
 * - text 段存储该阶段的 Markdown 旁白/正文
 * - tools 段仅引用对应 LocalToolStep 的 id 列表，步骤详情以 msg.toolSteps 为唯一事实源
 */
export type LocalAgentSegment =
  | {
      id: string
      kind: 'reasoning'
      content: string
      status?: 'thinking' | 'done' | 'stopped'
    }
  | {
      id: string
      kind: 'text'
      content: string
    }
  | {
      id: string
      kind: 'tools'
      stepIds: string[]
    }

/**
 * 本地图片附件来源与允许的 MIME 类型
 */
export type LocalImageAttachmentSource = 'paste' | 'drop' | 'picker' | 'workspace'
export type LocalImageMimeType =
  | 'image/png'
  | 'image/jpeg'
  | 'image/webp'
  | 'image/gif'

/**
 * 会话持久化与消息渲染用的轻量图片元数据（previewDataUrl 仅在内存运行态存在，落盘会话 JSON 自动剥离）
 */
export interface LocalImageAttachmentMeta {
  id: string
  name: string
  mimeType: LocalImageMimeType
  sizeBytes: number
  width: number
  height: number
  attachmentFileName: string
  source: LocalImageAttachmentSource
  workspaceRelativePath?: string
  previewDataUrl?: string
}

/**
 * Renderer -> Runtime 发送图片附件时的输入载荷（已由渲染端完成高保真压缩）
 */
export interface LocalImageAttachmentInput {
  id: string
  name: string
  mimeType: LocalImageMimeType
  dataBase64: string
  sizeBytes: number
  width: number
  height: number
  source: LocalImageAttachmentSource
  workspaceRelativePath?: string
}

/**
 * 读取工作区图片文件返回的原始数据载荷
 */
export interface WorkspaceImageFilePayload {
  relativePath: string
  name: string
  mimeType: LocalImageMimeType
  dataBase64: string
  sizeBytes: number
}

/**
 * 在工作区沙箱内读取通用二进制/文本文件返回的原始数据载荷
 */
export interface WorkspaceBinaryFilePayload {
  relativePath: string
  name: string
  dataBase64: string
  sizeBytes: number
}

/**
 * 通用非图片文件附件分类与来源
 */
export type LocalFileCategory =
  | 'spreadsheet'
  | 'pdf'
  | 'word'
  | 'presentation'
  | 'text'
  | 'code'
  | 'data'

export type LocalFileAttachmentSource = 'paste' | 'drop' | 'picker' | 'workspace'

/**
 * 会话持久化与消息渲染用的轻量通用文件元数据
 */
export interface LocalFileAttachmentMeta {
  id: string
  name: string
  ext: string
  mimeType: string
  category: LocalFileCategory
  sizeBytes: number
  attachmentFileName: string
  source: LocalFileAttachmentSource
  workspaceRelativePath?: string
  summaryLabel: string
  sheetNames?: string[]
  pageCount?: number
  lineCount?: number
  encoding?: string
  estimatedTokens?: number
  parseError?: string
}

/**
 * Renderer -> Runtime 发送通用文件附件时的输入载荷（桌面端优先通过 sourcePath 零拷贝落盘）
 */
export interface LocalFileAttachmentInput {
  id: string
  name: string
  mimeType?: string
  sizeBytes?: number
  source: LocalFileAttachmentSource
  sourcePath?: string
  dataBase64?: string
  workspaceRelativePath?: string
  existingSessionId?: string
  existingWorkspaceRoot?: string
  existingAttachmentFileName?: string
}

/**
 * 草稿文件轻量探测结果（用于输入舱实时展示元信息与 Token 估算）
 */
export interface DraftFileInspectionResult {
  name: string
  ext: string
  mimeType: string
  category: LocalFileCategory
  sizeBytes: number
  summaryLabel: string
  sheetNames?: string[]
  pageCount?: number
  lineCount?: number
  encoding?: string
  estimatedTokens: number
  parseError?: string
}

/**
 * 前端文件预览弹窗载荷（电子表格返回多 Sheet 表结构，文档/文本返回行切片正文）
 */
export interface LocalFilePreviewPayload {
  name: string
  ext: string
  category: LocalFileCategory
  sizeBytes: number
  summaryLabel: string
  absolutePath?: string
  encoding?: string
  kind: 'spreadsheet' | 'text'
  sheetNames?: string[]
  activeSheet?: string
  headers?: string[]
  rows?: string[][]
  totalRows?: number
  totalCols?: number
  textContent?: string
  totalLines?: number
  totalPages?: number
  truncated?: boolean
}

/**
 * Agent 处理生成并交付给用户的文件产物元数据
 */
export interface LocalGeneratedArtifact {
  id: string
  name: string
  ext: string
  category: LocalFileCategory
  sizeBytes: number
  summaryLabel: string
  absolutePath: string
  relativePath?: string
  storageFileName?: string
  createdAt: number
}

/**
 * 会话轮次消息（用于本地持久化与 UI 渲染）
 */
export interface LocalAgentMessage {
  id: string
  turnId: string
  role: 'user' | 'assistant'
  content: string
  images?: LocalImageAttachmentMeta[]
  files?: LocalFileAttachmentMeta[]
  artifacts?: LocalGeneratedArtifact[]
  reasoning?: string
  reasoningStatus?: 'thinking' | 'done' | 'stopped'
  toolSteps?: LocalToolStep[]
  segments?: LocalAgentSegment[]
  usage?: CodeCompletionUsage | null
  charge?: ChatCreditChargeSummary | null
  mode?: AgentExecutionMode
  modelId?: string
  proposedPlan?: ProposedExecutionPlan | null
  compactedDigest?: boolean
  timestamp: number
  status?: 'streaming' | 'done' | 'stopped' | 'error'
  error?: string
}

/**
 * 本地编码任务会话摘要
 */
export interface LocalSessionSummary {
  id: string
  title: string
  workspaceRoot: string
  updatedAt: number
  messageCount: number
  pinned?: boolean
  archived?: boolean
  unread?: boolean
  worktree?: SessionWorktreeBinding
}

/**
 * 本地编码任务会话详情
 */
export interface LocalSessionDetail extends LocalSessionSummary {
  messages: LocalAgentMessage[]
}

/**
 * SSH 远程主机配置、连接状态、TOFU 指纹与日志契约
 */
export type SshHostSource = 'app' | 'ssh-config'
export type SshAuthMode = 'key-only' | 'interactive'
export type SshAuthPromptKind = 'password' | 'passphrase' | 'verification' | 'other'
export type SshConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'disconnected'
  | 'error'

export type SshConnectStage =
  | 'connecting'
  | 'probing_node'
  | 'uploading_agent'
  | 'starting_agent'
  | 'ready'

export type SshConnectErrorCode =
  | 'ssh_missing'
  | 'host_key_unknown'
  | 'host_key_changed'
  | 'node_missing'
  | 'auth_failed'
  | 'auth_cancelled'
  | 'connect_failed'

export interface SshHostConfig {
  id: string
  label: string
  hostName: string
  port: number
  user: string
  identityFile?: string
  proxyJump?: string
  nodePath?: string
  defaultPath?: string
  authMode?: SshAuthMode
  source: SshHostSource
  sshConfigAlias?: string
  recentPaths: string[]
  lastConnectedAt?: number
}

export interface SshHostSaveInput {
  id?: string
  label: string
  hostName?: string
  port?: number
  user?: string
  identityFile?: string
  proxyJump?: string
  nodePath?: string
  defaultPath?: string
  authMode?: SshAuthMode
  source?: SshHostSource
}

export interface SshAuthPromptPayload {
  requestId: string
  hostId: string
  hostLabel: string
  prompt: string
  kind: SshAuthPromptKind
  echo: boolean
  stepIndex?: number
  allowEmpty?: boolean
}

export interface SshHostKeyFingerprint {
  keyType: string
  bits?: number
  fingerprint: string
}

export interface SshConnectFailureDetails {
  hostName?: string
  port?: number
  token?: string
  fingerprints?: SshHostKeyFingerprint[]
  viaProxyJump?: boolean
  proxyAlias?: string
  offendingLocation?: string
  removeCommand?: string
  detectedNodeVersion?: string
  probedPaths?: string[]
  installHint?: string
  rawStderr?: string
}

export interface SshHostView {
  config: SshHostConfig
  status: SshConnectionStatus
  stage?: SshConnectStage
  error?: string
  errorCode?: SshConnectErrorCode
  failureDetails?: SshConnectFailureDetails
  nodeVersion?: string
  remotePlatform?: string
  remoteArch?: string
  remoteHomedir?: string
  rttMs?: number
  connectedAt?: number
  activeRunCount: number
}

export type SshConnectResult =
  | { ok: true; host: SshHostView }
  | {
      ok: false
      code: SshConnectErrorCode
      message: string
      details?: SshConnectFailureDetails
      host: SshHostView
    }

export interface SshHostListResult {
  hosts: SshHostView[]
  sshBinary: string | null
  sshConfigPath: string
}

export interface SshRemoteDirEntry {
  name: string
  path: string
  isHidden: boolean
  isSymlink: boolean
}

export interface SshRemoteDirListResult {
  hostId: string
  currentPath: string
  parentPath: string | null
  homedir: string
  entries: SshRemoteDirEntry[]
}

export type SshLogLevel = 'info' | 'warn' | 'error' | 'debug'
export type SshLogSource = 'lifecycle' | 'bootstrap' | 'stderr' | 'rpc'

export interface SshLogEntry {
  id: string
  timestamp: number
  hostId: string
  hostLabel: string
  level: SshLogLevel
  source: SshLogSource
  message: string
  detail?: string
}

/**
 * Renderer -> Runtime 请求协议
 */
export type RuntimeRequest =
  | { id: string; type: 'workspace:set-root'; rootPath: string }
  | { id: string; type: 'workspace:list-tree'; relativePath?: string; maxDepth?: number }
  | { id: string; type: 'workspace:list-files'; query?: string; maxResults?: number }
  | {
      id: string
      type: 'workspace:resolve-file'
      rawPath: string
      hintPaths?: string[]
    }
  | { id: string; type: 'workspace:read-file'; relativePath: string }
  | { id: string; type: 'workspace:read-image-file'; relativePath: string }
  | {
      id: string
      type: 'workspace:write-file'
      relativePath: string
      content: string
    }
  | {
      id: string
      type: 'workspace:create-entry'
      entryType: 'file' | 'directory'
      relativePath: string
    }
  | {
      id: string
      type: 'workspace:rename-entry'
      oldRelativePath: string
      newRelativePath: string
    }
  | {
      id: string
      type: 'workspace:delete-entry'
      relativePath: string
    }
  | { id: string; type: 'workspace:git-status' }
  | { id: string; type: 'workspace:git-branches' }
  | { id: string; type: 'workspace:git-checkout'; branch: string; create?: boolean }
  | { id: string; type: 'workspace:search-text'; query: string; maxResults?: number }
  | { id: string; type: 'workspace:search-symbols'; query: string; maxResults?: number }
  | { id: string; type: 'workspace:git-stage'; paths: string[]; stage: boolean }
  | { id: string; type: 'workspace:git-discard'; paths: string[] }
  | { id: string; type: 'workspace:git-commit'; message: string }
  | {
      id: string
      type: 'workspace:generate-commit-message'
      apiBaseUrl: string
      jwtToken: string
      userId?: string
      modelId: string
      byokConfig?: {
        enabled: boolean
        baseUrl: string
        apiKey: string
        modelId: string
      }
    }
  | {
      id: string
      type: 'workspace:git-file-diff'
      relativePath: string
      scope?: GitDiffScope
    }
  | { id: string; type: 'workspace:git-log'; limit?: number }
  | { id: string; type: 'workspace:git-commit-files'; hash: string }
  | {
      id: string
      type: 'workspace:git-commit-file-diff'
      hash: string
      relativePath: string
    }
  | { id: string; type: 'workspace:git-fetch' }
  | { id: string; type: 'workspace:git-pull' }
  | { id: string; type: 'workspace:git-push' }
  | { id: string; type: 'workspace:git-worktree-list' }
  | {
      id: string
      type: 'workspace:git-worktree-create'
      branch: string
      baseBranch?: string
      copyEnvFiles?: boolean
    }
  | {
      id: string
      type: 'workspace:git-worktree-merge'
      worktreePath: string
      targetBranch: string
      strategy: GitWorktreeMergeStrategy
      commitMessage?: string
      cleanupAfterMerge?: boolean
    }
  | {
      id: string
      type: 'workspace:git-worktree-remove'
      worktreePath: string
      deleteBranch?: boolean
      forceRemove?: boolean
    }
  | {
      id: string
      type: 'agent:start-run'
      sessionId: string
      standalone?: boolean
      sessionWorkspaceRoot?: string
      executionWorkspaceRoot?: string
      worktree?: SessionWorktreeBinding
      prompt: string
      modelId: string
      mode: AgentExecutionMode
      apiBaseUrl: string
      jwtToken: string
      userId?: string
      byokConfig?: ByokProviderConfig
      mentionedFiles?: string[]
      contextMentions?: ContextMentionPayload[]
      images?: LocalImageAttachmentInput[]
      files?: LocalFileAttachmentInput[]
      activatedSkills?: string[]
      manualRuleIds?: string[]
      activeEditorPath?: string
      approvedPlan?: ProposedExecutionPlan
      enablePostEditDiagnostics?: boolean
      customDiagnosticsCommand?: string
      permissionMode?: ExecutionPermissionMode
      requireEditApproval?: boolean
      trustReadonlyCommands?: boolean
    }
  | { id: string; type: 'agent:list-active-runs' }
  | {
      id: string
      type: 'agent:compact-session'
      sessionId: string
      sessionWorkspaceRoot?: string
      apiBaseUrl: string
      jwtToken: string
      userId?: string
      modelId: string
      byokConfig?: ByokProviderConfig
    }
  | { id: string; type: 'agent:stop-run'; sessionId: string }
  | { id: string; type: 'agent:steer-run'; sessionId: string; message: string }
  | {
      id: string
      type: 'agent:decide-approval'
      approvalId: string
      decision: 'approved' | 'rejected'
      trustReadonlyCommands?: boolean
      trustMcpServerId?: string
    }
  | { id: string; type: 'agent:list-sessions' }
  | { id: string; type: 'agent:list-all-sessions'; workspaceRoots: string[] }
  | {
      id: string
      type: 'agent:toggle-pin-session'
      workspaceRoot: string
      sessionId: string
    }
  | {
      id: string
      type: 'agent:rename-session'
      workspaceRoot: string
      sessionId: string
      title: string
    }
  | {
      id: string
      type: 'agent:set-session-unread'
      workspaceRoot: string
      sessionId: string
      unread: boolean
    }
  | {
      id: string
      type: 'agent:set-session-archived'
      workspaceRoot: string
      sessionId: string
      archived: boolean
    }
  | {
      id: string
      type: 'agent:fork-session'
      workspaceRoot: string
      sessionId: string
      title?: string
      worktree?: SessionWorktreeBinding
    }
  | {
      id: string
      type: 'agent:get-session-path'
      workspaceRoot: string
      sessionId: string
    }
  | {
      id: string
      type: 'agent:rewind-session'
      workspaceRoot: string
      sessionId: string
      targetMessageId: string
    }
  | {
      id: string
      type: 'agent:load-session'
      sessionId: string
      workspaceRoot?: string
    }
  | {
      id: string
      type: 'agent:delete-session'
      sessionId: string
      workspaceRoot?: string
    }
  | {
      id: string
      type: 'session:read-attachment'
      workspaceRoot?: string
      sessionId: string
      attachmentFileName: string
      mimeType?: LocalImageMimeType
    }
  | {
      id: string
      type: 'file:inspect-draft'
      sourcePath?: string
      name?: string
      dataBase64?: string
      workspaceRelativePath?: string
    }
  | {
      id: string
      type: 'session:read-file-preview'
      workspaceRoot?: string
      sessionId?: string
      attachmentFileName?: string
      sourcePath?: string
      dataBase64?: string
      workspaceRelativePath?: string
      name?: string
      sheet?: string
      maxRows?: number
      maxLines?: number
    }
  | {
      id: string
      type: 'agent:mark-worktree-cleaned'
      workspaceRoot: string
      worktreePath: string
    }
  | { id: string; type: 'checkpoint:get-turn-diffs'; turnIds: string[] }
  | { id: string; type: 'checkpoint:revert-file'; turnId: string; relativePath: string }
  | { id: string; type: 'checkpoint:revert-turn'; turnId: string }
  | { id: string; type: 'terminal:create'; cols?: number; rows?: number }
  | { id: string; type: 'terminal:write'; terminalId: string; data: string }
  | {
      id: string
      type: 'terminal:resize'
      terminalId: string
      cols: number
      rows: number
    }
  | { id: string; type: 'terminal:kill'; terminalId: string }
  | { id: string; type: 'mcp:list-servers' }
  | { id: string; type: 'mcp:save-server'; config: McpServerSaveInput }
  | { id: string; type: 'mcp:remove-server'; serverId: string }
  | { id: string; type: 'mcp:toggle-server'; serverId: string; enabled: boolean }
  | { id: string; type: 'mcp:reconnect-server'; serverId: string }
  | { id: string; type: 'mcp:import-json'; rawJson: string }
  | { id: string; type: 'mcp:read-resource'; serverId: string; uri: string }
  | {
      id: string
      type: 'mcp:get-prompt'
      serverId: string
      name: string
      arguments?: Record<string, string>
    }
  | { id: string; type: 'mcp:refresh-capabilities'; serverId: string }
  | { id: string; type: 'mcp:list-logs'; serverId?: string; limit?: number }
  | { id: string; type: 'mcp:clear-logs'; serverId?: string }
  | {
      id: string
      type: 'mcp:export-logs'
      serverId?: string
      format: 'text' | 'jsonl'
    }
  | { id: string; type: 'skills:list' }
  | { id: string; type: 'skills:refresh' }
  | { id: string; type: 'skills:read'; name: string; resourcePath?: string }
  | { id: string; type: 'rules:list' }
  | { id: string; type: 'rules:refresh' }
  | { id: string; type: 'rules:read'; ruleId: string }
  | { id: string; type: 'rules:save'; input: RuleSaveInput }
  | { id: string; type: 'rules:delete'; ruleId: string }
  | { id: string; type: 'rules:toggle'; ruleId: string; enabled: boolean }
  | { id: string; type: 'rules:test-glob'; patterns: string[]; samplePath: string }
  | { id: string; type: 'hooks:list' }
  | { id: string; type: 'hooks:refresh' }
  | { id: string; type: 'hooks:save'; input: HookSaveInput }
  | { id: string; type: 'hooks:delete'; hookId: string; scope: HookScope }
  | { id: string; type: 'hooks:toggle'; hookId: string; scope: HookScope; enabled: boolean }
  | { id: string; type: 'hooks:trust-workspace' }
  | { id: string; type: 'hooks:dry-run'; input: HookDryRunInput }
  | { id: string; type: 'hooks:list-logs'; limit?: number }
  | { id: string; type: 'hooks:clear-logs' }
  | { id: string; type: 'ssh:list-hosts' }
  | { id: string; type: 'ssh:save-host'; input: SshHostSaveInput }
  | { id: string; type: 'ssh:delete-host'; hostId: string }
  | { id: string; type: 'ssh:connect'; hostId: string; interactive?: boolean }
  | { id: string; type: 'ssh:auth-respond'; requestId: string; value: string | null }
  | { id: string; type: 'ssh:trust-host-key'; hostId: string; token: string }
  | { id: string; type: 'ssh:disconnect'; hostId: string }
  | { id: string; type: 'ssh:ping'; hostId: string }
  | {
      id: string
      type: 'ssh:list-remote-dirs'
      hostId: string
      targetPath?: string
      includeHidden?: boolean
    }
  | { id: string; type: 'ssh:list-logs'; hostId?: string; limit?: number }
  | { id: string; type: 'ssh:clear-logs'; hostId?: string }
  | { id: string; type: 'cloud:set-auth'; apiBaseUrl: string; jwtToken: string }
  | { id: string; type: 'cloud:get-workspace-prefs'; workspaceRoot?: string }
  | {
      id: string
      type: 'cloud:update-workspace-prefs'
      workspaceRoot?: string
      patch: Partial<Omit<WorkspaceCloudPrefs, 'workspaceRoot' | 'updatedAt'>>
    }
  | { id: string; type: 'cloud:list-knowledge-bases' }
  | { id: string; type: 'cloud:list-knowledge-documents'; kbId: string }
  | {
      id: string
      type: 'cloud:search-knowledge-bases'
      query: string
      knowledgeBaseIds?: string[]
      documentIds?: string[]
      limit?: number
      mode?: 'hybrid' | 'dense' | 'sparse'
    }
  | { id: string; type: 'cloud:get-chunk-context'; chunkId: string; window?: number }
  | { id: string; type: 'cloud:get-memory-profile' }
  | {
      id: string
      type: 'cloud:update-memory-profile'
      rawSummary?: string
      preferences?: Record<string, unknown>
      facts?: Record<string, unknown>
    }
  | {
      id: string
      type: 'cloud:list-daily-memories'
      workspaceRoot?: string
      standalone?: boolean
      scopeMode?: 'workspace' | 'code' | 'all'
      keyword?: string
      category?: SharedMemoryCategory
      page?: number
      limit?: number
    }
  | {
      id: string
      type: 'cloud:create-daily-memory'
      workspaceRoot?: string
      standalone?: boolean
      category: SharedMemoryCategory
      content: string
      source?: SharedMemorySource
    }
  | { id: string; type: 'cloud:delete-daily-memory'; memoryId: string }
  | { id: string; type: 'cloud:distill-memory' }
  | {
      id: string
      type: 'cloud:extract-session-memory'
      sessionId: string
      workspaceRoot?: string
      standalone?: boolean
      immediate?: boolean
    }
  | { id: string; type: 'plugins:get-prefs' }
  | {
      id: string
      type: 'plugins:update-prefs'
      patch: {
        enabledPluginIds?: string[]
        pptStyle?: SharedPptStylePreference
      }
    }
  | { id: string; type: 'ppt:list-themes' }
  | { id: string; type: 'ppt:list'; limit?: number }
  | { id: string; type: 'ppt:delete'; presentationId: string }
  | {
      id: string
      type: 'ppt:retheme'
      presentationId: string
      payload: {
        theme: SharedPresentationThemeId
        customAccentHex?: string | null
        brandLogoId?: string | null
        brandName?: string | null
      }
    }
  | { id: string; type: 'ppt:get-editor-data'; presentationId: string }
  | {
      id: string
      type: 'ppt:edit-slides'
      presentationId: string
      payload: {
        title?: string
        subtitle?: string
        slides: Array<{
          sourceIndex: number
          title: string
          subtitle?: string
          kicker?: string
          bullets?: string[]
          takeaway?: string
          sourceNote?: string
          quoteAuthor?: string
          visualCaption?: string
          speakerNotes?: string
        }>
      }
    }
  | { id: string; type: 'ppt:get-slides-summary'; presentationId: string }
  | {
      id: string
      type: 'ppt:revisual'
      presentationId: string
      payload: {
        slideIndex: number
        action: 'regenerate' | 'upload' | 'remove'
        visualPrompt?: string
        visualCaption?: string
        providerPreference?: 'auto' | 'zhipu' | 'siliconflow'
        fileBase64?: string
        fileName?: string
        mimeType?: string
      }
    }
  | { id: string; type: 'ppt:list-brand-presets' }
  | {
      id: string
      type: 'ppt:create-brand-preset'
      payload: {
        name: string
        theme?: SharedPresentationThemeId | null
        customAccentHex?: string | null
        brandName?: string | null
        logoId?: string | null
        isDefault?: boolean
      }
    }
  | {
      id: string
      type: 'ppt:update-brand-preset'
      presetId: string
      payload: {
        name?: string
        theme?: SharedPresentationThemeId | null
        customAccentHex?: string | null
        brandName?: string | null
        logoId?: string | null
        isDefault?: boolean
      }
    }
  | { id: string; type: 'ppt:delete-brand-preset'; presetId: string }
  | {
      id: string
      type: 'ppt:upload-brand-logo'
      fileBase64: string
      fileName: string
      mimeType: string
      scope?: 'current' | 'preset'
    }
  | { id: string; type: 'ppt:delete-brand-logo' }
  | { id: string; type: 'telemetry:query'; filter: TelemetryQueryFilter }
  | {
      id: string
      type: 'telemetry:export'
      filter: TelemetryQueryFilter
      format: TelemetryExportFormat
    }
  | { id: string; type: 'telemetry:clear'; accountScope?: string }

export type TelemetrySource = 'cloud' | 'byok'
export type TelemetryStatus = 'success' | 'error' | 'stopped'
export type TelemetryExportFormat = 'csv' | 'jsonl'

export interface TelemetryExportResult {
  fileName: string
  mimeType: string
  content: string
  count: number
}

export interface TelemetryClearResult {
  removedCount: number
  remainingCount: number
}
export type TelemetryTimeRange =
  | 'session'
  | 'today'
  | '24h'
  | 'yesterday'
  | 'week'
  | 'month'
  | '7d'
  | '30d'
  | 'all'

/**
 * 单步 LLM 调用遥测事件记录（本地 JSONL 持久化，零后端迁移）
 */
export interface TelemetryEventRecord {
  id: string
  timestamp: number
  /** 账号与节点隔离键（normalizedApiBaseUrl::userId，兼容无此字段的历史记录） */
  accountScope?: string
  sessionId: string
  sessionTitle: string
  /** 会话所属工作区根目录（独立会话为空字符串） */
  workspaceRoot?: string
  /** 项目展示名（独立会话默认为「未归属项目」） */
  projectName?: string
  turnId: string
  stepIndex: number
  modelId: string
  source: TelemetrySource
  status: TelemetryStatus
  durationMs: number
  ttftMs: number | null
  outputTokensPerSec: number | null
  promptTokens: number
  completionTokens: number
  cachedPromptTokens: number
  totalTokens: number
  creditsCharged: number | null
  finishReason: string | null
  errorMessage: string | null
  retried: boolean
  failoverFromModelId: string | null
}

export interface TelemetryQueryFilter {
  range: TelemetryTimeRange
  activeSessionId?: string
  accountScope?: string
  source?: 'all' | TelemetrySource
  projectKey?: string
  modelId?: string
  sessionId?: string
  status?: 'all' | TelemetryStatus
  search?: string
  limit?: number
}

export interface TelemetrySparklinePoint {
  label: string
  requests: number
  tokens: number
  credits: number
}

export interface TelemetryHeatmapBucket {
  key: string
  label: string
  startMs: number
  endMs: number
  requests: number
  tokens: number
  credits: number
}

export interface TelemetryModelHealthRow {
  modelId: string
  totalRequests: number
  successCount: number
  errorCount: number
  successRate: number
  slots: TelemetryStatus[]
}

export interface TelemetryDistributionItem {
  modelId: string
  value: number
  share: number
}

export interface TelemetryProjectSlot {
  label: string
  requests: number
  tokens: number
  credits: number
}

/**
 * 按项目聚合的用量统计与 24 槽活动条
 */
export interface TelemetryProjectStatRow {
  key: string
  name: string
  workspaceRoot: string
  requests: number
  tokens: number
  credits: number
  tokenShare: number
  requestShare: number
  creditShare: number
  slots: TelemetryProjectSlot[]
}

/**
 * 按模型聚合的性能与消耗明细表行
 */
export interface TelemetryModelStatRow {
  modelId: string
  requests: number
  retryCount: number
  tokens: number
  cacheHitRate: number
  credits: number
  avgTtftMs: number | null
  avgTokensPerSec: number | null
  peakTokensPerSec: number | null
}

export interface TelemetrySnapshot {
  summary: {
    totalRequests: number
    successRequests: number
    errorRequests: number
    stoppedRequests: number
    retryCount: number
    totalTokens: number
    totalPromptTokens: number
    totalCompletionTokens: number
    totalCachedPromptTokens: number
    cacheHitRate: number
    totalCredits: number
    avgCreditsPerRequest: number
    cloudCredits: number
    byokTokens: number
    windowStartMs: number | null
    windowEndMs: number | null
  }
  sparklines: TelemetrySparklinePoint[]
  heatmap: TelemetryHeatmapBucket[]
  modelHealth: TelemetryModelHealthRow[]
  tokenDistribution: TelemetryDistributionItem[]
  creditDistribution: TelemetryDistributionItem[]
  projectStats: TelemetryProjectStatRow[]
  modelStats: TelemetryModelStatRow[]
  events: TelemetryEventRecord[]
  filteredEventsTotal: number
  errorEvents: TelemetryEventRecord[]
  filteredErrorEventsTotal: number
  facets: {
    projects: Array<{ key: string; name: string }>
    models: string[]
    sessions: Array<{ id: string; title: string }>
  }
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown
  ? Omit<T, K>
  : never

/**
 * 分布式 Omit，保留联合类型各分支的专属字段用于 Renderer RPC 调用
 */
export type RuntimeRequestPayload = DistributiveOmit<RuntimeRequest, 'id'>

/**
 * Runtime -> Renderer 响应与主动推送事件协议
 */
export type RuntimeResponse =
  | { id: string; kind: 'response'; ok: true; data: unknown }
  | { id: string; kind: 'response'; ok: false; error: string }

export type RuntimeEvent =
  | { kind: 'event'; type: 'workspace:tree-changed'; workspaceRoot: string }
  | {
      kind: 'event'
      type: 'workspace:file-changed-by-agent'
      diff: FileDiffRecord
      sessionId?: string
      workspaceRoot?: string
    }
  | {
      kind: 'event'
      type: 'agent:run-started'
      sessionId: string
      turnId: string
      userMessage: LocalAgentMessage
      assistantMessageId: string
    }
  | {
      kind: 'event'
      type: 'agent:step-started'
      sessionId: string
      turnId: string
      stepIndex: number
    }
  | {
      kind: 'event'
      type: 'agent:reasoning-delta'
      sessionId: string
      messageId: string
      delta: string
    }
  | {
      kind: 'event'
      type: 'agent:reasoning-done'
      sessionId: string
      messageId: string
    }
  | {
      kind: 'event'
      type: 'agent:answer-delta'
      sessionId: string
      messageId: string
      delta: string
    }
  | {
      kind: 'event'
      type: 'agent:tool-step'
      sessionId: string
      messageId: string
      step: LocalToolStep
    }
  | {
      kind: 'event'
      type: 'agent:subagent-updated'
      sessionId: string
      messageId: string
      stepId: string
      subagent: SubagentExecutionSnapshot
    }
  | {
      kind: 'event'
      type: 'agent:approval-required'
      sessionId: string
      messageId: string
      step: LocalToolStep
    }
  | {
      kind: 'event'
      type: 'agent:credits-updated'
      creditsSnapshot: UserCreditsSnapshot
      charge?: ChatCreditChargeSummary | null
    }
  | {
      kind: 'event'
      type: 'agent:artifact-created'
      sessionId: string
      messageId: string
      artifact: LocalGeneratedArtifact
    }
  | {
      kind: 'event'
      type: 'agent:run-finished'
      sessionId: string
      messageId: string
      status: 'done' | 'stopped' | 'error' | 'max_steps_reached'
      error?: string
      usage?: CodeCompletionUsage | null
      proposedPlan?: ProposedExecutionPlan | null
      cleanedContent?: string
      segments?: LocalAgentSegment[]
    }
  | {
      kind: 'event'
      type: 'terminal:data'
      terminalId: string
      data: string
    }
  | {
      kind: 'event'
      type: 'terminal:exit'
      terminalId: string
      exitCode: number
    }
  | {
      kind: 'event'
      type: 'mcp:state-changed'
      servers: McpServerRuntimeState[]
    }
  | {
      kind: 'event'
      type: 'mcp:logs-appended'
      entries: McpLogEntry[]
    }
  | {
      kind: 'event'
      type: 'skills:catalog-changed'
      catalog: SkillCatalogSnapshot
    }
  | {
      kind: 'event'
      type: 'rules:catalog-changed'
      catalog: RuleCatalogSnapshot
    }
  | {
      kind: 'event'
      type: 'hooks:catalog-changed'
      catalog: HookCatalogSnapshot
    }
  | {
      kind: 'event'
      type: 'hooks:logs-appended'
      entries: HookExecutionLogEntry[]
    }
  | {
      kind: 'event'
      type: 'ssh:hosts-changed'
      hosts: SshHostView[]
    }
  | {
      kind: 'event'
      type: 'ssh:host-state-changed'
      host: SshHostView
    }
  | {
      kind: 'event'
      type: 'ssh:logs-appended'
      entries: SshLogEntry[]
    }
  | {
      kind: 'event'
      type: 'ssh:auth-prompt'
      prompt: SshAuthPromptPayload
    }
  | {
      kind: 'event'
      type: 'ssh:auth-prompt-closed'
      requestId: string
    }
  | {
      kind: 'event'
      type: 'cloud:memory-extracted'
      sessionId: string
      queued: boolean
      extractedCount?: number
    }
  | {
      kind: 'event'
      type: 'ppt:generated'
      presentation: SharedPresentationSummary
      sessionId?: string
    }
  | {
      kind: 'event'
      type: 'telemetry:recorded'
      record: TelemetryEventRecord
    }

export type RuntimeOutgoingMessage = RuntimeResponse | RuntimeEvent
