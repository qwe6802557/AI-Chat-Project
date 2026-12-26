import fs from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import fg from 'fast-glob'
import type { WorkspaceGuard } from '../security/workspace-guard'
import { resolveRipgrepBinary, runRipgrep } from './ripgrep.helper'

export interface OutlineSymbolEntry {
  kind: string
  name: string
  startLine: number
  endLine: number
  exported?: boolean
  signature?: string
  parent?: string
}

export interface FileOutlineResult {
  relativePath: string
  totalLines: number
  engine: 'typescript-ast' | 'heuristic'
  symbols: OutlineSymbolEntry[]
}

interface TypeScriptModuleLike {
  ScriptTarget: { Latest: number }
  ScriptKind: { TS: number; TSX: number; JS: number; JSX: number }
  SyntaxKind: Record<string, number>
  createSourceFile: (
    fileName: string,
    sourceText: string,
    languageVersion: number,
    setParentNodes?: boolean,
    scriptKind?: number,
  ) => TsSourceFileLike
  forEachChild: (node: TsNodeLike, cb: (child: TsNodeLike) => void) => void
  canHaveModifiers?: (node: TsNodeLike) => boolean
  getModifiers?: (node: TsNodeLike) => Array<{ kind: number }> | undefined
}

interface TsNodeLike {
  kind: number
  pos: number
  end: number
  getStart: (sf?: TsSourceFileLike) => number
  getEnd: () => number
  getText: (sf?: TsSourceFileLike) => string
  name?: TsNodeLike & { text?: string }
  modifiers?: Array<{ kind: number }>
  parameters?: Array<TsNodeLike>
  type?: TsNodeLike
  members?: Array<TsNodeLike>
  declarationList?: {
    declarations?: Array<
      TsNodeLike & {
        name?: TsNodeLike & { text?: string }
        initializer?: TsNodeLike
      }
    >
  }
}

interface TsSourceFileLike extends TsNodeLike {
  getLineAndCharacterOfPosition: (pos: number) => { line: number; character: number }
}

const tsModuleCache = new Map<string, TypeScriptModuleLike | null>()

/**
 * 优先按工作区路径动态加载本地已安装的 TypeScript 解析器（零运行时打包体积开销）
 */
function tryLoadWorkspaceTypeScript(workspaceRoot: string): TypeScriptModuleLike | null {
  const key = path.resolve(workspaceRoot).toLowerCase()
  if (tsModuleCache.has(key)) {
    return tsModuleCache.get(key) ?? null
  }
  const candidates = [
    path.join(workspaceRoot, 'package.json'),
    path.join(process.cwd(), 'package.json'),
  ]
  for (const anchor of candidates) {
    try {
      const req = createRequire(anchor)
      const loaded = req('typescript') as TypeScriptModuleLike
      if (loaded && typeof loaded.createSourceFile === 'function') {
        tsModuleCache.set(key, loaded)
        return loaded
      }
    } catch {
      // 尝试下一个解析锚点
    }
  }
  tsModuleCache.set(key, null)
  return null
}

function compactSignature(raw: string, maxLen = 84): string {
  const single = raw.replace(/\s+/g, ' ').trim()
  return single.length > maxLen ? `${single.slice(0, maxLen)}…` : single
}

function hasExportModifier(ts: TypeScriptModuleLike, node: TsNodeLike): boolean {
  const mods =
    typeof ts.canHaveModifiers === 'function' && ts.canHaveModifiers(node) && ts.getModifiers
      ? ts.getModifiers(node)
      : node.modifiers
  if (!Array.isArray(mods)) return false
  return mods.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
}

function extractScriptBlocksFromVue(
  rawText: string,
): Array<{ code: string; lineOffset: number; isTs: boolean }> {
  const blocks: Array<{ code: string; lineOffset: number; isTs: boolean }> = []
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi
  let match: RegExpExecArray | null
  while ((match = re.exec(rawText)) !== null) {
    const attrs = match[1] || ''
    const body = match[2] || ''
    const openTagEndIdx = match.index + match[0].indexOf('>') + 1
    const lineOffset = rawText.slice(0, openTagEndIdx).split(/\r?\n/).length - 1
    blocks.push({
      code: body,
      lineOffset,
      isTs: /\blang\s*=\s*["']tsx?["']/i.test(attrs),
    })
  }
  return blocks
}

function extractTsAstSymbols(
  ts: TypeScriptModuleLike,
  code: string,
  fileName: string,
  lineOffset: number,
  includePrivate: boolean,
): OutlineSymbolEntry[] {
  const lower = fileName.toLowerCase()
  const scriptKind = lower.endsWith('.tsx')
    ? ts.ScriptKind.TSX
    : lower.endsWith('.jsx')
      ? ts.ScriptKind.JSX
      : lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.cjs')
        ? ts.ScriptKind.JS
        : ts.ScriptKind.TS

  const sf = ts.createSourceFile(fileName, code, ts.ScriptTarget.Latest, true, scriptKind)
  const symbols: OutlineSymbolEntry[] = []
  const SK = ts.SyntaxKind

  const getRange = (node: TsNodeLike) => {
    const start = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1 + lineOffset
    const end = sf.getLineAndCharacterOfPosition(node.getEnd()).line + 1 + lineOffset
    return { startLine: start, endLine: Math.max(start, end) }
  }

  const formatParams = (node: TsNodeLike): string => {
    if (!Array.isArray(node.parameters)) return '()'
    const paramText = node.parameters.map((p) => p.getText(sf)).join(', ')
    const ret = node.type ? `: ${node.type.getText(sf)}` : ''
    return compactSignature(`(${paramText})${ret}`)
  }

  const visitTopLevel = (node: TsNodeLike) => {
    const exported = hasExportModifier(ts, node)

    if (node.kind === SK.ClassDeclaration && node.name?.text) {
      const { startLine, endLine } = getRange(node)
      const clsName = node.name.text
      symbols.push({ kind: 'class', name: clsName, startLine, endLine, exported })
      for (const member of node.members || []) {
        const isMethod =
          member.kind === SK.MethodDeclaration ||
          member.kind === SK.GetAccessor ||
          member.kind === SK.SetAccessor ||
          member.kind === SK.Constructor
        if (!isMethod) continue
        const mMods =
          typeof ts.canHaveModifiers === 'function' && ts.canHaveModifiers(member) && ts.getModifiers
            ? ts.getModifiers(member)
            : member.modifiers
        const isPrivate = Array.isArray(mMods) && mMods.some((m) => m.kind === SK.PrivateKeyword)
        if (isPrivate && !includePrivate) continue
        const mRange = getRange(member)
        const mName =
          member.kind === SK.Constructor
            ? 'constructor'
            : member.name?.getText(sf) || 'anonymous'
        symbols.push({
          kind: 'method',
          name: `${clsName}.${mName}`,
          parent: clsName,
          startLine: mRange.startLine,
          endLine: mRange.endLine,
          signature: formatParams(member),
        })
      }
      return
    }

    if (node.kind === SK.InterfaceDeclaration && node.name?.text) {
      const { startLine, endLine } = getRange(node)
      symbols.push({ kind: 'interface', name: node.name.text, startLine, endLine, exported })
      return
    }

    if (node.kind === SK.TypeAliasDeclaration && node.name?.text) {
      const { startLine, endLine } = getRange(node)
      symbols.push({ kind: 'type', name: node.name.text, startLine, endLine, exported })
      return
    }

    if (node.kind === SK.EnumDeclaration && node.name?.text) {
      const { startLine, endLine } = getRange(node)
      symbols.push({ kind: 'enum', name: node.name.text, startLine, endLine, exported })
      return
    }

    if (node.kind === SK.FunctionDeclaration && node.name?.text) {
      const { startLine, endLine } = getRange(node)
      symbols.push({
        kind: 'function',
        name: node.name.text,
        startLine,
        endLine,
        exported,
        signature: formatParams(node),
      })
      return
    }

    if (node.kind === SK.VariableStatement) {
      const decls = node.declarationList?.declarations || []
      for (const decl of decls) {
        const varName = decl.name?.text
        if (!varName) continue
        const init = decl.initializer
        const isFuncLike =
          init && (init.kind === SK.ArrowFunction || init.kind === SK.FunctionExpression)
        if (!exported && !isFuncLike && !includePrivate) continue
        const { startLine, endLine } = getRange(decl)
        symbols.push({
          kind: isFuncLike ? 'function' : 'const',
          name: varName,
          startLine,
          endLine,
          exported,
          signature: isFuncLike && init ? formatParams(init) : undefined,
        })
      }
    }
  }

  ts.forEachChild(sf, visitTopLevel)
  return symbols
}

function extractHeuristicOutline(
  content: string,
  ext: string,
): OutlineSymbolEntry[] {
  const lines = content.split(/\r?\n/)
  const symbols: OutlineSymbolEntry[] = []

  if (ext === '.md' || ext === '.markdown') {
    for (let i = 0; i < lines.length; i += 1) {
      const m = /^(#{1,4})\s+(.+)$/.exec(lines[i] || '')
      if (m) {
        symbols.push({
          kind: `h${m[1].length}`,
          name: m[2].trim().slice(0, 90),
          startLine: i + 1,
          endLine: i + 1,
        })
      }
    }
    return symbols
  }

  if (ext === '.json') {
    for (let i = 0; i < lines.length; i += 1) {
      const m = /^\s{0,2}"([^"]+)"\s*:/.exec(lines[i] || '')
      if (m) {
        symbols.push({
          kind: 'key',
          name: m[1],
          startLine: i + 1,
          endLine: i + 1,
        })
      }
    }
    return symbols
  }

  if (ext === '.py') {
    for (let i = 0; i < lines.length; i += 1) {
      const m = /^(\s*)(async\s+def|def|class)\s+([A-Za-z_][A-Za-z0-9_]*)\s*(\([^)]*\))?/.exec(
        lines[i] || '',
      )
      if (!m) continue
      const indent = m[1].length
      const kind = m[2] === 'class' ? 'class' : indent > 0 ? 'method' : 'function'
      symbols.push({
        kind,
        name: m[3],
        startLine: i + 1,
        endLine: i + 1,
        signature: m[4] ? compactSignature(m[4]) : undefined,
      })
    }
    return symbols
  }

  if (ext === '.go') {
    for (let i = 0; i < lines.length; i += 1) {
      const fn = /^func\s+(?:\([^)]+\)\s*)?([A-Za-z_][A-Za-z0-9_]*)(\([^)]*\))/.exec(lines[i] || '')
      if (fn) {
        symbols.push({
          kind: 'function',
          name: fn[1],
          startLine: i + 1,
          endLine: i + 1,
          exported: /^[A-Z]/.test(fn[1]),
          signature: compactSignature(fn[2]),
        })
        continue
      }
      const tp = /^type\s+([A-Za-z_][A-Za-z0-9_]*)\s+(struct|interface)\b/.exec(lines[i] || '')
      if (tp) {
        symbols.push({
          kind: tp[2],
          name: tp[1],
          startLine: i + 1,
          endLine: i + 1,
          exported: /^[A-Z]/.test(tp[1]),
        })
      }
    }
    return symbols
  }

  if (ext === '.rs') {
    for (let i = 0; i < lines.length; i += 1) {
      const m = /^\s*(pub(?:\([^)]*\))?\s+)?(?:async\s+)?(fn|struct|enum|trait|impl)\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(
        lines[i] || '',
      )
      if (!m) continue
      symbols.push({
        kind: m[2] === 'fn' ? 'function' : m[2],
        name: m[3],
        startLine: i + 1,
        endLine: i + 1,
        exported: Boolean(m[1]),
      })
    }
    return symbols
  }

  // 通用 TS/JS/Java 等 C 系语法结构回退提取
  const declRe =
    /^\s*(export\s+(?:default\s+)?)?(?:async\s+)?(class|interface|type|enum|function)\s+([A-Za-z_$][A-Za-z0-9_$]*)/
  const constFnRe =
    /^\s*(export\s+)?const\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][A-Za-z0-9_$]*)\s*=>/
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] || ''
    const m = declRe.exec(line)
    if (m) {
      symbols.push({
        kind: m[2],
        name: m[3],
        startLine: i + 1,
        endLine: i + 1,
        exported: Boolean(m[1]),
      })
      continue
    }
    const c = constFnRe.exec(line)
    if (c) {
      symbols.push({
        kind: 'function',
        name: c[2],
        startLine: i + 1,
        endLine: i + 1,
        exported: Boolean(c[1]),
      })
    }
  }
  return symbols
}

/**
 * 提取单文件的符号结构大纲（TS/JS/Vue 优先 AST，其余语言走高精度多语言解析）
 */
export function extractFileOutline(params: {
  relativePath: string
  workspaceRoot: string
  content: string
  includePrivate?: boolean
  maxSymbols?: number
}): FileOutlineResult {
  const { relativePath, workspaceRoot, content, includePrivate = true } = params
  const maxSymbols = Math.max(10, Math.min(200, params.maxSymbols ?? 120))
  const totalLines = content ? content.split(/\r?\n/).length : 0
  const ext = path.extname(relativePath).toLowerCase()
  const isTsFamily = new Set(['.ts', '.tsx', '.js', '.jsx', '.mts', '.cts', '.mjs', '.cjs']).has(
    ext,
  )

  if (isTsFamily || ext === '.vue') {
    const ts = tryLoadWorkspaceTypeScript(workspaceRoot)
    if (ts) {
      const symbols: OutlineSymbolEntry[] = []
      if (ext === '.vue') {
        const blocks = extractScriptBlocksFromVue(content)
        for (const blk of blocks) {
          symbols.push(
            ...extractTsAstSymbols(
              ts,
              blk.code,
              blk.isTs ? 'component.ts' : 'component.js',
              blk.lineOffset,
              includePrivate,
            ),
          )
        }
      } else {
        symbols.push(...extractTsAstSymbols(ts, content, relativePath, 0, includePrivate))
      }
      return {
        relativePath,
        totalLines,
        engine: 'typescript-ast',
        symbols: symbols.slice(0, maxSymbols),
      }
    }
  }

  return {
    relativePath,
    totalLines,
    engine: 'heuristic',
    symbols: extractHeuristicOutline(content, ext).slice(0, maxSymbols),
  }
}

export interface SymbolReferenceHit {
  relativePath: string
  line: number
  preview: string
  isDefinition: boolean
}

function buildDefinitionMatcher(escapedSymbol: string): RegExp {
  return new RegExp(
    `(?:\\b(?:export|declare|async|pub|public|private|protected|static|readonly)\\s+)*(?:\\b(?:class|interface|type|enum|function|const|let|var|def|func|struct|trait|impl)\\s+${escapedSymbol}\\b|^\\s*(?:async\\s+)?${escapedSymbol}\\s*(?:<[^>]*>)?\\s*\\([^)]*\\)\\s*(?::[^{=]+)?\\{)`,
  )
}

function parseRgLine(
  rawLine: string,
  baseRelativeDir: string,
): { relativePath: string; line: number; preview: string } | null {
  const match = /^(.+?):(\d+):(.*)$/.exec(rawLine)
  if (!match) return null
  const rel = match[1].replace(/\\/g, '/').replace(/^(\.\/)+/, '')
  const line = Number.parseInt(match[2], 10)
  if (!rel || !Number.isFinite(line)) return null
  const resolvedRel =
    baseRelativeDir && baseRelativeDir !== '.'
      ? `${baseRelativeDir.replace(/\\/g, '/').replace(/\/+$/, '')}/${rel}`
      : rel
  return {
    relativePath: resolvedRel,
    line,
    preview: (match[3] || '').trim().slice(0, 220),
  }
}

/**
 * 全仓按词边界检索指定符号，并自动将命中归类为「定义处」与「引用处」
 */
export async function findSymbolReferences(params: {
  guard: WorkspaceGuard
  symbol: string
  relTarget?: string
  glob?: string
  maxResults?: number
}): Promise<{ definitions: SymbolReferenceHit[]; references: SymbolReferenceHit[] }> {
  const { guard, symbol, relTarget = '.', glob } = params
  const maxResults = Math.max(10, Math.min(120, params.maxResults ?? 60))
  const escaped = symbol.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const wordPattern = `\\b${escaped}\\b`
  const defMatcher = buildDefinitionMatcher(escaped)
  const dirResolved = guard.resolveSafeDir(relTarget)

  const hits: SymbolReferenceHit[] = []
  const rgBinary = await resolveRipgrepBinary()

  if (rgBinary) {
    const rgArgs = [
      '--line-number',
      '--no-heading',
      '--color=never',
      '--max-count=25',
      '--max-filesize=512K',
    ]
    if (glob) rgArgs.push('--glob', glob)
    rgArgs.push(
      '--glob=!.git/**',
      '--glob=!.ssh/**',
      '--glob=!node_modules/**',
      '--glob=!dist/**',
      '--glob=!dist-electron/**',
      '--glob=!.env',
      '--glob=!.env.local',
      '--glob=!.env.production',
      '--glob=!.env.production.local',
      '--glob=!id_rsa',
      '--glob=!id_ed25519',
      '--',
      wordPattern,
      '.',
    )
    try {
      const { stdout } = await runRipgrep(rgBinary, rgArgs, dirResolved.absolutePath)
      for (const raw of stdout.split(/\r?\n/)) {
        if (!raw) continue
        const parsed = parseRgLine(raw, dirResolved.relativePath)
        if (!parsed || guard.isBlockedOrSensitivePath(parsed.relativePath)) continue
        hits.push({
          ...parsed,
          isDefinition: defMatcher.test(parsed.preview),
        })
        if (hits.length >= maxResults * 2) break
      }
    } catch {
      // 回退到 Node 遍历
    }
  }

  if (hits.length === 0 && !rgBinary) {
    const files = await fg(glob || '**/*', {
      cwd: dirResolved.absolutePath,
      onlyFiles: true,
      ignore: ['**/.git/**', '**/.ssh/**', '**/node_modules/**', '**/dist/**', '**/dist-electron/**'],
    })
    const wordRe = new RegExp(wordPattern)
    for (const rel of files) {
      if (hits.length >= maxResults * 2) break
      const abs = path.join(dirResolved.absolutePath, rel)
      const displayRel = path.relative(guard.getRoot(), abs).split(path.sep).join('/')
      if (guard.isBlockedOrSensitivePath(displayRel)) continue
      try {
        const text = await fs.readFile(abs, 'utf8')
        if (text.includes('\0')) continue
        const lines = text.split(/\r?\n/)
        for (let i = 0; i < lines.length; i += 1) {
          const lineText = lines[i] || ''
          if (wordRe.test(lineText)) {
            const preview = lineText.trim().slice(0, 220)
            hits.push({
              relativePath: displayRel,
              line: i + 1,
              preview,
              isDefinition: defMatcher.test(preview),
            })
            if (hits.length >= maxResults * 2) break
          }
        }
      } catch {
        // 跳过不可读文件
      }
    }
  }

  const definitions = hits.filter((h) => h.isDefinition).slice(0, Math.min(25, maxResults))
  const references = hits.filter((h) => !h.isDefinition).slice(0, maxResults)
  return { definitions, references }
}
