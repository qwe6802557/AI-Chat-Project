import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import type {
  LocalImageMimeType,
  WorkspaceImageFilePayload,
  WorkspaceSearchMatch,
  WorkspaceSymbolMatch,
  WorkspaceTreeNode,
} from '../ipc/protocol'
import type { WorkspaceGuard } from './security/workspace-guard'

export const IGNORED_TREE_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'dist-electron',
  'release',
  'coverage',
  '.dart_tool',
  'build',
])

const SYMBOL_DECL_RE =
  /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?(function|class|interface|type|const)\s+([A-Za-z_$][A-Za-z0-9_$]*)/

const IMAGE_MIME_MAP: Record<string, LocalImageMimeType> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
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
 * 将回复中的文件路径引用确定性地解析为工作区安全相对路径
 */
export async function resolveWorkspaceFileReference(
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
  const maxDirs = 1500
  const maxDepth = 10

  const walk = async (dirPath: string, depth: number): Promise<void> => {
    if (depth > maxDepth || visitedDirs >= maxDirs || matches.length >= 4) return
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
 * 构建工作区受控目录树
 */
export async function buildDirectoryTree(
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
    const relativePath = path.relative(rootPath, fullPath).split(path.sep).join('/')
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

/**
 * 工作区轻量全文检索
 */
export async function searchWorkspaceText(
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

/**
 * 扫描工作区代码符号定义，供 @symbol 检索使用
 */
export async function searchWorkspaceSymbols(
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

/**
 * 读取工作区图片文件为 Base64 载荷（上限 12 MB）
 */
export async function readWorkspaceImageFile(
  guard: WorkspaceGuard,
  reqRelativePath: string,
): Promise<WorkspaceImageFilePayload> {
  const { absolutePath, relativePath } = guard.resolveSafePath(reqRelativePath, {
    allowSensitive: true,
  })
  const mimeType = IMAGE_MIME_MAP[path.extname(relativePath).toLowerCase()]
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
  return {
    relativePath,
    name: path.basename(relativePath),
    mimeType,
    dataBase64: buf.toString('base64'),
    sizeBytes: buf.byteLength,
  }
}
