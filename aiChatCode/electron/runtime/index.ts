import { execFile } from 'node:child_process'
import fs, { type FSWatcher } from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import type {
  RuntimeEvent,
  RuntimeOutgoingMessage,
  RuntimeRequest,
  WorkspaceGitBranchesResult,
  WorkspaceGitSummary,
  WorkspaceSearchMatch,
  WorkspaceSymbolMatch,
  WorkspaceTreeNode,
} from '../ipc/protocol'
import { AgentLoopEngine } from './agent/agent-loop.engine'
import { compactSessionHistory } from './agent/context-compactor'
import { CheckpointService } from './checkpoint/checkpoint.service'
import { ErjCloudGatewayProvider } from './llm/cloud-gateway.provider'
import { OpenAiByokProvider } from './llm/openai-byok.provider'
import { McpClientManager } from './mcp/mcp-client.manager'
import { SessionStoreService } from './persistence/session-store.service'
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
let watchDebounceTimer: ReturnType<typeof setTimeout> | null = null
let skillsWatchDebounceTimer: ReturnType<typeof setTimeout> | null = null
let mcpInitPromise: Promise<void> | null = null

const checkpointService = new CheckpointService()
const terminalManager = new TerminalManagerService()
const toolRegistry = new ToolRegistryService()
const sessionStore = new SessionStoreService(storageBaseDir)
const skillRegistry = new SkillRegistryService()

const sendToRenderer = (msg: RuntimeOutgoingMessage): void => {
  rendererPort?.postMessage(msg)
}

const emitEvent = (evt: RuntimeEvent): void => {
  sendToRenderer(evt)
}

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
)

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

function readWorkspaceGitStatus(rootPath: string): Promise<WorkspaceGitSummary> {
  return new Promise((resolve) => {
    execFile(
      'git',
      ['status', '--porcelain', '-b'],
      { cwd: rootPath, windowsHide: true },
      (err, stdout) => {
        if (err) {
          resolve({
            isGitRepo: false,
            branch: '',
            dirtyCount: 0,
            fileStatuses: {},
            stagedPaths: [],
            unstagedPaths: [],
          })
          return
        }
        const lines = String(stdout || '').split(/\r?\n/).filter(Boolean)
        let branch = 'HEAD'
        const fileStatuses: Record<string, string> = {}
        const stagedPaths: string[] = []
        const unstagedPaths: string[] = []

        for (const line of lines) {
          if (line.startsWith('## ')) {
            branch = line.slice(3).split('...')[0]?.trim() || 'HEAD'
            continue
          }
          const idxFlag = line[0] || ' '
          const wtFlag = line[1] || ' '
          const status = line.slice(0, 2).trim() || 'M'
          const fileRel = line.slice(3).trim().replace(/^"|"$/g, '')
          if (fileRel) {
            fileStatuses[fileRel] = status === '??' ? 'U' : status[0] || 'M'
            if (idxFlag !== ' ' && idxFlag !== '?') {
              stagedPaths.push(fileRel)
            }
            if (wtFlag !== ' ' || idxFlag === '?') {
              unstagedPaths.push(fileRel)
            }
          }
        }

        resolve({
          isGitRepo: true,
          branch,
          dirtyCount: Object.keys(fileStatuses).length,
          fileStatuses,
          stagedPaths,
          unstagedPaths,
        })
      },
    )
  })
}

function runGitExec(rootPath: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile('git', args, { cwd: rootPath, windowsHide: true }, (err, stdout, stderr) => {
      if (err) {
        reject(new Error(String(stderr || stdout || err.message).trim() || 'Git 命令执行失败'))
        return
      }
      resolve(String(stdout || '').trim())
    })
  })
}

const SAFE_GIT_BRANCH_RE = /^[A-Za-z0-9._/-]{1,120}$/

/**
 * 严格校验 Git 分支名称，阻断参数注入与非法引用字符
 */
function validateSafeGitBranchName(raw: string): string {
  const clean = raw.trim()
  if (
    !clean ||
    !SAFE_GIT_BRANCH_RE.test(clean) ||
    clean.startsWith('-') ||
    clean.startsWith('/') ||
    clean.endsWith('/') ||
    clean.endsWith('.lock') ||
    clean.includes('..') ||
    clean.includes('@{')
  ) {
    throw new Error('非法的 Git 分支名称')
  }
  return clean
}

/**
 * 读取工作区当前及全部本地 Git 分支列表（当前分支置顶）
 */
async function readWorkspaceGitBranches(
  rootPath: string,
): Promise<WorkspaceGitBranchesResult> {
  const status = await readWorkspaceGitStatus(rootPath)
  if (!status.isGitRepo) {
    return { isGitRepo: false, current: '', branches: [] }
  }
  const raw = await runGitExec(rootPath, ['branch', '--format=%(refname:short)']).catch(
    () => '',
  )
  const seen = new Set<string>()
  const branches: string[] = []
  const pushUnique = (name: string) => {
    const clean = name.trim()
    if (!clean || seen.has(clean)) return
    seen.add(clean)
    branches.push(clean)
  }
  if (status.branch) pushUnique(status.branch)
  for (const line of raw.split(/\r?\n/)) {
    pushUnique(line)
    if (branches.length >= 60) break
  }
  return {
    isGitRepo: true,
    current: status.branch,
    branches,
  }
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

function startWorkspaceWatcher(rootPath: string): void {
  activeWatcher?.close()
  activeWatcher = null
  try {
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
      const catalog = await skillRegistry.scan(guard.getRoot())
      emitEvent({
        kind: 'event',
        type: 'skills:catalog-changed',
        catalog,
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
      return readWorkspaceGitStatus(guard.getRoot())
    }
    case 'workspace:git-branches': {
      const guard = requireGuard()
      return readWorkspaceGitBranches(guard.getRoot())
    }
    case 'workspace:git-checkout': {
      const guard = requireGuard()
      const safeBranch = validateSafeGitBranchName(req.branch)
      const args = req.create
        ? ['checkout', '-b', safeBranch]
        : ['checkout', safeBranch]
      await runGitExec(guard.getRoot(), args)
      return readWorkspaceGitStatus(guard.getRoot())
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
      if (safeRelPaths.length === 0) {
        return readWorkspaceGitStatus(guard.getRoot())
      }
      const gitArgs = req.stage
        ? ['add', '--', ...safeRelPaths]
        : ['restore', '--staged', '--', ...safeRelPaths]
      await runGitExec(guard.getRoot(), gitArgs)
      return readWorkspaceGitStatus(guard.getRoot())
    }
    case 'workspace:git-commit': {
      const guard = requireGuard()
      const cleanMessage = req.message.trim()
      if (!cleanMessage) {
        throw new Error('请填写非空的 Git 提交说明')
      }
      const output = await runGitExec(guard.getRoot(), ['commit', '-m', cleanMessage])
      const summary = await readWorkspaceGitStatus(guard.getRoot())
      return { output, summary }
    }
    case 'agent:start-run': {
      const guard = requireGuard()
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
        prompt: req.prompt,
        modelId: effectiveModelId,
        mode: req.mode,
        provider,
        workspaceGuard: guard,
        mentionedFiles: req.mentionedFiles,
        contextMentions: req.contextMentions,
        activatedSkills: req.activatedSkills,
        approvedPlan: req.approvedPlan,
        enablePostEditDiagnostics: req.enablePostEditDiagnostics,
        permissionMode: req.permissionMode,
        requireEditApproval: req.requireEditApproval,
        trustReadonlyCommands: req.trustReadonlyCommands,
      })
      return { started: true, sessionId: req.sessionId }
    }
    case 'agent:compact-session': {
      const guard = requireGuard()
      const existing = await sessionStore.loadSession(guard.getRoot(), req.sessionId)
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
      const guard = requireGuard()
      return sessionStore.listSessions(guard.getRoot())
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
      const guard = requireGuard()
      return sessionStore.loadSession(guard.getRoot(), req.sessionId)
    }
    case 'agent:delete-session': {
      const guard = requireGuard()
      await sessionStore.deleteSession(guard.getRoot(), req.sessionId)
      return { deleted: true }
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
