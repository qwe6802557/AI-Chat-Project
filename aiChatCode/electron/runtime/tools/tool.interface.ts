import type { CodeToolDefinition } from '@erj/shared'
import type {
  AgentExecutionMode,
  CloudRagCitationItem,
  FileDiffRecord,
  LocalBrowserScreenshotMeta,
  LocalGeneratedArtifact,
  LocalImageMimeType,
  SharedPptStylePreference,
  SharedPresentationSummary,
  SubagentExecutionSnapshot,
  SubagentMode,
} from '../../ipc/protocol'
import type { IBrowserController } from '../browser/browser-bridge.types'
import type { CheckpointService } from '../checkpoint/checkpoint.service'
import type { CloudSyncClient } from '../cloud/cloud-sync.client'
import type { SandboxExecutionConfig } from '../security/os-sandbox.service'
import type { WorkspaceGuard } from '../security/workspace-guard'
import type { SkillRegistryService } from '../skills/skill-registry.service'
import type { BackgroundTaskManagerService } from '../terminal/background-task.manager'
import type { TerminalManagerService } from '../terminal/terminal-manager.service'

/**
 * 委派子代理调用入参
 */
export interface SubagentDelegateInput {
  role: string
  task: string
  mode: SubagentMode
  maxSteps?: number
  worktreeBranch?: string
}

/**
 * 委派子代理执行结果
 */
export interface SubagentDelegateResult {
  ok: boolean
  summary: string
  content: string
  snapshot: SubagentExecutionSnapshot
}

/**
 * 工具层注入的本地附件解析与产物导出抽象（通过接口解耦，避免远端 SSH 单文件产物引入解析依赖）
 */
export interface ILocalFileAttachmentService {
  isStructuredDocumentPath(filePath: string): boolean
  readAttachmentSlice(params: {
    fileId: string
    sheet?: string
    startRow?: number
    endRow?: number
    columns?: string[]
    startPage?: number
    endPage?: number
    startLine?: number
    endLine?: number
    query?: string
    summarizeColumn?: string
  }): Promise<{ ok: boolean; summary: string; content: string }>
  readStructuredWorkspaceDocument(
    filePath: string,
    displayName: string,
    params?: {
      sheet?: string
      startRow?: number
      endRow?: number
      startPage?: number
      endPage?: number
      startLine?: number
      endLine?: number
      query?: string
    },
  ): Promise<{ summary: string; content: string }>
  exportArtifact(params: {
    fileName: string
    format: 'xlsx' | 'csv' | 'txt' | 'md' | 'json'
    content?: string
    sheets?: Array<{
      name: string
      headers: string[]
      rows: Array<Array<string | number | boolean | null | undefined>>
    }>
    workspaceRelativePath?: string
  }): Promise<LocalGeneratedArtifact>
}

/**
 * 工具层注入的 MCP 工具按需延迟发现服务抽象
 */
export interface IMcpToolDiscoveryService {
  discover(params: {
    query?: string
    serverName?: string
    toolNames?: string[]
    limit?: number
  }): Promise<{ ok: boolean; summary: string; content: string }>
}

/**
 * 工具捕获并回流给视觉模型的图像观察载荷
 */
export interface LocalToolVisionImagePayload {
  dataUrl: string
  mimeType: LocalImageMimeType
  width: number
  height: number
  url: string
  title?: string
  name: string
}

/**
 * 本地工具执行上下文
 */
export interface LocalToolContext {
  turnId: string
  parentMode?: AgentExecutionMode
  workspaceGuard?: WorkspaceGuard
  checkpointService: CheckpointService
  terminalManager: TerminalManagerService
  backgroundTaskManager?: BackgroundTaskManagerService
  browserController?: IBrowserController
  modelSupportsVision?: boolean
  saveBrowserScreenshot?: (input: {
    name: string
    mimeType: LocalImageMimeType
    dataBase64: string
    width: number
    height: number
    url: string
  }) => Promise<{ attachmentFileName: string } | null>
  skillRegistry?: SkillRegistryService
  cloudSyncClient?: CloudSyncClient
  fileAttachmentService?: ILocalFileAttachmentService
  mcpDiscoveryService?: IMcpToolDiscoveryService
  boundKnowledgeBaseIds?: string[]
  explicitMentionKbIds?: string[]
  explicitMentionDocIds?: string[]
  workspaceKey?: string
  includeGlobalChatMemory?: boolean
  sessionId?: string
  /** 当前运行会话 ID（不要求 UUID 格式，供后台任务隔离归属） */
  runtimeSessionId?: string
  toolCallId?: string
  sandboxConfig?: SandboxExecutionConfig
  pptStyle?: SharedPptStylePreference
  abortSignal: AbortSignal
  onFileChanged?: (diff: FileDiffRecord) => void
  onCommandOutput?: (chunk: string, backgroundTaskId?: string) => void
  onPresentationGenerated?: (presentation: SharedPresentationSummary) => void
  onArtifactCreated?: (artifact: LocalGeneratedArtifact) => void
  delegateSubagent?: (input: SubagentDelegateInput) => Promise<SubagentDelegateResult>
}

/**
 * 断言工具执行上下文已绑定授权工作区，供工作区专属内置工具收窄类型并防止空指针越界
 */
export function requireWorkspaceGuard(ctx: LocalToolContext): WorkspaceGuard {
  if (!ctx.workspaceGuard) {
    throw new Error('当前会话未关联本地项目工作区，无法执行该工作区工具')
  }
  return ctx.workspaceGuard
}

/**
 * 本地工具执行返回值
 */
export interface LocalToolResult {
  ok: boolean
  summary: string
  content: string
  changedFilePath?: string
  additions?: number
  deletions?: number
  backgroundTaskId?: string
  backgroundTaskRunning?: boolean
  browserSessionActive?: boolean
  browserWindowVisible?: boolean
  browserScreenshot?: LocalBrowserScreenshotMeta
  visionImage?: LocalToolVisionImagePayload
  subagent?: SubagentExecutionSnapshot
  cloudCitations?: CloudRagCitationItem[]
}

/**
 * 动态 MCP 工具附带元数据（用于权限评估与 UI 溯源展示）
 */
export interface BridgedMcpToolMeta {
  serverId: string
  serverName: string
  originalName: string
  readOnlyHint: boolean
  destructiveHint: boolean
  autoApproveReadOnly: boolean
}

/**
 * 本地编码工具统一契约
 */
export interface ILocalTool {
  readonly name: string
  readonly title: string
  readonly readonly: boolean
  readonly source?: 'builtin' | 'mcp' | 'skill' | 'subagent' | 'cloud'
  readonly mcpMeta?: BridgedMcpToolMeta
  readonly definition: CodeToolDefinition
  execute: (
    args: Record<string, unknown>,
    ctx: LocalToolContext,
  ) => Promise<LocalToolResult>
}
