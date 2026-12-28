import type {
  ChatCreditChargeSummary,
  CodeCompletionUsage,
} from '@erj/shared'
import type { CloudRagCitationItem } from './cloud-telemetry.types'
import type { SessionWorktreeBinding } from './workspace-git.types'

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
 * Agent 运行模式：自主编码 / 架构规划（只读） / 快速问答（只读）
 */
export type AgentExecutionMode = 'agent' | 'plan' | 'ask'

/**
 * 本地执行权限档位：严格确认 / 受控审批 / Turbo（完全访问）
 */
export type ExecutionPermissionMode = 'strict' | 'balanced' | 'turbo'

/**
 * OS 级命令执行沙箱模式
 */
export type SandboxExecutionMode = 'off' | 'workspace-write' | 'docker'

/**
 * 项目持久化权限规则快照（对应 <workspaceRoot>/.erj/permissions.local.json）
 */
export interface PersistedPermissionRulesSnapshot {
  scope: 'workspace' | 'global'
  displayPath: string
  allow: string[]
  deny: string[]
  updatedAt?: number
}

/**
 * 宿主机 OS 沙箱与 Docker 隔离能力探活结果
 */
export interface OsSandboxCapabilitiesView {
  platform: string
  recommendedBackend:
    | 'windows-job-isolation'
    | 'macos-seatbelt'
    | 'linux-bwrap'
    | 'docker'
    | 'none'
  workspaceWriteAvailable: boolean
  workspaceWriteBackendLabel: string
  dockerAvailable: boolean
  defaultDockerImage: string
  notes: string[]
}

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
 * 内置调试浏览器截屏元数据（previewDataUrl 仅在运行态存在，会话落盘自动剥离）
 */
export interface LocalBrowserScreenshotMeta {
  attachmentFileName: string
  name: string
  mimeType: LocalImageMimeType
  sizeBytes: number
  width: number
  height: number
  url?: string
  previewDataUrl?: string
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
  /** 待审批步骤可一键持久化至 .erj/permissions.local.json 的推荐允许规则 */
  suggestedAllowRule?: string
  /** 工具输出经 SecretRedactor 自动打码的敏感项数量 */
  redactedSecretCount?: number
  changedFilePath?: string
  additions?: number
  deletions?: number
  /** 当 run_command 转为后台异步/守护任务时绑定的任务 ID */
  backgroundTaskId?: string
  /** 后台任务是否仍处于运行态（用于 UI 展示实时状态与一键终止入口） */
  backgroundTaskRunning?: boolean
  /** 当前会话内置受控调试浏览器是否处于活跃状态 */
  browserSessionActive?: boolean
  /** 内置受控调试浏览器窗口当前是否可见 */
  browserWindowVisible?: boolean
  /** browser_screenshot 捕获并落盘的页面截图元数据 */
  browserScreenshot?: LocalBrowserScreenshotMeta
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
 * 上下文压缩摘要元数据（记录触发方式、自定义聚焦指令与压缩前原始备份定位）
 */
export interface CompactedDigestMeta {
  reason: 'manual' | 'auto'
  focus?: string
  compressedMessageCount: number
  backupFileName?: string
  restoredFiles?: string[]
  restoredPlanSummary?: string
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
  /** 本轮累计计费 Token 用量（跨步总和，供成本与遥测展示） */
  usage?: CodeCompletionUsage | null
  /** 本轮最后一次 LLM 调用的真实上下文窗口快照（防跨轮累加虚高） */
  contextWindowUsage?: CodeCompletionUsage | null
  charge?: ChatCreditChargeSummary | null
  mode?: AgentExecutionMode
  modelId?: string
  proposedPlan?: ProposedExecutionPlan | null
  compactedDigest?: boolean
  compactedMeta?: CompactedDigestMeta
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
