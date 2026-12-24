import type fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import type {
  LocalImageMimeType,
  RuntimeRequest,
  WorkspaceImageFilePayload,
} from '../../ipc/protocol'
import {
  formatSshWorkspaceUri,
  isSshWorkspaceUri,
  parseSshWorkspaceUri,
} from '../../ipc/workspace-uri'
import {
  decodeWorkspaceTextBuffer,
  detectExistingFileEncoding,
  encodeWorkspaceTextBuffer,
  looksLikeBinaryBuffer,
} from '../files/text-encoding.helper'
import { WorkspaceGuard } from '../security/workspace-guard'
import {
  IGNORED_TREE_DIRS,
  buildDirectoryTree,
  listWorkspaceFiles,
  searchWorkspaceSymbols,
  searchWorkspaceText,
} from '../workspace-fs.helpers'
import { NOT_HANDLED, type RuntimeContext } from './runtime-context'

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

/**
 * 工作区根目录切换、目录树、文件读写增删改与代码检索 RPC 处理器
 */
export function handleWorkspaceFsRequest(
  req: RuntimeRequest,
  ctx: RuntimeContext,
): Promise<unknown> | typeof NOT_HANDLED {
  switch (req.type) {
    case 'workspace:set-root':
      return (async () => {
        const rawRoot = req.rootPath.trim()
        if (isSshWorkspaceUri(rawRoot)) {
          const parsed = parseSshWorkspaceUri(rawRoot)!
          if (!ctx.sshManager.isConnected(parsed.hostId)) {
            const connectRes = await ctx.sshManager.connect(parsed.hostId)
            if (!connectRes.ok) {
              throw new Error(connectRes.message)
            }
          }
          const verified = await ctx.sshManager.call<{ workspaceRoot: string }>(
            parsed.hostId,
            'workspace:verify',
            { workspaceRoot: parsed.remotePath },
          )
          const canonicalUri = formatSshWorkspaceUri(parsed.hostId, verified.workspaceRoot)
          ctx.stopWorkspaceWatcher()
          ctx.activeGuard = null
          ctx.activeRemoteTarget = {
            hostId: parsed.hostId,
            remotePath: verified.workspaceRoot,
            workspaceUri: canonicalUri,
          }
          await ctx.sshManager.recordRecentPath(parsed.hostId, verified.workspaceRoot)
          const { skills, rules, hooks } = await ctx.syncRemoteEcosystem(ctx.activeRemoteTarget)
          ctx.emitEvent({ kind: 'event', type: 'skills:catalog-changed', catalog: skills })
          ctx.emitEvent({ kind: 'event', type: 'rules:catalog-changed', catalog: rules })
          ctx.emitEvent({ kind: 'event', type: 'hooks:catalog-changed', catalog: hooks })
          void ctx.ensureMcpInitialized()
          return { workspaceRoot: canonicalUri }
        }
        const guard = new WorkspaceGuard(rawRoot)
        ctx.activeRemoteTarget = null
        ctx.activeGuard = guard
        ctx.mcpManager.setDefaultCwd(guard.getRoot())
        ctx.startWorkspaceWatcher(guard.getRoot())
        const [catalog, rulesCatalog, hooksCatalog] = await Promise.all([
          ctx.skillRegistry.scan(guard.getRoot()),
          ctx.ruleRegistry.scan(guard.getRoot()),
          ctx.hookStore.reload(guard.getRoot()),
        ])
        ctx.rulesInitialized = true
        ctx.hooksInitialized = true
        ctx.emitEvent({ kind: 'event', type: 'skills:catalog-changed', catalog })
        ctx.emitEvent({ kind: 'event', type: 'rules:catalog-changed', catalog: rulesCatalog })
        ctx.emitEvent({ kind: 'event', type: 'hooks:catalog-changed', catalog: hooksCatalog })
        void ctx.ensureMcpInitialized()
        return { workspaceRoot: guard.getRoot() }
      })()

    case 'workspace:list-tree':
      return (async () => {
        if (ctx.activeRemoteTarget) {
          return ctx.sshManager.call(ctx.activeRemoteTarget.hostId, 'fs:list-tree', {
            workspaceRoot: ctx.activeRemoteTarget.remotePath,
            relativePath: req.relativePath,
            maxDepth: req.maxDepth,
          })
        }
        const guard = ctx.requireGuard()
        const target = guard.resolveSafeDir(req.relativePath || '.')
        return buildDirectoryTree(
          target.absolutePath,
          guard.getRoot(),
          1,
          Math.min(5, Math.max(1, req.maxDepth ?? 3)),
        )
      })()

    case 'workspace:list-files':
      return (async () => {
        if (ctx.activeRemoteTarget) {
          return ctx.sshManager.call(ctx.activeRemoteTarget.hostId, 'fs:list-files', {
            workspaceRoot: ctx.activeRemoteTarget.remotePath,
            query: req.query,
            maxResults: req.maxResults,
          })
        }
        const guard = ctx.requireGuard()
        return listWorkspaceFiles(guard, {
          query: req.query,
          maxResults: req.maxResults,
        })
      })()

    case 'workspace:resolve-file':
      return (async () => {
        if (ctx.activeRemoteTarget) {
          return ctx.sshManager.call(ctx.activeRemoteTarget.hostId, 'fs:resolve-file', {
            workspaceRoot: ctx.activeRemoteTarget.remotePath,
            rawPath: req.rawPath,
            hintPaths: req.hintPaths,
          })
        }
        const guard = ctx.requireGuard()
        return resolveWorkspaceFileReference(guard, req.rawPath, req.hintPaths)
      })()

    case 'workspace:read-file':
      return (async () => {
        if (ctx.activeRemoteTarget) {
          return ctx.sshManager.call(ctx.activeRemoteTarget.hostId, 'fs:read-file', {
            workspaceRoot: ctx.activeRemoteTarget.remotePath,
            relativePath: req.relativePath,
          })
        }
        const guard = ctx.requireGuard()
        const { absolutePath, relativePath } = guard.resolveSafePath(
          req.relativePath,
          { allowSensitive: true },
        )
        const rawBuf = await fsp.readFile(absolutePath)
        if (looksLikeBinaryBuffer(rawBuf)) {
          throw new Error(
            `该文件为二进制文件（${rawBuf.length} bytes），暂不支持在文本编辑器中打开`,
          )
        }
        return { relativePath, content: decodeWorkspaceTextBuffer(rawBuf).text }
      })()

    case 'workspace:read-image-file':
      return (async () => {
        if (ctx.activeRemoteTarget) {
          return ctx.sshManager.call(ctx.activeRemoteTarget.hostId, 'fs:read-image', {
            workspaceRoot: ctx.activeRemoteTarget.remotePath,
            relativePath: req.relativePath,
          })
        }
        const guard = ctx.requireGuard()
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
      })()

    case 'workspace:write-file':
      return (async () => {
        if (ctx.activeRemoteTarget) {
          return ctx.sshManager.call(ctx.activeRemoteTarget.hostId, 'fs:write-file', {
            workspaceRoot: ctx.activeRemoteTarget.remotePath,
            relativePath: req.relativePath,
            content: req.content,
          })
        }
        const guard = ctx.requireGuard()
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
      })()

    case 'workspace:create-entry':
      return (async () => {
        if (ctx.activeRemoteTarget) {
          return ctx.sshManager.call(ctx.activeRemoteTarget.hostId, 'fs:create-entry', {
            workspaceRoot: ctx.activeRemoteTarget.remotePath,
            entryType: req.entryType,
            relativePath: req.relativePath,
          })
        }
        const guard = ctx.requireGuard()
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
      })()

    case 'workspace:rename-entry':
      return (async () => {
        if (ctx.activeRemoteTarget) {
          return ctx.sshManager.call(ctx.activeRemoteTarget.hostId, 'fs:rename-entry', {
            workspaceRoot: ctx.activeRemoteTarget.remotePath,
            oldRelativePath: req.oldRelativePath,
            newRelativePath: req.newRelativePath,
          })
        }
        const guard = ctx.requireGuard()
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
      })()

    case 'workspace:delete-entry':
      return (async () => {
        if (ctx.activeRemoteTarget) {
          return ctx.sshManager.call(ctx.activeRemoteTarget.hostId, 'fs:delete-entry', {
            workspaceRoot: ctx.activeRemoteTarget.remotePath,
            relativePath: req.relativePath,
          })
        }
        const guard = ctx.requireGuard()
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
      })()

    case 'workspace:search-text':
      return (async () => {
        if (ctx.activeRemoteTarget) {
          return ctx.sshManager.call(ctx.activeRemoteTarget.hostId, 'fs:search-text', {
            workspaceRoot: ctx.activeRemoteTarget.remotePath,
            query: req.query,
            maxResults: req.maxResults,
          })
        }
        const guard = ctx.requireGuard()
        return searchWorkspaceText(
          guard,
          req.query,
          Math.min(80, Math.max(5, req.maxResults ?? 40)),
        )
      })()

    case 'workspace:search-symbols':
      return (async () => {
        if (ctx.activeRemoteTarget) {
          return ctx.sshManager.call(ctx.activeRemoteTarget.hostId, 'fs:search-symbols', {
            workspaceRoot: ctx.activeRemoteTarget.remotePath,
            query: req.query,
            maxResults: req.maxResults,
          })
        }
        const guard = ctx.requireGuard()
        return searchWorkspaceSymbols(
          guard,
          req.query,
          Math.min(50, Math.max(5, req.maxResults ?? 25)),
        )
      })()

    default:
      return NOT_HANDLED
  }
}
