import fs, { type FSWatcher } from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import type {
  LocalImageMimeType,
  RuntimeEvent,
  RuntimeOutgoingMessage,
  RuntimeRequest,
  WorkspaceImageFilePayload,
  WorkspaceSearchMatch,
  WorkspaceSymbolMatch,
  WorkspaceTreeNode,
} from '../ipc/protocol'
import { AgentLoopEngine } from './agent/agent-loop.engine'
import { compactSessionHistory } from './agent/context-compactor'
import { SubagentRunnerService } from './agent/subagent-runner.service'
import { CheckpointService } from './checkpoint/checkpoint.service'
import { normalizePathKey } from './git/git-exec'
import { GitWorkspaceService } from './git/git-workspace.service'
import { GitWorktreeService } from './git/git-worktree.service'
import { HookRunnerService } from './hooks/hook-runner.service'
import { HookStoreService } from './hooks/hook-store.service'
import { ErjCloudGatewayProvider } from './llm/cloud-gateway.provider'
import { OpenAiByokProvider } from './llm/openai-byok.provider'
import { McpClientManager } from './mcp/mcp-client.manager'
import { SessionStoreService } from './persistence/session-store.service'
import { matchAnyGlob } from './rules/glob-matcher'
import { RuleRegistryService } from './rules/rule-registry.service'
import { WorkspaceGuard } from './security/workspace-guard'
import { SkillRegistryService } from './skills/skill-registry.service'
import { TerminalManagerService } from './terminal/terminal-manager.service'
import { ToolRegistryService } from './tools/tool-registry.service'

const IGNORED_TREE_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'dist-electron',
  'release',
  'coverage',
  '.dart_tool',
  'build',
])

const storageBaseDir =
  process.env.ERJ_CODE_USER_DATA || path.join(process.cwd(), '.erj-code-data')

let rendererPort: Electron.MessagePortMain | null = null
let activeGuard: WorkspaceGuard | null = null
let activeWatcher: FSWatcher | null = null
let activeWatcherRoot: string | null = null
let watchDebounceTimer: ReturnType<typeof setTimeout> | null = null
let skillsWatchDebounceTimer: ReturnType<typeof setTimeout> | null = null
let rulesWatchDebounceTimer: ReturnType<typeof setTimeout> | null = null
let hooksWatchDebounceTimer: ReturnType<typeof setTimeout> | null = null
let mcpInitPromise: Promise<void> | null = null
let rulesInitialized = false
let hooksInitialized = false

const checkpointService = new CheckpointService()
const terminalManager = new TerminalManagerService()
const toolRegistry = new ToolRegistryService()
const sessionStore = new SessionStoreService(storageBaseDir)
const skillRegistry = new SkillRegistryService()
const ruleRegistry = new RuleRegistryService(storageBaseDir)
const hookStore = new HookStoreService(storageBaseDir)
const gitWorkspaceService = new GitWorkspaceService()
const gitWorktreeService = new GitWorktreeService(storageBaseDir)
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
)

function requireGuard(): WorkspaceGuard {
  if (!activeGuard) {
    throw new Error('尚未选择授权工作区目录')
  }
  return activeGuard
}

/**
 * 解析会话存储桶路径：显式传入空字符串表示「不关联项目」独立会话桶；未传入时自动回退至当前工作区或独立桶
 */
function resolveSessionStorageRoot(explicitRoot?: string): string {
  if (explicitRoot !== undefined) {
    return explicitRoot.trim()
  }
  return activeGuard?.getRoot() || ''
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

async function buildDirectoryTree(
  dirPath: string,
  rootPath: string,
  depth: number,
  maxDepth: number,
): Promise<WorkspaceTreeNode[]> {
  if (depth > maxDepth) return []
  const entries = await fsp.readdir(dirPath, { withFileTypes: true })
  const sorted = entries
    .filter((e) => !IGNORED_TREE_DIRS.has(e.name))
    .sort((a, b) => {
      if (a.isDirectory() !== b.isDirectory()) {
        return a.isDirectory() ? -1 : 1
      }
      return a.name.localeCompare(b.name)
    })

  const nodes: WorkspaceTreeNode[] = []
  for (const entry of sorted.slice(0, 150)) {
    const fullPath = path.join(dirPath, entry.name)
    const relativePath = path
      .relative(rootPath, fullPath)
      .split(path.sep)
      .join('/')
    if (entry.isDirectory()) {
      const children =
        depth < maxDepth
          ? await buildDirectoryTree(fullPath, rootPath, depth + 1, maxDepth)
          : []
      nodes.push({
        name: entry.name,
        path: fullPath,
        relativePath,
        type: 'directory',
        children,
      })
    } else {
      nodes.push({
        name: entry.name,
        path: fullPath,
        relativePath,
        type: 'file',
      })
    }
  }
  return nodes
}

async function searchWorkspaceText(
  rootPath: string,
  query: string,
  maxResults = 40,
): Promise<WorkspaceSearchMatch[]> {
  const needle = query.trim().toLowerCase()
  if (!needle) return []
  const matches: WorkspaceSearchMatch[] = []

  const walk = async (dirPath: string, depth: number): Promise<void> => {
    if (depth > 6 || matches.length >= maxResults) return
    const entries = await fsp.readdir(dirPath, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (matches.length >= maxResults) return
      if (IGNORED_TREE_DIRS.has(entry.name)) continue
      const fullPath = path.join(dirPath, entry.name)
      if (entry.isDirectory()) {
        await walk(fullPath, depth + 1)
        continue
      }
      const stat = await fsp.stat(fullPath).catch(() => null)
      if (!stat || stat.size > 512 * 1024) continue
      const content = await fsp.readFile(fullPath, 'utf8').catch(() => '')
      if (!content || content.includes('\u0000')) continue
      const lines = content.split(/\r?\n/)
      const relativePath = path.relative(rootPath, fullPath).split(path.sep).join('/')
      for (let i = 0; i < lines.length; i += 1) {
        const lineText = lines[i] || ''
        if (lineText.toLowerCase().includes(needle)) {
          matches.push({
            relativePath,
            line: i + 1,
            preview: lineText.trim().slice(0, 140),
          })
          if (matches.length >= maxResults) return
        }
      }
    }
  }

  await walk(rootPath, 1)
  return matches
}

const SYMBOL_DECL_RE =
  /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?(function|class|interface|type|const)\s+([A-Za-z_$][A-Za-z0-9_$]*)/

/**
 * 扫描工作区代码符号定义（function / class / interface / type / const），供 @symbol 检索使用
 */
async function searchWorkspaceSymbols(
  rootPath: string,
  query: string,
  maxResults = 30,
): Promise<WorkspaceSymbolMatch[]> {
  const needle = query.trim().toLowerCase()
  const results: WorkspaceSymbolMatch[] = []
  const allowedExt = new Set(['.ts', '.tsx', '.js', '.jsx', '.vue', '.mts', '.cts'])

  const walk = async (dirPath: string, depth: number): Promise<void> => {
    if (depth > 6 || results.length >= maxResults) return
    const entries = await fsp.readdir(dirPath, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (results.length >= maxResults) return
      if (IGNORED_TREE_DIRS.has(entry.name)) continue
      const fullPath = path.join(dirPath, entry.name)
      if (entry.isDirectory()) {
        await walk(fullPath, depth + 1)
        continue
      }
      if (!allowedExt.has(path.extname(entry.name).toLowerCase())) continue
      const stat = await fsp.stat(fullPath).catch(() => null)
      if (!stat || stat.size > 384 * 1024) continue
      const content = await fsp.readFile(fullPath, 'utf8').catch(() => '')
      if (!content) continue
      const lines = content.split(/\r?\n/)
      const relativePath = path.relative(rootPath, fullPath).split(path.sep).join('/')
      for (let i = 0; i < lines.length; i += 1) {
        const lineText = lines[i] || ''
        const m = lineText.match(SYMBOL_DECL_RE)
        if (!m) continue
        const kind = m[1] as WorkspaceSymbolMatch['kind']
        const name = m[2]
        if (needle && !name.toLowerCase().includes(needle)) continue
        results.push({
          name,
          kind,
          relativePath,
          line: i + 1,
          preview: lineText.trim().slice(0, 120),
        })
        if (results.length >= maxResults) return
      }
    }
  }

  await walk(rootPath, 1)
  return results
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

async function handleRequest(req: RuntimeRequest): Promise<unknown> {
  switch (req.type) {
    case 'workspace:set-root': {
      const guard = new WorkspaceGuard(req.rootPath)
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
      const guard = requireGuard()
      return buildDirectoryTree(
        guard.getRoot(),
        guard.getRoot(),
        1,
        Math.min(5, Math.max(1, req.maxDepth ?? 3)),
      )
    }
    case 'workspace:resolve-file': {
      const guard = requireGuard()
      return resolveWorkspaceFileReference(guard, req.rawPath, req.hintPaths)
    }
    case 'workspace:read-file': {
      const guard = requireGuard()
      const { absolutePath, relativePath } = guard.resolveSafePath(
        req.relativePath,
        { allowSensitive: true },
      )
      const content = await fsp.readFile(absolutePath, 'utf8')
      return { relativePath, content }
    }
    case 'workspace:read-image-file': {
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
      const guard = requireGuard()
      const { absolutePath, relativePath } = guard.resolveSafePath(
        req.relativePath,
        { allowSensitive: true },
      )
      await fsp.mkdir(path.dirname(absolutePath), { recursive: true })
      await fsp.writeFile(absolutePath, req.content, 'utf8')
      return { relativePath, saved: true }
    }
    case 'workspace:git-status': {
      const guard = requireGuard()
      return gitWorkspaceService.getStatus(guard.getRoot())
    }
    case 'workspace:git-branches': {
      const guard = requireGuard()
      return gitWorkspaceService.getBranches(guard.getRoot())
    }
    case 'workspace:git-checkout': {
      const guard = requireGuard()
      return gitWorkspaceService.checkoutBranch(guard.getRoot(), req.branch, req.create)
    }
    case 'workspace:search-text': {
      const guard = requireGuard()
      return searchWorkspaceText(
        guard.getRoot(),
        req.query,
        Math.min(80, Math.max(5, req.maxResults ?? 40)),
      )
    }
    case 'workspace:search-symbols': {
      const guard = requireGuard()
      return searchWorkspaceSymbols(
        guard.getRoot(),
        req.query,
        Math.min(50, Math.max(5, req.maxResults ?? 25)),
      )
    }
    case 'workspace:git-stage': {
      const guard = requireGuard()
      const safeRelPaths = req.paths.map(
        (p) => guard.resolveSafePath(p, { allowSensitive: true }).relativePath,
      )
      return gitWorkspaceService.stageFiles(guard.getRoot(), safeRelPaths, req.stage)
    }
    case 'workspace:git-discard': {
      const guard = requireGuard()
      const safeRelPaths = req.paths.map(
        (p) => guard.resolveSafePath(p, { allowSensitive: true }).relativePath,
      )
      return gitWorkspaceService.discardFiles(guard.getRoot(), safeRelPaths)
    }
    case 'workspace:git-commit': {
      const guard = requireGuard()
      return gitWorkspaceService.commit(guard.getRoot(), req.message)
    }
    case 'workspace:git-file-diff': {
      const guard = requireGuard()
      const safeRelPath = guard.resolveSafePath(req.relativePath, {
        allowSensitive: true,
      }).relativePath
      return gitWorkspaceService.getFileDiff(guard.getRoot(), safeRelPath, req.scope)
    }
    case 'workspace:git-log': {
      const guard = requireGuard()
      return gitWorkspaceService.getLog(guard.getRoot(), req.limit)
    }
    case 'workspace:git-commit-files': {
      const guard = requireGuard()
      return gitWorkspaceService.getCommitFiles(guard.getRoot(), req.hash)
    }
    case 'workspace:git-commit-file-diff': {
      const guard = requireGuard()
      const safeRelPath = guard.resolveSafePath(req.relativePath, {
        allowSensitive: true,
      }).relativePath
      return gitWorkspaceService.getCommitFileDiff(guard.getRoot(), req.hash, safeRelPath)
    }
    case 'workspace:git-fetch': {
      const guard = requireGuard()
      return gitWorkspaceService.fetch(guard.getRoot())
    }
    case 'workspace:git-pull': {
      const guard = requireGuard()
      return gitWorkspaceService.pullFastForwardOnly(guard.getRoot())
    }
    case 'workspace:git-push': {
      const guard = requireGuard()
      return gitWorkspaceService.push(guard.getRoot())
    }
    case 'workspace:git-worktree-list': {
      const guard = requireGuard()
      return gitWorktreeService.listWorktrees(guard.getRoot())
    }
    case 'workspace:git-worktree-create': {
      const guard = requireGuard()
      return gitWorktreeService.createWorktree({
        repoRoot: guard.getRoot(),
        branch: req.branch,
        baseBranch: req.baseBranch,
        copyEnvFiles: req.copyEnvFiles,
      })
    }
    case 'workspace:git-worktree-merge': {
      const guard = requireGuard()
      const result = await gitWorktreeService.mergeWorktreeBack({
        worktreePath: req.worktreePath,
        targetBranch: req.targetBranch,
        strategy: req.strategy,
        commitMessage: req.commitMessage,
        cleanupAfterMerge: req.cleanupAfterMerge,
        releaseHandles: releaseDirectoryHandles,
      })
      if (result.cleanedUp) {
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
      const isStandalone = Boolean(req.standalone) || (!explicitExecRoot && !activeGuard)
      let runGuard: WorkspaceGuard | undefined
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
        const targetRoot = explicitExecRoot || requireGuard().getRoot()
        runGuard = new WorkspaceGuard(targetRoot)
        if (!rulesInitialized || ruleRegistry.getCatalogSnapshot().workspaceRoot !== targetRoot) {
          await ruleRegistry.scan(targetRoot).catch(() => undefined)
          rulesInitialized = true
        }
        if (!hooksInitialized || hookStore.getSnapshot().workspaceRoot !== targetRoot) {
          await hookStore.reload(targetRoot).catch(() => undefined)
          hooksInitialized = true
        }
      }
      agentEngine.assertCanStartRun(req.sessionId, runGuard?.getRoot() || '', req.mode)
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
      void agentEngine.executeRun({
        sessionId: req.sessionId,
        sessionWorkspaceRoot: isStandalone ? '' : req.sessionWorkspaceRoot,
        worktree: isStandalone ? undefined : req.worktree,
        prompt: req.prompt,
        modelId: effectiveModelId,
        mode: req.mode,
        provider,
        workspaceGuard: runGuard,
        mentionedFiles: isStandalone ? undefined : req.mentionedFiles,
        contextMentions: req.contextMentions,
        images: req.images,
        activatedSkills: req.activatedSkills,
        manualRuleIds: req.manualRuleIds,
        activeEditorPath: isStandalone ? undefined : req.activeEditorPath,
        approvedPlan: req.approvedPlan,
        enablePostEditDiagnostics: isStandalone ? false : req.enablePostEditDiagnostics,
        permissionMode: req.permissionMode,
        requireEditApproval: req.requireEditApproval,
        trustReadonlyCommands: req.trustReadonlyCommands,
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
      const nextMessages = await compactSessionHistory({
        sessionId: req.sessionId,
        messages: existing.messages,
        provider,
        modelId: effectiveModelId,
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
      return sessionStore.listSessions(activeGuard?.getRoot() || '')
    }
    case 'agent:list-all-sessions': {
      const roots = [...req.workspaceRoots]
      if (activeGuard) roots.unshift(activeGuard.getRoot())
      return sessionStore.listSessionsAcrossWorkspaces(roots)
    }
    case 'agent:toggle-pin-session': {
      const pinned = await sessionStore.togglePinSession(
        req.workspaceRoot,
        req.sessionId,
      )
      return { pinned }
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
    case 'agent:mark-worktree-cleaned': {
      const updated = await sessionStore.markWorktreeCleaned(
        req.workspaceRoot,
        req.worktreePath,
      )
      return { updated }
    }
    case 'checkpoint:revert-file': {
      return checkpointService.revertFile(req.turnId, req.relativePath)
    }
    case 'checkpoint:revert-turn': {
      const reverted = await checkpointService.revertTurn(req.turnId)
      return { reverted }
    }
    case 'terminal:create': {
      const cwd = activeGuard ? activeGuard.getRoot() : process.cwd()
      return terminalManager.createSession(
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
      const root = activeGuard?.getRoot() || ''
      if (!rulesInitialized || ruleRegistry.getCatalogSnapshot().workspaceRoot !== root) {
        rulesInitialized = true
        return ruleRegistry.scan(root)
      }
      return ruleRegistry.getCatalogSnapshot()
    }
    case 'rules:refresh': {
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
      const root = activeGuard?.getRoot() || ''
      if (!hooksInitialized || hookStore.getSnapshot().workspaceRoot !== root) {
        hooksInitialized = true
        return hookStore.reload(root)
      }
      return hookStore.getSnapshot()
    }
    case 'hooks:refresh': {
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
      const catalog = await hookStore.deleteHook(req.hookId, req.scope)
      emitEvent({
        kind: 'event',
        type: 'hooks:catalog-changed',
        catalog,
      })
      return catalog
    }
    case 'hooks:toggle': {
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
      return hookRunner.dryRunHook(req.input, activeGuard?.getRoot() || '')
    }
    case 'hooks:list-logs': {
      return hookRunner.listLogs(req.limit)
    }
    case 'hooks:clear-logs': {
      hookRunner.clearLogs()
      return { cleared: true }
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
          terminalManager.disposeAll()
          process.exit(0)
        })
    }
  })
}
