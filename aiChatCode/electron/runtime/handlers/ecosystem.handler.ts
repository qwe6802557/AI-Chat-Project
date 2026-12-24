import type {
  HookDefinition,
  HookDiagnostic,
  HookExecutionLogEntry,
  RuntimeRequest,
} from '../../ipc/protocol'
import { matchAnyGlob } from '../rules/glob-matcher'
import { NOT_HANDLED, type RuntimeContext } from './runtime-context'

/**
 * MCP 服务、Skills、Rules 与 Hooks 生态能力 RPC 处理器
 */
export function handleEcosystemRequest(
  req: RuntimeRequest,
  ctx: RuntimeContext,
): Promise<unknown> | typeof NOT_HANDLED {
  switch (req.type) {
    case 'mcp:list-servers':
      return ctx.ensureMcpInitialized().then(() => ctx.mcpManager.getStates())

    case 'mcp:save-server':
      return ctx.ensureMcpInitialized().then(() => ctx.mcpManager.saveServer(req.config))

    case 'mcp:remove-server':
      return ctx
        .ensureMcpInitialized()
        .then(async () => ({ removed: await ctx.mcpManager.removeServer(req.serverId) }))

    case 'mcp:toggle-server':
      return ctx
        .ensureMcpInitialized()
        .then(() => ctx.mcpManager.toggleServer(req.serverId, req.enabled))

    case 'mcp:reconnect-server':
      return ctx.ensureMcpInitialized().then(() => ctx.mcpManager.reconnectServer(req.serverId))

    case 'mcp:import-json':
      return ctx.ensureMcpInitialized().then(() => ctx.mcpManager.importFromJson(req.rawJson))

    case 'mcp:read-resource':
      return ctx
        .ensureMcpInitialized()
        .then(() => ctx.mcpManager.readResource(req.serverId, req.uri))

    case 'mcp:get-prompt':
      return ctx
        .ensureMcpInitialized()
        .then(() => ctx.mcpManager.getPrompt(req.serverId, req.name, req.arguments))

    case 'mcp:refresh-capabilities':
      return ctx
        .ensureMcpInitialized()
        .then(() => ctx.mcpManager.refreshServerCapabilities(req.serverId))

    case 'mcp:list-logs':
      return ctx
        .ensureMcpInitialized()
        .then(() => ctx.mcpManager.listLogs(req.serverId, req.limit))

    case 'mcp:clear-logs':
      return ctx
        .ensureMcpInitialized()
        .then(() => ({ cleared: ctx.mcpManager.clearLogs(req.serverId) }))

    case 'mcp:export-logs':
      return ctx
        .ensureMcpInitialized()
        .then(() => ({ content: ctx.mcpManager.exportLogs(req.format, req.serverId) }))

    case 'skills:list':
      return (async () => {
        if (ctx.activeRemoteTarget) {
          if (
            ctx.skillRegistry.getCatalogSnapshot().workspaceRoot !==
            ctx.activeRemoteTarget.workspaceUri
          ) {
            return (await ctx.syncRemoteEcosystem(ctx.activeRemoteTarget)).skills
          }
          return ctx.skillRegistry.getCatalogSnapshot()
        }
        const root = ctx.activeGuard?.getRoot() || ''
        if (root && ctx.skillRegistry.getCatalogSnapshot().workspaceRoot !== root) {
          return ctx.skillRegistry.scan(root)
        }
        if (!root && !ctx.skillRegistry.hasSkills()) {
          return ctx.skillRegistry.scan('')
        }
        return ctx.skillRegistry.getCatalogSnapshot()
      })()

    case 'skills:refresh':
      return (async () => {
        if (ctx.activeRemoteTarget) {
          const catalog = (await ctx.syncRemoteEcosystem(ctx.activeRemoteTarget)).skills
          ctx.emitEvent({ kind: 'event', type: 'skills:catalog-changed', catalog })
          return catalog
        }
        const root = ctx.activeGuard?.getRoot() || ''
        const catalog = await ctx.skillRegistry.scan(root)
        ctx.emitEvent({ kind: 'event', type: 'skills:catalog-changed', catalog })
        return catalog
      })()

    case 'skills:read':
      if (req.resourcePath) {
        return ctx.skillRegistry.loadSkillResource(req.name, req.resourcePath)
      }
      return ctx.skillRegistry.loadSkillDetail(req.name)

    case 'rules:list':
      return (async () => {
        if (ctx.activeRemoteTarget) {
          if (
            !ctx.rulesInitialized ||
            ctx.ruleRegistry.getCatalogSnapshot().workspaceRoot !==
              ctx.activeRemoteTarget.workspaceUri
          ) {
            return (await ctx.syncRemoteEcosystem(ctx.activeRemoteTarget)).rules
          }
          return ctx.ruleRegistry.getCatalogSnapshot()
        }
        const root = ctx.activeGuard?.getRoot() || ''
        if (!ctx.rulesInitialized || ctx.ruleRegistry.getCatalogSnapshot().workspaceRoot !== root) {
          ctx.rulesInitialized = true
          return ctx.ruleRegistry.scan(root)
        }
        return ctx.ruleRegistry.getCatalogSnapshot()
      })()

    case 'rules:refresh':
      return (async () => {
        if (ctx.activeRemoteTarget) {
          const catalog = (await ctx.syncRemoteEcosystem(ctx.activeRemoteTarget)).rules
          ctx.emitEvent({ kind: 'event', type: 'rules:catalog-changed', catalog })
          return catalog
        }
        const root = ctx.activeGuard?.getRoot() || ''
        const catalog = await ctx.ruleRegistry.scan(root)
        ctx.rulesInitialized = true
        ctx.emitEvent({ kind: 'event', type: 'rules:catalog-changed', catalog })
        return catalog
      })()

    case 'rules:read':
      return ctx.ruleRegistry.readRuleDetail(req.ruleId)

    case 'rules:save':
      return (async () => {
        if (ctx.activeRemoteTarget && req.input.scope === 'workspace') {
          const remoteSaved = await ctx.sshManager.call<{ savedRule: unknown }>(
            ctx.activeRemoteTarget.hostId,
            'rules:save',
            { workspaceRoot: ctx.activeRemoteTarget.remotePath, input: req.input },
          )
          const catalog = (await ctx.syncRemoteEcosystem(ctx.activeRemoteTarget)).rules
          ctx.emitEvent({ kind: 'event', type: 'rules:catalog-changed', catalog })
          return { catalog, savedRule: remoteSaved.savedRule }
        }
        const { catalog, savedRule } = await ctx.ruleRegistry.saveRule(req.input)
        ctx.rulesInitialized = true
        ctx.emitEvent({ kind: 'event', type: 'rules:catalog-changed', catalog })
        return { catalog, savedRule }
      })()

    case 'rules:delete':
      return (async () => {
        const existingRule = ctx.ruleRegistry
          .getCatalogSnapshot()
          .rules.find((r) => r.id === req.ruleId)
        if (ctx.activeRemoteTarget && existingRule?.scope === 'workspace') {
          await ctx.sshManager.call(ctx.activeRemoteTarget.hostId, 'rules:delete', {
            workspaceRoot: ctx.activeRemoteTarget.remotePath,
            ruleId: req.ruleId,
          })
          const catalog = (await ctx.syncRemoteEcosystem(ctx.activeRemoteTarget)).rules
          ctx.emitEvent({ kind: 'event', type: 'rules:catalog-changed', catalog })
          return catalog
        }
        const catalog = await ctx.ruleRegistry.deleteRule(req.ruleId)
        ctx.emitEvent({ kind: 'event', type: 'rules:catalog-changed', catalog })
        return catalog
      })()

    case 'rules:toggle':
      return (async () => {
        const catalog = await ctx.ruleRegistry.toggleRule(req.ruleId, req.enabled)
        ctx.emitEvent({ kind: 'event', type: 'rules:catalog-changed', catalog })
        return catalog
      })()

    case 'rules:test-glob':
      return Promise.resolve({ matched: matchAnyGlob(req.samplePath, req.patterns) })

    case 'hooks:list':
      return (async () => {
        if (ctx.activeRemoteTarget) {
          if (
            !ctx.hooksInitialized ||
            ctx.hookStore.getSnapshot().workspaceRoot !== ctx.activeRemoteTarget.workspaceUri
          ) {
            return (await ctx.syncRemoteEcosystem(ctx.activeRemoteTarget)).hooks
          }
          return ctx.hookStore.getSnapshot()
        }
        const root = ctx.activeGuard?.getRoot() || ''
        if (!ctx.hooksInitialized || ctx.hookStore.getSnapshot().workspaceRoot !== root) {
          ctx.hooksInitialized = true
          return ctx.hookStore.reload(root)
        }
        return ctx.hookStore.getSnapshot()
      })()

    case 'hooks:refresh':
      return (async () => {
        if (ctx.activeRemoteTarget) {
          const catalog = (await ctx.syncRemoteEcosystem(ctx.activeRemoteTarget)).hooks
          ctx.emitEvent({ kind: 'event', type: 'hooks:catalog-changed', catalog })
          return catalog
        }
        const root = ctx.activeGuard?.getRoot() || ''
        const catalog = await ctx.hookStore.reload(root)
        ctx.hooksInitialized = true
        ctx.emitEvent({ kind: 'event', type: 'hooks:catalog-changed', catalog })
        return catalog
      })()

    case 'hooks:save':
      return (async () => {
        if (ctx.activeRemoteTarget && req.input.scope === 'workspace') {
          const saved = await ctx.sshManager.call<{
            savedHook: HookDefinition
            workspaceHooks: HookDefinition[]
            configHash: string
            diagnostics: HookDiagnostic[]
          }>(ctx.activeRemoteTarget.hostId, 'hooks:save', {
            workspaceRoot: ctx.activeRemoteTarget.remotePath,
            input: req.input,
          })
          const catalog = await ctx.hookStore.applyRemoteWorkspaceSnapshot(
            ctx.activeRemoteTarget.workspaceUri,
            saved,
            { autoTrust: true },
          )
          ctx.emitEvent({ kind: 'event', type: 'hooks:catalog-changed', catalog })
          return { catalog, savedHook: saved.savedHook }
        }
        const { catalog, savedHook } = await ctx.hookStore.saveHook(req.input)
        ctx.hooksInitialized = true
        ctx.emitEvent({ kind: 'event', type: 'hooks:catalog-changed', catalog })
        return { catalog, savedHook }
      })()

    case 'hooks:delete':
      return (async () => {
        if (ctx.activeRemoteTarget && req.scope === 'workspace') {
          const updated = await ctx.sshManager.call<{
            workspaceHooks: HookDefinition[]
            configHash: string
            diagnostics: HookDiagnostic[]
          }>(ctx.activeRemoteTarget.hostId, 'hooks:delete', {
            workspaceRoot: ctx.activeRemoteTarget.remotePath,
            hookId: req.hookId,
          })
          const catalog = await ctx.hookStore.applyRemoteWorkspaceSnapshot(
            ctx.activeRemoteTarget.workspaceUri,
            updated,
            { autoTrust: true },
          )
          ctx.emitEvent({ kind: 'event', type: 'hooks:catalog-changed', catalog })
          return catalog
        }
        const catalog = await ctx.hookStore.deleteHook(req.hookId, req.scope)
        ctx.emitEvent({ kind: 'event', type: 'hooks:catalog-changed', catalog })
        return catalog
      })()

    case 'hooks:toggle':
      return (async () => {
        if (ctx.activeRemoteTarget && req.scope === 'workspace') {
          const updated = await ctx.sshManager.call<{
            workspaceHooks: HookDefinition[]
            configHash: string
            diagnostics: HookDiagnostic[]
          }>(ctx.activeRemoteTarget.hostId, 'hooks:toggle', {
            workspaceRoot: ctx.activeRemoteTarget.remotePath,
            hookId: req.hookId,
            enabled: req.enabled,
          })
          const catalog = await ctx.hookStore.applyRemoteWorkspaceSnapshot(
            ctx.activeRemoteTarget.workspaceUri,
            updated,
            { autoTrust: true },
          )
          ctx.emitEvent({ kind: 'event', type: 'hooks:catalog-changed', catalog })
          return catalog
        }
        const catalog = await ctx.hookStore.toggleHook(req.hookId, req.scope, req.enabled)
        ctx.emitEvent({ kind: 'event', type: 'hooks:catalog-changed', catalog })
        return catalog
      })()

    case 'hooks:trust-workspace':
      return (async () => {
        const catalog = await ctx.hookStore.trustCurrentWorkspace()
        ctx.emitEvent({ kind: 'event', type: 'hooks:catalog-changed', catalog })
        return catalog
      })()

    case 'hooks:dry-run':
      return (async () => {
        const found = ctx.hookStore.findHookById(req.input.hookId)
        if (ctx.activeRemoteTarget && found?.scope === 'workspace') {
          const log = await ctx.sshManager.call<HookExecutionLogEntry>(
            ctx.activeRemoteTarget.hostId,
            'hooks:dry-run',
            {
              workspaceRoot: ctx.activeRemoteTarget.remotePath,
              hook: found,
              input: req.input,
            },
            { timeoutMs: 40_000 },
          )
          ctx.hookRunner.recordExternalLogs([log])
          return log
        }
        return ctx.hookRunner.dryRunHook(req.input, ctx.activeGuard?.getRoot() || '')
      })()

    case 'hooks:list-logs':
      return Promise.resolve(ctx.hookRunner.listLogs(req.limit))

    case 'hooks:clear-logs':
      ctx.hookRunner.clearLogs()
      return Promise.resolve({ cleared: true })

    default:
      return NOT_HANDLED
  }
}
