import fsp from 'node:fs/promises'
import path from 'node:path'
import type { LocalFileAttachmentInput, RuntimeRequest } from '../../ipc/protocol'
import {
  extractWorkspaceDisplayInfo,
  formatSshWorkspaceUri,
  isSshWorkspaceUri,
  parseSshWorkspaceUri,
} from '../../ipc/workspace-uri'
import { compactSessionHistory } from '../agent/context-compactor'
import { buildTelemetryAccountScope } from '../agent/llm-telemetry'
import { normalizePathKey } from '../git/git-exec'
import { ErjCloudGatewayProvider } from '../llm/cloud-gateway.provider'
import { OpenAiByokProvider } from '../llm/openai-byok.provider'
import { WorkspaceGuard } from '../security/workspace-guard'
import { createRemoteWorkspaceDelegate } from '../ssh/remote-workspace.adapter'
import { NOT_HANDLED, type RuntimeContext } from './runtime-context'

/**
 * Agent 运行编排、上下文压缩、会话 CRUD 与附件/文件预览 RPC 处理器
 */
export function handleAgentSessionRequest(
  req: RuntimeRequest,
  ctx: RuntimeContext,
): Promise<unknown> | typeof NOT_HANDLED {
  switch (req.type) {
    case 'agent:start-run':
      return (async () => {
        const explicitExecRoot =
          req.executionWorkspaceRoot?.trim() || req.worktree?.worktreePath?.trim() || ''
        const isStandalone =
          Boolean(req.standalone) ||
          (!explicitExecRoot && !ctx.activeGuard && !ctx.activeRemoteTarget)
        let runGuard: WorkspaceGuard | undefined
        let remoteWorkspace: ReturnType<typeof createRemoteWorkspaceDelegate> | undefined
        let executionIdentifier = ''

        if (isStandalone) {
          await ctx.ensureMcpInitialized()
          if (
            !ctx.skillRegistry.hasSkills() &&
            !ctx.skillRegistry.getCatalogSnapshot().workspaceRoot
          ) {
            await ctx.skillRegistry.scan('').catch(() => undefined)
          }
          if (!ctx.rulesInitialized) {
            await ctx.ruleRegistry.scan('').catch(() => undefined)
            ctx.rulesInitialized = true
          }
          if (!ctx.hooksInitialized) {
            await ctx.hookStore.reload('').catch(() => undefined)
            ctx.hooksInitialized = true
          }
        } else {
          const targetRoot = explicitExecRoot || ctx.getActiveWorkspaceIdentifier()
          if (isSshWorkspaceUri(targetRoot)) {
            const parsed = parseSshWorkspaceUri(targetRoot)!
            if (!ctx.sshManager.isConnected(parsed.hostId)) {
              throw new Error(`SSH 主机 ${parsed.hostId} 未连接，请先重连后再发起任务`)
            }
            const canonicalUri = formatSshWorkspaceUri(parsed.hostId, parsed.remotePath)
            const hostView = ctx.sshManager.getHostViewSync(parsed.hostId)
            if (
              !ctx.rulesInitialized ||
              ctx.ruleRegistry.getCatalogSnapshot().workspaceRoot !== canonicalUri ||
              ctx.hookStore.getSnapshot().workspaceRoot !== canonicalUri
            ) {
              await ctx.syncRemoteEcosystem({
                hostId: parsed.hostId,
                remotePath: parsed.remotePath,
                workspaceUri: canonicalUri,
              })
            }
            remoteWorkspace = createRemoteWorkspaceDelegate({
              sshManager: ctx.sshManager,
              hookStore: ctx.hookStore,
              hookRunner: ctx.hookRunner,
              workspaceUri: canonicalUri,
              hostId: parsed.hostId,
              hostLabel: hostView?.config.label || parsed.hostId,
              remotePath: parsed.remotePath,
              remotePlatform: hostView?.remotePlatform,
              onTurnCheckpointRecorded: (turnId, hostId) => {
                ctx.remoteTurnCheckpoints.set(turnId, hostId)
                ctx.persistRemoteCheckpointIndex()
              },
            })
            executionIdentifier = canonicalUri
          } else {
            runGuard = new WorkspaceGuard(targetRoot)
            executionIdentifier = runGuard.getRoot()
            if (
              !ctx.rulesInitialized ||
              ctx.ruleRegistry.getCatalogSnapshot().workspaceRoot !== targetRoot
            ) {
              await ctx.ruleRegistry.scan(targetRoot).catch(() => undefined)
              ctx.rulesInitialized = true
            }
            if (
              !ctx.hooksInitialized ||
              ctx.hookStore.getSnapshot().workspaceRoot !== targetRoot
            ) {
              await ctx.hookStore.reload(targetRoot).catch(() => undefined)
              ctx.hooksInitialized = true
            }
          }
        }

        ctx.agentEngine.assertCanStartRun(req.sessionId, executionIdentifier, req.mode)
        if (req.apiBaseUrl && req.jwtToken) {
          ctx.cloudSyncClient.setAuthContext({
            apiBaseUrl: req.apiBaseUrl,
            jwtToken: req.jwtToken,
          })
        }
        const useByok = Boolean(req.byokConfig?.enabled)
        const provider = useByok
          ? new OpenAiByokProvider(
              req.byokConfig?.baseUrl || '',
              req.byokConfig?.apiKey || '',
            )
          : new ErjCloudGatewayProvider(req.apiBaseUrl, req.jwtToken)
        const effectiveModelId =
          useByok && req.byokConfig?.modelId?.trim()
            ? req.byokConfig.modelId.trim()
            : req.modelId
        const accountScope = buildTelemetryAccountScope(req.apiBaseUrl, req.userId)
        let resolvedRunFiles: LocalFileAttachmentInput[] | undefined = req.files
        if (!isStandalone && req.files?.length) {
          resolvedRunFiles = await Promise.all(
            req.files.map(async (item) => {
              if (
                !item.workspaceRelativePath ||
                item.sourcePath?.trim() ||
                item.dataBase64 ||
                item.existingAttachmentFileName
              ) {
                return item
              }
              if (remoteWorkspace) {
                const remoteFile = await ctx.readRemoteWorkspaceBinaryFile(
                  remoteWorkspace.hostId,
                  remoteWorkspace.remotePath,
                  item.workspaceRelativePath,
                )
                return {
                  ...item,
                  name: item.name || remoteFile.name,
                  sizeBytes: remoteFile.buf.byteLength,
                  dataBase64: remoteFile.dataBase64,
                }
              }
              if (runGuard) {
                const { absolutePath } = runGuard.resolveSafePath(item.workspaceRelativePath)
                return {
                  ...item,
                  sourcePath: absolutePath,
                }
              }
              return item
            }),
          )
        }
        void ctx.agentEngine.executeRun({
          sessionId: req.sessionId,
          sessionWorkspaceRoot: isStandalone ? '' : req.sessionWorkspaceRoot,
          worktree: isStandalone ? undefined : req.worktree,
          prompt: req.prompt,
          modelId: effectiveModelId,
          contextLength: req.contextLength,
          modelSupportsVision: req.modelSupportsVision,
          reasoningEffort: req.reasoningEffort,
          mode: req.mode,
          provider,
          workspaceGuard: runGuard,
          remoteWorkspace,
          mentionedFiles: isStandalone ? undefined : req.mentionedFiles,
          contextMentions: req.contextMentions,
          images: req.images,
          files: resolvedRunFiles,
          activatedSkills: req.activatedSkills,
          manualRuleIds: req.manualRuleIds,
          activeEditorPath: isStandalone ? undefined : req.activeEditorPath,
          approvedPlan: req.approvedPlan,
          enablePostEditDiagnostics: isStandalone ? false : req.enablePostEditDiagnostics,
          permissionMode: req.permissionMode,
          requireEditApproval: req.requireEditApproval,
          trustReadonlyCommands: req.trustReadonlyCommands,
          secretRedactionEnabled: req.secretRedactionEnabled,
          sandboxMode: req.sandboxMode,
          sandboxAllowNetwork: req.sandboxAllowNetwork,
          sandboxDockerImage: req.sandboxDockerImage,
          accountScope,
          onTelemetryEvent: ctx.recordAndBroadcastTelemetry,
        })
        return { started: true, sessionId: req.sessionId }
      })()

    case 'agent:list-active-runs':
      return Promise.resolve(ctx.agentEngine.listActiveRuns())

    case 'agent:compact-session':
      return (async () => {
        const storageRoot = ctx.resolveSessionStorageRoot(req.sessionWorkspaceRoot)
        const existing = await ctx.sessionStore.loadSession(storageRoot, req.sessionId)
        if (!existing || existing.messages.length <= 2) {
          return { compacted: false, messages: existing?.messages || [] }
        }
        const useByok = Boolean(req.byokConfig?.enabled)
        const provider = useByok
          ? new OpenAiByokProvider(
              req.byokConfig?.baseUrl || '',
              req.byokConfig?.apiKey || '',
            )
          : req.jwtToken
            ? new ErjCloudGatewayProvider(req.apiBaseUrl, req.jwtToken)
            : undefined
        const effectiveModelId =
          useByok && req.byokConfig?.modelId?.trim()
            ? req.byokConfig.modelId.trim()
            : req.modelId
        const compactWorkspaceRoot = req.sessionWorkspaceRoot || ''
        const compactProjectName = compactWorkspaceRoot
          ? extractWorkspaceDisplayInfo(compactWorkspaceRoot).name || '未归属项目'
          : '未归属项目'
        const compactAccountScope = buildTelemetryAccountScope(req.apiBaseUrl, req.userId)
        let backupFileName: string | undefined
        try {
          backupFileName = await ctx.sessionStore.savePreCompactBackup(
            storageRoot,
            req.sessionId,
            {
              reason: 'manual',
              focus: req.focus?.trim() || undefined,
              messages: existing.messages,
            },
          )
        } catch {
          backupFileName = undefined
        }
        const activeRulesForCompact = ctx.ruleRegistry
          .resolveRulesForContext({
            hasWorkspace: Boolean(compactWorkspaceRoot),
            includeAlwaysOn: true,
          })
          .map((r) => ({ title: r.title, relativePath: r.relativePath }))
        const nextMessages = await compactSessionHistory({
          sessionId: req.sessionId,
          messages: existing.messages,
          provider,
          modelId: effectiveModelId,
          focus: req.focus,
          reason: 'manual',
          backupFileName,
          activeRules: activeRulesForCompact,
          accountScope: compactAccountScope,
          sessionTitle: existing.title,
          workspaceRoot: compactWorkspaceRoot,
          projectName: compactProjectName,
          onCreditsUpdated: (creditsSnapshot, charge) => {
            ctx.emitEvent({
              kind: 'event',
              type: 'agent:credits-updated',
              creditsSnapshot,
              charge,
            })
          },
          onTelemetryEvent: ctx.recordAndBroadcastTelemetry,
        })
        await ctx.sessionStore.saveSession({
          ...existing,
          updatedAt: Date.now(),
          messageCount: nextMessages.length,
          messages: nextMessages,
        })
        ctx.emitEvent({
          kind: 'event',
          type: 'agent:context-compacted',
          sessionId: req.sessionId,
          reason: 'manual',
          focus: req.focus?.trim() || undefined,
          compressedCount: Math.max(0, existing.messages.length - nextMessages.length + 1),
          estimatedSavedChars: 0,
          backupFileName,
        })
        return { compacted: true, messages: nextMessages }
      })()

    case 'agent:stop-run': {
      const stopped = ctx.agentEngine.stopRun(req.sessionId)
      // 停止当前执行轮次时仅清理非守护后台长任务，保留 isDaemon 守护服务供用户继续验机
      ctx.terminalManager.backgroundTasks.disposeSessionTasks(req.sessionId, false)
      return Promise.resolve({ stopped })
    }

    case 'agent:steer-run':
      return Promise.resolve({ steered: ctx.agentEngine.steerRun(req.sessionId, req.message) })

    case 'agent:decide-approval':
      return Promise.resolve({
        decided: ctx.agentEngine.decideApproval(
          req.approvalId,
          req.decision,
          req.trustReadonlyCommands,
          req.trustMcpServerId,
          req.alwaysAllowRule,
        ),
      })

    case 'agent:list-sessions':
      return ctx.sessionStore.listSessions(ctx.getActiveWorkspaceIdentifier())

    case 'agent:list-all-sessions': {
      const roots = [...req.workspaceRoots]
      const current = ctx.getActiveWorkspaceIdentifier()
      if (current) roots.unshift(current)
      return ctx.sessionStore.listSessionsAcrossWorkspaces(roots)
    }

    case 'agent:toggle-pin-session':
      return ctx.sessionStore
        .togglePinSession(req.workspaceRoot, req.sessionId)
        .then((pinned) => ({ pinned }))

    case 'agent:rename-session':
      return (async () => {
        const storageRoot = ctx.resolveSessionStorageRoot(req.workspaceRoot)
        const summary = await ctx.sessionStore.renameSession(
          storageRoot,
          req.sessionId,
          req.title,
        )
        if (!summary) {
          throw new Error('目标会话不存在或尚未落盘')
        }
        return summary
      })()

    case 'agent:set-session-unread':
      return ctx.sessionStore
        .setSessionUnread(
          ctx.resolveSessionStorageRoot(req.workspaceRoot),
          req.sessionId,
          req.unread,
        )
        .then((unread) => ({ unread }))

    case 'agent:set-session-archived':
      return ctx.sessionStore
        .setSessionArchived(
          ctx.resolveSessionStorageRoot(req.workspaceRoot),
          req.sessionId,
          req.archived,
        )
        .then((archived) => ({ archived }))

    case 'agent:fork-session':
      return (async () => {
        const storageRoot = ctx.resolveSessionStorageRoot(req.workspaceRoot)
        const forked = await ctx.sessionStore.forkSession(storageRoot, req.sessionId, {
          title: req.title,
          worktree: req.worktree,
        })
        if (!forked) {
          throw new Error('源会话不存在或尚未落盘，无法创建分支会话')
        }
        return forked
      })()

    case 'agent:get-session-path':
      return Promise.resolve({
        filePath: ctx.sessionStore.getSessionFilePath(
          ctx.resolveSessionStorageRoot(req.workspaceRoot),
          req.sessionId,
        ),
      })

    case 'agent:rewind-session':
      return (async () => {
        const storageRoot = ctx.resolveSessionStorageRoot(req.workspaceRoot)
        const result = await ctx.sessionStore.rewindSession(
          storageRoot,
          req.sessionId,
          req.targetMessageId,
        )
        if (!result) {
          throw new Error('目标会话不存在或尚未落盘，无法撤回')
        }
        return result
      })()

    case 'agent:load-session':
      return ctx.sessionStore.loadSession(
        ctx.resolveSessionStorageRoot(req.workspaceRoot),
        req.sessionId,
      )

    case 'agent:delete-session':
      ctx.terminalManager.backgroundTasks.disposeSessionTasks(req.sessionId, true)
      void ctx.browserController?.closeSession(req.sessionId).catch(() => undefined)
      return ctx.sessionStore
        .deleteSession(ctx.resolveSessionStorageRoot(req.workspaceRoot), req.sessionId)
        .then(() => ({ deleted: true }))

    case 'session:read-attachment':
      return (async () => {
        const storageRoot = ctx.resolveSessionStorageRoot(req.workspaceRoot)
        const dataUrl = await ctx.sessionStore.readImageAttachmentDataUrl(
          storageRoot,
          req.sessionId,
          req.attachmentFileName,
          req.mimeType,
        )
        return { dataUrl }
      })()

    case 'file:inspect-draft':
      return (async () => {
        if (req.workspaceRelativePath) {
          if (ctx.activeRemoteTarget) {
            const remoteFile = await ctx.readRemoteWorkspaceBinaryFile(
              ctx.activeRemoteTarget.hostId,
              ctx.activeRemoteTarget.remotePath,
              req.workspaceRelativePath,
            )
            return ctx.documentParser.inspectBuffer(remoteFile.buf, req.name || remoteFile.name)
          }
          if (!ctx.activeGuard) {
            throw new Error('当前未关联工作区，无法读取工作区文件')
          }
          const { absolutePath } = ctx.activeGuard.resolveSafePath(req.workspaceRelativePath)
          return ctx.documentParser.inspectFile(
            absolutePath,
            req.name || path.basename(absolutePath),
          )
        }
        if (req.sourcePath?.trim()) {
          const resolved = path.resolve(req.sourcePath.trim())
          return ctx.documentParser.inspectFile(resolved, req.name || path.basename(resolved))
        }
        if (req.dataBase64) {
          const rawB64 = req.dataBase64.replace(/^data:[^;]+;base64,/i, '').trim()
          const buf = Buffer.from(rawB64, 'base64')
          return ctx.documentParser.inspectBuffer(buf, req.name || 'attachment.txt')
        }
        throw new Error('缺少可探测的文件路径或数据载荷')
      })()

    case 'session:read-file-preview':
      return (async () => {
        if (req.workspaceRelativePath) {
          const explicitRoot = req.workspaceRoot?.trim() || ''
          if (explicitRoot && isSshWorkspaceUri(explicitRoot)) {
            const parsed = parseSshWorkspaceUri(explicitRoot)
            if (!parsed) {
              throw new Error(`无效的 SSH 工作区地址: ${explicitRoot}`)
            }
            const remoteFile = await ctx.readRemoteWorkspaceBinaryFile(
              parsed.hostId,
              parsed.remotePath,
              req.workspaceRelativePath,
            )
            return ctx.documentParser.readPreviewFromBuffer(
              remoteFile.buf,
              req.name || remoteFile.name,
              { sheet: req.sheet, maxRows: req.maxRows, maxLines: req.maxLines },
            )
          }
          if (ctx.activeRemoteTarget && !explicitRoot) {
            const remoteFile = await ctx.readRemoteWorkspaceBinaryFile(
              ctx.activeRemoteTarget.hostId,
              ctx.activeRemoteTarget.remotePath,
              req.workspaceRelativePath,
            )
            return ctx.documentParser.readPreviewFromBuffer(
              remoteFile.buf,
              req.name || remoteFile.name,
              { sheet: req.sheet, maxRows: req.maxRows, maxLines: req.maxLines },
            )
          }
          const targetGuard = explicitRoot
            ? ctx.activeGuard &&
              normalizePathKey(ctx.activeGuard.getRoot()) === normalizePathKey(explicitRoot)
              ? ctx.activeGuard
              : new WorkspaceGuard(explicitRoot)
            : ctx.activeGuard
          if (!targetGuard) {
            throw new Error('当前未关联工作区，无法预览工作区文件')
          }
          const { absolutePath } = targetGuard.resolveSafePath(req.workspaceRelativePath)
          return ctx.documentParser.readPreviewFromFile(
            absolutePath,
            req.name || path.basename(absolutePath),
            { sheet: req.sheet, maxRows: req.maxRows, maxLines: req.maxLines },
          )
        }
        if (req.sourcePath?.trim()) {
          const resolved = path.resolve(req.sourcePath.trim())
          return ctx.documentParser.readPreviewFromFile(
            resolved,
            req.name || path.basename(resolved),
            { sheet: req.sheet, maxRows: req.maxRows, maxLines: req.maxLines },
          )
        }
        if (req.dataBase64) {
          const rawB64 = req.dataBase64.replace(/^data:[^;]+;base64,/i, '').trim()
          const buf = Buffer.from(rawB64, 'base64')
          return ctx.documentParser.readPreviewFromBuffer(buf, req.name || 'attachment.txt', {
            sheet: req.sheet,
            maxRows: req.maxRows,
            maxLines: req.maxLines,
          })
        }
        if (req.sessionId && req.attachmentFileName) {
          const storageRoot = ctx.resolveSessionStorageRoot(req.workspaceRoot)
          const primaryPath = ctx.sessionStore.resolveSessionAttachmentPath(
            storageRoot,
            req.sessionId,
            req.attachmentFileName,
          )
          const outputPath = ctx.sessionStore.resolveSessionAttachmentPath(
            storageRoot,
            req.sessionId,
            req.attachmentFileName,
            'outputs',
          )
          let diskPath: string | null = null
          if (primaryPath && (await fsp.stat(primaryPath).then(() => true).catch(() => false))) {
            diskPath = primaryPath
          } else if (
            outputPath &&
            (await fsp.stat(outputPath).then(() => true).catch(() => false))
          ) {
            diskPath = outputPath
          }
          if (!diskPath) {
            throw new Error('附件文件不存在或路径无效，无法预览')
          }
          return ctx.documentParser.readPreviewFromFile(
            diskPath,
            req.name || req.attachmentFileName,
            { sheet: req.sheet, maxRows: req.maxRows, maxLines: req.maxLines },
          )
        }
        throw new Error('缺少可预览的文件目标')
      })()

    case 'agent:mark-worktree-cleaned':
      return ctx.sessionStore
        .markWorktreeCleaned(req.workspaceRoot, req.worktreePath)
        .then((updated) => ({ updated }))

    default:
      return NOT_HANDLED
  }
}
