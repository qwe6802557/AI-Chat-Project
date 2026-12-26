import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline'
import type {
  AgentExecutionMode,
  FileDiffRecord,
  GitDiffScope,
  GitWorktreeMergeStrategy,
  HookDefinition,
  HookDryRunInput,
  HookSaveInput,
  RuleDetailResult,
  RuleSaveInput,
  SshRemoteDirEntry,
} from '../ipc/protocol'
import { DiagnosticsGateService } from '../runtime/agent/diagnostics-gate.service'
import { CheckpointService } from '../runtime/checkpoint/checkpoint.service'
import { GitWorkspaceService } from '../runtime/git/git-workspace.service'
import { GitWorktreeService } from '../runtime/git/git-worktree.service'
import { HookRunnerService, type HookRunContext } from '../runtime/hooks/hook-runner.service'
import { HookStoreService } from '../runtime/hooks/hook-store.service'
import { RuleRegistryService } from '../runtime/rules/rule-registry.service'
import { WorkspaceGuard } from '../runtime/security/workspace-guard'
import { SkillRegistryService } from '../runtime/skills/skill-registry.service'
import { encodeRpcFrame } from '../runtime/ssh/ssh-utils'
import { TerminalManagerService } from '../runtime/terminal/terminal-manager.service'
import { ToolRegistryService } from '../runtime/tools/tool-registry.service'
import {
  decodeWorkspaceTextBuffer,
  detectExistingFileEncoding,
  encodeWorkspaceTextBuffer,
  looksLikeBinaryBuffer,
} from '../runtime/files/text-encoding.helper'
import {
  buildDirectoryTree,
  listWorkspaceFiles,
  readWorkspaceBinaryFile,
  readWorkspaceImageFile,
  resolveWorkspaceFileReference,
  searchWorkspaceSymbols,
  searchWorkspaceText,
} from '../runtime/workspace-fs.helpers'

export interface RemoteRpcRequest {
  id: string
  method: string
  params?: Record<string, unknown>
}

export interface RemoteRpcResponse {
  kind: 'response'
  id: string
  ok: boolean
  data?: unknown
  error?: string
}

export interface RemoteRpcEvent {
  kind: 'event'
  type: 'ready' | 'tool:output'
  payload: Record<string, unknown>
}

const ALLOWED_REMOTE_TOOLS = new Set([
  'list_dir',
  'read_file',
  'file_outline',
  'find_references',
  'grep_search',
  'edit_file',
  'write_file',
  'run_command',
  'manage_task',
  'git_inspect',
])

const MAX_DIR_PICKER_ENTRIES = 400

function getString(params: Record<string, unknown>, key: string): string {
  const val = params[key]
  if (typeof val !== 'string' || !val.trim()) {
    throw new Error(`缺少必填字符串参数: ${key}`)
  }
  return val
}

function getOptionalString(params: Record<string, unknown>, key: string): string | undefined {
  const val = params[key]
  return typeof val === 'string' && val.trim() ? val : undefined
}

function getOptionalNumber(params: Record<string, unknown>, key: string): number | undefined {
  const val = params[key]
  return typeof val === 'number' && Number.isFinite(val) ? val : undefined
}

/**
 * 创建远端 NDJSON-RPC 调度器（复用现有本地 Runtime 服务，不含 electron / node-pty 依赖）
 */
export function createRemoteRuntimeDispatcher(options: {
  stateDir?: string
  emit?: (evt: RemoteRpcEvent) => void
} = {}) {
  process.env.ERJ_REMOTE_RUNTIME = '1'
  const stateDir = options.stateDir || path.join(os.homedir(), '.erj-code-server', 'state')

  const toolRegistry = new ToolRegistryService()
  const checkpointService = new CheckpointService(path.join(stateDir, 'checkpoints'))
  const terminalManager = new TerminalManagerService()
  const gitWorkspaceService = new GitWorkspaceService()
  const gitWorktreeService = new GitWorktreeService(path.dirname(stateDir))
  const diagnosticsGate = new DiagnosticsGateService()
  const hookStore = new HookStoreService(stateDir)
  const hookRunner = new HookRunnerService(hookStore)

  const guardsByRoot = new Map<string, WorkspaceGuard>()
  const rulesByRoot = new Map<string, RuleRegistryService>()
  const skillsByRoot = new Map<string, SkillRegistryService>()
  const activeControllers = new Map<string, AbortController>()

  const evictRootCaches = (targetPath: string): void => {
    const clean = targetPath.trim()
    const resolved = path.resolve(clean)
    for (const key of [clean, resolved]) {
      guardsByRoot.delete(key)
      rulesByRoot.delete(key)
      skillsByRoot.delete(key)
    }
  }

  const getGuard = (workspaceRoot: string): WorkspaceGuard => {
    const clean = workspaceRoot.trim()
    const cached = guardsByRoot.get(clean)
    if (cached) return cached
    const guard = new WorkspaceGuard(clean)
    guardsByRoot.set(clean, guard)
    guardsByRoot.set(guard.getRoot(), guard)
    return guard
  }

  const getRuleRegistry = (workspaceRoot: string): RuleRegistryService => {
    const root = getGuard(workspaceRoot).getRoot()
    let reg = rulesByRoot.get(root)
    if (!reg) {
      reg = new RuleRegistryService(stateDir, {
        globalRuleRoots: [],
        writableGlobalDir: path.join(stateDir, 'unused-global-rules'),
      })
      rulesByRoot.set(root, reg)
    }
    return reg
  }

  const getSkillRegistry = (workspaceRoot: string): SkillRegistryService => {
    const root = getGuard(workspaceRoot).getRoot()
    let reg = skillsByRoot.get(root)
    if (!reg) {
      reg = new SkillRegistryService({ globalSkillsRoot: null })
      skillsByRoot.set(root, reg)
    }
    return reg
  }

  const handleMethod = async (
    reqId: string,
    method: string,
    params: Record<string, unknown>,
    abortSignal: AbortSignal,
  ): Promise<unknown> => {
    switch (method) {
      case 'ping':
        return {
          pong: true,
          timestamp: Date.now(),
          pid: process.pid,
          nodeVersion: process.versions.node,
          platform: process.platform,
          arch: process.arch,
          homedir: os.homedir(),
        }

      case 'dir:list': {
        const homedir = os.homedir()
        const rawTarget = getOptionalString(params, 'targetPath') || homedir
        const includeHidden = Boolean(params.includeHidden)
        const expanded =
          rawTarget === '~'
            ? homedir
            : rawTarget.startsWith('~/')
              ? path.join(homedir, rawTarget.slice(2))
              : rawTarget
        const resolved = path.resolve(expanded)
        const stat = await fsp.stat(resolved)
        if (!stat.isDirectory()) {
          throw new Error(`目标路径不是目录: ${resolved}`)
        }
        const dirents = await fsp.readdir(resolved, { withFileTypes: true })
        const entries: SshRemoteDirEntry[] = []
        for (const d of dirents) {
          if (entries.length >= MAX_DIR_PICKER_ENTRIES) break
          const isHidden = d.name.startsWith('.')
          if (isHidden && !includeHidden) continue
          const full = path.join(resolved, d.name)
          let isDir = d.isDirectory()
          const isSymlink = d.isSymbolicLink()
          if (isSymlink) {
            const targetStat = await fsp.stat(full).catch(() => null)
            isDir = Boolean(targetStat?.isDirectory())
          }
          if (!isDir) continue
          entries.push({ name: d.name, path: full, isHidden, isSymlink })
        }
        entries.sort((a, b) => a.name.localeCompare(b.name))
        const parent = path.dirname(resolved)
        return {
          currentPath: resolved,
          parentPath: parent !== resolved ? parent : null,
          homedir,
          entries,
        }
      }

      case 'workspace:verify': {
        const guard = getGuard(getString(params, 'workspaceRoot'))
        return { workspaceRoot: guard.getRoot() }
      }

      case 'fs:list-tree': {
        const guard = getGuard(getString(params, 'workspaceRoot'))
        const target = guard.resolveSafeDir(getOptionalString(params, 'relativePath') || '.')
        const maxDepth = Math.min(5, Math.max(1, getOptionalNumber(params, 'maxDepth') ?? 3))
        return buildDirectoryTree(target.absolutePath, guard.getRoot(), 1, maxDepth)
      }

      case 'fs:list-files': {
        const guard = getGuard(getString(params, 'workspaceRoot'))
        return listWorkspaceFiles(guard, {
          query: getOptionalString(params, 'query'),
          maxResults: getOptionalNumber(params, 'maxResults'),
        })
      }

      case 'fs:resolve-file': {
        const guard = getGuard(getString(params, 'workspaceRoot'))
        const rawPath = getString(params, 'rawPath')
        const hintPaths = Array.isArray(params.hintPaths)
          ? params.hintPaths.filter((p): p is string => typeof p === 'string')
          : []
        return resolveWorkspaceFileReference(guard, rawPath, hintPaths)
      }

      case 'fs:read-file': {
        const guard = getGuard(getString(params, 'workspaceRoot'))
        const { absolutePath, relativePath } = guard.resolveSafePath(
          getString(params, 'relativePath'),
          { allowSensitive: true },
        )
        const rawBuf = await fsp.readFile(absolutePath)
        if (looksLikeBinaryBuffer(rawBuf)) {
          throw new Error(`该文件为二进制文件（${rawBuf.length} bytes），暂不支持在文本编辑器中打开`)
        }
        return { relativePath, content: decodeWorkspaceTextBuffer(rawBuf).text }
      }

      case 'fs:read-image': {
        const guard = getGuard(getString(params, 'workspaceRoot'))
        return readWorkspaceImageFile(guard, getString(params, 'relativePath'))
      }

      case 'fs:read-binary': {
        const guard = getGuard(getString(params, 'workspaceRoot'))
        const maxBytes = getOptionalNumber(params, 'maxBytes')
        return readWorkspaceBinaryFile(guard, getString(params, 'relativePath'), maxBytes)
      }

      case 'fs:write-file': {
        const guard = getGuard(getString(params, 'workspaceRoot'))
        const content = typeof params.content === 'string' ? params.content : ''
        const { absolutePath, relativePath } = guard.resolveSafePath(
          getString(params, 'relativePath'),
          { allowSensitive: true },
        )
        const encoding = await detectExistingFileEncoding(absolutePath)
        await fsp.mkdir(path.dirname(absolutePath), { recursive: true })
        await fsp.writeFile(
          absolutePath,
          encodeWorkspaceTextBuffer(content, encoding),
        )
        return { relativePath, saved: true }
      }

      case 'fs:write-binary': {
        const guard = getGuard(getString(params, 'workspaceRoot'))
        const dataBase64 = getString(params, 'dataBase64')
        const buf = Buffer.from(dataBase64, 'base64')
        const { absolutePath, relativePath } = guard.resolveSafePath(
          getString(params, 'relativePath'),
        )
        const turnId = getOptionalString(params, 'turnId')
        const summaryLabel = getOptionalString(params, 'summaryLabel') || '二进制产物'
        const baseline = turnId
          ? await checkpointService.captureBaseline(turnId, absolutePath, relativePath)
          : null
        await fsp.mkdir(path.dirname(absolutePath), { recursive: true })
        await fsp.writeFile(absolutePath, buf)
        const diff =
          turnId && baseline
            ? checkpointService.recordDiff(
                turnId,
                baseline,
                looksLikeBinaryBuffer(buf)
                  ? `[产物 ${summaryLabel} · ${buf.byteLength} bytes]`
                  : decodeWorkspaceTextBuffer(buf).text,
              )
            : null
        return { absolutePath, relativePath, sizeBytes: buf.byteLength, diff }
      }

      case 'fs:create-entry': {
        const guard = getGuard(getString(params, 'workspaceRoot'))
        const entryType = params.entryType === 'directory' ? 'directory' : 'file'
        const rawRel = getString(params, 'relativePath').trim()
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
        if (entryType === 'directory') {
          await fsp.mkdir(absolutePath, { recursive: true })
        } else {
          await fsp.mkdir(path.dirname(absolutePath), { recursive: true })
          await fsp.writeFile(absolutePath, '', 'utf8')
        }
        return { relativePath, entryType, created: true }
      }

      case 'fs:rename-entry': {
        const guard = getGuard(getString(params, 'workspaceRoot'))
        const oldRaw = getString(params, 'oldRelativePath').trim()
        const newRaw = getString(params, 'newRelativePath').trim()
        if (!oldRaw || oldRaw === '.' || !newRaw || newRaw === '.') {
          throw new Error('重命名路径不能为空或工作区根目录')
        }
        const src = guard.resolveSafePath(oldRaw, { allowSensitive: true })
        const dst = guard.resolveSafePath(newRaw, { allowSensitive: true })
        if (src.absolutePath === dst.absolutePath) {
          return { oldRelativePath: src.relativePath, newRelativePath: dst.relativePath, renamed: false }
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
        return { oldRelativePath: src.relativePath, newRelativePath: dst.relativePath, renamed: true }
      }

      case 'fs:delete-entry': {
        const guard = getGuard(getString(params, 'workspaceRoot'))
        const rawRel = getString(params, 'relativePath').trim()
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

      case 'fs:search-text': {
        const guard = getGuard(getString(params, 'workspaceRoot'))
        const maxResults = Math.min(80, Math.max(5, getOptionalNumber(params, 'maxResults') ?? 40))
        return searchWorkspaceText(guard, getOptionalString(params, 'query') || '', maxResults)
      }

      case 'fs:search-symbols': {
        const guard = getGuard(getString(params, 'workspaceRoot'))
        const maxResults = Math.min(50, Math.max(5, getOptionalNumber(params, 'maxResults') ?? 25))
        return searchWorkspaceSymbols(guard, getOptionalString(params, 'query') || '', maxResults)
      }

      case 'tool:execute': {
        const toolName = getString(params, 'toolName')
        if (!ALLOWED_REMOTE_TOOLS.has(toolName)) {
          throw new Error(`远端代理不支持执行工具: ${toolName}`)
        }
        const tool = toolRegistry.getTool(toolName)
        if (!tool) {
          throw new Error(`远端未注册工具: ${toolName}`)
        }
        const guard = getGuard(getString(params, 'workspaceRoot'))
        const turnId = getString(params, 'turnId')
        const args = (params.args && typeof params.args === 'object'
          ? params.args
          : {}) as Record<string, unknown>
        const parentMode = getOptionalString(params, 'parentMode') as AgentExecutionMode | undefined
        const diffs: FileDiffRecord[] = []

        const result = await tool.execute(args, {
          turnId,
          parentMode,
          workspaceGuard: guard,
          checkpointService,
          terminalManager,
          backgroundTaskManager: terminalManager.backgroundTasks,
          runtimeSessionId: turnId,
          abortSignal,
          onFileChanged: (diff) => {
            diffs.push(diff)
          },
          onCommandOutput: (chunk) => {
            options.emit?.({
              kind: 'event',
              type: 'tool:output',
              payload: { callId: reqId, chunk },
            })
          },
        })
        return { result, diffs }
      }

      case 'diagnostics:run': {
        const guard = getGuard(getString(params, 'workspaceRoot'))
        const editedRelativePaths = Array.isArray(params.editedRelativePaths)
          ? params.editedRelativePaths.filter((p): p is string => typeof p === 'string')
          : []
        return diagnosticsGate.runPostEditDiagnostics({
          workspaceRoot: guard.getRoot(),
          editedRelativePaths,
          abortSignal,
        })
      }

      case 'checkpoint:get-turn-diffs': {
        const turnIds = Array.isArray(params.turnIds)
          ? params.turnIds.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
          : []
        return checkpointService.getDiffsForTurns(turnIds)
      }

      case 'checkpoint:revert-file':
        return checkpointService.revertFile(
          getString(params, 'turnId'),
          getString(params, 'relativePath'),
        )

      case 'checkpoint:revert-turn':
        return checkpointService.revertTurn(getString(params, 'turnId'))

      case 'git:status':
        return gitWorkspaceService.getStatus(getGuard(getString(params, 'workspaceRoot')).getRoot())

      case 'git:branches':
        return gitWorkspaceService.getBranches(getGuard(getString(params, 'workspaceRoot')).getRoot())

      case 'git:checkout':
        return gitWorkspaceService.checkoutBranch(
          getGuard(getString(params, 'workspaceRoot')).getRoot(),
          getString(params, 'branch'),
          Boolean(params.create),
        )

      case 'git:stage': {
        const guard = getGuard(getString(params, 'workspaceRoot'))
        const rawPaths = Array.isArray(params.paths)
          ? params.paths.filter((p): p is string => typeof p === 'string')
          : []
        const safePaths = rawPaths.map((p) => guard.resolveSafePath(p, { allowSensitive: true }).relativePath)
        return gitWorkspaceService.stageFiles(guard.getRoot(), safePaths, Boolean(params.stage))
      }

      case 'git:discard': {
        const guard = getGuard(getString(params, 'workspaceRoot'))
        const rawPaths = Array.isArray(params.paths)
          ? params.paths.filter((p): p is string => typeof p === 'string')
          : []
        const safePaths = rawPaths.map((p) => guard.resolveSafePath(p, { allowSensitive: true }).relativePath)
        return gitWorkspaceService.discardFiles(guard.getRoot(), safePaths)
      }

      case 'git:commit':
        return gitWorkspaceService.commit(
          getGuard(getString(params, 'workspaceRoot')).getRoot(),
          getString(params, 'message'),
        )

      case 'git:file-diff': {
        const guard = getGuard(getString(params, 'workspaceRoot'))
        const safeRel = guard.resolveSafePath(getString(params, 'relativePath'), {
          allowSensitive: true,
        }).relativePath
        return gitWorkspaceService.getFileDiff(
          guard.getRoot(),
          safeRel,
          getOptionalString(params, 'scope') as GitDiffScope | undefined,
        )
      }

      case 'git:log':
        return gitWorkspaceService.getLog(
          getGuard(getString(params, 'workspaceRoot')).getRoot(),
          getOptionalNumber(params, 'limit'),
        )

      case 'git:commit-files':
        return gitWorkspaceService.getCommitFiles(
          getGuard(getString(params, 'workspaceRoot')).getRoot(),
          getString(params, 'hash'),
        )

      case 'git:commit-file-diff': {
        const guard = getGuard(getString(params, 'workspaceRoot'))
        const safeRel = guard.resolveSafePath(getString(params, 'relativePath'), {
          allowSensitive: true,
        }).relativePath
        return gitWorkspaceService.getCommitFileDiff(
          guard.getRoot(),
          getString(params, 'hash'),
          safeRel,
        )
      }

      case 'git:commit-draft-context':
        return gitWorkspaceService.getCommitDraftContext(
          getGuard(getString(params, 'workspaceRoot')).getRoot(),
        )

      case 'git:fetch':
        return gitWorkspaceService.fetch(getGuard(getString(params, 'workspaceRoot')).getRoot())

      case 'git:pull':
        return gitWorkspaceService.pullFastForwardOnly(
          getGuard(getString(params, 'workspaceRoot')).getRoot(),
        )

      case 'git:push':
        return gitWorkspaceService.push(getGuard(getString(params, 'workspaceRoot')).getRoot())

      case 'git:worktree-list':
        return gitWorktreeService.listWorktrees(
          getGuard(getString(params, 'workspaceRoot')).getRoot(),
        )

      case 'git:worktree-create':
        return gitWorktreeService.createWorktree({
          repoRoot: getGuard(getString(params, 'workspaceRoot')).getRoot(),
          branch: getString(params, 'branch'),
          baseBranch: getOptionalString(params, 'baseBranch'),
          copyEnvFiles: Boolean(params.copyEnvFiles),
        })

      case 'git:worktree-merge': {
        const worktreePath = getString(params, 'worktreePath')
        const result = await gitWorktreeService.mergeWorktreeBack({
          worktreePath,
          targetBranch: getString(params, 'targetBranch'),
          strategy:
            getOptionalString(params, 'strategy') === 'merge'
              ? ('merge' as GitWorktreeMergeStrategy)
              : ('squash' as GitWorktreeMergeStrategy),
          commitMessage: getOptionalString(params, 'commitMessage'),
          cleanupAfterMerge:
            params.cleanupAfterMerge === undefined ? true : Boolean(params.cleanupAfterMerge),
        })
        if (result.merged && result.cleanedUp) {
          evictRootCaches(worktreePath)
        }
        return result
      }

      case 'git:worktree-remove': {
        const worktreePath = getString(params, 'worktreePath')
        const result = await gitWorktreeService.removeWorktree({
          repoRoot: getGuard(getString(params, 'workspaceRoot')).getRoot(),
          worktreePath,
          deleteBranch: Boolean(params.deleteBranch),
          forceRemove: Boolean(params.forceRemove),
        })
        evictRootCaches(worktreePath)
        return result
      }

      case 'git:worktree-finalize-worker': {
        const worktreePath = getString(params, 'worktreePath')
        const result = await gitWorktreeService.finalizeWorkerWorktree({
          repoRoot: getGuard(getString(params, 'workspaceRoot')).getRoot(),
          worktreePath,
          baseBranch: getOptionalString(params, 'baseBranch'),
          role: getOptionalString(params, 'role') || '实现子代理',
          discard: Boolean(params.discard),
        })
        if (result.outcome === 'cleaned') {
          evictRootCaches(worktreePath)
        }
        return result
      }

      case 'rules:scan': {
        const root = getGuard(getString(params, 'workspaceRoot')).getRoot()
        const reg = getRuleRegistry(root)
        const snapshot = await reg.scan(root)
        const details: Record<string, RuleDetailResult> = {}
        for (const rule of snapshot.rules) {
          try {
            details[rule.id] = await reg.readRuleDetail(rule.id)
          } catch {
            // 单条规则读取失败时跳过，保留诊断列表
          }
        }
        return { snapshot, details }
      }

      case 'rules:read': {
        const reg = getRuleRegistry(getString(params, 'workspaceRoot'))
        return reg.readRuleDetail(getString(params, 'ruleId'))
      }

      case 'rules:save': {
        const root = getGuard(getString(params, 'workspaceRoot')).getRoot()
        const reg = getRuleRegistry(root)
        await reg.scan(root)
        return reg.saveRule(params.input as RuleSaveInput)
      }

      case 'rules:delete': {
        const root = getGuard(getString(params, 'workspaceRoot')).getRoot()
        const reg = getRuleRegistry(root)
        await reg.scan(root)
        return reg.deleteRule(getString(params, 'ruleId'))
      }

      case 'skills:scan': {
        const root = getGuard(getString(params, 'workspaceRoot')).getRoot()
        return getSkillRegistry(root).scan(root)
      }

      case 'skills:read': {
        const root = getGuard(getString(params, 'workspaceRoot')).getRoot()
        const reg = getSkillRegistry(root)
        if (reg.getCatalogSnapshot().workspaceRoot !== root) {
          await reg.scan(root)
        }
        const name = getString(params, 'name')
        const resourcePath = getOptionalString(params, 'resourcePath')
        if (resourcePath) {
          return reg.loadSkillResource(name, resourcePath)
        }
        return reg.loadSkillDetail(name)
      }

      case 'hooks:scan': {
        const root = getGuard(getString(params, 'workspaceRoot')).getRoot()
        const snap = await hookStore.reload(root)
        return {
          workspaceHooks: snap.workspaceHooks,
          configHash: snap.trustState.configHash,
          diagnostics: snap.diagnostics.filter((d) => d.scope === 'workspace'),
        }
      }

      case 'hooks:save': {
        const root = getGuard(getString(params, 'workspaceRoot')).getRoot()
        await hookStore.reload(root)
        const { catalog, savedHook } = await hookStore.saveHook(params.input as HookSaveInput)
        return {
          savedHook,
          workspaceHooks: catalog.workspaceHooks,
          configHash: catalog.trustState.configHash,
          diagnostics: catalog.diagnostics.filter((d) => d.scope === 'workspace'),
        }
      }

      case 'hooks:delete': {
        const root = getGuard(getString(params, 'workspaceRoot')).getRoot()
        await hookStore.reload(root)
        const catalog = await hookStore.deleteHook(getString(params, 'hookId'), 'workspace')
        return {
          workspaceHooks: catalog.workspaceHooks,
          configHash: catalog.trustState.configHash,
          diagnostics: catalog.diagnostics.filter((d) => d.scope === 'workspace'),
        }
      }

      case 'hooks:toggle': {
        const root = getGuard(getString(params, 'workspaceRoot')).getRoot()
        await hookStore.reload(root)
        const catalog = await hookStore.toggleHook(
          getString(params, 'hookId'),
          'workspace',
          Boolean(params.enabled),
        )
        return {
          workspaceHooks: catalog.workspaceHooks,
          configHash: catalog.trustState.configHash,
          diagnostics: catalog.diagnostics.filter((d) => d.scope === 'workspace'),
        }
      }

      case 'hooks:run': {
        const root = getGuard(getString(params, 'workspaceRoot')).getRoot()
        const hooks = Array.isArray(params.hooks) ? (params.hooks as HookDefinition[]) : []
        const ctx = (params.ctx || {}) as HookRunContext
        return hookRunner.runExplicitHooks(hooks, {
          ...ctx,
          workspaceRoot: root,
          hasWorkspace: true,
          abortSignal,
        })
      }

      case 'hooks:dry-run': {
        const root = getGuard(getString(params, 'workspaceRoot')).getRoot()
        const hook = params.hook as HookDefinition
        const input = params.input as HookDryRunInput
        return hookRunner.dryRunExplicitHook(hook, input, root)
      }

      case 'rpc:cancel': {
        const targetId = getString(params, 'callId')
        const ctrl = activeControllers.get(targetId)
        if (ctrl) {
          ctrl.abort()
          return { cancelled: true }
        }
        return { cancelled: false }
      }

      default:
        throw new Error(`未知的远端 RPC 方法: ${method}`)
    }
  }

  const dispatch = async (req: RemoteRpcRequest): Promise<RemoteRpcResponse> => {
    const controller = new AbortController()
    if (req.method !== 'rpc:cancel') {
      activeControllers.set(req.id, controller)
    }
    try {
      const data = await handleMethod(req.id, req.method, req.params || {}, controller.signal)
      return { kind: 'response', id: req.id, ok: true, data }
    } catch (error: unknown) {
      return {
        kind: 'response',
        id: req.id,
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      }
    } finally {
      activeControllers.delete(req.id)
    }
  }

  const dispose = (): void => {
    for (const ctrl of activeControllers.values()) {
      ctrl.abort()
    }
    activeControllers.clear()
    terminalManager.disposeAll()
  }

  return { dispatch, dispose }
}

/**
 * 作为独立进程通过 stdin/stdout 启动远端 RPC 服务（重定向 console.log 防止污染帧流）
 */
function startStdioServer(): void {
  const originalStdoutWrite = process.stdout.write.bind(process.stdout)
  console.log = (...args: unknown[]) => {
    console.error(...args)
  }
  console.info = (...args: unknown[]) => {
    console.error(...args)
  }

  const sendFrame = (payload: RemoteRpcResponse | RemoteRpcEvent) => {
    originalStdoutWrite(encodeRpcFrame(payload))
  }

  const dispatcher = createRemoteRuntimeDispatcher({
    emit: (evt) => sendFrame(evt),
  })

  const rl = readline.createInterface({
    input: process.stdin,
    crlfDelay: Number.POSITIVE_INFINITY,
  })

  rl.on('line', (line) => {
    const trimmed = line.trim()
    if (!trimmed) return
    let parsed: RemoteRpcRequest
    try {
      parsed = JSON.parse(trimmed) as RemoteRpcRequest
    } catch {
      return
    }
    if (!parsed || typeof parsed.id !== 'string' || typeof parsed.method !== 'string') {
      return
    }
    void dispatcher.dispatch(parsed).then((resp) => sendFrame(resp))
  })

  const shutdown = () => {
    dispatcher.dispose()
    rl.close()
    process.exit(0)
  }

  rl.on('close', shutdown)
  process.once('SIGTERM', shutdown)
  process.once('SIGINT', shutdown)

  sendFrame({
    kind: 'event',
    type: 'ready',
    payload: {
      protocol: 1,
      pid: process.pid,
      nodeVersion: process.versions.node,
      platform: process.platform,
      arch: process.arch,
      homedir: os.homedir(),
    },
  })
}

const isVitest = Boolean(process.env.VITEST)
if (!isVitest) {
  startStdioServer()
}
