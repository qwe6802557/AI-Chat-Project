import { randomUUID } from 'node:crypto'
import type {
  GitWorktreeCreateResult,
  GitWorktreeInfo,
  GitWorktreeMergeResult,
  RuntimeRequest,
  WorkspaceGitSummary,
} from '../../ipc/protocol'
import {
  extractWorkspaceDisplayInfo,
  formatSshWorkspaceUri,
  isSshWorkspaceUri,
  parseSshWorkspaceUri,
} from '../../ipc/workspace-uri'
import { buildTelemetryAccountScope, runTrackedStreamCompletion } from '../agent/llm-telemetry'
import { normalizePathKey } from '../git/git-exec'
import { ErjCloudGatewayProvider } from '../llm/cloud-gateway.provider'
import { OpenAiByokProvider } from '../llm/openai-byok.provider'
import { WorkspaceGuard } from '../security/workspace-guard'
import { NOT_HANDLED, type RuntimeContext } from './runtime-context'

function mapRemoteGitSummary(hostId: string, summary: WorkspaceGitSummary): WorkspaceGitSummary {
  if (!summary.parentRepoRoot || isSshWorkspaceUri(summary.parentRepoRoot)) {
    return summary
  }
  return {
    ...summary,
    parentRepoRoot: formatSshWorkspaceUri(hostId, summary.parentRepoRoot),
  }
}

function extractRemoteWorktreePath(hostId: string, rawPath: string): string {
  const trimmed = rawPath.trim()
  if (!isSshWorkspaceUri(trimmed)) {
    throw new Error(`远端 Worktree 路径必须为 ssh:// URI: ${rawPath}`)
  }
  const parsed = parseSshWorkspaceUri(trimmed)!
  if (parsed.hostId.toLowerCase() !== hostId.toLowerCase()) {
    throw new Error(`禁止跨 SSH 主机操作 Worktree（当前 ${hostId}，目标 ${parsed.hostId}）`)
  }
  return parsed.remotePath
}

function sanitizeCommitMessageOutput(raw: string): string {
  const stripped = raw
    .replace(/^```[\w-]*\s*/i, '')
    .replace(/```$/i, '')
    .trim()
  const firstLine =
    stripped
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.length > 0) || ''
  return firstLine.replace(/^["'`]+|["'`]+$/g, '').trim()
}

/**
 * Git 状态、分支、暂存/提交、AI 提交拟稿、差异历史、远端同步与 Worktree RPC 处理器
 */
export function handleGitWorktreeRequest(
  req: RuntimeRequest,
  ctx: RuntimeContext,
): Promise<unknown> | typeof NOT_HANDLED {
  switch (req.type) {
    case 'workspace:git-status':
      return (async () => {
        if (ctx.activeRemoteTarget) {
          const summary = await ctx.sshManager.call<WorkspaceGitSummary>(
            ctx.activeRemoteTarget.hostId,
            'git:status',
            { workspaceRoot: ctx.activeRemoteTarget.remotePath },
          )
          return mapRemoteGitSummary(ctx.activeRemoteTarget.hostId, summary)
        }
        return ctx.gitWorkspaceService.getStatus(ctx.requireGuard().getRoot())
      })()

    case 'workspace:git-branches':
      return (async () => {
        if (ctx.activeRemoteTarget) {
          return ctx.sshManager.call(ctx.activeRemoteTarget.hostId, 'git:branches', {
            workspaceRoot: ctx.activeRemoteTarget.remotePath,
          })
        }
        return ctx.gitWorkspaceService.getBranches(ctx.requireGuard().getRoot())
      })()

    case 'workspace:git-checkout':
      return (async () => {
        if (ctx.activeRemoteTarget) {
          const summary = await ctx.sshManager.call<WorkspaceGitSummary>(
            ctx.activeRemoteTarget.hostId,
            'git:checkout',
            {
              workspaceRoot: ctx.activeRemoteTarget.remotePath,
              branch: req.branch,
              create: req.create,
            },
          )
          return mapRemoteGitSummary(ctx.activeRemoteTarget.hostId, summary)
        }
        return ctx.gitWorkspaceService.checkoutBranch(
          ctx.requireGuard().getRoot(),
          req.branch,
          req.create,
        )
      })()

    case 'workspace:git-stage':
      return (async () => {
        if (ctx.activeRemoteTarget) {
          const summary = await ctx.sshManager.call<WorkspaceGitSummary>(
            ctx.activeRemoteTarget.hostId,
            'git:stage',
            {
              workspaceRoot: ctx.activeRemoteTarget.remotePath,
              paths: req.paths,
              stage: req.stage,
            },
          )
          return mapRemoteGitSummary(ctx.activeRemoteTarget.hostId, summary)
        }
        const guard = ctx.requireGuard()
        const safeRelPaths = req.paths.map(
          (p) => guard.resolveSafePath(p, { allowSensitive: true }).relativePath,
        )
        return ctx.gitWorkspaceService.stageFiles(guard.getRoot(), safeRelPaths, req.stage)
      })()

    case 'workspace:git-discard':
      return (async () => {
        if (ctx.activeRemoteTarget) {
          const summary = await ctx.sshManager.call<WorkspaceGitSummary>(
            ctx.activeRemoteTarget.hostId,
            'git:discard',
            {
              workspaceRoot: ctx.activeRemoteTarget.remotePath,
              paths: req.paths,
            },
          )
          return mapRemoteGitSummary(ctx.activeRemoteTarget.hostId, summary)
        }
        const guard = ctx.requireGuard()
        const safeRelPaths = req.paths.map(
          (p) => guard.resolveSafePath(p, { allowSensitive: true }).relativePath,
        )
        return ctx.gitWorkspaceService.discardFiles(guard.getRoot(), safeRelPaths)
      })()

    case 'workspace:git-commit':
      return (async () => {
        if (ctx.activeRemoteTarget) {
          const summary = await ctx.sshManager.call<WorkspaceGitSummary>(
            ctx.activeRemoteTarget.hostId,
            'git:commit',
            {
              workspaceRoot: ctx.activeRemoteTarget.remotePath,
              message: req.message,
            },
          )
          return mapRemoteGitSummary(ctx.activeRemoteTarget.hostId, summary)
        }
        return ctx.gitWorkspaceService.commit(ctx.requireGuard().getRoot(), req.message)
      })()

    case 'workspace:generate-commit-message':
      return (async () => {
        const useByok = Boolean(req.byokConfig?.enabled)
        if (!useByok && !req.jwtToken?.trim()) {
          throw new Error('请先登录账号或启用 BYOK 模型后再使用 AI 拟稿')
        }
        const effectiveModelId =
          useByok && req.byokConfig?.modelId?.trim()
            ? req.byokConfig.modelId.trim()
            : req.modelId?.trim()
        if (!effectiveModelId) {
          throw new Error('请先选择用于 AI 拟稿的模型')
        }
        const draftCtx = ctx.activeRemoteTarget
          ? await ctx.sshManager.call<{
              scope: 'staged' | 'working-tree'
              filePaths: string[]
              statText: string
              diffText: string
            }>(ctx.activeRemoteTarget.hostId, 'git:commit-draft-context', {
              workspaceRoot: ctx.activeRemoteTarget.remotePath,
            })
          : await ctx.gitWorkspaceService.getCommitDraftContext(ctx.requireGuard().getRoot())

        const provider = useByok
          ? new OpenAiByokProvider(
              req.byokConfig?.baseUrl || '',
              req.byokConfig?.apiKey || '',
            )
          : new ErjCloudGatewayProvider(req.apiBaseUrl, req.jwtToken)

        const abortController = new AbortController()
        const timeoutHandle = setTimeout(() => abortController.abort(), 30_000)
        const draftReqId = `cg_cmt_${randomUUID().replace(/-/g, '').slice(0, 20)}`
        const wsRoot = ctx.getActiveWorkspaceIdentifier()
        try {
          const res = await runTrackedStreamCompletion({
            provider,
            request: {
              model: effectiveModelId,
              clientRequestId: draftReqId,
              maxTokens: 120,
              messages: [
                {
                  role: 'system',
                  content:
                    '你是资深工程师。请根据提供的 Git 变更生成一条简洁准确的中文 Conventional Commit 提交信息（格式：<type>(<scope>): <中文摘要>）。仅输出单行文本，不要包含代码块、引号、前缀说明或句号。',
                },
                {
                  role: 'user',
                  content: `变更范围: ${draftCtx.scope === 'staged' ? '暂存区' : '工作区'}\n文件列表:\n${draftCtx.statText}\n\nDiff 摘要:\n${draftCtx.diffText || '(无文本 diff，仅文件状态变更)'}`,
                },
              ],
            },
            abortSignal: abortController.signal,
            telemetry: {
              id: `tel_${draftReqId.slice(3)}`,
              accountScope: buildTelemetryAccountScope(req.apiBaseUrl, req.userId),
              sessionId: 'git-commit-draft',
              sessionTitle: 'Git 提交拟稿',
              workspaceRoot: wsRoot,
              projectName: wsRoot
                ? extractWorkspaceDisplayInfo(wsRoot).name || '未归属项目'
                : '未归属项目',
              turnId: `turn_${draftReqId.slice(3)}`,
              stepIndex: 1,
              onTelemetryEvent: ctx.recordAndBroadcastTelemetry,
            },
          })
          const messageText = sanitizeCommitMessageOutput(res.answer)
          if (!messageText) {
            throw new Error('模型未返回有效的提交说明，请重试或手动输入')
          }
          return { message: messageText }
        } finally {
          clearTimeout(timeoutHandle)
        }
      })()

    case 'workspace:git-file-diff':
      return (async () => {
        if (ctx.activeRemoteTarget) {
          return ctx.sshManager.call(ctx.activeRemoteTarget.hostId, 'git:file-diff', {
            workspaceRoot: ctx.activeRemoteTarget.remotePath,
            relativePath: req.relativePath,
            scope: req.scope,
          })
        }
        const guard = ctx.requireGuard()
        const safeRelPath = guard.resolveSafePath(req.relativePath, {
          allowSensitive: true,
        }).relativePath
        return ctx.gitWorkspaceService.getFileDiff(guard.getRoot(), safeRelPath, req.scope)
      })()

    case 'workspace:git-log':
      return (async () => {
        if (ctx.activeRemoteTarget) {
          return ctx.sshManager.call(ctx.activeRemoteTarget.hostId, 'git:log', {
            workspaceRoot: ctx.activeRemoteTarget.remotePath,
            limit: req.limit,
          })
        }
        return ctx.gitWorkspaceService.getLog(ctx.requireGuard().getRoot(), req.limit)
      })()

    case 'workspace:git-commit-files':
      return (async () => {
        if (ctx.activeRemoteTarget) {
          return ctx.sshManager.call(ctx.activeRemoteTarget.hostId, 'git:commit-files', {
            workspaceRoot: ctx.activeRemoteTarget.remotePath,
            hash: req.hash,
          })
        }
        return ctx.gitWorkspaceService.getCommitFiles(ctx.requireGuard().getRoot(), req.hash)
      })()

    case 'workspace:git-commit-file-diff':
      return (async () => {
        if (ctx.activeRemoteTarget) {
          return ctx.sshManager.call(ctx.activeRemoteTarget.hostId, 'git:commit-file-diff', {
            workspaceRoot: ctx.activeRemoteTarget.remotePath,
            hash: req.hash,
            relativePath: req.relativePath,
          })
        }
        const guard = ctx.requireGuard()
        const safeRelPath = guard.resolveSafePath(req.relativePath, {
          allowSensitive: true,
        }).relativePath
        return ctx.gitWorkspaceService.getCommitFileDiff(guard.getRoot(), req.hash, safeRelPath)
      })()

    case 'workspace:git-fetch':
      return (async () => {
        if (ctx.activeRemoteTarget) {
          return ctx.sshManager.call(ctx.activeRemoteTarget.hostId, 'git:fetch', {
            workspaceRoot: ctx.activeRemoteTarget.remotePath,
          })
        }
        return ctx.gitWorkspaceService.fetch(ctx.requireGuard().getRoot())
      })()

    case 'workspace:git-pull':
      return (async () => {
        if (ctx.activeRemoteTarget) {
          return ctx.sshManager.call(ctx.activeRemoteTarget.hostId, 'git:pull', {
            workspaceRoot: ctx.activeRemoteTarget.remotePath,
          })
        }
        return ctx.gitWorkspaceService.pullFastForwardOnly(ctx.requireGuard().getRoot())
      })()

    case 'workspace:git-push':
      return (async () => {
        if (ctx.activeRemoteTarget) {
          return ctx.sshManager.call(ctx.activeRemoteTarget.hostId, 'git:push', {
            workspaceRoot: ctx.activeRemoteTarget.remotePath,
          })
        }
        return ctx.gitWorkspaceService.push(ctx.requireGuard().getRoot())
      })()

    case 'workspace:git-worktree-list':
      return (async () => {
        if (ctx.activeRemoteTarget) {
          const hostId = ctx.activeRemoteTarget.hostId
          const items = await ctx.sshManager.call<GitWorktreeInfo[]>(hostId, 'git:worktree-list', {
            workspaceRoot: ctx.activeRemoteTarget.remotePath,
          })
          return items.map((item) => ({
            ...item,
            path: formatSshWorkspaceUri(hostId, item.path),
          }))
        }
        return ctx.gitWorktreeService.listWorktrees(ctx.requireGuard().getRoot())
      })()

    case 'workspace:git-worktree-create':
      return (async () => {
        if (ctx.activeRemoteTarget) {
          const hostId = ctx.activeRemoteTarget.hostId
          const created = await ctx.sshManager.call<GitWorktreeCreateResult>(
            hostId,
            'git:worktree-create',
            {
              workspaceRoot: ctx.activeRemoteTarget.remotePath,
              branch: req.branch,
              baseBranch: req.baseBranch,
              copyEnvFiles: req.copyEnvFiles,
            },
            { timeoutMs: 60_000 },
          )
          return {
            ...created,
            worktreePath: formatSshWorkspaceUri(hostId, created.worktreePath),
            parentRepoRoot: formatSshWorkspaceUri(hostId, created.parentRepoRoot),
          }
        }
        return ctx.gitWorktreeService.createWorktree({
          repoRoot: ctx.requireGuard().getRoot(),
          branch: req.branch,
          baseBranch: req.baseBranch,
          copyEnvFiles: req.copyEnvFiles,
        })
      })()

    case 'workspace:git-worktree-merge':
      return (async () => {
        if (ctx.activeRemoteTarget) {
          const hostId = ctx.activeRemoteTarget.hostId
          const remoteWtPath = extractRemoteWorktreePath(hostId, req.worktreePath)
          const result = await ctx.sshManager.call<GitWorktreeMergeResult>(
            hostId,
            'git:worktree-merge',
            {
              worktreePath: remoteWtPath,
              targetBranch: req.targetBranch,
              strategy: req.strategy,
              commitMessage: req.commitMessage,
              cleanupAfterMerge: req.cleanupAfterMerge,
            },
            { timeoutMs: 90_000 },
          )
          const parentUri = formatSshWorkspaceUri(hostId, result.parentRepoRoot)
          const wtUri = formatSshWorkspaceUri(hostId, remoteWtPath)
          if (!result.merged) {
            return {
              ...result,
              parentRepoRoot: parentUri,
              conflict: {
                ...result.conflict,
                worktreePath: formatSshWorkspaceUri(hostId, result.conflict.worktreePath),
                parentRepoRoot: parentUri,
                isRemote: true,
              },
            }
          }
          if (result.cleanedUp) {
            await ctx.sessionStore.markWorktreeCleaned(parentUri, wtUri)
            if (normalizePathKey(ctx.activeRemoteTarget.workspaceUri) === normalizePathKey(wtUri)) {
              ctx.activeRemoteTarget = {
                hostId,
                remotePath: result.parentRepoRoot,
                workspaceUri: parentUri,
              }
              const eco = await ctx.syncRemoteEcosystem(ctx.activeRemoteTarget).catch(() => null)
              if (eco) {
                ctx.emitEvent({ kind: 'event', type: 'skills:catalog-changed', catalog: eco.skills })
                ctx.emitEvent({ kind: 'event', type: 'rules:catalog-changed', catalog: eco.rules })
                ctx.emitEvent({ kind: 'event', type: 'hooks:catalog-changed', catalog: eco.hooks })
              }
            }
          }
          return { ...result, parentRepoRoot: parentUri }
        }
        const guard = ctx.requireGuard()
        const result = await ctx.gitWorktreeService.mergeWorktreeBack({
          worktreePath: req.worktreePath,
          targetBranch: req.targetBranch,
          strategy: req.strategy,
          commitMessage: req.commitMessage,
          cleanupAfterMerge: req.cleanupAfterMerge,
          releaseHandles: ctx.releaseDirectoryHandles,
        })
        if (result.merged && result.cleanedUp) {
          await ctx.sessionStore.markWorktreeCleaned(result.parentRepoRoot, req.worktreePath)
          if (normalizePathKey(guard.getRoot()) === normalizePathKey(req.worktreePath)) {
            ctx.activeGuard = new WorkspaceGuard(result.parentRepoRoot)
            ctx.mcpManager.setDefaultCwd(ctx.activeGuard.getRoot())
            ctx.startWorkspaceWatcher(ctx.activeGuard.getRoot())
          }
        }
        return result
      })()

    case 'workspace:git-worktree-remove':
      return (async () => {
        if (ctx.activeRemoteTarget) {
          const hostId = ctx.activeRemoteTarget.hostId
          const remoteWtPath = extractRemoteWorktreePath(hostId, req.worktreePath)
          const result = await ctx.sshManager.call<{
            removedPath: string
            deletedBranch?: string
            parentRepoRoot: string
          }>(
            hostId,
            'git:worktree-remove',
            {
              workspaceRoot: ctx.activeRemoteTarget.remotePath,
              worktreePath: remoteWtPath,
              deleteBranch: req.deleteBranch,
              forceRemove: req.forceRemove,
            },
            { timeoutMs: 60_000 },
          )
          const parentUri = formatSshWorkspaceUri(hostId, result.parentRepoRoot)
          const wtUri = formatSshWorkspaceUri(hostId, remoteWtPath)
          await ctx.sessionStore.markWorktreeCleaned(parentUri, wtUri)
          if (normalizePathKey(ctx.activeRemoteTarget.workspaceUri) === normalizePathKey(wtUri)) {
            ctx.activeRemoteTarget = {
              hostId,
              remotePath: result.parentRepoRoot,
              workspaceUri: parentUri,
            }
            const eco = await ctx.syncRemoteEcosystem(ctx.activeRemoteTarget).catch(() => null)
            if (eco) {
              ctx.emitEvent({ kind: 'event', type: 'skills:catalog-changed', catalog: eco.skills })
              ctx.emitEvent({ kind: 'event', type: 'rules:catalog-changed', catalog: eco.rules })
              ctx.emitEvent({ kind: 'event', type: 'hooks:catalog-changed', catalog: eco.hooks })
            }
          }
          return {
            ...result,
            removedPath: formatSshWorkspaceUri(hostId, result.removedPath),
            parentRepoRoot: parentUri,
          }
        }
        const guard = ctx.requireGuard()
        const result = await ctx.gitWorktreeService.removeWorktree({
          repoRoot: guard.getRoot(),
          worktreePath: req.worktreePath,
          deleteBranch: req.deleteBranch,
          forceRemove: req.forceRemove,
          releaseHandles: ctx.releaseDirectoryHandles,
        })
        await ctx.sessionStore.markWorktreeCleaned(result.parentRepoRoot, req.worktreePath)
        if (normalizePathKey(guard.getRoot()) === normalizePathKey(req.worktreePath)) {
          ctx.activeGuard = new WorkspaceGuard(result.parentRepoRoot)
          ctx.mcpManager.setDefaultCwd(ctx.activeGuard.getRoot())
          ctx.startWorkspaceWatcher(ctx.activeGuard.getRoot())
        }
        return result
      })()

    default:
      return NOT_HANDLED
  }
}
