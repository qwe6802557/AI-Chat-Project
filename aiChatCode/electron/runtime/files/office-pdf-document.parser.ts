import path from 'node:path'
import { unzipSync } from 'fflate'
import mammoth from 'mammoth'
import { extractText } from 'unpdf'
import type { LocalFileCategory } from '../../ipc/protocol'

export const MAX_FILE_ATTACHMENT_BYTES = 20 * 1024 * 1024
export const MAX_INLINE_FILE_CHARS = 20_000
export const MAX_INLINE_TURN_CHARS = 48_000
export const MAX_SLICE_CHARS = 32 * 1024

export interface DocumentSliceQuery {
  sheet?: string
  startRow?: number
  endRow?: number
  columns?: string[]
  startPage?: number
  endPage?: number
  startLine?: number
  endLine?: number
  query?: string
  summarizeColumn?: string
}

export interface DocumentSliceResult {
  summary: string
  content: string
}

const SPREADSHEET_EXTS = new Set(['.xlsx', '.xls', '.csv', '.tsv'])
const STRUCTURED_DOC_EXTS = new Set(['.xlsx', '.xls', '.docx', '.pdf', '.pptx'])
const DATA_EXTS = new Set([
  '.json',
  '.jsonl',
  '.yaml',
  '.yml',
  '.xml',
  '.toml',
  '.ini',
  '.env',
  '.sql',
  '.conf',
  '.cfg',
  '.properties',
])
const TEXT_EXTS = new Set(['.txt', '.md', '.markdown', '.log', '.rst', '.rtf'])
const CODE_EXTS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.vue',
  '.svelte',
  '.html',
  '.htm',
  '.css',
  '.scss',
  '.less',
  '.py',
  '.java',
  '.kt',
  '.go',
  '.rs',
  '.c',
  '.cpp',
  '.cc',
  '.h',
  '.hpp',
  '.cs',
  '.php',
  '.rb',
  '.swift',
  '.sh',
  '.bash',
  '.zsh',
  '.bat',
  '.cmd',
  '.ps1',
  '.graphql',
  '.prisma',
  '.proto',
  '.dockerfile',
])

const BLOCKED_BINARY_EXTS = new Set([
  '.exe',
  '.dll',
  '.so',
  '.dylib',
  '.msi',
  '.dmg',
  '.iso',
  '.bin',
  '.zip',
  '.rar',
  '.7z',
  '.tar',
  '.gz',
  '.bz2',
  '.xz',
  '.mp3',
  '.wav',
  '.flac',
  '.aac',
  '.ogg',
  '.mp4',
  '.mov',
  '.avi',
  '.mkv',
  '.webm',
  '.wmv',
  '.psd',
  '.ai',
  '.sketch',
  '.fig',
  '.ttf',
  '.otf',
  '.woff',
  '.woff2',
  '.ico',
  '.class',
  '.jar',
  '.pyc',
  '.wasm',
])

const MIME_BY_EXT: Record<string, string> = {
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.xls': 'application/vnd.ms-excel',
  '.csv': 'text/csv',
  '.tsv': 'text/tab-separated-values',
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.json': 'application/json',
  '.yaml': 'application/yaml',
  '.yml': 'application/yaml',
  '.xml': 'application/xml',
  '.md': 'text/markdown',
  '.txt': 'text/plain',
  '.log': 'text/plain',
  '.html': 'text/html',
  '.css': 'text/css',
  '.sql': 'application/sql',
}

/**
 * 判断路径是否为可经由结构化引擎解析的办公文档
 */
export function isStructuredDocumentPath(filePath: string): boolean {
  const ext = path.extname(filePath).toLowerCase()
  return STRUCTURED_DOC_EXTS.has(ext)
}

export function estimateTokensFromChars(chars: number): number {
  if (chars <= 0) return 0
  return Math.max(1, Math.ceil(chars / 2.2))
}

export function formatCompactCount(value: number): string {
  if (value >= 10_000) return `${(value / 1000).toFixed(1)}K`
  return value.toLocaleString('en-US')
}

function looksLikeBinary(buf: Buffer): boolean {
  const sampleLen = Math.min(buf.length, 8192)
  for (let i = 0; i < sampleLen; i += 1) {
    if (buf[i] === 0) return true
  }
  return false
}

/**
 * 按 BOM 与 UTF-8 严格校验自动解码文本，支持 Windows 中文 GB18030/GBK 文件零乱码读取
 */
export function decodeTextBuffer(buf: Buffer): { text: string; encoding: string } {
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return { text: buf.subarray(3).toString('utf8'), encoding: 'UTF-8' }
  }
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return {
      text: new TextDecoder('utf-16le').decode(buf.subarray(2)),
      encoding: 'UTF-16LE',
    }
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    return {
      text: new TextDecoder('utf-16be').decode(buf.subarray(2)),
      encoding: 'UTF-16BE',
    }
  }
  try {
    const utf8 = new TextDecoder('utf-8', { fatal: true }).decode(buf)
    return { text: utf8, encoding: 'UTF-8' }
  } catch {
    return { text: new TextDecoder('gb18030').decode(buf), encoding: 'GB18030' }
  }
}

export function classifyFileExtension(name: string, buf?: Buffer): {
  ext: string
  category: LocalFileCategory
  mimeType: string
} {
  const lowerName = path.basename(name).toLowerCase()
  const ext = path.extname(lowerName)

  if (ext === '.doc' || ext === '.ppt') {
    throw new Error(`暂不支持旧版二进制 ${ext} 文件，请另存为 ${ext}x 后上传`)
  }
  if (BLOCKED_BINARY_EXTS.has(ext)) {
    throw new Error(`暂不支持 ${ext} 类型的二进制媒体或压缩包文件`)
  }
  if (SPREADSHEET_EXTS.has(ext)) {
    return { ext, category: 'spreadsheet', mimeType: MIME_BY_EXT[ext] || 'text/plain' }
  }
  if (ext === '.pdf') {
    return { ext, category: 'pdf', mimeType: MIME_BY_EXT[ext] }
  }
  if (ext === '.docx') {
    return { ext, category: 'word', mimeType: MIME_BY_EXT[ext] }
  }
  if (ext === '.pptx') {
    return { ext, category: 'presentation', mimeType: MIME_BY_EXT[ext] }
  }
  if (DATA_EXTS.has(ext)) {
    return { ext, category: 'data', mimeType: MIME_BY_EXT[ext] || 'text/plain' }
  }
  if (TEXT_EXTS.has(ext)) {
    return { ext, category: 'text', mimeType: MIME_BY_EXT[ext] || 'text/plain' }
  }
  if (CODE_EXTS.has(ext) || lowerName === 'dockerfile' || lowerName === 'makefile') {
    return { ext: ext || '.txt', category: 'code', mimeType: 'text/plain' }
  }
  if (buf && looksLikeBinary(buf)) {
    throw new Error(`文件 ${path.basename(name)} 为不支持的二进制格式`)
  }
  return { ext: ext || '.txt', category: 'text', mimeType: 'text/plain' }
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
}

function extractPptxXmlParagraphs(xml: string): string {
  const paragraphs: string[] = []
  const pMatches = xml.match(/<a:p\b[\s\S]*?<\/a:p>/g) || []
  for (const pXml of pMatches) {
    const runs = Array.from(pXml.matchAll(/<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g)).map((m) =>
      decodeXmlEntities(m[1] || ''),
    )
    const line = runs.join('').trim()
    if (line) paragraphs.push(line)
  }
  return paragraphs.join('\n')
}

export async function parsePdfPages(buf: Buffer): Promise<string[]> {
  const result = await extractText(new Uint8Array(buf), { mergePages: false })
  if (Array.isArray(result.text)) {
    return result.text.map((page) => page.trim())
  }
  return [String(result.text || '').trim()]
}

export async function parseDocxText(buf: Buffer): Promise<string> {
  const result = await mammoth.extractRawText({ buffer: buf })
  return result.value.replace(/\r\n/g, '\n').trim()
}

export function parsePptxSlides(buf: Buffer): string[] {
  const entries = unzipSync(new Uint8Array(buf))
  const decoder = new TextDecoder('utf-8')
  const slideEntries = Object.keys(entries)
    .map((entryPath) => {
      const match = /^ppt\/slides\/slide(\d+)\.xml$/i.exec(entryPath)
      return match ? { index: Number(match[1]), entryPath } : null
    })
    .filter((item): item is { index: number; entryPath: string } => item !== null)
    .sort((a, b) => a.index - b.index)

  return slideEntries.map(({ index, entryPath }) => {
    const slideXml = decoder.decode(entries[entryPath])
    const slideText = extractPptxXmlParagraphs(slideXml)
    const notesPath = `ppt/notesSlides/notesSlide${index}.xml`
    const notesRaw = entries[notesPath]
      ? extractPptxXmlParagraphs(decoder.decode(entries[notesPath]))
      : ''
    if (notesRaw) {
      return `${slideText}\n[演讲者备注]\n${notesRaw}`.trim()
    }
    return slideText
  })
}

export function sliceDocumentPages(
  pages: string[],
  displayName: string,
  kindLabel: string,
  params: DocumentSliceQuery,
): DocumentSliceResult {
  const totalPages = pages.length
  if (totalPages === 0) {
    return {
      summary: `${displayName} 无可读页`,
      content: `${kindLabel} 文件 ${displayName} 未提取到文本内容（可能为纯扫描图片页）。`,
    }
  }

  const keyword = params.query?.trim().toLowerCase()
  if (keyword) {
    const hits: string[] = []
    let bytes = 0
    for (let i = 0; i < totalPages; i += 1) {
      const text = pages[i] || ''
      if (!text.toLowerCase().includes(keyword)) continue
      const block = `### 第 ${i + 1} 页\n${text}`
      const blockBytes = Buffer.byteLength(block, 'utf8')
      if (bytes + blockBytes > MAX_SLICE_CHARS && hits.length > 0) break
      hits.push(block)
      bytes += blockBytes
    }
    return {
      summary: `${displayName} 命中 ${hits.length} 页`,
      content: `文件: ${displayName}（共 ${totalPages} 页，关键词 "${params.query}" 命中 ${hits.length} 页）\n\n${hits.join('\n\n') || '未检索到匹配文本'}`,
    }
  }

  const startPage = Math.max(1, Math.min(totalPages, Math.trunc(params.startPage ?? 1)))
  const endPage = Math.max(
    startPage,
    Math.min(totalPages, Math.trunc(params.endPage ?? startPage + 4)),
  )
  const sections: string[] = []
  let bytes = 0
  let lastPage = startPage - 1
  let truncated = false

  for (let pageNo = startPage; pageNo <= endPage; pageNo += 1) {
    const block = `### 第 ${pageNo} 页\n${pages[pageNo - 1] || '(本页无文本)'}`
    const blockBytes = Buffer.byteLength(block, 'utf8')
    if (bytes + blockBytes > MAX_SLICE_CHARS && sections.length > 0) {
      truncated = true
      break
    }
    sections.push(block)
    bytes += blockBytes
    lastPage = pageNo
  }

  return {
    summary: `${displayName} P${startPage}-${lastPage}`,
    content: `文件: ${displayName}（第 ${startPage}-${lastPage} 页 / 共 ${totalPages} 页${truncated ? '，已触发 32KB 截断' : ''}）\n\n${sections.join('\n\n')}`,
  }
}

export function sliceDocumentTextLines(
  text: string,
  displayName: string,
  encoding: string,
  params: DocumentSliceQuery,
): DocumentSliceResult {
  const allLines = text.split(/\r?\n/)
  const totalLines = allLines.length
  const keyword = params.query?.trim().toLowerCase()

  if (keyword) {
    const matched: string[] = []
    let bytes = 0
    for (let i = 0; i < totalLines; i += 1) {
      if (!allLines[i]!.toLowerCase().includes(keyword)) continue
      const formatted = `${i + 1} | ${allLines[i]}`
      const lineBytes = Buffer.byteLength(formatted, 'utf8') + 1
      if (bytes + lineBytes > MAX_SLICE_CHARS && matched.length > 0) break
      matched.push(formatted)
      bytes += lineBytes
    }
    return {
      summary: `${displayName} 检索命中 ${matched.length} 行`,
      content: `文件: ${displayName}（共 ${totalLines} 行 · ${encoding}，关键词 "${params.query}" 命中 ${matched.length} 行）\n${matched.join('\n') || '未检索到匹配行'}`,
    }
  }

  const startLine = Math.max(1, Math.min(totalLines, Math.trunc(params.startLine ?? 1)))
  const requestedEnd =
    params.endLine !== undefined ? Math.trunc(params.endLine) : startLine + 249
  const endLine = Math.min(
    totalLines,
    Math.max(startLine, Math.min(requestedEnd, startLine + 399)),
  )

  const output: string[] = []
  let bytes = 0
  let actualEnd = startLine - 1
  let truncated = false
  for (let lineNo = startLine; lineNo <= endLine; lineNo += 1) {
    const formatted = `${lineNo} | ${allLines[lineNo - 1] ?? ''}`
    const lineBytes = Buffer.byteLength(formatted, 'utf8') + 1
    if (bytes + lineBytes > MAX_SLICE_CHARS && output.length > 0) {
      truncated = true
      break
    }
    output.push(formatted)
    bytes += lineBytes
    actualEnd = lineNo
  }

  return {
    summary: `${displayName} L${startLine}-${actualEnd}`,
    content: `文件: ${displayName}（显示第 ${startLine}-${actualEnd} 行 / 共 ${totalLines} 行 · ${encoding}${truncated ? '，已触发 32KB 截断' : ''}）\n${output.join('\n')}`,
  }
}
