import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import fg from 'fast-glob'
import ignore from 'ignore'
import type {
  LocalImageMimeType,
  WorkspaceBinaryFilePayload,
  WorkspaceImageFilePayload,
  WorkspaceSearchMatch,
  WorkspaceSymbolMatch,
  WorkspaceTreeNode,
} from '../ipc/protocol'
import {
  decodeWorkspaceTextBuffer,
  looksLikeBinaryBuffer,
} from './files/text-encoding.helper'
import type { WorkspaceGuard } from './security/workspace-guard'
import { resolveRipgrepBinary, runRipgrep } from './tools/ripgrep.helper'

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

const IGNORED_FAST_GLOB_PATTERNS = [
  '**/.git/**',
  '**/.ssh/**',
  '**/node_modules/**',
  '**/dist/**',
  '**/dist-electron/**',
  '**/release/**',
  '**/coverage/**',
  '**/.dart_tool/**',
  '**/build/**',
]

const RIPGREP_EXCLUDES = [
  '--glob=!.git/**',
  '--glob=!.ssh/**',
  '--glob=!node_modules/**',
  '--glob=!dist/**',
  '--glob=!dist-electron/**',
  '--glob=!release/**',
  '--glob=!coverage/**',
  '--glob=!.dart_tool/**',
  '--glob=!build/**',
]

const MAX_DIR_ENTRIES = 500

const SYMBOL_RG_PATTERN =
  '^\\s*(export\\s+)?(default\\s+)?(async\\s+)?(function|class|interface|type|const)\\s+[A-Za-z_$][A-Za-z0-9_$]*'

const SYMBOL_DECL_RE =
  /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?(function|class|interface|type|const)\s+([A-Za-z_$][A-Za-z0-9_$]*)/

interface ScopedGitignoreRule {
  baseRelPosix: string
  matcher: ReturnType<typeof ignore>
}

export interface NestedGitignoreMatcher {
  isIgnored: (workspaceRelPosix: string, isDir?: boolean) => boolean
}

function normalizePosixRel(raw: string): string {
  return raw.replace(/\\/g, '/').replace(/^(\.\/)+/, '').replace(/\/+$/, '')
}

function parseRipgrepLine(
  line: string,
): { relativePath: string; line: number; preview: string } | null {
  const match = /^(.+?):(\d+):(.*)$/.exec(line)
  if (!match?.[1] || !match[2]) return null
  const relativePath = normalizePosixRel(match[1])
  if (!relativePath) return null
  return {
    relativePath,
    line: Number(match[2]),
    preview: match[3] || '',
  }
}

function rankFilePath(relPath: string, needle: string): number {
  const lower = relPath.toLowerCase()
  const base = path.posix.basename(lower)
  if (base.startsWith(needle)) return 0
  if (base.includes(needle)) return 1
  if (lower.includes(needle)) return 2
  return 3
}

/**
 * 收集工作区根至目标目录及子目录层级内的 .gitignore，按由浅到深顺序叠加判定
 */
export async function createNestedGitignoreMatcher(
  workspaceRoot: string,
  targetDirAbs: string,
  maxDepth = 6,
): Promise<NestedGitignoreMatcher> {
  const rootAbs = path.resolve(workspaceRoot)
  const targetAbs = path.resolve(targetDirAbs)
  const ruleMap = new Map<string, ReturnType<typeof ignore>>()

  const loadIgnoreFile = async (dirAbs: string): Promise<void> => {
    const baseRel = normalizePosixRel(path.relative(rootAbs, dirAbs)) || '.'
    if (ruleMap.has(baseRel)) return
    try {
      const content = await fsp.readFile(path.join(dirAbs, '.gitignore'), 'utf8')
      const matcher = ignore()
      matcher.add(content)
      ruleMap.set(baseRel, matcher)
    } catch {
      // 目录无 .gitignore 时跳过
    }
  }

  await loadIgnoreFile(rootAbs)
  const targetRel = normalizePosixRel(path.relative(rootAbs, targetAbs))
  if (targetRel && targetRel !== '.' && !targetRel.startsWith('..')) {
    let cursor = rootAbs
    for (const seg of targetRel.split('/')) {
      cursor = path.join(cursor, seg)
      await loadIgnoreFile(cursor)
    }
  }

  try {
    const nestedFiles = await fg('**/.gitignore', {
      cwd: targetAbs,
      deep: maxDepth,
      onlyFiles: true,
      dot: true,
      ignore: IGNORED_FAST_GLOB_PATTERNS,
    })
    for (const relFile of nestedFiles) {
      await loadIgnoreFile(path.dirname(path.join(targetAbs, relFile)))
    }
  } catch {
    // 嵌套扫描受权限限制时保留已加载的祖先规则
  }

  const orderedRules: ScopedGitignoreRule[] = Array.from(ruleMap.entries())
    .map(([baseRelPosix, matcher]) => ({ baseRelPosix, matcher }))
    .sort((a, b) => {
      const depthA = a.baseRelPosix === '.' ? 0 : a.baseRelPosix.split('/').length
      const depthB = b.baseRelPosix === '.' ? 0 : b.baseRelPosix.split('/').length
      return depthA - depthB
    })

  return {
    isIgnored(workspaceRelPosix: string, isDir = false): boolean {
      const clean = normalizePosixRel(workspaceRelPosix)
      if (!clean) return false
      let ignored = false
      for (const rule of orderedRules) {
        let relToBase = ''
        if (rule.baseRelPosix === '.') {
          relToBase = clean
        } else if (clean.startsWith(`${rule.baseRelPosix}/`)) {
          relToBase = clean.slice(rule.baseRelPosix.length + 1)
        } else {
          continue
        }
        const testPath = isDir ? `${relToBase}/` : relToBase
        const result = rule.matcher.test(testPath)
        if (result.ignored) ignored = true
        if (result.unignored) ignored = false
      }
      return ignored
    },
  }
}

async function directoryHasVisibleEntries(dirPath: string): Promise<boolean> {
  try {
    const entries = await fsp.readdir(dirPath, { withFileTypes: true })
    return entries.some((e) => !IGNORED_TREE_DIRS.has(e.name))
  } catch {
    return false
  }
}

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
 * 构建工作区受控目录树，超深目录标记 hasChildren 供前端点击懒加载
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
  for (const entry of sorted.slice(0, MAX_DIR_ENTRIES)) {
    const fullPath = path.join(dirPath, entry.name)
    const relativePath = path.relative(rootPath, fullPath).split(path.sep).join('/')
    if (entry.isDirectory()) {
      if (depth < maxDepth) {
        const children = await buildDirectoryTree(fullPath, rootPath, depth + 1, maxDepth)
        nodes.push({
          name: entry.name,
          path: fullPath,
          relativePath,
          type: 'directory',
          hasChildren: children.length > 0,
          children,
        })
      } else {
        const hasChildren = await directoryHasVisibleEntries(fullPath)
        nodes.push({
          name: entry.name,
          path: fullPath,
          relativePath,
          type: 'directory',
          hasChildren,
        })
      }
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
 * 枚举工作区全部可见文件（优先 rg --files 遵循多级 .gitignore 且不限目录深度）
 */
export async function listWorkspaceFiles(
  guard: WorkspaceGuard,
  options: { query?: string; maxResults?: number } = {},
): Promise<string[]> {
  const rootPath = guard.getRoot()
  const maxResults = Math.min(20_000, Math.max(10, options.maxResults ?? 12_000))
  const needle = options.query?.trim().toLowerCase() || ''
  let files: string[] = []

  const rgBinary = await resolveRipgrepBinary()
  if (rgBinary) {
    try {
      const { stdout } = await runRipgrep(
        rgBinary,
        ['--files', '--no-require-git', '--color=never', ...RIPGREP_EXCLUDES],
        rootPath,
      )
      files = stdout
        .split(/\r?\n/)
        .map((line) => normalizePosixRel(line))
        .filter((rel) => Boolean(rel) && !guard.isBlockedPath(rel))
    } catch {
      files = []
    }
  }

  if (files.length === 0) {
    const gitignore = await createNestedGitignoreMatcher(rootPath, rootPath, 20)
    const walk = async (dirPath: string, depth: number): Promise<void> => {
      if (depth > 20 || files.length >= 20_000) return
      const entries = await fsp.readdir(dirPath, { withFileTypes: true }).catch(() => [])
      for (const entry of entries) {
        if (files.length >= 20_000) return
        if (IGNORED_TREE_DIRS.has(entry.name)) continue
        const fullPath = path.join(dirPath, entry.name)
        const rel = normalizePosixRel(path.relative(rootPath, fullPath))
        if (!rel || guard.isBlockedPath(rel)) continue
        if (entry.isDirectory()) {
          if (gitignore.isIgnored(rel, true)) continue
          await walk(fullPath, depth + 1)
        } else if (entry.isFile() && !gitignore.isIgnored(rel, false)) {
          files.push(rel)
        }
      }
    }
    await walk(rootPath, 1)
  }

  if (needle) {
    files = files
      .filter((rel) => rel.toLowerCase().includes(needle))
      .sort((a, b) => rankFilePath(a, needle) - rankFilePath(b, needle) || a.localeCompare(b))
  } else {
    files.sort((a, b) => a.localeCompare(b))
  }

  return files.slice(0, maxResults)
}

/**
 * 工作区全文检索（优先 ripgrep 无深度上限，自动过滤受保护与敏感凭据文件）
 */
export async function searchWorkspaceText(
  guard: WorkspaceGuard,
  query: string,
  maxResults = 40,
): Promise<WorkspaceSearchMatch[]> {
  const trimmed = query.trim()
  const needle = trimmed.toLowerCase()
  if (!needle) return []
  const rootPath = guard.getRoot()
  const matches: WorkspaceSearchMatch[] = []

  const rgBinary = await resolveRipgrepBinary()
  if (rgBinary) {
    try {
      const { stdout } = await runRipgrep(
        rgBinary,
        [
          '--line-number',
          '--no-heading',
          '--no-require-git',
          '--color=never',
          '--fixed-strings',
          '--ignore-case',
          '--max-count=20',
          '--max-filesize=512K',
          ...RIPGREP_EXCLUDES,
          '--',
          trimmed,
          '.',
        ],
        rootPath,
      )
      for (const rawLine of stdout.split(/\r?\n/)) {
        if (!rawLine) continue
        const parsed = parseRipgrepLine(rawLine)
        if (!parsed || guard.isBlockedOrSensitivePath(parsed.relativePath)) continue
        matches.push({
          relativePath: parsed.relativePath,
          line: parsed.line,
          preview: parsed.preview.trim().slice(0, 140),
        })
        if (matches.length >= maxResults) break
      }
      return matches
    } catch {
      // 无可用 rg 进程时回退到 Node 遍历
    }
  }

  const walk = async (dirPath: string, depth: number): Promise<void> => {
    if (depth > 16 || matches.length >= maxResults) return
    const entries = await fsp.readdir(dirPath, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (matches.length >= maxResults) return
      if (IGNORED_TREE_DIRS.has(entry.name)) continue
      const fullPath = path.join(dirPath, entry.name)
      const relativePath = normalizePosixRel(path.relative(rootPath, fullPath))
      if (!relativePath || guard.isBlockedPath(relativePath)) continue
      if (entry.isDirectory()) {
        await walk(fullPath, depth + 1)
        continue
      }
      if (guard.isSensitiveFilePath(relativePath)) continue
      const stat = await fsp.stat(fullPath).catch(() => null)
      if (!stat || stat.size > 512 * 1024) continue
      const rawBuf = await fsp.readFile(fullPath).catch(() => null)
      if (!rawBuf || looksLikeBinaryBuffer(rawBuf)) continue
      const { text } = decodeWorkspaceTextBuffer(rawBuf)
      const lines = text.split(/\r?\n/)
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
 * 扫描工作区代码符号定义（优先 ripgrep 无深度上限，供 @symbol 检索使用）
 */
export async function searchWorkspaceSymbols(
  guard: WorkspaceGuard,
  query: string,
  maxResults = 30,
): Promise<WorkspaceSymbolMatch[]> {
  const needle = query.trim().toLowerCase()
  const rootPath = guard.getRoot()
  const results: WorkspaceSymbolMatch[] = []

  const rgBinary = await resolveRipgrepBinary()
  if (rgBinary) {
    try {
      const { stdout } = await runRipgrep(
        rgBinary,
        [
          '--line-number',
          '--no-heading',
          '--no-require-git',
          '--color=never',
          '--max-filesize=384K',
          '--glob=*.ts',
          '--glob=*.tsx',
          '--glob=*.js',
          '--glob=*.jsx',
          '--glob=*.vue',
          '--glob=*.mts',
          '--glob=*.cts',
          ...RIPGREP_EXCLUDES,
          '--',
          SYMBOL_RG_PATTERN,
          '.',
        ],
        rootPath,
      )
      for (const rawLine of stdout.split(/\r?\n/)) {
        if (!rawLine) continue
        const parsed = parseRipgrepLine(rawLine)
        if (!parsed || guard.isBlockedOrSensitivePath(parsed.relativePath)) continue
        const m = parsed.preview.match(SYMBOL_DECL_RE)
        if (!m) continue
        const kind = m[1] as WorkspaceSymbolMatch['kind']
        const name = m[2]
        if (needle && !name.toLowerCase().includes(needle)) continue
        results.push({
          name,
          kind,
          relativePath: parsed.relativePath,
          line: parsed.line,
          preview: parsed.preview.trim().slice(0, 120),
        })
        if (results.length >= maxResults) break
      }
      return results
    } catch {
      // 无可用 rg 进程时回退到 Node 遍历
    }
  }

  const allowedExt = new Set(['.ts', '.tsx', '.js', '.jsx', '.vue', '.mts', '.cts'])
  const walk = async (dirPath: string, depth: number): Promise<void> => {
    if (depth > 16 || results.length >= maxResults) return
    const entries = await fsp.readdir(dirPath, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (results.length >= maxResults) return
      if (IGNORED_TREE_DIRS.has(entry.name)) continue
      const fullPath = path.join(dirPath, entry.name)
      const relativePath = normalizePosixRel(path.relative(rootPath, fullPath))
      if (!relativePath || guard.isBlockedPath(relativePath)) continue
      if (entry.isDirectory()) {
        await walk(fullPath, depth + 1)
        continue
      }
      if (guard.isSensitiveFilePath(relativePath)) continue
      if (!allowedExt.has(path.extname(entry.name).toLowerCase())) continue
      const stat = await fsp.stat(fullPath).catch(() => null)
      if (!stat || stat.size > 384 * 1024) continue
      const rawBuf = await fsp.readFile(fullPath).catch(() => null)
      if (!rawBuf || looksLikeBinaryBuffer(rawBuf)) continue
      const { text } = decodeWorkspaceTextBuffer(rawBuf)
      const lines = text.split(/\r?\n/)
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

const DEFAULT_MAX_WORKSPACE_BINARY_BYTES = 20 * 1024 * 1024

/**
 * 在工作区沙箱内读取通用二进制或文本文件载荷（默认阻断敏感凭据并前置校验体积上限）
 */
export async function readWorkspaceBinaryFile(
  guard: WorkspaceGuard,
  reqRelativePath: string,
  maxBytes = DEFAULT_MAX_WORKSPACE_BINARY_BYTES,
): Promise<WorkspaceBinaryFilePayload> {
  const { absolutePath, relativePath } = guard.resolveSafePath(reqRelativePath)
  const stat = await fsp.stat(absolutePath)
  if (!stat.isFile()) {
    throw new Error(`路径不是有效文件：${relativePath}`)
  }
  if (stat.size === 0) {
    throw new Error(`文件 ${path.basename(relativePath)} 内容为空`)
  }
  if (stat.size > maxBytes) {
    const limitMb = Math.round(maxBytes / (1024 * 1024))
    const actualMb = (stat.size / (1024 * 1024)).toFixed(1)
    throw new Error(
      `文件 ${path.basename(relativePath)} 超过单文件 ${limitMb} MB 上限（当前 ${actualMb} MB）`,
    )
  }
  const buf = await fsp.readFile(absolutePath)
  return {
    relativePath,
    name: path.basename(relativePath),
    dataBase64: buf.toString('base64'),
    sizeBytes: buf.byteLength,
  }
}
