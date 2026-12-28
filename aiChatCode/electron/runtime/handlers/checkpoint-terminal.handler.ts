import type { FileDiffRecord, RuntimeRequest } from '../../ipc/protocol'
import { probeOsSandboxCapabilities } from '../security/os-sandbox.service'
import { shellQuotePosix } from '../ssh/ssh-utils'
import { NOT_HANDLED, type RuntimeContext } from './runtime-context'

/**
 * Checkpoint 差异回滚与本地/远端 PTY 终端生命周期 RPC 处理器
 */
export function handleCheckpointTerminalRequest(
  req: RuntimeRequest,
  ctx: RuntimeContext,
): Promise<unknown> | typeof NOT_HANDLED {
  switch (req.type) {
    case 'checkpoint:get-turn-diffs':
      return (async () => {
        const seen = new Set<string>()
        const orderedTurnIds: string[] = []
        for (const raw of req.turnIds || []) {
          const tid = typeof raw === 'string' ? raw.trim() : ''
          if (!tid || seen.has(tid)) continue
          seen.add(tid)
          orderedTurnIds.push(tid)
        }
        if (orderedTurnIds.length === 0) {
          return { diffs: [] }
        }

        const localTurnIds: string[] = []
        const remoteByHost = new Map<string, string[]>()
        for (const tid of orderedTurnIds) {
          const hostId = ctx.remoteTurnCheckpoints.get(tid)
          if (hostId) {
            const list = remoteByHost.get(hostId) ?? []
            list.push(tid)
            remoteByHost.set(hostId, list)
          } else {
            localTurnIds.push(tid)
          }
        }

        const diffsByTurn = new Map<string, FileDiffRecord[]>()
        const collectDiffs = (items: FileDiffRecord[]) => {
          for (const item of items) {
            const list = diffsByTurn.get(item.turnId) ?? []
            list.push(item)
            diffsByTurn.set(item.turnId, list)
          }
        }

        if (localTurnIds.length > 0) {
          collectDiffs(await ctx.checkpointService.getDiffsForTurns(localTurnIds))
        }
        for (const [hostId, hostTurnIds] of remoteByHost.entries()) {
          if (!ctx.sshManager.isConnected(hostId)) continue
          const remoteDiffs = await ctx.sshManager
            .call<FileDiffRecord[]>(hostId, 'checkpoint:get-turn-diffs', {
              turnIds: hostTurnIds,
            })
            .catch(() => [])
          if (Array.isArray(remoteDiffs)) {
            collectDiffs(remoteDiffs)
          }
        }

        const diffs: FileDiffRecord[] = []
        for (const tid of orderedTurnIds) {
          const items = diffsByTurn.get(tid)
          if (items) diffs.push(...items)
        }
        return { diffs }
      })()

    case 'checkpoint:revert-file':
      return (async () => {
        const remoteHostId = ctx.remoteTurnCheckpoints.get(req.turnId)
        if (remoteHostId) {
          if (!ctx.sshManager.isConnected(remoteHostId)) {
            throw new Error('远端 SSH 连接已重置，该轮 Checkpoint 快照已失效')
          }
          return ctx.sshManager.call(remoteHostId, 'checkpoint:revert-file', {
            turnId: req.turnId,
            relativePath: req.relativePath,
          })
        }
        const res = await ctx.checkpointService.revertFile(req.turnId, req.relativePath)
        if (ctx.checkpointService.getTurnDiffs(req.turnId).length === 0) {
          ctx.remoteTurnCheckpoints.delete(req.turnId)
        }
        return res
      })()

    case 'checkpoint:revert-turn':
      return (async () => {
        const remoteHostId = ctx.remoteTurnCheckpoints.get(req.turnId)
        if (remoteHostId) {
          if (!ctx.sshManager.isConnected(remoteHostId)) {
            throw new Error('远端 SSH 连接已重置，该轮 Checkpoint 快照已失效')
          }
          const reverted = await ctx.sshManager.call<string[]>(
            remoteHostId,
            'checkpoint:revert-turn',
            { turnId: req.turnId },
          )
          ctx.remoteTurnCheckpoints.delete(req.turnId)
          ctx.persistRemoteCheckpointIndex()
          return { reverted }
        }
        const reverted = await ctx.checkpointService.revertTurn(req.turnId)
        return { reverted }
      })()

    case 'terminal:create':
      return (async () => {
        if (ctx.activeRemoteTarget) {
          const target = ctx.activeRemoteTarget
          const { shell, args } = await ctx.sshManager.resolveInteractiveTerminalCommand(
            target.hostId,
            target.remotePath,
            shellQuotePosix,
          )
          const created = await ctx.terminalManager.createSession(
            { cwd: process.cwd(), cols: req.cols, rows: req.rows, shell, args },
            {
              onData: (terminalId, data) => {
                ctx.emitEvent({ kind: 'event', type: 'terminal:data', terminalId, data })
              },
              onExit: (terminalId, exitCode) => {
                ctx.remoteTerminalHosts.delete(terminalId)
                ctx.emitEvent({
                  kind: 'event',
                  type: 'terminal:exit',
                  terminalId,
                  exitCode,
                })
              },
            },
          )
          ctx.remoteTerminalHosts.set(created.terminalId, target.hostId)
          return {
            ...created,
            sshHostId: target.hostId,
            workspaceRoot: target.workspaceUri,
          }
        }
        const boundRoot = ctx.activeGuard ? ctx.activeGuard.getRoot() : ''
        const cwd = boundRoot || process.cwd()
        const created = await ctx.terminalManager.createSession(
          { cwd, cols: req.cols, rows: req.rows },
          {
            onData: (terminalId, data) => {
              ctx.emitEvent({ kind: 'event', type: 'terminal:data', terminalId, data })
            },
            onExit: (terminalId, exitCode) => {
              ctx.emitEvent({
                kind: 'event',
                type: 'terminal:exit',
                terminalId,
                exitCode,
              })
            },
          },
        )
        return { ...created, workspaceRoot: boundRoot }
      })()

    case 'terminal:write':
      ctx.terminalManager.write(req.terminalId, req.data)
      return Promise.resolve({ ok: true })

    case 'terminal:resize':
      ctx.terminalManager.resize(req.terminalId, req.cols, req.rows)
      return Promise.resolve({ ok: true })

    case 'terminal:kill':
      ctx.terminalManager.kill(req.terminalId)
      return Promise.resolve({ ok: true })

    case 'terminal:kill-background-task':
      return Promise.resolve(ctx.terminalManager.backgroundTasks.killTask(req.taskId))

    case 'browser:set-window-visible':
      if (!ctx.browserController) {
        return Promise.resolve({ visible: false, active: false })
      }
      return ctx.browserController.setWindowVisible(req.sessionId, req.visible)

    case 'browser:close-session':
      if (!ctx.browserController) {
        return Promise.resolve({ closed: false })
      }
      return ctx.browserController.closeSession(req.sessionId)

    case 'permissions:list-rules':
      return (async () => {
        const root = ctx.resolveSessionStorageRoot(req.workspaceRoot)
        const meta = ctx.permissionRulesStore.resolveRulesFilePath(root)
        const rules = await ctx.permissionRulesStore.loadRules(root)
        return {
          scope: meta.scope,
          displayPath: meta.displayPath,
          allow: rules.allow,
          deny: rules.deny,
          updatedAt: rules.updatedAt,
        }
      })()

    case 'permissions:add-rule':
      return (async () => {
        const root = ctx.resolveSessionStorageRoot(req.workspaceRoot)
        const meta = ctx.permissionRulesStore.resolveRulesFilePath(root)
        const rules = await ctx.permissionRulesStore.addRule(root, req.list, req.rule)
        return {
          scope: meta.scope,
          displayPath: meta.displayPath,
          allow: rules.allow,
          deny: rules.deny,
          updatedAt: rules.updatedAt,
        }
      })()

    case 'permissions:remove-rule':
      return (async () => {
        const root = ctx.resolveSessionStorageRoot(req.workspaceRoot)
        const meta = ctx.permissionRulesStore.resolveRulesFilePath(root)
        const rules = await ctx.permissionRulesStore.removeRule(root, req.list, req.rule)
        return {
          scope: meta.scope,
          displayPath: meta.displayPath,
          allow: rules.allow,
          deny: rules.deny,
          updatedAt: rules.updatedAt,
        }
      })()

    case 'security:probe-sandbox':
      return Promise.resolve(probeOsSandboxCapabilities())

    default:
      return NOT_HANDLED
  }
}
