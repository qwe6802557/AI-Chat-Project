import fs, { type FSWatcher } from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import type {
  HookDefinition,
  HookDiagnostic,
  RuleCatalogSnapshot,
  RuleDetailResult,
  RuntimeEvent,
  RuntimeRequest,
  SkillCatalogSnapshot,
  SkillDetailResult,
  TelemetryEventRecord,
  WorkspaceBinaryFilePayload,
} from '../../ipc/protocol'
import type { AgentLoopEngine } from '../agent/agent-loop.engine'
import type { IBrowserController } from '../browser/browser-bridge.types'
import type { CheckpointService } from '../checkpoint/checkpoint.service'
import type { CloudSyncClient } from '../cloud/cloud-sync.client'
import type { PluginPrefsStore } from '../cloud/plugin-prefs.store'
import type { WorkspaceCloudPrefsStore } from '../cloud/workspace-cloud-prefs.store'
import {
  type DocumentParserService,
  MAX_FILE_ATTACHMENT_BYTES,
} from '../files/document-parser.service'
import { normalizePathKey } from '../git/git-exec'
import type { GitWorkspaceService } from '../git/git-workspace.service'
import type { GitWorktreeService } from '../git/git-worktree.service'
import type { HookRunnerService } from '../hooks/hook-runner.service'
import type { HookStoreService } from '../hooks/hook-store.service'
import type { McpClientManager } from '../mcp/mcp-client.manager'
import type { SessionStoreService } from '../persistence/session-store.service'
import type { TelemetryStoreService } from '../persistence/telemetry-store.service'
import type { RuleRegistryService } from '../rules/rule-registry.service'
import type { PermissionRulesStore } from '../security/permission-rules.store'
import type { WorkspaceGuard } from '../security/workspace-guard'
import type { SkillRegistryService } from '../skills/skill-registry.service'
import type { SshConnectionManager } from '../ssh/ssh-connection.manager'
import type { TerminalManagerService } from '../terminal/terminal-manager.service'
import { IGNORED_TREE_DIRS } from '../workspace-fs.helpers'

/**
 * 标记当前域处理器未匹配该 RPC 类型，交由下一域处理器继续路由
 */
export const NOT_HANDLED = Symbol('RUNTIME_REQUEST_NOT_HANDLED')

export type RuntimeRequestHandler = (
  req: RuntimeRequest,
  ctx: RuntimeContext,
) => Promise<unknown> | typeof NOT_HANDLED

/**
 * 当前激活的 SSH 远端工作区定位信息
 */
export interface RemoteWorkspaceTarget {
  hostId: string
  remotePath: string
  workspaceUri: string
}

export interface RuntimeServices {
  checkpointsDir: string
  checkpointService: CheckpointService
  terminalManager: TerminalManagerService
  browserController?: IBrowserController
  permissionRulesStore: PermissionRulesStore
  sessionStore: SessionStoreService
  telemetryStore: TelemetryStoreService
  skillRegistry: SkillRegistryService
  ruleRegistry: RuleRegistryService
  hookStore: HookStoreService
  hookRunner: HookRunnerService
  gitWorkspaceService: GitWorkspaceService
  gitWorktreeService: GitWorktreeService
  cloudSyncClient: CloudSyncClient
  pluginPrefsStore: PluginPrefsStore
  workspaceCloudPrefsStore: WorkspaceCloudPrefsStore
  documentParser: DocumentParserService
  mcpManager: McpClientManager
  agentEngine: AgentLoopEngine
  sshManager: SshConnectionManager
  remoteTurnCheckpoints: Map<string, string>
  remoteTerminalHosts: Map<string, string>
  emitEvent: (evt: RuntimeEvent) => void
}

/**
 * UtilityProcess 运行时跨领域共享上下文（统一管理工作区句柄、Watcher 与生态同步）
 */
export interface RuntimeContext extends RuntimeServices {
  activeGuard: WorkspaceGuard | null
  activeRemoteTarget: RemoteWorkspaceTarget | null
  rulesInitialized: boolean
  hooksInitialized: boolean
  ensureMcpInitialized: () => Promise<void>
  recordAndBroadcastTelemetry: (record: TelemetryEventRecord) => void
  persistRemoteCheckpointIndex: () => void
  getActiveWorkspaceIdentifier: () => string
  resolveSessionStorageRoot: (explicitRoot?: string) => string
  requireGuard: () => WorkspaceGuard
  stopWorkspaceWatcher: () => void
  startWorkspaceWatcher: (rootPath: string) => void
  releaseDirectoryHandles: (targetDir: string) => Promise<void>
  syncRemoteEcosystem: (target: RemoteWorkspaceTarget) => Promise<{
    skills: SkillCatalogSnapshot
    rules: RuleCatalogSnapshot
    hooks: ReturnType<HookStoreService['getSnapshot']>
  }>
  readRemoteWorkspaceBinaryFile: (
    hostId: string,
    remoteRoot: string,
    relativePath: string,
  ) => Promise<{ buf: Buffer; name: string; relativePath: string; dataBase64: string }>
}

const MAX_REMOTE_CHECKPOINT_INDEX = 60

/**
 * 从磁盘同步恢复远端 Checkpoint 轮次与 SSH 主机归属索引
 */
export function loadRemoteCheckpointIndexSync(
  checkpointsDir: string,
  targetMap: Map<string, string>,
): void {
  const indexPath = path.join(checkpointsDir, '_remote-index.json')
  try {
    const raw = fs.readFileSync(indexPath, 'utf8')
    const parsed = JSON.parse(raw) as Array<{ turnId?: string; hostId?: string }>
    if (!Array.isArray(parsed)) return
    for (const item of parsed.slice(-MAX_REMOTE_CHECKPOINT_INDEX)) {
      if (typeof item?.turnId === 'string' && typeof item?.hostId === 'string') {
        targetMap.set(item.turnId, item.hostId)
      }
    }
  } catch {
    // 首次启动无索引文件时保持空映射
  }
}

/**
 * 创建跨领域共享 RuntimeContext 实例
 */
export function createRuntimeContext(services: RuntimeServices): RuntimeContext {
  const remoteCheckpointIndexPath = path.join(services.checkpointsDir, '_remote-index.json')
  let activeWatcher: FSWatcher | null = null
  let activeWatcherRoot: string | null = null
  let watchDebounceTimer: ReturnType<typeof setTimeout> | null = null
  let skillsWatchDebounceTimer: ReturnType<typeof setTimeout> | null = null
  let rulesWatchDebounceTimer: ReturnType<typeof setTimeout> | null = null
  let hooksWatchDebounceTimer: ReturnType<typeof setTimeout> | null = null
  let mcpInitPromise: Promise<void> | null = null

  const ctx: RuntimeContext = {
    ...services,
    activeGuard: null,
    activeRemoteTarget: null,
    rulesInitialized: false,
    hooksInitialized: false,

    ensureMcpInitialized(): Promise<void> {
      if (!mcpInitPromise) {
        mcpInitPromise = services.mcpManager
          .initialize()
          .then(() => undefined)
          .catch(() => undefined)
      }
      return mcpInitPromise
    },

    recordAndBroadcastTelemetry(record: TelemetryEventRecord): void {
      void services.telemetryStore.recordEvent(record).then((saved) => {
        services.emitEvent({
          kind: 'event',
          type: 'telemetry:recorded',
          record: saved,
        })
      })
    },

    persistRemoteCheckpointIndex(): void {
      const entries = Array.from(services.remoteTurnCheckpoints.entries())
        .slice(-MAX_REMOTE_CHECKPOINT_INDEX)
        .map(([turnId, hostId]) => ({ turnId, hostId }))
      void fsp
        .mkdir(services.checkpointsDir, { recursive: true })
        .then(async () => {
          const tmpPath = `${remoteCheckpointIndexPath}.${process.pid}.tmp`
          await fsp.writeFile(tmpPath, JSON.stringify(entries), 'utf8')
          await fsp.rename(tmpPath, remoteCheckpointIndexPath)
        })
        .catch(() => undefined)
    },

    getActiveWorkspaceIdentifier(): string {
      if (ctx.activeRemoteTarget) return ctx.activeRemoteTarget.workspaceUri
      return ctx.activeGuard?.getRoot() || ''
    },

    resolveSessionStorageRoot(explicitRoot?: string): string {
      if (explicitRoot !== undefined) {
        return explicitRoot.trim()
      }
      return ctx.getActiveWorkspaceIdentifier()
    },

    requireGuard(): WorkspaceGuard {
      if (!ctx.activeGuard) {
        throw new Error('尚未选择授权工作区目录')
      }
      return ctx.activeGuard
    },

    stopWorkspaceWatcher(): void {
      activeWatcher?.close()
      activeWatcher = null
      activeWatcherRoot = null
      if (watchDebounceTimer) {
        clearTimeout(watchDebounceTimer)
        watchDebounceTimer = null
      }
      if (skillsWatchDebounceTimer) {
        clearTimeout(skillsWatchDebounceTimer)
        skillsWatchDebounceTimer = null
      }
      if (rulesWatchDebounceTimer) {
        clearTimeout(rulesWatchDebounceTimer)
        rulesWatchDebounceTimer = null
      }
      if (hooksWatchDebounceTimer) {
        clearTimeout(hooksWatchDebounceTimer)
        hooksWatchDebounceTimer = null
      }
    },

    startWorkspaceWatcher(rootPath: string): void {
      ctx.stopWorkspaceWatcher()
      try {
        activeWatcherRoot = rootPath
        activeWatcher = fs.watch(
          rootPath,
          { recursive: process.platform !== 'linux' },
          (_eventType, filename) => {
            if (filename) {
              const normalized = String(filename).replace(/\\/g, '/')
              const firstSeg = normalized.split('/')[0] || ''
              if (IGNORED_TREE_DIRS.has(firstSeg)) return
              if (normalized.startsWith('.agents/skills') || normalized === '.agents') {
                if (skillsWatchDebounceTimer) clearTimeout(skillsWatchDebounceTimer)
                skillsWatchDebounceTimer = setTimeout(() => {
                  void services.skillRegistry.scan(rootPath).then((catalog) => {
                    services.emitEvent({
                      kind: 'event',
                      type: 'skills:catalog-changed',
                      catalog,
                    })
                  })
                }, 300)
              }
              if (
                normalized.startsWith('.agents/rules') ||
                normalized.startsWith('.erj-code/rules') ||
                normalized === 'AGENTS.md' ||
                normalized === 'CLAUDE.md' ||
                normalized === '.agents'
              ) {
                if (rulesWatchDebounceTimer) clearTimeout(rulesWatchDebounceTimer)
                rulesWatchDebounceTimer = setTimeout(() => {
                  void services.ruleRegistry.scan(rootPath).then((catalog) => {
                    ctx.rulesInitialized = true
                    services.emitEvent({
                      kind: 'event',
                      type: 'rules:catalog-changed',
                      catalog,
                    })
                  })
                }, 300)
              }
              if (normalized === '.agents/hooks.json' || normalized === '.agents') {
                if (hooksWatchDebounceTimer) clearTimeout(hooksWatchDebounceTimer)
                hooksWatchDebounceTimer = setTimeout(() => {
                  void services.hookStore.reload(rootPath).then((catalog) => {
                    ctx.hooksInitialized = true
                    services.emitEvent({
                      kind: 'event',
                      type: 'hooks:catalog-changed',
                      catalog,
                    })
                  })
                }, 300)
              }
            }
            if (watchDebounceTimer) clearTimeout(watchDebounceTimer)
            watchDebounceTimer = setTimeout(() => {
              services.emitEvent({
                kind: 'event',
                type: 'workspace:tree-changed',
                workspaceRoot: rootPath,
              })
            }, 250)
          },
        )
      } catch {
        // 某些文件系统不支持递归 watch，静默降级为手动刷新
      }
    },

    async releaseDirectoryHandles(targetDir: string): Promise<void> {
      const targetKey = normalizePathKey(targetDir)
      const prefix = `${targetKey}/`
      if (activeWatcherRoot) {
        const watcherKey = normalizePathKey(activeWatcherRoot)
        if (watcherKey === targetKey || watcherKey.startsWith(prefix)) {
          ctx.stopWorkspaceWatcher()
        }
      }
      await services.terminalManager.closeSessionsInDirectory(targetDir)
    },

    async syncRemoteEcosystem(target: RemoteWorkspaceTarget) {
      const [remoteSkills, remoteRulesRes, remoteHooks] = await Promise.all([
        services.sshManager.call<SkillCatalogSnapshot>(target.hostId, 'skills:scan', {
          workspaceRoot: target.remotePath,
        }),
        services.sshManager.call<{
          snapshot: RuleCatalogSnapshot
          details: Record<string, RuleDetailResult>
        }>(target.hostId, 'rules:scan', { workspaceRoot: target.remotePath }),
        services.sshManager.call<{
          workspaceHooks: HookDefinition[]
          configHash: string
          diagnostics: HookDiagnostic[]
        }>(target.hostId, 'hooks:scan', { workspaceRoot: target.remotePath }),
      ])

      const skills = await services.skillRegistry.applyRemoteWorkspaceSnapshot(
        target.workspaceUri,
        remoteSkills,
        {
          readDetail: (name) =>
            services.sshManager.call<SkillDetailResult>(target.hostId, 'skills:read', {
              workspaceRoot: target.remotePath,
              name,
            }),
          readResource: (name, resourcePath) =>
            services.sshManager.call<{ relativePath: string; content: string }>(
              target.hostId,
              'skills:read',
              {
                workspaceRoot: target.remotePath,
                name,
                resourcePath,
              },
            ),
        },
      )
      const rules = await services.ruleRegistry.applyRemoteWorkspaceSnapshot(
        target.workspaceUri,
        remoteRulesRes.snapshot,
        remoteRulesRes.details,
      )
      const hooks = await services.hookStore.applyRemoteWorkspaceSnapshot(
        target.workspaceUri,
        remoteHooks,
      )
      ctx.rulesInitialized = true
      ctx.hooksInitialized = true
      return { skills, rules, hooks }
    },

    async readRemoteWorkspaceBinaryFile(
      hostId: string,
      remoteRoot: string,
      relativePath: string,
    ) {
      const payload = await services.sshManager.call<WorkspaceBinaryFilePayload>(
        hostId,
        'fs:read-binary',
        {
          workspaceRoot: remoteRoot,
          relativePath,
          maxBytes: MAX_FILE_ATTACHMENT_BYTES,
        },
        { timeoutMs: 30_000 },
      )
      return {
        buf: Buffer.from(payload.dataBase64, 'base64'),
        name: payload.name,
        relativePath: payload.relativePath,
        dataBase64: payload.dataBase64,
      }
    },
  }

  return ctx
}
