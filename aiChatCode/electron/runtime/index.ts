import { randomUUID } from 'node:crypto'
import fs, { type FSWatcher } from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import type {
  FileDiffRecord,
  GitWorktreeCreateResult,
  GitWorktreeInfo,
  GitWorktreeMergeResult,
  HookDefinition,
  HookDiagnostic,
  HookExecutionLogEntry,
  LocalFileAttachmentInput,
  LocalImageMimeType,
  RuleCatalogSnapshot,
  RuleDetailResult,
  RuntimeEvent,
  RuntimeOutgoingMessage,
  RuntimeRequest,
  SkillCatalogSnapshot,
  SkillDetailResult,
  TelemetryEventRecord,
  WorkspaceBinaryFilePayload,
  WorkspaceGitSummary,
  WorkspaceImageFilePayload,
} from '../ipc/protocol'
import {
  extractWorkspaceDisplayInfo,
  formatSshWorkspaceUri,
  isSshWorkspaceUri,
  parseSshWorkspaceUri,
} from '../ipc/workspace-uri'
import { AgentLoopEngine } from './agent/agent-loop.engine'
import { compactSessionHistory } from './agent/context-compactor'
import { buildTelemetryAccountScope, runTrackedStreamCompletion } from './agent/llm-telemetry'
import { SubagentRunnerService } from './agent/subagent-runner.service'
import { CheckpointService } from './checkpoint/checkpoint.service'
import { CloudSyncClient } from './cloud/cloud-sync.client'
import { buildSanitizedMemoryDigestMessages } from './cloud/coding-memory.sanitizer'
import { PluginPrefsStore } from './cloud/plugin-prefs.store'
import { WorkspaceCloudPrefsStore } from './cloud/workspace-cloud-prefs.store'
import { resolveAnonymousWorkspaceKey } from './cloud/workspace-scope.util'
import { DocumentParserService, MAX_FILE_ATTACHMENT_BYTES } from './files/document-parser.service'
import {
  decodeWorkspaceTextBuffer,
  detectExistingFileEncoding,
  encodeWorkspaceTextBuffer,
  looksLikeBinaryBuffer,
} from './files/text-encoding.helper'
import { normalizePathKey } from './git/git-exec'
import { GitWorkspaceService } from './git/git-workspace.service'
import { GitWorktreeService } from './git/git-worktree.service'
import { HookRunnerService } from './hooks/hook-runner.service'
import { HookStoreService } from './hooks/hook-store.service'
import { ErjCloudGatewayProvider } from './llm/cloud-gateway.provider'
import { OpenAiByokProvider } from './llm/openai-byok.provider'
import { McpClientManager } from './mcp/mcp-client.manager'
import { SessionStoreService } from './persistence/session-store.service'
import { TelemetryStoreService } from './persistence/telemetry-store.service'
import { matchAnyGlob } from './rules/glob-matcher'
import { RuleRegistryService } from './rules/rule-registry.service'
import { createParentPortSecretCipher } from './security/secret-cipher'
import { WorkspaceGuard } from './security/workspace-guard'
import { SkillRegistryService } from './skills/skill-registry.service'
import { createRemoteWorkspaceDelegate } from './ssh/remote-workspace.adapter'
import { SshConnectionManager } from './ssh/ssh-connection.manager'
import { SshHostStore } from './ssh/ssh-host.store'
import { shellQuotePosix } from './ssh/ssh-utils'
import { TerminalManagerService } from './terminal/terminal-manager.service'
import { ToolRegistryService } from './tools/tool-registry.service'
import {
  IGNORED_TREE_DIRS,
  buildDirectoryTree,
  listWorkspaceFiles,
  searchWorkspaceSymbols,
  searchWorkspaceText,
} from './workspace-fs.helpers'

const storageBaseDir =
  process.env.ERJ_CODE_USER_DATA || path.join(process.cwd(), '.erj-code-data')

let rendererPort: Electron.MessagePortMain | null = null
let activeGuard: WorkspaceGuard | null = null
let activeRemoteTarget: { hostId: string; remotePath: string; workspaceUri: string } | null = null
let activeWatcher: FSWatcher | null = null
let activeWatcherRoot: string | null = null
let watchDebounceTimer: ReturnType<typeof setTimeout> | null = null
let skillsWatchDebounceTimer: ReturnType<typeof setTimeout> | null = null
let rulesWatchDebounceTimer: ReturnType<typeof setTimeout> | null = null
let hooksWatchDebounceTimer: ReturnType<typeof setTimeout> | null = null
let mcpInitPromise: Promise<void> | null = null
let rulesInitialized = false
let hooksInitialized = false

const checkpointsDir = path.join(storageBaseDir, 'checkpoints')
const remoteCheckpointIndexPath = path.join(checkpointsDir, '_remote-index.json')
const MAX_REMOTE_CHECKPOINT_INDEX = 60

const checkpointService = new CheckpointService(checkpointsDir)
const terminalManager = new TerminalManagerService()
const toolRegistry = new ToolRegistryService()
const sessionStore = new SessionStoreService(storageBaseDir)
const telemetryStore = new TelemetryStoreService(storageBaseDir)
const skillRegistry = new SkillRegistryService()
const ruleRegistry = new RuleRegistryService(storageBaseDir)
const hookStore = new HookStoreService(storageBaseDir)
const gitWorkspaceService = new GitWorkspaceService()
const gitWorktreeService = new GitWorktreeService(storageBaseDir)
const sshHostStore = new SshHostStore(storageBaseDir)
const cloudSyncClient = new CloudSyncClient()
const pluginPrefsStore = new PluginPrefsStore(storageBaseDir)
const workspaceCloudPrefsStore = new WorkspaceCloudPrefsStore(storageBaseDir)
const documentParser = new DocumentParserService()
const remoteTurnCheckpoints = new Map<string, string>()

function loadRemoteCheckpointIndexSync(): void {
  try {
    const raw = fs.readFileSync(remoteCheckpointIndexPath, 'utf8')
    const parsed = JSON.parse(raw) as Array<{ turnId?: string; hostId?: string }>
    if (!Array.isArray(parsed)) return
    for (const item of parsed.slice(-MAX_REMOTE_CHECKPOINT_INDEX)) {
      if (typeof item?.turnId === 'string' && typeof item?.hostId === 'string') {
        remoteTurnCheckpoints.set(item.turnId, item.hostId)
      }
    }
  } catch {
    // 首次启动无索引文件时保持空映射
  }
}

function persistRemoteCheckpointIndex(): void {
  const entries = Array.from(remoteTurnCheckpoints.entries())
    .slice(-MAX_REMOTE_CHECKPOINT_INDEX)
    .map(([turnId, hostId]) => ({ turnId, hostId }))
  void fsp
    .mkdir(checkpointsDir, { recursive: true })
    .then(async () => {
      const tmpPath = `${remoteCheckpointIndexPath}.${process.pid}.tmp`
      await fsp.writeFile(tmpPath, JSON.stringify(entries), 'utf8')
      await fsp.rename(tmpPath, remoteCheckpointIndexPath)
    })
    .catch(() => undefined)
}

function sanitizeCommitMessageOutput(raw: string): string {
  const stripped = raw
    .replace(/^```[\w-]*\s*/i, '')
    .replace(/```$/i, '')
    .trim()
  const firstLine = stripped
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0) || ''
  return firstLine.replace(/^["'`]+|["'`]+$/g, '').trim()
}

loadRemoteCheckpointIndexSync()
const remoteTerminalHosts = new Map<string, string>()
const subagentRunner = new SubagentRunnerService(
  toolRegistry,
  checkpointService,
  terminalManager,
  gitWorktreeService,
)

const sendToRenderer = (msg: RuntimeOutgoingMessage): void => {
  rendererPort?.postMessage(msg)
}

const emitEvent = (evt: RuntimeEvent): void => {
  sendToRenderer(evt)
}

const hookRunner = new HookRunnerService(hookStore, (entries) => {
  emitEvent({
    kind: 'event',
    type: 'hooks:logs-appended',
    entries,
  })
})

const runtimeSecretCipher = createParentPortSecretCipher(process.parentPort)

const mcpManager = new McpClientManager(
  storageBaseDir,
  toolRegistry,
  (servers) => {
    emitEvent({
      kind: 'event',
      type: 'mcp:state-changed',
      servers,
    })
  },
  process.cwd(),
  (entries) => {
    emitEvent({
      kind: 'event',
      type: 'mcp:logs-appended',
      entries,
    })
  },
  runtimeSecretCipher,
)

function ensureMcpInitialized(): Promise<void> {
  if (!mcpInitPromise) {
    mcpInitPromise = mcpManager
      .initialize()
      .then(() => undefined)
      .catch(() => undefined)
  }
  return mcpInitPromise
}

function recordAndBroadcastTelemetry(record: TelemetryEventRecord): void {
  void telemetryStore.recordEvent(record).then((saved) => {
    emitEvent({
      kind: 'event',
      type: 'telemetry:recorded',
      record: saved,
    })
  })
}

const agentEngine = new AgentLoopEngine(
  toolRegistry,
  checkpointService,
  terminalManager,
  sessionStore,
  emitEvent,
  undefined,
  skillRegistry,
  () => mcpManager.getConnectedServerSummaries(),
  (serverId, uri) => mcpManager.readResource(serverId, uri),
  subagentRunner,
  ruleRegistry,
  hookRunner,
  cloudSyncClient,
  workspaceCloudPrefsStore,
  pluginPrefsStore,
  documentParser,
)

const sshManager = new SshConnectionManager(sshHostStore, {
  onHostsChanged: (hosts) => {
    emitEvent({ kind: 'event', type: 'ssh:hosts-changed', hosts })
  },
  onHostStateChanged: (host) => {
    emitEvent({ kind: 'event', type: 'ssh:host-state-changed', host })
  },
  onLogsAppended: (entries) => {
    emitEvent({ kind: 'event', type: 'ssh:logs-appended', entries })
  },
  onAuthPrompt: (prompt) => {
    emitEvent({ kind: 'event', type: 'ssh:auth-prompt', prompt })
  },
  onAuthPromptClosed: (requestId) => {
    emitEvent({ kind: 'event', type: 'ssh:auth-prompt-closed', requestId })
  },
  getActiveRunCount: (hostId) => agentEngine.countActiveRunsForSshHost(hostId),
  onHostDisconnected: (hostId) => {
    agentEngine.stopRunsForSshHost(hostId)
    const lower = hostId.toLowerCase()
    let removedCheckpoint = false
    for (const [turnId, ownerHost] of remoteTurnCheckpoints.entries()) {
      if (ownerHost.toLowerCase() === lower) {
        remoteTurnCheckpoints.delete(turnId)
        removedCheckpoint = true
      }
    }
    if (removedCheckpoint) {
      persistRemoteCheckpointIndex()
    }
    for (const [terminalId, ownerHost] of remoteTerminalHosts.entries()) {
      if (ownerHost.toLowerCase() === lower) {
        remoteTerminalHosts.delete(terminalId)
        terminalManager.kill(terminalId)
      }
    }
  },
})

function getActiveWorkspaceIdentifier(): string {
  if (activeRemoteTarget) return activeRemoteTarget.workspaceUri
  return activeGuard?.getRoot() || ''
}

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

async function syncRemoteEcosystem(target: {
  hostId: string
  remotePath: string
  workspaceUri: string
}): Promise<{
  skills: SkillCatalogSnapshot
  rules: RuleCatalogSnapshot
  hooks: ReturnType<typeof hookStore.getSnapshot>
}> {
  const [remoteSkills, remoteRulesRes, remoteHooks] = await Promise.all([
    sshManager.call<SkillCatalogSnapshot>(target.hostId, 'skills:scan', {
      workspaceRoot: target.remotePath,
    }),
    sshManager.call<{
      snapshot: RuleCatalogSnapshot
      details: Record<string, RuleDetailResult>
    }>(target.hostId, 'rules:scan', { workspaceRoot: target.remotePath }),
    sshManager.call<{
      workspaceHooks: HookDefinition[]
      configHash: string
      diagnostics: HookDiagnostic[]
    }>(target.hostId, 'hooks:scan', { workspaceRoot: target.remotePath }),
  ])

  const skills = await skillRegistry.applyRemoteWorkspaceSnapshot(
    target.workspaceUri,
    remoteSkills,
    {
      readDetail: (name) =>
        sshManager.call<SkillDetailResult>(target.hostId, 'skills:read', {
          workspaceRoot: target.remotePath,
          name,
        }),
      readResource: (name, resourcePath) =>
        sshManager.call<{ relativePath: string; content: string }>(target.hostId, 'skills:read', {
          workspaceRoot: target.remotePath,
          name,
          resourcePath,
        }),
    },
  )
  const rules = await ruleRegistry.applyRemoteWorkspaceSnapshot(
    target.workspaceUri,
    remoteRulesRes.snapshot,
    remoteRulesRes.details,
  )
  const hooks = await hookStore.applyRemoteWorkspaceSnapshot(target.workspaceUri, remoteHooks)
  rulesInitialized = true
  hooksInitialized = true
  return { skills, rules, hooks }
}

function resolveSessionStorageRoot(explicitRoot?: string): string {
  if (explicitRoot !== undefined) {
    return explicitRoot.trim()
  }
  return getActiveWorkspaceIdentifier()
}

function requireGuard(): WorkspaceGuard {
  if (!activeGuard) {
    throw new Error('尚未选择授权工作区目录')
  }
  return activeGuard
}

async function isRegularFile(absPath: string): Promise<boolean> {
  try {
    const stat = await fsp.stat(absPath)
    return stat.isFile()
  } catch {
    return false
  }
}

/**
 * 将回复中的文件路径引用（含 file:///、相对路径或简写文件名）确定性地解析为工作区安全相对路径
 * - 优先命中精确路径与同轮工具调用上下文 hintPaths
 * - 简写路径仅在工作区内唯一命中时返回，多处同名或不存在时显式报错
 */
async function resolveWorkspaceFileReference(
  guard: WorkspaceGuard,
  rawPath: string,
  hintPaths: string[] = [],
): Promise<{ relativePath: string }> {
  let candidate = rawPath.trim().replace(/^['"`]+|['"`]+$/g, '')
  if (!candidate) {
    throw new Error('目标文件路径不能为空')
  }

  if (/^file:\/\//i.test(candidate)) {
    let uriPath = candidate.replace(/^file:\/\//i, '')
    try {
      uriPath = decodeURIComponent(uriPath)
    } catch {
      // 保持原始编码文本交由路径校验处理
    }
    if (/^\/[A-Za-z]:[\\/]/.test(uriPath)) {
      uriPath = uriPath.slice(1)
    }
    candidate = uriPath
  }

  const normalizedSlashes = candidate.replace(/\\/g, '/')
  const isAbsoluteInput =
    path.isAbsolute(candidate) || /^[A-Za-z]:\//.test(normalizedSlashes)

  // 1) 精确路径校验（越界路径由 WorkspaceGuard 直接抛出安全拦截异常）
  const direct = guard.resolveSafePath(candidate, { allowSensitive: true })
  if (await isRegularFile(direct.absolutePath)) {
    return { relativePath: direct.relativePath }
  }

  if (isAbsoluteInput) {
    throw new Error(`工作区未找到文件: ${rawPath}`)
  }

  const needle = normalizedSlashes.replace(/^\.\/+/, '').replace(/^\/+/, '').toLowerCase()
  if (!needle) {
    throw new Error('目标文件路径不能为空')
  }

  // 2) 优先在当前回复关联的工具调用路径中做精确后缀消歧
  const hintMatches = new Set<string>()
  for (const hint of hintPaths) {
    const cleanHint = hint.trim()
    if (!cleanHint) continue
    try {
      const resolvedHint = guard.resolveSafePath(cleanHint, { allowSensitive: true })
      const relLower = resolvedHint.relativePath.toLowerCase()
      if (
        (relLower === needle || relLower.endsWith(`/${needle}`)) &&
        (await isRegularFile(resolvedHint.absolutePath))
      ) {
        hintMatches.add(resolvedHint.relativePath)
      }
    } catch {
      // 忽略无效提示路径
    }
  }
  if (hintMatches.size === 1) {
    return { relativePath: Array.from(hintMatches)[0] }
  }

  // 3) 受控遍历工作区后缀匹配（跳过依赖与构建产物目录）
  const matches: string[] = []
  const rootPath = guard.getRoot()
  let visitedDirs = 0
  const MAX_DIRS = 1500
  const MAX_DEPTH = 10

  const walk = async (dirPath: string, depth: number): Promise<void> => {
    if (depth > MAX_DEPTH || visitedDirs >= MAX_DIRS || matches.length >= 4) return
    visitedDirs += 1
    let entries: fs.Dirent[]
    try {
      entries = await fsp.readdir(dirPath, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (matches.length >= 4) return
      if (entry.isDirectory()) {
        if (IGNORED_TREE_DIRS.has(entry.name)) continue
        await walk(path.join(dirPath, entry.name), depth + 1)
      } else if (entry.isFile()) {
        const fullPath = path.join(dirPath, entry.name)
        const rel = path.relative(rootPath, fullPath).split(path.sep).join('/')
        const relLower = rel.toLowerCase()
        if (relLower === needle || relLower.endsWith(`/${needle}`)) {
          matches.push(rel)
        }
      }
    }
  }

  await walk(rootPath, 1)

  if (matches.length === 1) {
    const verified = guard.resolveSafePath(matches[0], { allowSensitive: true })
    return { relativePath: verified.relativePath }
  }
  if (matches.length > 1) {
    throw new Error(
      `存在多个同名文件（${matches.slice(0, 3).join('、')}），请使用工作区检索定位`,
    )
  }
  throw new Error(`工作区未找到文件: ${rawPath}`)
}

function stopWorkspaceWatcher(): void {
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
}

/**
 * 在卸载 Worktree 目录前释放本进程对其持有的 fs.watch 监听与 PTY 进程树句柄
 */
async function releaseDirectoryHandles(targetDir: string): Promise<void> {
  const targetKey = normalizePathKey(targetDir)
  const prefix = `${targetKey}/`
  if (activeWatcherRoot) {
    const watcherKey = normalizePathKey(activeWatcherRoot)
    if (watcherKey === targetKey || watcherKey.startsWith(prefix)) {
      stopWorkspaceWatcher()
    }
  }
  await terminalManager.closeSessionsInDirectory(targetDir)
}

function startWorkspaceWatcher(rootPath: string): void {
  stopWorkspaceWatcher()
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
              void skillRegistry.scan(rootPath).then((catalog) => {
                emitEvent({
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
              void ruleRegistry.scan(rootPath).then((catalog) => {
                rulesInitialized = true
                emitEvent({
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
              void hookStore.reload(rootPath).then((catalog) => {
                hooksInitialized = true
                emitEvent({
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
          emitEvent({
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
}

async function readRemoteWorkspaceBinaryFile(
  hostId: string,
  remoteRoot: string,
  relativePath: string,
): Promise<{ buf: Buffer; name: string; relativePath: string; dataBase64: string }> {
  const payload = await sshManager.call<WorkspaceBinaryFilePayload>(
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
}

async function handleRequest(req: RuntimeRequest): Promise<unknown> {
  switch (req.type) {
    case 'workspace:set-root': {
      const rawRoot = req.rootPath.trim()
      if (isSshWorkspaceUri(rawRoot)) {
        const parsed = parseSshWorkspaceUri(rawRoot)!
        if (!sshManager.isConnected(parsed.hostId)) {
          const connectRes = await sshManager.connect(parsed.hostId)
          if (!connectRes.ok) {
            throw new Error(connectRes.message)
          }
        }
        const verified = await sshManager.call<{ workspaceRoot: string }>(
          parsed.hostId,
          'workspace:verify',
          { workspaceRoot: parsed.remotePath },
        )
        const canonicalUri = formatSshWorkspaceUri(parsed.hostId, verified.workspaceRoot)
        stopWorkspaceWatcher()
        activeGuard = null
        activeRemoteTarget = {
          hostId: parsed.hostId,
          remotePath: verified.workspaceRoot,
          workspaceUri: canonicalUri,
        }
        await sshManager.recordRecentPath(parsed.hostId, verified.workspaceRoot)
        const { skills, rules, hooks } = await syncRemoteEcosystem(activeRemoteTarget)
        emitEvent({ kind: 'event', type: 'skills:catalog-changed', catalog: skills })
        emitEvent({ kind: 'event', type: 'rules:catalog-changed', catalog: rules })
        emitEvent({ kind: 'event', type: 'hooks:catalog-changed', catalog: hooks })
        void ensureMcpInitialized()
        return { workspaceRoot: canonicalUri }
      }
      const guard = new WorkspaceGuard(rawRoot)
      activeRemoteTarget = null
      activeGuard = guard
      mcpManager.setDefaultCwd(guard.getRoot())
      startWorkspaceWatcher(guard.getRoot())
      const [catalog, rulesCatalog, hooksCatalog] = await Promise.all([
        skillRegistry.scan(guard.getRoot()),
        ruleRegistry.scan(guard.getRoot()),
        hookStore.reload(guard.getRoot()),
      ])
      rulesInitialized = true
      hooksInitialized = true
      emitEvent({
        kind: 'event',
        type: 'skills:catalog-changed',
        catalog,
      })
      emitEvent({
        kind: 'event',
        type: 'rules:catalog-changed',
        catalog: rulesCatalog,
      })
      emitEvent({
        kind: 'event',
        type: 'hooks:catalog-changed',
        catalog: hooksCatalog,
      })
      void ensureMcpInitialized()
      return { workspaceRoot: guard.getRoot() }
    }
    case 'workspace:list-tree': {
      if (activeRemoteTarget) {
        return sshManager.call(activeRemoteTarget.hostId, 'fs:list-tree', {
          workspaceRoot: activeRemoteTarget.remotePath,
          relativePath: req.relativePath,
          maxDepth: req.maxDepth,
        })
      }
      const guard = requireGuard()
      const target = guard.resolveSafeDir(req.relativePath || '.')
      return buildDirectoryTree(
        target.absolutePath,
        guard.getRoot(),
        1,
        Math.min(5, Math.max(1, req.maxDepth ?? 3)),
      )
    }
    case 'workspace:list-files': {
      if (activeRemoteTarget) {
        return sshManager.call(activeRemoteTarget.hostId, 'fs:list-files', {
          workspaceRoot: activeRemoteTarget.remotePath,
          query: req.query,
          maxResults: req.maxResults,
        })
      }
      const guard = requireGuard()
      return listWorkspaceFiles(guard, {
        query: req.query,
        maxResults: req.maxResults,
      })
    }
    case 'workspace:resolve-file': {
      if (activeRemoteTarget) {
        return sshManager.call(activeRemoteTarget.hostId, 'fs:resolve-file', {
          workspaceRoot: activeRemoteTarget.remotePath,
          rawPath: req.rawPath,
          hintPaths: req.hintPaths,
        })
      }
      const guard = requireGuard()
      return resolveWorkspaceFileReference(guard, req.rawPath, req.hintPaths)
    }
    case 'workspace:read-file': {
      if (activeRemoteTarget) {
        return sshManager.call(activeRemoteTarget.hostId, 'fs:read-file', {
          workspaceRoot: activeRemoteTarget.remotePath,
          relativePath: req.relativePath,
        })
      }
      const guard = requireGuard()
      const { absolutePath, relativePath } = guard.resolveSafePath(
        req.relativePath,
        { allowSensitive: true },
      )
      const rawBuf = await fsp.readFile(absolutePath)
      if (looksLikeBinaryBuffer(rawBuf)) {
        throw new Error(`该文件为二进制文件（${rawBuf.length} bytes），暂不支持在文本编辑器中打开`)
      }
      return { relativePath, content: decodeWorkspaceTextBuffer(rawBuf).text }
    }
    case 'workspace:read-image-file': {
      if (activeRemoteTarget) {
        return sshManager.call(activeRemoteTarget.hostId, 'fs:read-image', {
          workspaceRoot: activeRemoteTarget.remotePath,
          relativePath: req.relativePath,
        })
      }
      const guard = requireGuard()
      const { absolutePath, relativePath } = guard.resolveSafePath(
        req.relativePath,
        { allowSensitive: true },
      )
      const ext = path.extname(relativePath).toLowerCase()
      const mimeMap: Record<string, LocalImageMimeType> = {
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.webp': 'image/webp',
        '.gif': 'image/gif',
      }
      const mimeType = mimeMap[ext]
      if (!mimeType) {
        throw new Error('仅支持读取 PNG、JPEG、WebP 或 GIF 图片文件')
      }
      const stat = await fsp.stat(absolutePath)
      if (!stat.isFile()) {
        throw new Error('目标路径不是有效图片文件')
      }
      if (stat.size > 12 * 1024 * 1024) {
        throw new Error('工作区图片文件超过 12MB 读取上限，请先压缩')
      }
      const buf = await fsp.readFile(absolutePath)
      const payload: WorkspaceImageFilePayload = {
        relativePath,
        name: path.basename(relativePath),
        mimeType,
        dataBase64: buf.toString('base64'),
        sizeBytes: buf.byteLength,
      }
      return payload
    }
    case 'workspace:write-file': {
      if (activeRemoteTarget) {
        return sshManager.call(activeRemoteTarget.hostId, 'fs:write-file', {
          workspaceRoot: activeRemoteTarget.remotePath,
          relativePath: req.relativePath,
          content: req.content,
        })
      }
      const guard = requireGuard()
      const { absolutePath, relativePath } = guard.resolveSafePath(
        req.relativePath,
        { allowSensitive: true },
      )
      const encoding = await detectExistingFileEncoding(absolutePath)
      await fsp.mkdir(path.dirname(absolutePath), { recursive: true })
      await fsp.writeFile(
        absolutePath,
        encodeWorkspaceTextBuffer(req.content, encoding),
      )
      return { relativePath, saved: true }
    }
    case 'workspace:create-entry': {
      if (activeRemoteTarget) {
        return sshManager.call(activeRemoteTarget.hostId, 'fs:create-entry', {
          workspaceRoot: activeRemoteTarget.remotePath,
          entryType: req.entryType,
          relativePath: req.relativePath,
        })
      }
      const guard = requireGuard()
      const rawRel = req.relativePath.trim()
      if (!rawRel || rawRel === '.') {
        throw new Error('目标路径不能为空或工作区根目录')
      }
      const { absolutePath, relativePath } = guard.resolveSafePath(rawRel, {
        allowSensitive: true,
      })
      const exists = await fsp
        .access(absolutePath)
        .then(() => true)
        .catch(() => false)
      if (exists) {
        throw new Error(`目标已存在: ${relativePath}`)
      }
      if (req.entryType === 'directory') {
        await fsp.mkdir(absolutePath, { recursive: true })
      } else {
        await fsp.mkdir(path.dirname(absolutePath), { recursive: true })
        await fsp.writeFile(absolutePath, '', 'utf8')
      }
      return { relativePath, entryType: req.entryType, created: true }
    }
    case 'workspace:rename-entry': {
      if (activeRemoteTarget) {
        return sshManager.call(activeRemoteTarget.hostId, 'fs:rename-entry', {
          workspaceRoot: activeRemoteTarget.remotePath,
          oldRelativePath: req.oldRelativePath,
          newRelativePath: req.newRelativePath,
        })
      }
      const guard = requireGuard()
      const oldRaw = req.oldRelativePath.trim()
      const newRaw = req.newRelativePath.trim()
      if (!oldRaw || oldRaw === '.' || !newRaw || newRaw === '.') {
        throw new Error('重命名路径不能为空或工作区根目录')
      }
      const src = guard.resolveSafePath(oldRaw, { allowSensitive: true })
      const dst = guard.resolveSafePath(newRaw, { allowSensitive: true })
      if (src.absolutePath === dst.absolutePath) {
        return {
          oldRelativePath: src.relativePath,
          newRelativePath: dst.relativePath,
          renamed: false,
        }
      }
      await fsp.stat(src.absolutePath)
      const isCaseOnlyRename = src.absolutePath.toLowerCase() === dst.absolutePath.toLowerCase()
      if (!isCaseOnlyRename) {
        const dstExists = await fsp
          .access(dst.absolutePath)
          .then(() => true)
          .catch(() => false)
        if (dstExists) {
          throw new Error(`目标名称已存在: ${dst.relativePath}`)
        }
      }
      await fsp.mkdir(path.dirname(dst.absolutePath), { recursive: true })
      await fsp.rename(src.absolutePath, dst.absolutePath)
      return {
        oldRelativePath: src.relativePath,
        newRelativePath: dst.relativePath,
        renamed: true,
      }
    }
    case 'workspace:delete-entry': {
      if (activeRemoteTarget) {
        return sshManager.call(activeRemoteTarget.hostId, 'fs:delete-entry', {
          workspaceRoot: activeRemoteTarget.remotePath,
          relativePath: req.relativePath,
        })
      }
      const guard = requireGuard()
      const rawRel = req.relativePath.trim()
      if (!rawRel || rawRel === '.') {
        throw new Error('禁止删除工作区根目录')
      }
      const { absolutePath, relativePath } = guard.resolveSafePath(rawRel, {
        allowSensitive: true,
      })
      if (path.resolve(absolutePath) === path.resolve(guard.getRoot())) {
        throw new Error('禁止删除工作区根目录')
      }
      await fsp.stat(absolutePath)
      await fsp.rm(absolutePath, { recursive: true, force: false })
      return { relativePath, deleted: true }
    }
    case 'workspace:git-status': {
      if (activeRemoteTarget) {
        const summary = await sshManager.call<WorkspaceGitSummary>(
          activeRemoteTarget.hostId,
          'git:status',
          { workspaceRoot: activeRemoteTarget.remotePath },
        )
        return mapRemoteGitSummary(activeRemoteTarget.hostId, summary)
      }
      const guard = requireGuard()
      return gitWorkspaceService.getStatus(guard.getRoot())
    }
    case 'workspace:git-branches': {
      if (activeRemoteTarget) {
        return sshManager.call(activeRemoteTarget.hostId, 'git:branches', {
          workspaceRoot: activeRemoteTarget.remotePath,
        })
      }
      const guard = requireGuard()
      return gitWorkspaceService.getBranches(guard.getRoot())
    }
    case 'workspace:git-checkout': {
      if (activeRemoteTarget) {
        const summary = await sshManager.call<WorkspaceGitSummary>(
          activeRemoteTarget.hostId,
          'git:checkout',
          {
            workspaceRoot: activeRemoteTarget.remotePath,
            branch: req.branch,
            create: req.create,
          },
        )
        return mapRemoteGitSummary(activeRemoteTarget.hostId, summary)
      }
      const guard = requireGuard()
      return gitWorkspaceService.checkoutBranch(guard.getRoot(), req.branch, req.create)
    }
    case 'workspace:search-text': {
      if (activeRemoteTarget) {
        return sshManager.call(activeRemoteTarget.hostId, 'fs:search-text', {
          workspaceRoot: activeRemoteTarget.remotePath,
          query: req.query,
          maxResults: req.maxResults,
        })
      }
      const guard = requireGuard()
      return searchWorkspaceText(
        guard,
        req.query,
        Math.min(80, Math.max(5, req.maxResults ?? 40)),
      )
    }
    case 'workspace:search-symbols': {
      if (activeRemoteTarget) {
        return sshManager.call(activeRemoteTarget.hostId, 'fs:search-symbols', {
          workspaceRoot: activeRemoteTarget.remotePath,
          query: req.query,
          maxResults: req.maxResults,
        })
      }
      const guard = requireGuard()
      return searchWorkspaceSymbols(
        guard,
        req.query,
        Math.min(50, Math.max(5, req.maxResults ?? 25)),
      )
    }
    case 'workspace:git-stage': {
      if (activeRemoteTarget) {
        const summary = await sshManager.call<WorkspaceGitSummary>(
          activeRemoteTarget.hostId,
          'git:stage',
          {
            workspaceRoot: activeRemoteTarget.remotePath,
            paths: req.paths,
            stage: req.stage,
          },
        )
        return mapRemoteGitSummary(activeRemoteTarget.hostId, summary)
      }
      const guard = requireGuard()
      const safeRelPaths = req.paths.map(
        (p) => guard.resolveSafePath(p, { allowSensitive: true }).relativePath,
      )
      return gitWorkspaceService.stageFiles(guard.getRoot(), safeRelPaths, req.stage)
    }
    case 'workspace:git-discard': {
      if (activeRemoteTarget) {
        const summary = await sshManager.call<WorkspaceGitSummary>(
          activeRemoteTarget.hostId,
          'git:discard',
          {
            workspaceRoot: activeRemoteTarget.remotePath,
            paths: req.paths,
          },
        )
        return mapRemoteGitSummary(activeRemoteTarget.hostId, summary)
      }
      const guard = requireGuard()
      const safeRelPaths = req.paths.map(
        (p) => guard.resolveSafePath(p, { allowSensitive: true }).relativePath,
      )
      return gitWorkspaceService.discardFiles(guard.getRoot(), safeRelPaths)
    }
    case 'workspace:git-commit': {
      if (activeRemoteTarget) {
        const summary = await sshManager.call<WorkspaceGitSummary>(
          activeRemoteTarget.hostId,
          'git:commit',
          {
            workspaceRoot: activeRemoteTarget.remotePath,
            message: req.message,
          },
        )
        return mapRemoteGitSummary(activeRemoteTarget.hostId, summary)
      }
      const guard = requireGuard()
      return gitWorkspaceService.commit(guard.getRoot(), req.message)
    }
    case 'workspace:generate-commit-message': {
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
      const draftCtx = activeRemoteTarget
        ? await sshManager.call<{
            scope: 'staged' | 'working-tree'
            filePaths: string[]
            statText: string
            diffText: string
          }>(activeRemoteTarget.hostId, 'git:commit-draft-context', {
            workspaceRoot: activeRemoteTarget.remotePath,
          })
        : await gitWorkspaceService.getCommitDraftContext(requireGuard().getRoot())

      const provider = useByok
        ? new OpenAiByokProvider(
            req.byokConfig?.baseUrl || '',
            req.byokConfig?.apiKey || '',
          )
        : new ErjCloudGatewayProvider(req.apiBaseUrl, req.jwtToken)

      const abortController = new AbortController()
      const timeoutHandle = setTimeout(() => abortController.abort(), 30_000)
      const draftReqId = `cg_cmt_${randomUUID().replace(/-/g, '').slice(0, 20)}`
      const wsRoot = getActiveWorkspaceIdentifier()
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
            projectName: wsRoot ? extractWorkspaceDisplayInfo(wsRoot).name || '未归属项目' : '未归属项目',
            turnId: `turn_${draftReqId.slice(3)}`,
            stepIndex: 1,
            onTelemetryEvent: recordAndBroadcastTelemetry,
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
    }
    case 'workspace:git-file-diff': {
      if (activeRemoteTarget) {
        return sshManager.call(activeRemoteTarget.hostId, 'git:file-diff', {
          workspaceRoot: activeRemoteTarget.remotePath,
          relativePath: req.relativePath,
          scope: req.scope,
        })
      }
      const guard = requireGuard()
      const safeRelPath = guard.resolveSafePath(req.relativePath, {
        allowSensitive: true,
      }).relativePath
      return gitWorkspaceService.getFileDiff(guard.getRoot(), safeRelPath, req.scope)
    }
    case 'workspace:git-log': {
      if (activeRemoteTarget) {
        return sshManager.call(activeRemoteTarget.hostId, 'git:log', {
          workspaceRoot: activeRemoteTarget.remotePath,
          limit: req.limit,
        })
      }
      const guard = requireGuard()
      return gitWorkspaceService.getLog(guard.getRoot(), req.limit)
    }
    case 'workspace:git-commit-files': {
      if (activeRemoteTarget) {
        return sshManager.call(activeRemoteTarget.hostId, 'git:commit-files', {
          workspaceRoot: activeRemoteTarget.remotePath,
          hash: req.hash,
        })
      }
      const guard = requireGuard()
      return gitWorkspaceService.getCommitFiles(guard.getRoot(), req.hash)
    }
    case 'workspace:git-commit-file-diff': {
      if (activeRemoteTarget) {
        return sshManager.call(activeRemoteTarget.hostId, 'git:commit-file-diff', {
          workspaceRoot: activeRemoteTarget.remotePath,
          hash: req.hash,
          relativePath: req.relativePath,
        })
      }
      const guard = requireGuard()
      const safeRelPath = guard.resolveSafePath(req.relativePath, {
        allowSensitive: true,
      }).relativePath
      return gitWorkspaceService.getCommitFileDiff(guard.getRoot(), req.hash, safeRelPath)
    }
    case 'workspace:git-fetch': {
      if (activeRemoteTarget) {
        return sshManager.call(activeRemoteTarget.hostId, 'git:fetch', {
          workspaceRoot: activeRemoteTarget.remotePath,
        })
      }
      const guard = requireGuard()
      return gitWorkspaceService.fetch(guard.getRoot())
    }
    case 'workspace:git-pull': {
      if (activeRemoteTarget) {
        return sshManager.call(activeRemoteTarget.hostId, 'git:pull', {
          workspaceRoot: activeRemoteTarget.remotePath,
        })
      }
      const guard = requireGuard()
      return gitWorkspaceService.pullFastForwardOnly(guard.getRoot())
    }
    case 'workspace:git-push': {
      if (activeRemoteTarget) {
        return sshManager.call(activeRemoteTarget.hostId, 'git:push', {
          workspaceRoot: activeRemoteTarget.remotePath,
        })
      }
      const guard = requireGuard()
      return gitWorkspaceService.push(guard.getRoot())
    }
    case 'workspace:git-worktree-list': {
      if (activeRemoteTarget) {
        const hostId = activeRemoteTarget.hostId
        const items = await sshManager.call<GitWorktreeInfo[]>(hostId, 'git:worktree-list', {
          workspaceRoot: activeRemoteTarget.remotePath,
        })
        return items.map((item) => ({
          ...item,
          path: formatSshWorkspaceUri(hostId, item.path),
        }))
      }
      const guard = requireGuard()
      return gitWorktreeService.listWorktrees(guard.getRoot())
    }
    case 'workspace:git-worktree-create': {
      if (activeRemoteTarget) {
        const hostId = activeRemoteTarget.hostId
        const created = await sshManager.call<GitWorktreeCreateResult>(
          hostId,
          'git:worktree-create',
          {
            workspaceRoot: activeRemoteTarget.remotePath,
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
      const guard = requireGuard()
      return gitWorktreeService.createWorktree({
        repoRoot: guard.getRoot(),
        branch: req.branch,
        baseBranch: req.baseBranch,
        copyEnvFiles: req.copyEnvFiles,
      })
    }
    case 'workspace:git-worktree-merge': {
      if (activeRemoteTarget) {
        const hostId = activeRemoteTarget.hostId
        const remoteWtPath = extractRemoteWorktreePath(hostId, req.worktreePath)
        const result = await sshManager.call<GitWorktreeMergeResult>(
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
          await sessionStore.markWorktreeCleaned(parentUri, wtUri)
          if (normalizePathKey(activeRemoteTarget.workspaceUri) === normalizePathKey(wtUri)) {
            activeRemoteTarget = {
              hostId,
              remotePath: result.parentRepoRoot,
              workspaceUri: parentUri,
            }
            const eco = await syncRemoteEcosystem(activeRemoteTarget).catch(() => null)
            if (eco) {
              emitEvent({ kind: 'event', type: 'skills:catalog-changed', catalog: eco.skills })
              emitEvent({ kind: 'event', type: 'rules:catalog-changed', catalog: eco.rules })
              emitEvent({ kind: 'event', type: 'hooks:catalog-changed', catalog: eco.hooks })
            }
          }
        }
        return { ...result, parentRepoRoot: parentUri }
      }
      const guard = requireGuard()
      const result = await gitWorktreeService.mergeWorktreeBack({
        worktreePath: req.worktreePath,
        targetBranch: req.targetBranch,
        strategy: req.strategy,
        commitMessage: req.commitMessage,
        cleanupAfterMerge: req.cleanupAfterMerge,
        releaseHandles: releaseDirectoryHandles,
      })
      if (result.merged && result.cleanedUp) {
        await sessionStore.markWorktreeCleaned(result.parentRepoRoot, req.worktreePath)
        if (normalizePathKey(guard.getRoot()) === normalizePathKey(req.worktreePath)) {
          activeGuard = new WorkspaceGuard(result.parentRepoRoot)
          mcpManager.setDefaultCwd(activeGuard.getRoot())
          startWorkspaceWatcher(activeGuard.getRoot())
        }
      }
      return result
    }
    case 'workspace:git-worktree-remove': {
      if (activeRemoteTarget) {
        const hostId = activeRemoteTarget.hostId
        const remoteWtPath = extractRemoteWorktreePath(hostId, req.worktreePath)
        const result = await sshManager.call<{
          removedPath: string
          deletedBranch?: string
          parentRepoRoot: string
        }>(
          hostId,
          'git:worktree-remove',
          {
            workspaceRoot: activeRemoteTarget.remotePath,
            worktreePath: remoteWtPath,
            deleteBranch: req.deleteBranch,
            forceRemove: req.forceRemove,
          },
          { timeoutMs: 60_000 },
        )
        const parentUri = formatSshWorkspaceUri(hostId, result.parentRepoRoot)
        const wtUri = formatSshWorkspaceUri(hostId, remoteWtPath)
        await sessionStore.markWorktreeCleaned(parentUri, wtUri)
        if (normalizePathKey(activeRemoteTarget.workspaceUri) === normalizePathKey(wtUri)) {
          activeRemoteTarget = {
            hostId,
            remotePath: result.parentRepoRoot,
            workspaceUri: parentUri,
          }
          const eco = await syncRemoteEcosystem(activeRemoteTarget).catch(() => null)
          if (eco) {
            emitEvent({ kind: 'event', type: 'skills:catalog-changed', catalog: eco.skills })
            emitEvent({ kind: 'event', type: 'rules:catalog-changed', catalog: eco.rules })
            emitEvent({ kind: 'event', type: 'hooks:catalog-changed', catalog: eco.hooks })
          }
        }
        return {
          ...result,
          removedPath: formatSshWorkspaceUri(hostId, result.removedPath),
          parentRepoRoot: parentUri,
        }
      }
      const guard = requireGuard()
      const result = await gitWorktreeService.removeWorktree({
        repoRoot: guard.getRoot(),
        worktreePath: req.worktreePath,
        deleteBranch: req.deleteBranch,
        forceRemove: req.forceRemove,
        releaseHandles: releaseDirectoryHandles,
      })
      await sessionStore.markWorktreeCleaned(result.parentRepoRoot, req.worktreePath)
      if (normalizePathKey(guard.getRoot()) === normalizePathKey(req.worktreePath)) {
        activeGuard = new WorkspaceGuard(result.parentRepoRoot)
        mcpManager.setDefaultCwd(activeGuard.getRoot())
        startWorkspaceWatcher(activeGuard.getRoot())
      }
      return result
    }
    case 'agent:start-run': {
      const explicitExecRoot =
        req.executionWorkspaceRoot?.trim() || req.worktree?.worktreePath?.trim() || ''
      const isStandalone =
        Boolean(req.standalone) || (!explicitExecRoot && !activeGuard && !activeRemoteTarget)
      let runGuard: WorkspaceGuard | undefined
      let remoteWorkspace: ReturnType<typeof createRemoteWorkspaceDelegate> | undefined
      let executionIdentifier = ''

      if (isStandalone) {
        await ensureMcpInitialized()
        if (!skillRegistry.hasSkills() && !skillRegistry.getCatalogSnapshot().workspaceRoot) {
          await skillRegistry.scan('').catch(() => undefined)
        }
        if (!rulesInitialized) {
          await ruleRegistry.scan('').catch(() => undefined)
          rulesInitialized = true
        }
        if (!hooksInitialized) {
          await hookStore.reload('').catch(() => undefined)
          hooksInitialized = true
        }
      } else {
        const targetRoot = explicitExecRoot || getActiveWorkspaceIdentifier()
        if (isSshWorkspaceUri(targetRoot)) {
          const parsed = parseSshWorkspaceUri(targetRoot)!
          if (!sshManager.isConnected(parsed.hostId)) {
            throw new Error(`SSH 主机 ${parsed.hostId} 未连接，请先重连后再发起任务`)
          }
          const canonicalUri = formatSshWorkspaceUri(parsed.hostId, parsed.remotePath)
          const hostView = sshManager.getHostViewSync(parsed.hostId)
          if (
            !rulesInitialized ||
            ruleRegistry.getCatalogSnapshot().workspaceRoot !== canonicalUri ||
            hookStore.getSnapshot().workspaceRoot !== canonicalUri
          ) {
            await syncRemoteEcosystem({
              hostId: parsed.hostId,
              remotePath: parsed.remotePath,
              workspaceUri: canonicalUri,
            })
          }
          remoteWorkspace = createRemoteWorkspaceDelegate({
            sshManager,
            hookStore,
            hookRunner,
            workspaceUri: canonicalUri,
            hostId: parsed.hostId,
            hostLabel: hostView?.config.label || parsed.hostId,
            remotePath: parsed.remotePath,
            remotePlatform: hostView?.remotePlatform,
            onTurnCheckpointRecorded: (turnId, hostId) => {
              remoteTurnCheckpoints.set(turnId, hostId)
              persistRemoteCheckpointIndex()
            },
          })
          executionIdentifier = canonicalUri
        } else {
          runGuard = new WorkspaceGuard(targetRoot)
          executionIdentifier = runGuard.getRoot()
          if (!rulesInitialized || ruleRegistry.getCatalogSnapshot().workspaceRoot !== targetRoot) {
            await ruleRegistry.scan(targetRoot).catch(() => undefined)
            rulesInitialized = true
          }
          if (!hooksInitialized || hookStore.getSnapshot().workspaceRoot !== targetRoot) {
            await hookStore.reload(targetRoot).catch(() => undefined)
            hooksInitialized = true
          }
        }
      }
      agentEngine.assertCanStartRun(req.sessionId, executionIdentifier, req.mode)
      if (req.apiBaseUrl && req.jwtToken) {
        cloudSyncClient.setAuthContext({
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
              const remoteFile = await readRemoteWorkspaceBinaryFile(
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
      void agentEngine.executeRun({
        sessionId: req.sessionId,
        sessionWorkspaceRoot: isStandalone ? '' : req.sessionWorkspaceRoot,
        worktree: isStandalone ? undefined : req.worktree,
        prompt: req.prompt,
        modelId: effectiveModelId,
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
        accountScope,
        onTelemetryEvent: recordAndBroadcastTelemetry,
      })
      return { started: true, sessionId: req.sessionId }
    }
    case 'agent:list-active-runs': {
      return agentEngine.listActiveRuns()
    }
    case 'agent:compact-session': {
      const storageRoot = resolveSessionStorageRoot(req.sessionWorkspaceRoot)
      const existing = await sessionStore.loadSession(storageRoot, req.sessionId)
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
      const nextMessages = await compactSessionHistory({
        sessionId: req.sessionId,
        messages: existing.messages,
        provider,
        modelId: effectiveModelId,
        accountScope: compactAccountScope,
        sessionTitle: existing.title,
        workspaceRoot: compactWorkspaceRoot,
        projectName: compactProjectName,
        onCreditsUpdated: (creditsSnapshot, charge) => {
          emitEvent({
            kind: 'event',
            type: 'agent:credits-updated',
            creditsSnapshot,
            charge,
          })
        },
        onTelemetryEvent: recordAndBroadcastTelemetry,
      })
      await sessionStore.saveSession({
        ...existing,
        updatedAt: Date.now(),
        messageCount: nextMessages.length,
        messages: nextMessages,
      })
      return { compacted: true, messages: nextMessages }
    }
    case 'agent:stop-run': {
      return { stopped: agentEngine.stopRun(req.sessionId) }
    }
    case 'agent:steer-run': {
      return { steered: agentEngine.steerRun(req.sessionId, req.message) }
    }
    case 'agent:decide-approval': {
      return {
        decided: agentEngine.decideApproval(
          req.approvalId,
          req.decision,
          req.trustReadonlyCommands,
          req.trustMcpServerId,
        ),
      }
    }
    case 'agent:list-sessions': {
      return sessionStore.listSessions(getActiveWorkspaceIdentifier())
    }
    case 'agent:list-all-sessions': {
      const roots = [...req.workspaceRoots]
      const current = getActiveWorkspaceIdentifier()
      if (current) roots.unshift(current)
      return sessionStore.listSessionsAcrossWorkspaces(roots)
    }
    case 'agent:toggle-pin-session': {
      const pinned = await sessionStore.togglePinSession(
        req.workspaceRoot,
        req.sessionId,
      )
      return { pinned }
    }
    case 'agent:rename-session': {
      const storageRoot = resolveSessionStorageRoot(req.workspaceRoot)
      const summary = await sessionStore.renameSession(
        storageRoot,
        req.sessionId,
        req.title,
      )
      if (!summary) {
        throw new Error('目标会话不存在或尚未落盘')
      }
      return summary
    }
    case 'agent:set-session-unread': {
      const storageRoot = resolveSessionStorageRoot(req.workspaceRoot)
      const unread = await sessionStore.setSessionUnread(
        storageRoot,
        req.sessionId,
        req.unread,
      )
      return { unread }
    }
    case 'agent:set-session-archived': {
      const storageRoot = resolveSessionStorageRoot(req.workspaceRoot)
      const archived = await sessionStore.setSessionArchived(
        storageRoot,
        req.sessionId,
        req.archived,
      )
      return { archived }
    }
    case 'agent:fork-session': {
      const storageRoot = resolveSessionStorageRoot(req.workspaceRoot)
      const forked = await sessionStore.forkSession(storageRoot, req.sessionId, {
        title: req.title,
        worktree: req.worktree,
      })
      if (!forked) {
        throw new Error('源会话不存在或尚未落盘，无法创建分支会话')
      }
      return forked
    }
    case 'agent:get-session-path': {
      const storageRoot = resolveSessionStorageRoot(req.workspaceRoot)
      return {
        filePath: sessionStore.getSessionFilePath(storageRoot, req.sessionId),
      }
    }
    case 'agent:rewind-session': {
      const storageRoot = resolveSessionStorageRoot(req.workspaceRoot)
      const result = await sessionStore.rewindSession(
        storageRoot,
        req.sessionId,
        req.targetMessageId,
      )
      if (!result) {
        throw new Error('目标会话不存在或尚未落盘，无法撤回')
      }
      return result
    }
    case 'agent:load-session': {
      const storageRoot = resolveSessionStorageRoot(req.workspaceRoot)
      return sessionStore.loadSession(storageRoot, req.sessionId)
    }
    case 'agent:delete-session': {
      const storageRoot = resolveSessionStorageRoot(req.workspaceRoot)
      await sessionStore.deleteSession(storageRoot, req.sessionId)
      return { deleted: true }
    }
    case 'session:read-attachment': {
      const storageRoot = resolveSessionStorageRoot(req.workspaceRoot)
      const dataUrl = await sessionStore.readImageAttachmentDataUrl(
        storageRoot,
        req.sessionId,
        req.attachmentFileName,
        req.mimeType,
      )
      return { dataUrl }
    }
    case 'file:inspect-draft': {
      if (req.workspaceRelativePath) {
        if (activeRemoteTarget) {
          const remoteFile = await readRemoteWorkspaceBinaryFile(
            activeRemoteTarget.hostId,
            activeRemoteTarget.remotePath,
            req.workspaceRelativePath,
          )
          return documentParser.inspectBuffer(remoteFile.buf, req.name || remoteFile.name)
        }
        if (!activeGuard) {
          throw new Error('当前未关联工作区，无法读取工作区文件')
        }
        const { absolutePath } = activeGuard.resolveSafePath(req.workspaceRelativePath)
        return documentParser.inspectFile(absolutePath, req.name || path.basename(absolutePath))
      }
      if (req.sourcePath?.trim()) {
        const resolved = path.resolve(req.sourcePath.trim())
        return documentParser.inspectFile(resolved, req.name || path.basename(resolved))
      }
      if (req.dataBase64) {
        const rawB64 = req.dataBase64.replace(/^data:[^;]+;base64,/i, '').trim()
        const buf = Buffer.from(rawB64, 'base64')
        return documentParser.inspectBuffer(buf, req.name || 'attachment.txt')
      }
      throw new Error('缺少可探测的文件路径或数据载荷')
    }
    case 'session:read-file-preview': {
      if (req.workspaceRelativePath) {
        const explicitRoot = req.workspaceRoot?.trim() || ''
        if (explicitRoot && isSshWorkspaceUri(explicitRoot)) {
          const parsed = parseSshWorkspaceUri(explicitRoot)
          if (!parsed) {
            throw new Error(`无效的 SSH 工作区地址: ${explicitRoot}`)
          }
          const remoteFile = await readRemoteWorkspaceBinaryFile(
            parsed.hostId,
            parsed.remotePath,
            req.workspaceRelativePath,
          )
          return documentParser.readPreviewFromBuffer(
            remoteFile.buf,
            req.name || remoteFile.name,
            { sheet: req.sheet, maxRows: req.maxRows, maxLines: req.maxLines },
          )
        }
        if (activeRemoteTarget && !explicitRoot) {
          const remoteFile = await readRemoteWorkspaceBinaryFile(
            activeRemoteTarget.hostId,
            activeRemoteTarget.remotePath,
            req.workspaceRelativePath,
          )
          return documentParser.readPreviewFromBuffer(
            remoteFile.buf,
            req.name || remoteFile.name,
            { sheet: req.sheet, maxRows: req.maxRows, maxLines: req.maxLines },
          )
        }
        const targetGuard = explicitRoot
          ? activeGuard && normalizePathKey(activeGuard.getRoot()) === normalizePathKey(explicitRoot)
            ? activeGuard
            : new WorkspaceGuard(explicitRoot)
          : activeGuard
        if (!targetGuard) {
          throw new Error('当前未关联工作区，无法预览工作区文件')
        }
        const { absolutePath } = targetGuard.resolveSafePath(req.workspaceRelativePath)
        return documentParser.readPreviewFromFile(
          absolutePath,
          req.name || path.basename(absolutePath),
          { sheet: req.sheet, maxRows: req.maxRows, maxLines: req.maxLines },
        )
      }
      if (req.sourcePath?.trim()) {
        const resolved = path.resolve(req.sourcePath.trim())
        return documentParser.readPreviewFromFile(
          resolved,
          req.name || path.basename(resolved),
          { sheet: req.sheet, maxRows: req.maxRows, maxLines: req.maxLines },
        )
      }
      if (req.dataBase64) {
        const rawB64 = req.dataBase64.replace(/^data:[^;]+;base64,/i, '').trim()
        const buf = Buffer.from(rawB64, 'base64')
        return documentParser.readPreviewFromBuffer(buf, req.name || 'attachment.txt', {
          sheet: req.sheet,
          maxRows: req.maxRows,
          maxLines: req.maxLines,
        })
      }
      if (req.sessionId && req.attachmentFileName) {
        const storageRoot = resolveSessionStorageRoot(req.workspaceRoot)
        const primaryPath = sessionStore.resolveSessionAttachmentPath(
          storageRoot,
          req.sessionId,
          req.attachmentFileName,
        )
        const outputPath = sessionStore.resolveSessionAttachmentPath(
          storageRoot,
          req.sessionId,
          req.attachmentFileName,
          'outputs',
        )
        let diskPath: string | null = null
        if (primaryPath && (await fsp.stat(primaryPath).then(() => true).catch(() => false))) {
          diskPath = primaryPath
        } else if (outputPath && (await fsp.stat(outputPath).then(() => true).catch(() => false))) {
          diskPath = outputPath
        }
        if (!diskPath) {
          throw new Error('附件文件不存在或路径无效，无法预览')
        }
        return documentParser.readPreviewFromFile(
          diskPath,
          req.name || req.attachmentFileName,
          { sheet: req.sheet, maxRows: req.maxRows, maxLines: req.maxLines },
        )
      }
      throw new Error('缺少可预览的文件目标')
    }
    case 'agent:mark-worktree-cleaned': {
      const updated = await sessionStore.markWorktreeCleaned(
        req.workspaceRoot,
        req.worktreePath,
      )
      return { updated }
    }
    case 'checkpoint:get-turn-diffs': {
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
        const hostId = remoteTurnCheckpoints.get(tid)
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
        collectDiffs(await checkpointService.getDiffsForTurns(localTurnIds))
      }
      for (const [hostId, hostTurnIds] of remoteByHost.entries()) {
        if (!sshManager.isConnected(hostId)) continue
        const remoteDiffs = await sshManager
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
    }
    case 'checkpoint:revert-file': {
      const remoteHostId = remoteTurnCheckpoints.get(req.turnId)
      if (remoteHostId) {
        if (!sshManager.isConnected(remoteHostId)) {
          throw new Error('远端 SSH 连接已重置，该轮 Checkpoint 快照已失效')
        }
        return sshManager.call(remoteHostId, 'checkpoint:revert-file', {
          turnId: req.turnId,
          relativePath: req.relativePath,
        })
      }
      const res = await checkpointService.revertFile(req.turnId, req.relativePath)
      if (checkpointService.getTurnDiffs(req.turnId).length === 0) {
        remoteTurnCheckpoints.delete(req.turnId)
      }
      return res
    }
    case 'checkpoint:revert-turn': {
      const remoteHostId = remoteTurnCheckpoints.get(req.turnId)
      if (remoteHostId) {
        if (!sshManager.isConnected(remoteHostId)) {
          throw new Error('远端 SSH 连接已重置，该轮 Checkpoint 快照已失效')
        }
        const reverted = await sshManager.call<string[]>(remoteHostId, 'checkpoint:revert-turn', {
          turnId: req.turnId,
        })
        remoteTurnCheckpoints.delete(req.turnId)
        persistRemoteCheckpointIndex()
        return { reverted }
      }
      const reverted = await checkpointService.revertTurn(req.turnId)
      return { reverted }
    }
    case 'terminal:create': {
      if (activeRemoteTarget) {
        const target = activeRemoteTarget
        const { shell, args } = await sshManager.resolveInteractiveTerminalCommand(
          target.hostId,
          target.remotePath,
          shellQuotePosix,
        )
        const created = await terminalManager.createSession(
          { cwd: process.cwd(), cols: req.cols, rows: req.rows, shell, args },
          {
            onData: (terminalId, data) => {
              emitEvent({ kind: 'event', type: 'terminal:data', terminalId, data })
            },
            onExit: (terminalId, exitCode) => {
              remoteTerminalHosts.delete(terminalId)
              emitEvent({
                kind: 'event',
                type: 'terminal:exit',
                terminalId,
                exitCode,
              })
            },
          },
        )
        remoteTerminalHosts.set(created.terminalId, target.hostId)
        return {
          ...created,
          sshHostId: target.hostId,
          workspaceRoot: target.workspaceUri,
        }
      }
      const boundRoot = activeGuard ? activeGuard.getRoot() : ''
      const cwd = boundRoot || process.cwd()
      const created = await terminalManager.createSession(
        { cwd, cols: req.cols, rows: req.rows },
        {
          onData: (terminalId, data) => {
            emitEvent({ kind: 'event', type: 'terminal:data', terminalId, data })
          },
          onExit: (terminalId, exitCode) => {
            emitEvent({
              kind: 'event',
              type: 'terminal:exit',
              terminalId,
              exitCode,
            })
          },
        },
      )
      return { ...created, workspaceRoot: boundRoot }
    }
    case 'terminal:write': {
      terminalManager.write(req.terminalId, req.data)
      return { ok: true }
    }
    case 'terminal:resize': {
      terminalManager.resize(req.terminalId, req.cols, req.rows)
      return { ok: true }
    }
    case 'terminal:kill': {
      terminalManager.kill(req.terminalId)
      return { ok: true }
    }
    case 'mcp:list-servers': {
      await ensureMcpInitialized()
      return mcpManager.getStates()
    }
    case 'mcp:save-server': {
      await ensureMcpInitialized()
      return mcpManager.saveServer(req.config)
    }
    case 'mcp:remove-server': {
      await ensureMcpInitialized()
      return { removed: await mcpManager.removeServer(req.serverId) }
    }
    case 'mcp:toggle-server': {
      await ensureMcpInitialized()
      return mcpManager.toggleServer(req.serverId, req.enabled)
    }
    case 'mcp:reconnect-server': {
      await ensureMcpInitialized()
      return mcpManager.reconnectServer(req.serverId)
    }
    case 'mcp:import-json': {
      await ensureMcpInitialized()
      return mcpManager.importFromJson(req.rawJson)
    }
    case 'mcp:read-resource': {
      await ensureMcpInitialized()
      return mcpManager.readResource(req.serverId, req.uri)
    }
    case 'mcp:get-prompt': {
      await ensureMcpInitialized()
      return mcpManager.getPrompt(req.serverId, req.name, req.arguments)
    }
    case 'mcp:refresh-capabilities': {
      await ensureMcpInitialized()
      return mcpManager.refreshServerCapabilities(req.serverId)
    }
    case 'mcp:list-logs': {
      await ensureMcpInitialized()
      return mcpManager.listLogs(req.serverId, req.limit)
    }
    case 'mcp:clear-logs': {
      await ensureMcpInitialized()
      return { cleared: mcpManager.clearLogs(req.serverId) }
    }
    case 'mcp:export-logs': {
      await ensureMcpInitialized()
      return { content: mcpManager.exportLogs(req.format, req.serverId) }
    }
    case 'skills:list': {
      if (activeRemoteTarget) {
        if (skillRegistry.getCatalogSnapshot().workspaceRoot !== activeRemoteTarget.workspaceUri) {
          return (await syncRemoteEcosystem(activeRemoteTarget)).skills
        }
        return skillRegistry.getCatalogSnapshot()
      }
      const root = activeGuard?.getRoot() || ''
      if (root && skillRegistry.getCatalogSnapshot().workspaceRoot !== root) {
        return skillRegistry.scan(root)
      }
      if (!root && !skillRegistry.hasSkills()) {
        return skillRegistry.scan('')
      }
      return skillRegistry.getCatalogSnapshot()
    }
    case 'skills:refresh': {
      if (activeRemoteTarget) {
        const catalog = (await syncRemoteEcosystem(activeRemoteTarget)).skills
        emitEvent({ kind: 'event', type: 'skills:catalog-changed', catalog })
        return catalog
      }
      const root = activeGuard?.getRoot() || ''
      const catalog = await skillRegistry.scan(root)
      emitEvent({
        kind: 'event',
        type: 'skills:catalog-changed',
        catalog,
      })
      return catalog
    }
    case 'skills:read': {
      if (req.resourcePath) {
        return skillRegistry.loadSkillResource(req.name, req.resourcePath)
      }
      return skillRegistry.loadSkillDetail(req.name)
    }
    case 'rules:list': {
      if (activeRemoteTarget) {
        if (
          !rulesInitialized ||
          ruleRegistry.getCatalogSnapshot().workspaceRoot !== activeRemoteTarget.workspaceUri
        ) {
          return (await syncRemoteEcosystem(activeRemoteTarget)).rules
        }
        return ruleRegistry.getCatalogSnapshot()
      }
      const root = activeGuard?.getRoot() || ''
      if (!rulesInitialized || ruleRegistry.getCatalogSnapshot().workspaceRoot !== root) {
        rulesInitialized = true
        return ruleRegistry.scan(root)
      }
      return ruleRegistry.getCatalogSnapshot()
    }
    case 'rules:refresh': {
      if (activeRemoteTarget) {
        const catalog = (await syncRemoteEcosystem(activeRemoteTarget)).rules
        emitEvent({ kind: 'event', type: 'rules:catalog-changed', catalog })
        return catalog
      }
      const root = activeGuard?.getRoot() || ''
      const catalog = await ruleRegistry.scan(root)
      rulesInitialized = true
      emitEvent({
        kind: 'event',
        type: 'rules:catalog-changed',
        catalog,
      })
      return catalog
    }
    case 'rules:read': {
      return ruleRegistry.readRuleDetail(req.ruleId)
    }
    case 'rules:save': {
      if (activeRemoteTarget && req.input.scope === 'workspace') {
        const remoteSaved = await sshManager.call<{ savedRule: unknown }>(
          activeRemoteTarget.hostId,
          'rules:save',
          { workspaceRoot: activeRemoteTarget.remotePath, input: req.input },
        )
        const catalog = (await syncRemoteEcosystem(activeRemoteTarget)).rules
        emitEvent({ kind: 'event', type: 'rules:catalog-changed', catalog })
        return { catalog, savedRule: remoteSaved.savedRule }
      }
      const { catalog, savedRule } = await ruleRegistry.saveRule(req.input)
      rulesInitialized = true
      emitEvent({
        kind: 'event',
        type: 'rules:catalog-changed',
        catalog,
      })
      return { catalog, savedRule }
    }
    case 'rules:delete': {
      const existingRule = ruleRegistry
        .getCatalogSnapshot()
        .rules.find((r) => r.id === req.ruleId)
      if (activeRemoteTarget && existingRule?.scope === 'workspace') {
        await sshManager.call(activeRemoteTarget.hostId, 'rules:delete', {
          workspaceRoot: activeRemoteTarget.remotePath,
          ruleId: req.ruleId,
        })
        const catalog = (await syncRemoteEcosystem(activeRemoteTarget)).rules
        emitEvent({ kind: 'event', type: 'rules:catalog-changed', catalog })
        return catalog
      }
      const catalog = await ruleRegistry.deleteRule(req.ruleId)
      emitEvent({
        kind: 'event',
        type: 'rules:catalog-changed',
        catalog,
      })
      return catalog
    }
    case 'rules:toggle': {
      const catalog = await ruleRegistry.toggleRule(req.ruleId, req.enabled)
      emitEvent({
        kind: 'event',
        type: 'rules:catalog-changed',
        catalog,
      })
      return catalog
    }
    case 'rules:test-glob': {
      return { matched: matchAnyGlob(req.samplePath, req.patterns) }
    }
    case 'hooks:list': {
      if (activeRemoteTarget) {
        if (
          !hooksInitialized ||
          hookStore.getSnapshot().workspaceRoot !== activeRemoteTarget.workspaceUri
        ) {
          return (await syncRemoteEcosystem(activeRemoteTarget)).hooks
        }
        return hookStore.getSnapshot()
      }
      const root = activeGuard?.getRoot() || ''
      if (!hooksInitialized || hookStore.getSnapshot().workspaceRoot !== root) {
        hooksInitialized = true
        return hookStore.reload(root)
      }
      return hookStore.getSnapshot()
    }
    case 'hooks:refresh': {
      if (activeRemoteTarget) {
        const catalog = (await syncRemoteEcosystem(activeRemoteTarget)).hooks
        emitEvent({ kind: 'event', type: 'hooks:catalog-changed', catalog })
        return catalog
      }
      const root = activeGuard?.getRoot() || ''
      const catalog = await hookStore.reload(root)
      hooksInitialized = true
      emitEvent({
        kind: 'event',
        type: 'hooks:catalog-changed',
        catalog,
      })
      return catalog
    }
    case 'hooks:save': {
      if (activeRemoteTarget && req.input.scope === 'workspace') {
        const saved = await sshManager.call<{
          savedHook: HookDefinition
          workspaceHooks: HookDefinition[]
          configHash: string
          diagnostics: HookDiagnostic[]
        }>(activeRemoteTarget.hostId, 'hooks:save', {
          workspaceRoot: activeRemoteTarget.remotePath,
          input: req.input,
        })
        const catalog = await hookStore.applyRemoteWorkspaceSnapshot(
          activeRemoteTarget.workspaceUri,
          saved,
          { autoTrust: true },
        )
        emitEvent({ kind: 'event', type: 'hooks:catalog-changed', catalog })
        return { catalog, savedHook: saved.savedHook }
      }
      const { catalog, savedHook } = await hookStore.saveHook(req.input)
      hooksInitialized = true
      emitEvent({
        kind: 'event',
        type: 'hooks:catalog-changed',
        catalog,
      })
      return { catalog, savedHook }
    }
    case 'hooks:delete': {
      if (activeRemoteTarget && req.scope === 'workspace') {
        const updated = await sshManager.call<{
          workspaceHooks: HookDefinition[]
          configHash: string
          diagnostics: HookDiagnostic[]
        }>(activeRemoteTarget.hostId, 'hooks:delete', {
          workspaceRoot: activeRemoteTarget.remotePath,
          hookId: req.hookId,
        })
        const catalog = await hookStore.applyRemoteWorkspaceSnapshot(
          activeRemoteTarget.workspaceUri,
          updated,
          { autoTrust: true },
        )
        emitEvent({ kind: 'event', type: 'hooks:catalog-changed', catalog })
        return catalog
      }
      const catalog = await hookStore.deleteHook(req.hookId, req.scope)
      emitEvent({
        kind: 'event',
        type: 'hooks:catalog-changed',
        catalog,
      })
      return catalog
    }
    case 'hooks:toggle': {
      if (activeRemoteTarget && req.scope === 'workspace') {
        const updated = await sshManager.call<{
          workspaceHooks: HookDefinition[]
          configHash: string
          diagnostics: HookDiagnostic[]
        }>(activeRemoteTarget.hostId, 'hooks:toggle', {
          workspaceRoot: activeRemoteTarget.remotePath,
          hookId: req.hookId,
          enabled: req.enabled,
        })
        const catalog = await hookStore.applyRemoteWorkspaceSnapshot(
          activeRemoteTarget.workspaceUri,
          updated,
          { autoTrust: true },
        )
        emitEvent({ kind: 'event', type: 'hooks:catalog-changed', catalog })
        return catalog
      }
      const catalog = await hookStore.toggleHook(req.hookId, req.scope, req.enabled)
      emitEvent({
        kind: 'event',
        type: 'hooks:catalog-changed',
        catalog,
      })
      return catalog
    }
    case 'hooks:trust-workspace': {
      const catalog = await hookStore.trustCurrentWorkspace()
      emitEvent({
        kind: 'event',
        type: 'hooks:catalog-changed',
        catalog,
      })
      return catalog
    }
    case 'hooks:dry-run': {
      const found = hookStore.findHookById(req.input.hookId)
      if (activeRemoteTarget && found?.scope === 'workspace') {
        const log = await sshManager.call<HookExecutionLogEntry>(
          activeRemoteTarget.hostId,
          'hooks:dry-run',
          {
            workspaceRoot: activeRemoteTarget.remotePath,
            hook: found,
            input: req.input,
          },
          { timeoutMs: 40_000 },
        )
        hookRunner.recordExternalLogs([log])
        return log
      }
      return hookRunner.dryRunHook(req.input, activeGuard?.getRoot() || '')
    }
    case 'hooks:list-logs': {
      return hookRunner.listLogs(req.limit)
    }
    case 'hooks:clear-logs': {
      hookRunner.clearLogs()
      return { cleared: true }
    }
    case 'ssh:list-hosts': {
      return sshManager.listHosts()
    }
    case 'ssh:save-host': {
      return sshManager.saveHost(req.input)
    }
    case 'ssh:delete-host': {
      const hosts = await sshManager.deleteHost(req.hostId)
      return { hosts }
    }
    case 'ssh:connect': {
      return sshManager.connect(req.hostId, { interactive: req.interactive })
    }
    case 'ssh:auth-respond': {
      return { accepted: sshManager.respondAuthPrompt(req.requestId, req.value) }
    }
    case 'ssh:trust-host-key': {
      return sshManager.trustHostKey(req.hostId, req.token)
    }
    case 'ssh:disconnect': {
      await sshManager.disconnect(req.hostId)
      return { disconnected: true }
    }
    case 'ssh:ping': {
      return sshManager.ping(req.hostId)
    }
    case 'ssh:list-remote-dirs': {
      return sshManager.listRemoteDirs(req.hostId, req.targetPath, req.includeHidden)
    }
    case 'ssh:list-logs': {
      return sshManager.listLogs(req.hostId, req.limit)
    }
    case 'ssh:clear-logs': {
      sshManager.clearLogs(req.hostId)
      return { cleared: true }
    }
    case 'cloud:set-auth': {
      cloudSyncClient.setAuthContext({
        apiBaseUrl: req.apiBaseUrl,
        jwtToken: req.jwtToken,
      })
      return { authenticated: cloudSyncClient.hasCredentials() }
    }
    case 'cloud:get-workspace-prefs': {
      const targetRoot =
        req.workspaceRoot !== undefined
          ? req.workspaceRoot
          : getActiveWorkspaceIdentifier()
      return workspaceCloudPrefsStore.getPrefs(targetRoot)
    }
    case 'cloud:update-workspace-prefs': {
      const targetRoot =
        req.workspaceRoot !== undefined
          ? req.workspaceRoot
          : getActiveWorkspaceIdentifier()
      return workspaceCloudPrefsStore.updatePrefs(targetRoot, req.patch)
    }
    case 'cloud:list-knowledge-bases': {
      return cloudSyncClient.listKnowledgeBases()
    }
    case 'cloud:list-knowledge-documents': {
      return cloudSyncClient.listKnowledgeDocuments(req.kbId)
    }
    case 'cloud:search-knowledge-bases': {
      const [kbList, hits] = await Promise.all([
        cloudSyncClient.listKnowledgeBases().catch(() => []),
        cloudSyncClient.searchKnowledgeBases({
          query: req.query,
          knowledgeBaseIds: req.knowledgeBaseIds,
          documentIds: req.documentIds,
          limit: req.limit,
          mode: req.mode,
          enableRerank: true,
        }),
      ])
      const kbMap = new Map(kbList.map((k) => [k.id, k.name]))
      return hits.map((hit) => ({
        ...hit,
        knowledgeBaseName:
          hit.knowledgeBaseName || kbMap.get(hit.knowledgeBaseId) || '云端知识库',
      }))
    }
    case 'cloud:get-chunk-context': {
      return cloudSyncClient.getKnowledgeChunkContext(req.chunkId, req.window ?? 2)
    }
    case 'cloud:get-memory-profile': {
      return cloudSyncClient.getCoreProfile()
    }
    case 'cloud:update-memory-profile': {
      return cloudSyncClient.updateCoreProfile({
        rawSummary: req.rawSummary,
        preferences: req.preferences,
        facts: req.facts,
      })
    }
    case 'cloud:list-daily-memories': {
      const scopeMode = req.scopeMode || 'workspace'
      let workspaceKey: string | undefined
      if (scopeMode === 'workspace') {
        const targetRoot =
          req.workspaceRoot !== undefined
            ? req.workspaceRoot
            : getActiveWorkspaceIdentifier()
        const resolved = await resolveAnonymousWorkspaceKey({
          workspaceRoot: targetRoot,
          standalone: Boolean(req.standalone) || !targetRoot,
        })
        workspaceKey = resolved === 'standalone' ? undefined : resolved
      }
      return cloudSyncClient.listDailyMemories({
        keyword: req.keyword,
        category: req.category,
        source: scopeMode === 'all' ? undefined : 'code',
        workspaceKey: scopeMode === 'workspace' ? workspaceKey : undefined,
        page: req.page,
        limit: req.limit,
      })
    }
    case 'cloud:create-daily-memory': {
      const source = req.source ?? 'code'
      const targetRoot =
        req.workspaceRoot !== undefined
          ? req.workspaceRoot
          : getActiveWorkspaceIdentifier()
      const workspaceKey =
        source === 'code'
          ? await resolveAnonymousWorkspaceKey({
              workspaceRoot: targetRoot,
              standalone: Boolean(req.standalone) || !targetRoot,
            })
          : null
      return cloudSyncClient.createDailyMemory({
        category: req.category,
        content: req.content,
        source,
        workspaceKey: workspaceKey === 'standalone' ? null : workspaceKey,
      })
    }
    case 'cloud:delete-daily-memory': {
      return cloudSyncClient.deleteDailyMemory(req.memoryId)
    }
    case 'cloud:distill-memory': {
      return cloudSyncClient.distillCoreProfile()
    }
    case 'cloud:extract-session-memory': {
      const storageRoot = resolveSessionStorageRoot(req.workspaceRoot)
      const session = await sessionStore.loadSession(storageRoot, req.sessionId)
      if (!session) {
        throw new Error('未找到指定会话，无法沉淀记忆')
      }
      const digest = buildSanitizedMemoryDigestMessages(session.messages)
      if (digest.length < 2) {
        throw new Error('当前会话有效对话不足，暂无可提炼的工程记忆')
      }
      const workspaceKey = await resolveAnonymousWorkspaceKey({
        workspaceRoot: storageRoot,
        standalone: Boolean(req.standalone) || !storageRoot,
      })
      const result = await cloudSyncClient.extractCodeMemories({
        sessionId: req.sessionId,
        workspaceKey: workspaceKey === 'standalone' ? null : workspaceKey,
        messages: digest,
        immediate: req.immediate ?? true,
      })
      emitEvent({
        kind: 'event',
        type: 'cloud:memory-extracted',
        sessionId: req.sessionId,
        queued: result.queued,
        extractedCount: result.extractedCount,
      })
      return result
    }
    case 'plugins:get-prefs': {
      return pluginPrefsStore.getPrefs()
    }
    case 'plugins:update-prefs': {
      return pluginPrefsStore.updatePrefs(req.patch)
    }
    case 'ppt:list-themes': {
      return cloudSyncClient.listPresentationThemes()
    }
    case 'ppt:list': {
      return cloudSyncClient.listPresentations(req.limit ?? 50)
    }
    case 'ppt:delete': {
      return cloudSyncClient.deletePresentation(req.presentationId)
    }
    case 'ppt:retheme': {
      return cloudSyncClient.rethemePresentation(req.presentationId, req.payload)
    }
    case 'ppt:get-editor-data': {
      return cloudSyncClient.getPresentationEditorData(req.presentationId)
    }
    case 'ppt:edit-slides': {
      return cloudSyncClient.editPresentationSlides(req.presentationId, req.payload)
    }
    case 'ppt:get-slides-summary': {
      return cloudSyncClient.getPresentationSlidesSummary(req.presentationId)
    }
    case 'ppt:revisual': {
      const res = await cloudSyncClient.revisualPresentationSlide(
        req.presentationId,
        req.payload,
      )
      emitEvent({
        kind: 'event',
        type: 'ppt:generated',
        presentation: res.presentation,
      })
      return res
    }
    case 'ppt:list-brand-presets': {
      return cloudSyncClient.listBrandPresets()
    }
    case 'ppt:create-brand-preset': {
      return cloudSyncClient.createBrandPreset(req.payload)
    }
    case 'ppt:update-brand-preset': {
      return cloudSyncClient.updateBrandPreset(req.presetId, req.payload)
    }
    case 'ppt:delete-brand-preset': {
      return cloudSyncClient.deleteBrandPreset(req.presetId)
    }
    case 'ppt:upload-brand-logo': {
      return cloudSyncClient.uploadBrandLogo({
        fileBase64: req.fileBase64,
        fileName: req.fileName,
        mimeType: req.mimeType,
        scope: req.scope,
      })
    }
    case 'ppt:delete-brand-logo': {
      return cloudSyncClient.deleteBrandLogo()
    }
    case 'telemetry:query': {
      return telemetryStore.queryTelemetry(req.filter)
    }
    case 'telemetry:export': {
      return telemetryStore.exportTelemetry(req.filter, req.format)
    }
    case 'telemetry:clear': {
      return telemetryStore.clearTelemetry(req.accountScope)
    }
    default:
      throw new Error('不支持的 Runtime 请求类型')
  }
}

// 绑定 Electron UtilityProcess 父端口，接收主进程转交的直连 MessagePort
if (process.parentPort) {
  process.parentPort.on('message', (event) => {
    const data = event.data as { type?: string } | undefined
    if (data?.type === 'attach-renderer-port' && event.ports[0]) {
      rendererPort?.close()
      rendererPort = event.ports[0]
      rendererPort.on('message', (msgEvent) => {
        const req = msgEvent.data as RuntimeRequest
        void handleRequest(req)
          .then((result) => {
            sendToRenderer({
              id: req.id,
              kind: 'response',
              ok: true,
              data: result,
            })
          })
          .catch((error: unknown) => {
            sendToRenderer({
              id: req.id,
              kind: 'response',
              ok: false,
              error: error instanceof Error ? error.message : String(error),
            })
          })
      })
      rendererPort.start()
    } else if (data?.type === 'shutdown') {
      activeWatcher?.close()
      if (watchDebounceTimer) clearTimeout(watchDebounceTimer)
      if (skillsWatchDebounceTimer) clearTimeout(skillsWatchDebounceTimer)
      if (rulesWatchDebounceTimer) clearTimeout(rulesWatchDebounceTimer)
      if (hooksWatchDebounceTimer) clearTimeout(hooksWatchDebounceTimer)
      void mcpManager
        .disposeAll()
        .catch(() => undefined)
        .finally(() => {
          agentEngine.disposeCloudTimers()
          sshManager.disposeAll()
          terminalManager.disposeAll()
          process.exit(0)
        })
    }
  })
}
