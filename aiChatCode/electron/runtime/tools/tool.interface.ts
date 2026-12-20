import type { CodeToolDefinition } from '@erj/shared'
import type {
  AgentExecutionMode,
  CloudRagCitationItem,
  FileDiffRecord,
  SharedPptStylePreference,
  SharedPresentationSummary,
  SubagentExecutionSnapshot,
  SubagentMode,
} from '../../ipc/protocol'
import type { CheckpointService } from '../checkpoint/checkpoint.service'
import type { CloudSyncClient } from '../cloud/cloud-sync.client'
import type { WorkspaceGuard } from '../security/workspace-guard'
import type { SkillRegistryService } from '../skills/skill-registry.service'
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
 * 本地工具执行上下文
 */
export interface LocalToolContext {
  turnId: string
  parentMode?: AgentExecutionMode
  workspaceGuard?: WorkspaceGuard
  checkpointService: CheckpointService
  terminalManager: TerminalManagerService
  skillRegistry?: SkillRegistryService
  cloudSyncClient?: CloudSyncClient
  boundKnowledgeBaseIds?: string[]
  explicitMentionKbIds?: string[]
  explicitMentionDocIds?: string[]
  workspaceKey?: string
  includeGlobalChatMemory?: boolean
  sessionId?: string
  toolCallId?: string
  pptStyle?: SharedPptStylePreference
  abortSignal: AbortSignal
  onFileChanged?: (diff: FileDiffRecord) => void
  onCommandOutput?: (chunk: string) => void
  onPresentationGenerated?: (presentation: SharedPresentationSummary) => void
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
