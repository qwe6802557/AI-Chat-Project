import type { RuntimeRequest } from '../../ipc/protocol'
import { NOT_HANDLED, type RuntimeContext } from './runtime-context'

/**
 * SSH 远程主机配置、连接生命周期、交互鉴权、目录浏览与日志 RPC 处理器
 */
export function handleSshRequest(
  req: RuntimeRequest,
  ctx: RuntimeContext,
): Promise<unknown> | typeof NOT_HANDLED {
  switch (req.type) {
    case 'ssh:list-hosts':
      return ctx.sshManager.listHosts()

    case 'ssh:save-host':
      return ctx.sshManager.saveHost(req.input)

    case 'ssh:delete-host':
      return ctx.sshManager.deleteHost(req.hostId).then((hosts) => ({ hosts }))

    case 'ssh:connect':
      return ctx.sshManager.connect(req.hostId, { interactive: req.interactive })

    case 'ssh:auth-respond':
      return Promise.resolve({
        accepted: ctx.sshManager.respondAuthPrompt(req.requestId, req.value),
      })

    case 'ssh:trust-host-key':
      return ctx.sshManager.trustHostKey(req.hostId, req.token)

    case 'ssh:disconnect':
      return ctx.sshManager.disconnect(req.hostId).then(() => ({ disconnected: true }))

    case 'ssh:ping':
      return ctx.sshManager.ping(req.hostId)

    case 'ssh:list-remote-dirs':
      return ctx.sshManager.listRemoteDirs(req.hostId, req.targetPath, req.includeHidden)

    case 'ssh:list-logs':
      return Promise.resolve(ctx.sshManager.listLogs(req.hostId, req.limit))

    case 'ssh:clear-logs':
      ctx.sshManager.clearLogs(req.hostId)
      return Promise.resolve({ cleared: true })

    default:
      return NOT_HANDLED
  }
}
