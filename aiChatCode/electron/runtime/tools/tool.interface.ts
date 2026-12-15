import type { CodeToolDefinition } from '@erj/shared'
import type { FileDiffRecord } from '../../ipc/protocol'
import type { CheckpointService } from '../checkpoint/checkpoint.service'
import type { WorkspaceGuard } from '../security/workspace-guard'
import type { SkillRegistryService } from '../skills/skill-registry.service'
import type { TerminalManagerService } from '../terminal/terminal-manager.service'

/**
 * 本地工具执行上下文
 */
export interface LocalToolContext {
  turnId: string
  workspaceGuard: WorkspaceGuard
  checkpointService: CheckpointService
  terminalManager: TerminalManagerService
  skillRegistry?: SkillRegistryService
  abortSignal: AbortSignal
  onFileChanged?: (diff: FileDiffRecord) => void
  onCommandOutput?: (chunk: string) => void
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
  readonly source?: 'builtin' | 'mcp' | 'skill'
  readonly mcpMeta?: BridgedMcpToolMeta
  readonly definition: CodeToolDefinition
  execute: (
    args: Record<string, unknown>,
    ctx: LocalToolContext,
  ) => Promise<LocalToolResult>
}
