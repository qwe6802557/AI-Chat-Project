import type {
  AgentExecutionMode,
  FileDiffRecord,
  GitWorktreeCreateResult,
  HookDefinition,
  WorkspaceTreeNode,
} from '../../ipc/protocol'
import { formatSshWorkspaceUri } from '../../ipc/workspace-uri'
import type { DiagnosticsGateResult } from '../agent/diagnostics-gate.service'
import type { HookBatchOutcome, HookRunContext } from '../hooks/hook-runner.service'
import type { HookRunnerService } from '../hooks/hook-runner.service'
import type { HookStoreService } from '../hooks/hook-store.service'
import type { LocalToolResult } from '../tools/tool.interface'
import type { SshConnectionManager } from './ssh-connection.manager'

/**
 * 远端 SSH 工作区代理接口（供 AgentLoopEngine 与 SubagentRunnerService 透明调用）
 */
export interface RemoteWorkspaceDelegate {
  readonly workspaceUri: string
  readonly hostId: string
  readonly hostLabel: string
  readonly remotePath: string
  readonly osLabel: string
  executeTool: (params: {
    toolName: string
    args: Record<string, unknown>
    turnId: string
    parentMode?: AgentExecutionMode
    abortSignal: AbortSignal
    onOutput?: (chunk: string) => void
  }) => Promise<{ result: LocalToolResult; diffs: FileDiffRecord[] }>
  runDiagnostics: (
    editedRelativePaths: string[],
    abortSignal: AbortSignal,
  ) => Promise<DiagnosticsGateResult>
  runLifecycleHooks: (ctx: HookRunContext) => Promise<HookBatchOutcome>
  listTopLevelSummary: () => Promise<string>
  readFile: (relativePath: string) => Promise<{ relativePath: string; content: string }>
  writeBinaryFile: (params: {
    relativePath: string
    dataBase64: string
    turnId?: string
    summaryLabel?: string
  }) => Promise<{
    absolutePath: string
    relativePath: string
    sizeBytes: number
    diff: FileDiffRecord | null
  }>
  listDirNames: (relativePath: string) => Promise<string[]>
  getHeadDiff: () => Promise<string>
  createWorktree: (params: {
    branch: string
    baseBranch?: string
    copyEnvFiles?: boolean
  }) => Promise<GitWorktreeCreateResult>
  finalizeWorkerWorktree: (params: {
    worktreePath: string
    baseBranch?: string
    role: string
    discard?: boolean
  }) => Promise<{ outcome: 'cleaned' | 'committed' | 'kept'; commitHash?: string }>
  forRemotePath: (nextRemotePath: string) => RemoteWorkspaceDelegate
}

export function createRemoteWorkspaceDelegate(params: {
  sshManager: SshConnectionManager
  hookStore: HookStoreService
  hookRunner: HookRunnerService
  workspaceUri: string
  hostId: string
  hostLabel: string
  remotePath: string
  remotePlatform?: string
  onTurnCheckpointRecorded?: (turnId: string, hostId: string) => void
}): RemoteWorkspaceDelegate {
  const {
    sshManager,
    hookStore,
    hookRunner,
    workspaceUri,
    hostId,
    hostLabel,
    remotePath,
    remotePlatform,
    onTurnCheckpointRecorded,
  } = params

  const osLabel = `${remotePlatform === 'darwin' ? 'macOS' : 'Linux'} (bash) · SSH 远程主机 ${hostLabel}`

  return {
    workspaceUri,
    hostId,
    hostLabel,
    remotePath,
    osLabel,

    async executeTool(execParams) {
      const response = await sshManager.call<{
        result: LocalToolResult
        diffs: FileDiffRecord[]
      }>(
        hostId,
        'tool:execute',
        {
          workspaceRoot: remotePath,
          toolName: execParams.toolName,
          args: execParams.args,
          turnId: execParams.turnId,
          parentMode: execParams.parentMode,
        },
        {
          abortSignal: execParams.abortSignal,
          onOutput: execParams.onOutput,
          timeoutMs: 200_000,
        },
      )
      if (response.diffs.length > 0) {
        onTurnCheckpointRecorded?.(execParams.turnId, hostId)
      }
      return response
    },

    async runDiagnostics(editedRelativePaths, abortSignal) {
      return sshManager.call<DiagnosticsGateResult>(
        hostId,
        'diagnostics:run',
        { workspaceRoot: remotePath, editedRelativePaths },
        { abortSignal, timeoutMs: 45_000 },
      )
    },

    async runLifecycleHooks(ctx) {
      // 远程工作区仅执行本机已通过 SHA-256 信任校验的远端工作区 Hooks，跳过 Windows 本机全局 Hooks
      const trustedHooks: HookDefinition[] = hookStore.getExecutableWorkspaceHooksOnly(workspaceUri)
      const matching = trustedHooks.filter((h) => h.event === ctx.event)
      if (matching.length === 0) {
        return {
          blocked: false,
          outcomes: [],
          feedbackMessages: [],
          additionalContexts: [],
        }
      }
      const serializableCtx: Omit<HookRunContext, 'abortSignal'> = {
        event: ctx.event,
        sessionId: ctx.sessionId,
        workspaceRoot: remotePath,
        hasWorkspace: true,
        toolName: ctx.toolName,
        targetPath: ctx.targetPath,
        toolArgs: ctx.toolArgs,
        toolResult: ctx.toolResult,
      }
      const outcome = await sshManager.call<HookBatchOutcome>(
        hostId,
        'hooks:run',
        { workspaceRoot: remotePath, hooks: matching, ctx: serializableCtx },
        { abortSignal: ctx.abortSignal, timeoutMs: 70_000 },
      )
      const logs = outcome.outcomes.map((o) => o.log)
      if (logs.length > 0) {
        hookRunner.recordExternalLogs(logs)
      }
      return outcome
    },

    async listTopLevelSummary() {
      try {
        const nodes = await sshManager.call<WorkspaceTreeNode[]>(
          hostId,
          'fs:list-tree',
          { workspaceRoot: remotePath, maxDepth: 1 },
          { timeoutMs: 10_000 },
        )
        const names = nodes
          .slice(0, 40)
          .map((n) => (n.type === 'directory' ? `${n.name}/` : n.name))
        return names.join(', ') || '(空目录)'
      } catch {
        return '(无法读取目录)'
      }
    },

    async readFile(relativePath) {
      return sshManager.call<{ relativePath: string; content: string }>(
        hostId,
        'fs:read-file',
        { workspaceRoot: remotePath, relativePath },
        { timeoutMs: 15_000 },
      )
    },

    async writeBinaryFile(writeParams) {
      const response = await sshManager.call<{
        absolutePath: string
        relativePath: string
        sizeBytes: number
        diff: FileDiffRecord | null
      }>(
        hostId,
        'fs:write-binary',
        {
          workspaceRoot: remotePath,
          relativePath: writeParams.relativePath,
          dataBase64: writeParams.dataBase64,
          turnId: writeParams.turnId,
          summaryLabel: writeParams.summaryLabel,
        },
        { timeoutMs: 30_000 },
      )
      if (response.diff && writeParams.turnId) {
        onTurnCheckpointRecorded?.(writeParams.turnId, hostId)
      }
      return response
    },

    async listDirNames(relativePath) {
      const res = await sshManager.call<{ result: LocalToolResult }>(
        hostId,
        'tool:execute',
        {
          workspaceRoot: remotePath,
          toolName: 'list_dir',
          args: { path: relativePath || '.' },
          turnId: 'mention_list',
        },
        { timeoutMs: 10_000 },
      )
      if (!res.result.ok) return []
      return res.result.content
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith('['))
        .slice(0, 40)
    },

    async getHeadDiff() {
      const res = await sshManager.call<{ result: LocalToolResult }>(
        hostId,
        'tool:execute',
        {
          workspaceRoot: remotePath,
          toolName: 'git_inspect',
          args: { action: 'diff' },
          turnId: 'mention_diff',
        },
        { timeoutMs: 15_000 },
      )
      return res.result.ok ? res.result.content.slice(0, 8000) : ''
    },

    async createWorktree(wtParams) {
      const res = await sshManager.call<GitWorktreeCreateResult>(
        hostId,
        'git:worktree-create',
        {
          workspaceRoot: remotePath,
          branch: wtParams.branch,
          baseBranch: wtParams.baseBranch,
          copyEnvFiles: wtParams.copyEnvFiles,
        },
        { timeoutMs: 60_000 },
      )
      return {
        ...res,
        worktreePath: formatSshWorkspaceUri(hostId, res.worktreePath),
        parentRepoRoot: formatSshWorkspaceUri(hostId, res.parentRepoRoot),
      }
    },

    async finalizeWorkerWorktree(finParams) {
      return sshManager.call<{
        outcome: 'cleaned' | 'committed' | 'kept'
        commitHash?: string
      }>(
        hostId,
        'git:worktree-finalize-worker',
        {
          workspaceRoot: remotePath,
          worktreePath: finParams.worktreePath,
          baseBranch: finParams.baseBranch,
          role: finParams.role,
          discard: finParams.discard,
        },
        { timeoutMs: 60_000 },
      )
    },

    forRemotePath(nextRemotePath: string) {
      return createRemoteWorkspaceDelegate({
        ...params,
        remotePath: nextRemotePath,
        workspaceUri: formatSshWorkspaceUri(hostId, nextRemotePath),
      })
    },
  }
}
