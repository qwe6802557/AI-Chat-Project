import fs from 'node:fs/promises'
import path from 'node:path'
import { unzipSync } from 'fflate'
import mammoth from 'mammoth'
import { extractText } from 'unpdf'
import * as XLSX from 'xlsx'
import type {
  DraftFileInspectionResult,
  LocalFileAttachmentMeta,
  LocalFileCategory,
  LocalFilePreviewPayload,
} from '../../ipc/protocol'

export const MAX_FILE_ATTACHMENT_BYTES = 20 * 1024 * 1024
export const MAX_INLINE_FILE_CHARS = 20_000
export const MAX_INLINE_TURN_CHARS = 48_000
const MAX_SLICE_CHARS = 32 * 1024
const DEFAULT_PREVIEW_ROWS = 100
const DEFAULT_PREVIEW_LINES = 400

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

export interface ExportSheetInput {
  name: string
  headers: string[]
  rows: Array<Array<string | number | boolean | null | undefined>>
}

export interface ExportBufferInput {
  format: 'xlsx' | 'csv' | 'txt' | 'md' | 'json'
  content?: string
  sheets?: ExportSheetInput[]
}

export interface ExportBufferResult {
  buffer: Buffer
  ext: string
  category: LocalFileCategory
  summaryLabel: string
}

interface ParsedSheetData {
  name: string
  headers: string[]
  rows: string[][]
  totalRows: number
  totalCols: number
}

interface ParsedSpreadsheet {
  sheets: ParsedSheetData[]
  encoding?: string
}

/**
 * 判断路径是否为可经由结构化引擎解析的办公文档
 */
export function isStructuredDocumentPath(filePath: string): boolean {
  const ext = path.extname(filePath).toLowerCase()
  return STRUCTURED_DOC_EXTS.has(ext)
}

function estimateTokensFromChars(chars: number): number {
  if (chars <= 0) return 0
  return Math.max(1, Math.ceil(chars / 2.2))
}

function formatCompactCount(value: number): string {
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

function escapeMarkdownCell(raw: unknown): string {
  const text = String(raw ?? '')
    .replace(/\r?\n/g, ' ')
    .replace(/\|/g, '\\|')
    .trim()
  return text.length > 160 ? `${text.slice(0, 157)}...` : text
}

function formatMarkdownTable(headers: string[], rows: string[][], rowOffset = 2): string {
  const colCount = Math.max(
    headers.length,
    ...rows.map((r) => r.length),
    1,
  )
  const normalizedHeaders = Array.from({ length: colCount }, (_, idx) => {
    const raw = headers[idx]?.trim()
    return escapeMarkdownCell(raw || `Col${idx + 1}`)
  })
  const lines = [
    `| # | ${normalizedHeaders.join(' | ')} |`,
    `| --- | ${normalizedHeaders.map(() => '---').join(' | ')} |`,
  ]
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i] || []
    const cells = Array.from({ length: colCount }, (_, idx) => escapeMarkdownCell(row[idx] ?? ''))
    lines.push(`| ${rowOffset + i} | ${cells.join(' | ')} |`)
  }
  return lines.join('\n')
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

function computeDisplayWidth(text: string): number {
  let width = 0
  for (const ch of text) {
    width += ch.charCodeAt(0) > 255 ? 2 : 1
  }
  return width
}

function escapeCsvCell(value: unknown): string {
  const text = String(value ?? '')
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`
  }
  return text
}

/**
 * 纯 JS 本地多格式文档解析与结构化产物生成服务
 */
export class DocumentParserService {
  private parseSpreadsheetBuffer(buf: Buffer, ext: string): ParsedSpreadsheet {
    let workbook: XLSX.WorkBook
    let encoding: string | undefined
    if (ext === '.csv' || ext === '.tsv') {
      const decoded = decodeTextBuffer(buf)
      encoding = decoded.encoding
      workbook = XLSX.read(decoded.text, {
        type: 'string',
        FS: ext === '.tsv' ? '\t' : ',',
      })
    } else {
      workbook = XLSX.read(buf, { type: 'buffer', cellDates: true })
    }

    const sheets: ParsedSheetData[] = []
    for (const sheetName of workbook.SheetNames) {
      const sheet = workbook.Sheets[sheetName]
      if (!sheet) continue
      const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
        header: 1,
        defval: '',
        raw: false,
      })

      let lastNonEmptyRow = matrix.length - 1
      while (
        lastNonEmptyRow >= 0 &&
        (matrix[lastNonEmptyRow] || []).every((cell) => String(cell ?? '').trim() === '')
      ) {
        lastNonEmptyRow -= 1
      }
      const trimmed = matrix.slice(0, lastNonEmptyRow + 1)
      let maxCols = 0
      for (const row of trimmed) {
        let lastCol = row.length - 1
        while (lastCol >= 0 && String(row[lastCol] ?? '').trim() === '') {
          lastCol -= 1
        }
        maxCols = Math.max(maxCols, lastCol + 1)
      }

      const normalized = trimmed.map((row) =>
        Array.from({ length: maxCols }, (_, idx) => String(row[idx] ?? '').trim()),
      )
      const headers = normalized[0] || []
      const rows = normalized.slice(1)
      sheets.push({
        name: sheetName,
        headers,
        rows,
        totalRows: normalized.length,
        totalCols: maxCols,
      })
    }
    return { sheets, encoding }
  }

  private async parsePdfPages(buf: Buffer): Promise<string[]> {
    const result = await extractText(new Uint8Array(buf), { mergePages: false })
    if (Array.isArray(result.text)) {
      return result.text.map((page) => page.trim())
    }
    return [String(result.text || '').trim()]
  }

  private async parseDocxText(buf: Buffer): Promise<string> {
    const result = await mammoth.extractRawText({ buffer: buf })
    return result.value.replace(/\r\n/g, '\n').trim()
  }

  private parsePptxSlides(buf: Buffer): string[] {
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

  async inspectBuffer(buf: Buffer, name: string): Promise<DraftFileInspectionResult> {
    if (buf.byteLength === 0) {
      throw new Error(`文件 ${path.basename(name)} 内容为空`)
    }
    if (buf.byteLength > MAX_FILE_ATTACHMENT_BYTES) {
      throw new Error(
        `文件 ${path.basename(name)} 超过单文件 20 MB 上限（当前 ${(buf.byteLength / (1024 * 1024)).toFixed(1)} MB）`,
      )
    }

    const { ext, category, mimeType } = classifyFileExtension(name, buf)
    if (category === 'spreadsheet') {
      const { sheets, encoding } = this.parseSpreadsheetBuffer(buf, ext)
      const totalRows = sheets.reduce((sum, s) => sum + s.totalRows, 0)
      const totalChars = sheets.reduce(
        (sum, s) =>
          sum +
          s.headers.join('\t').length +
          s.rows.reduce((rSum, r) => rSum + r.join('\t').length + 1, 0),
        0,
      )
      const sheetNames = sheets.map((s) => s.name)
      const summaryLabel =
        sheets.length > 1
          ? `${sheets.length} Sheet · ${formatCompactCount(totalRows)} 行`
          : `${formatCompactCount(totalRows)} 行 · ${sheets[0]?.totalCols ?? 0} 列`
      return {
        name: path.basename(name),
        ext,
        mimeType,
        category,
        sizeBytes: buf.byteLength,
        summaryLabel,
        sheetNames,
        lineCount: totalRows,
        encoding,
        estimatedTokens: estimateTokensFromChars(Math.min(totalChars, MAX_INLINE_FILE_CHARS)),
      }
    }

    if (category === 'pdf') {
      const pages = await this.parsePdfPages(buf)
      const totalChars = pages.reduce((sum, p) => sum + p.length, 0)
      return {
        name: path.basename(name),
        ext,
        mimeType,
        category,
        sizeBytes: buf.byteLength,
        summaryLabel: `${pages.length} 页 PDF`,
        pageCount: pages.length,
        estimatedTokens: estimateTokensFromChars(Math.min(totalChars, MAX_INLINE_FILE_CHARS)),
      }
    }

    if (category === 'word') {
      const text = await this.parseDocxText(buf)
      const lines = text ? text.split('\n') : []
      return {
        name: path.basename(name),
        ext,
        mimeType,
        category,
        sizeBytes: buf.byteLength,
        summaryLabel: `${formatCompactCount(lines.length)} 行 Word`,
        lineCount: lines.length,
        estimatedTokens: estimateTokensFromChars(Math.min(text.length, MAX_INLINE_FILE_CHARS)),
      }
    }

    if (category === 'presentation') {
      const slides = this.parsePptxSlides(buf)
      const totalChars = slides.reduce((sum, s) => sum + s.length, 0)
      return {
        name: path.basename(name),
        ext,
        mimeType,
        category,
        sizeBytes: buf.byteLength,
        summaryLabel: `${slides.length} 页 PPT`,
        pageCount: slides.length,
        estimatedTokens: estimateTokensFromChars(Math.min(totalChars, MAX_INLINE_FILE_CHARS)),
      }
    }

    const { text, encoding } = decodeTextBuffer(buf)
    const lines = text.split(/\r?\n/)
    return {
      name: path.basename(name),
      ext,
      mimeType,
      category,
      sizeBytes: buf.byteLength,
      summaryLabel: `${formatCompactCount(lines.length)} 行 · ${encoding}`,
      lineCount: lines.length,
      encoding,
      estimatedTokens: estimateTokensFromChars(Math.min(text.length, MAX_INLINE_FILE_CHARS)),
    }
  }

  async inspectFile(filePath: string, displayName?: string): Promise<DraftFileInspectionResult> {
    const stat = await fs.stat(filePath)
    if (!stat.isFile()) {
      throw new Error(`路径不是有效文件：${filePath}`)
    }
    if (stat.size > MAX_FILE_ATTACHMENT_BYTES) {
      throw new Error(
        `文件 ${displayName || path.basename(filePath)} 超过单文件 20 MB 上限（当前 ${(stat.size / (1024 * 1024)).toFixed(1)} MB）`,
      )
    }
    const buf = await fs.readFile(filePath)
    return this.inspectBuffer(buf, displayName || path.basename(filePath))
  }

  /**
   * 为前端预览弹窗生成结构化载荷（表格返回指定 Sheet 前 N 行，文档/文本返回前 N 行正文）
   */
  async readPreviewFromBuffer(
    buf: Buffer,
    displayName: string,
    options?: {
      absolutePath?: string
      sheet?: string
      maxRows?: number
      maxLines?: number
    },
  ): Promise<LocalFilePreviewPayload> {
    const { ext, category } = classifyFileExtension(displayName, buf)
    const maxRows = Math.max(10, Math.min(options?.maxRows ?? DEFAULT_PREVIEW_ROWS, 500))
    const maxLines = Math.max(50, Math.min(options?.maxLines ?? DEFAULT_PREVIEW_LINES, 1000))

    if (category === 'spreadsheet') {
      const { sheets, encoding } = this.parseSpreadsheetBuffer(buf, ext)
      const targetSheet =
        sheets.find((s) => s.name === options?.sheet) || sheets[0]
      if (!targetSheet) {
        return {
          name: displayName,
          ext,
          category,
          sizeBytes: buf.byteLength,
          summaryLabel: '空工作簿',
          absolutePath: options?.absolutePath,
          encoding,
          kind: 'spreadsheet',
          sheetNames: [],
          headers: [],
          rows: [],
          totalRows: 0,
          totalCols: 0,
          truncated: false,
        }
      }
      const slicedRows = targetSheet.rows.slice(0, maxRows)
      return {
        name: displayName,
        ext,
        category,
        sizeBytes: buf.byteLength,
        summaryLabel:
          sheets.length > 1
            ? `${sheets.length} Sheet · 当前表 ${formatCompactCount(targetSheet.totalRows)} 行`
            : `${formatCompactCount(targetSheet.totalRows)} 行 · ${targetSheet.totalCols} 列`,
        absolutePath: options?.absolutePath,
        encoding,
        kind: 'spreadsheet',
        sheetNames: sheets.map((s) => s.name),
        activeSheet: targetSheet.name,
        headers: targetSheet.headers,
        rows: slicedRows,
        totalRows: targetSheet.rows.length,
        totalCols: targetSheet.totalCols,
        truncated: targetSheet.rows.length > slicedRows.length,
      }
    }

    if (category === 'pdf' || category === 'presentation') {
      const pages =
        category === 'pdf'
          ? await this.parsePdfPages(buf)
          : this.parsePptxSlides(buf)
      const pageSections = pages.map(
        (pageText, idx) => `--- 第 ${idx + 1} 页 ---\n${pageText || '(本页无文本)'}`,
      )
      const fullLines = pageSections.join('\n\n').split(/\r?\n/)
      const sliced = fullLines.slice(0, maxLines)
      return {
        name: displayName,
        ext,
        category,
        sizeBytes: buf.byteLength,
        summaryLabel: `${pages.length} 页`,
        absolutePath: options?.absolutePath,
        kind: 'text',
        textContent: sliced.join('\n'),
        totalPages: pages.length,
        totalLines: fullLines.length,
        truncated: fullLines.length > sliced.length,
      }
    }

    if (category === 'word') {
      const text = await this.parseDocxText(buf)
      const lines = text.split(/\r?\n/)
      const sliced = lines.slice(0, maxLines)
      return {
        name: displayName,
        ext,
        category,
        sizeBytes: buf.byteLength,
        summaryLabel: `${formatCompactCount(lines.length)} 行 Word`,
        absolutePath: options?.absolutePath,
        kind: 'text',
        textContent: sliced.join('\n'),
        totalLines: lines.length,
        truncated: lines.length > sliced.length,
      }
    }

    const { text, encoding } = decodeTextBuffer(buf)
    const lines = text.split(/\r?\n/)
    const sliced = lines.slice(0, maxLines)
    return {
      name: displayName,
      ext,
      category,
      sizeBytes: buf.byteLength,
      summaryLabel: `${formatCompactCount(lines.length)} 行 · ${encoding}`,
      absolutePath: options?.absolutePath,
      encoding,
      kind: 'text',
      textContent: sliced.join('\n'),
      totalLines: lines.length,
      truncated: lines.length > sliced.length,
    }
  }

  async readPreviewFromFile(
    filePath: string,
    displayName: string,
    options?: { sheet?: string; maxRows?: number; maxLines?: number },
  ): Promise<LocalFilePreviewPayload> {
    const buf = await fs.readFile(filePath)
    return this.readPreviewFromBuffer(buf, displayName, {
      ...options,
      absolutePath: filePath,
    })
  }

  /**
   * 按需分片读取单个文件内容，支持表格分页/列筛选/数值聚合、PDF/PPT 按页切片与文本行检索
   */
  async readDocumentSlice(
    filePath: string,
    displayName: string,
    params: DocumentSliceQuery = {},
  ): Promise<DocumentSliceResult> {
    const buf = await fs.readFile(filePath)
    const { ext, category } = classifyFileExtension(displayName, buf)

    if (category === 'spreadsheet') {
      return this.sliceSpreadsheet(buf, ext, displayName, params)
    }
    if (category === 'pdf' || category === 'presentation') {
      const pages =
        category === 'pdf'
          ? await this.parsePdfPages(buf)
          : this.parsePptxSlides(buf)
      return this.slicePages(pages, displayName, category === 'pdf' ? 'PDF' : 'PPT', params)
    }
    if (category === 'word') {
      const text = await this.parseDocxText(buf)
      return this.sliceTextLines(text, displayName, 'UTF-8', params)
    }
    const { text, encoding } = decodeTextBuffer(buf)
    return this.sliceTextLines(text, displayName, encoding, params)
  }

  private sliceSpreadsheet(
    buf: Buffer,
    ext: string,
    displayName: string,
    params: DocumentSliceQuery,
  ): DocumentSliceResult {
    const { sheets } = this.parseSpreadsheetBuffer(buf, ext)
    if (sheets.length === 0) {
      return {
        summary: `${displayName} 为空工作簿`,
        content: `表格文件 ${displayName} 不包含任何有效工作表。`,
      }
    }

    const sheet = params.sheet
      ? sheets.find((s) => s.name.toLowerCase() === params.sheet!.trim().toLowerCase())
      : sheets[0]
    if (!sheet) {
      return {
        summary: `未找到工作表 ${params.sheet}`,
        content: `工作表 "${params.sheet}" 不存在。可用工作表：${sheets.map((s) => s.name).join(', ')}`,
      }
    }

    // 1-based Excel 行号语义：第 1 行为表头，第 2 行起为数据行
    let matchedIndexedRows = sheet.rows.map((row, idx) => ({
      excelRowNo: idx + 2,
      row,
    }))

    const keyword = params.query?.trim().toLowerCase()
    if (keyword) {
      matchedIndexedRows = matchedIndexedRows.filter(({ row }) =>
        row.some((cell) => cell.toLowerCase().includes(keyword)),
      )
    }

    let summaryStatsBlock = ''
    if (params.summarizeColumn?.trim()) {
      const colQuery = params.summarizeColumn.trim().toLowerCase()
      const colIndex = sheet.headers.findIndex((h) => h.trim().toLowerCase() === colQuery)
      if (colIndex >= 0) {
        const colName = sheet.headers[colIndex]
        const values = matchedIndexedRows.map((entry) => entry.row[colIndex] ?? '')
        const nonEmpty = values.filter((v) => v.trim() !== '')
        const numericValues = nonEmpty
          .map((v) => Number(v.replace(/[,，%\s￥$]/g, '')))
          .filter((n) => Number.isFinite(n))
        const freq = new Map<string, number>()
        for (const v of nonEmpty) {
          freq.set(v, (freq.get(v) || 0) + 1)
        }
        const topValues = Array.from(freq.entries())
          .sort((a, b) => b[1] - a[1])
          .slice(0, 8)
          .map(([k, count]) => `${k}(${count})`)
          .join('、')
        const statsLines = [
          `[列统计: ${colName}] 匹配行数=${values.length}, 非空=${nonEmpty.length}, 去重值=${freq.size}`,
        ]
        if (numericValues.length > 0) {
          const sum = numericValues.reduce((acc, n) => acc + n, 0)
          const min = Math.min(...numericValues)
          const max = Math.max(...numericValues)
          const avg = sum / numericValues.length
          statsLines.push(
            `数值样本=${numericValues.length}, 总和=${Number(sum.toFixed(4))}, 均值=${Number(avg.toFixed(4))}, 最小=${min}, 最大=${max}`,
          )
        }
        if (topValues) {
          statsLines.push(`高频取值Top8: ${topValues}`)
        }
        summaryStatsBlock = `${statsLines.join('\n')}\n\n`
      } else {
        summaryStatsBlock = `[列统计提示] 未找到列 "${params.summarizeColumn}"，可选列：${sheet.headers.join(', ')}\n\n`
      }
    }

    // 列投影过滤（保留用户请求的指定列）
    let selectedColIndices = sheet.headers.map((_, idx) => idx)
    if (params.columns && params.columns.length > 0) {
      const wanted = new Set(params.columns.map((c) => c.trim().toLowerCase()))
      const picked = sheet.headers
        .map((h, idx) => (wanted.has(h.trim().toLowerCase()) ? idx : -1))
        .filter((idx) => idx >= 0)
      if (picked.length > 0) {
        selectedColIndices = picked
      }
    }

    const selectedHeaders = selectedColIndices.map((idx) => sheet.headers[idx] || `Col${idx + 1}`)
    const startIdx = Math.max(0, (params.startRow ? Math.max(2, Math.trunc(params.startRow)) : 2) - 2)
    const defaultCount = 80
    const endIdx = params.endRow
      ? Math.min(matchedIndexedRows.length, Math.max(startIdx + 1, Math.trunc(params.endRow) - 1))
      : Math.min(matchedIndexedRows.length, startIdx + defaultCount)

    const sliceEntries = matchedIndexedRows.slice(startIdx, endIdx)
    const tableLines: string[] = [
      `| Row | ${selectedHeaders.map((h) => escapeMarkdownCell(h)).join(' | ')} |`,
      `| --- | ${selectedHeaders.map(() => '---').join(' | ')} |`,
    ]
    let byteCount = Buffer.byteLength(summaryStatsBlock + tableLines.join('\n'), 'utf8')
    let renderedCount = 0
    let byteTruncated = false

    for (const entry of sliceEntries) {
      const cells = selectedColIndices.map((colIdx) => escapeMarkdownCell(entry.row[colIdx] ?? ''))
      const rowLine = `| ${entry.excelRowNo} | ${cells.join(' | ')} |`
      const lineBytes = Buffer.byteLength(rowLine, 'utf8') + 1
      if (byteCount + lineBytes > MAX_SLICE_CHARS && renderedCount > 0) {
        byteTruncated = true
        break
      }
      tableLines.push(rowLine)
      byteCount += lineBytes
      renderedCount += 1
    }

    const headerMeta = [
      `文件: ${displayName} | 工作表: ${sheet.name}（全部工作表: ${sheets.map((s) => s.name).join(', ')}）`,
      `数据总行数: ${sheet.rows.length}${keyword ? ` | 关键词 "${params.query}" 命中: ${matchedIndexedRows.length} 行` : ''} | 本次展示: ${renderedCount} 行（第 ${startIdx + 2}..${startIdx + renderedCount + 1} 行${byteTruncated ? '，已触发 32KB 截断' : ''}）`,
    ].join('\n')

    return {
      summary: `${displayName}[${sheet.name}] ${renderedCount}行`,
      content: `${headerMeta}\n\n${summaryStatsBlock}${tableLines.join('\n')}`,
    }
  }

  private slicePages(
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

  private sliceTextLines(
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
    const endLine = Math.min(totalLines, Math.max(startLine, Math.min(requestedEnd, startLine + 399)))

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

  /**
   * 构造本轮用户附件的双阶智能上下文块：小文件直注全文，大文件注入结构骨架并引导按需深读
   */
  async buildPromptAttachmentContext(
    items: Array<{ meta: LocalFileAttachmentMeta; absolutePath: string }>,
    hasWorkspace: boolean,
  ): Promise<string> {
    if (items.length === 0) return ''
    let remainingBudget = MAX_INLINE_TURN_CHARS
    const blocks: string[] = []

    for (const { meta, absolutePath } of items) {
      if (meta.parseError) {
        blocks.push(
          `<attached_file id="${meta.id}" name="${meta.name}" category="${meta.category}" status="parse_error">\n解析失败：${meta.parseError}\n</attached_file>`,
        )
        continue
      }

      try {
        const buf = await fs.readFile(absolutePath)
        const maxBudgetForFile = Math.min(MAX_INLINE_FILE_CHARS, Math.max(0, remainingBudget))
        const pathAttr = hasWorkspace ? ` localPath="${absolutePath}"` : ''

        if (meta.category === 'spreadsheet') {
          const { sheets } = this.parseSpreadsheetBuffer(buf, meta.ext)
          const fullParts = sheets.map(
            (s) => `### Sheet: ${s.name}（共 ${s.rows.length} 行数据，${s.totalCols} 列）\n${formatMarkdownTable(s.headers, s.rows)}`,
          )
          const fullText = fullParts.join('\n\n')
          if (fullText.length <= maxBudgetForFile) {
            remainingBudget -= fullText.length
            blocks.push(
              `<attached_file id="${meta.id}" name="${meta.name}" category="spreadsheet" summary="${meta.summaryLabel}" mode="full"${pathAttr}>\n${fullText}\n</attached_file>`,
            )
          } else {
            const outlineParts = sheets.map((s) => {
              const sampleRows = s.rows.slice(0, 20)
              return [
                `### Sheet: ${s.name}（数据行: ${s.rows.length}, 列数: ${s.totalCols}）`,
                `表头: ${s.headers.join(' | ') || '(无表头)'}`,
                sampleRows.length > 0 ? formatMarkdownTable(s.headers, sampleRows) : '(无数据行)',
              ].join('\n')
            })
            const outlineText = outlineParts.join('\n\n').slice(0, 12_000)
            blocks.push(
              `<attached_file id="${meta.id}" name="${meta.name}" category="spreadsheet" summary="${meta.summaryLabel}" mode="outline"${pathAttr}>\n文件较大已切换为结构骨架模式。请使用 \`read_attachment_file\`（传入 fileId="${meta.id}"，支持 sheet/startRow/endRow/columns/query/summarizeColumn）按需深读或统计。\n\n${outlineText}\n</attached_file>`,
            )
          }
          continue
        }

        if (meta.category === 'pdf' || meta.category === 'presentation') {
          const pages =
            meta.category === 'pdf'
              ? await this.parsePdfPages(buf)
              : this.parsePptxSlides(buf)
          const fullText = pages
            .map((p, idx) => `### 第 ${idx + 1} 页\n${p || '(本页无文本)'}`)
            .join('\n\n')
          if (fullText.length <= maxBudgetForFile) {
            remainingBudget -= fullText.length
            blocks.push(
              `<attached_file id="${meta.id}" name="${meta.name}" category="${meta.category}" summary="${meta.summaryLabel}" mode="full"${pathAttr}>\n${fullText}\n</attached_file>`,
            )
          } else {
            const sample = pages
              .slice(0, 2)
              .map((p, idx) => `### 第 ${idx + 1} 页\n${p.slice(0, 3000)}`)
              .join('\n\n')
            blocks.push(
              `<attached_file id="${meta.id}" name="${meta.name}" category="${meta.category}" summary="${meta.summaryLabel}" mode="outline"${pathAttr}>\n文档共 ${pages.length} 页，超出单轮直注上限。请使用 \`read_attachment_file\`（fileId="${meta.id}"，支持 startPage/endPage/query）分页深读。\n\n${sample}\n</attached_file>`,
            )
          }
          continue
        }

        const rawText =
          meta.category === 'word'
            ? await this.parseDocxText(buf)
            : decodeTextBuffer(buf).text
        if (rawText.length <= maxBudgetForFile) {
          remainingBudget -= rawText.length
          blocks.push(
            `<attached_file id="${meta.id}" name="${meta.name}" category="${meta.category}" summary="${meta.summaryLabel}" mode="full"${pathAttr}>\n${rawText}\n</attached_file>`,
          )
        } else {
          const lines = rawText.split(/\r?\n/)
          const head = lines
            .slice(0, 60)
            .map((l, idx) => `${idx + 1} | ${l}`)
            .join('\n')
          const tailStart = Math.max(60, lines.length - 20)
          const tail = lines
            .slice(tailStart)
            .map((l, idx) => `${tailStart + idx + 1} | ${l}`)
            .join('\n')
          blocks.push(
            `<attached_file id="${meta.id}" name="${meta.name}" category="${meta.category}" summary="${meta.summaryLabel}" mode="outline"${pathAttr}>\n文件共 ${lines.length} 行（${rawText.length} 字符），超出单轮直注上限。请使用 \`read_attachment_file\`（fileId="${meta.id}"，支持 startLine/endLine/query）按需检索或分页读取。\n\n[头部 1-60 行]\n${head}\n\n[尾部 ${tailStart + 1}-${lines.length} 行]\n${tail}\n</attached_file>`,
          )
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        blocks.push(
          `<attached_file id="${meta.id}" name="${meta.name}" category="${meta.category}" status="read_error">\n读取失败：${msg}\n</attached_file>`,
        )
      }
    }

    return `\n\n[用户附带的本地文件]\n${blocks.join('\n\n')}`
  }

  /**
   * 将结构化表格或文本内容编译为可落盘交付的二进制缓冲区
   */
  buildExportBuffer(input: ExportBufferInput): ExportBufferResult {
    if (input.format === 'xlsx') {
      const sheets = input.sheets?.filter((s) => s && s.name?.trim()) || []
      if (sheets.length === 0) {
        throw new Error('导出 xlsx 时必须提供至少一个包含 headers/rows 的工作表（sheets）')
      }
      const workbook = XLSX.utils.book_new()
      let totalRows = 0
      const usedNames = new Set<string>()
      for (const sheet of sheets) {
        // Excel 工作表名限制 31 字符且不可含特殊符号
        const cleaned = sheet.name
          .replace(/[\\/?*[\]:]/g, '_')
          .trim()
          .slice(0, 31) || 'Sheet'
        let uniqueName = cleaned
        let seq = 2
        while (usedNames.has(uniqueName.toLowerCase())) {
          const suffix = `_${seq}`
          uniqueName = `${cleaned.slice(0, 31 - suffix.length)}${suffix}`
          seq += 1
        }
        usedNames.add(uniqueName.toLowerCase())

        const headers = Array.isArray(sheet.headers) ? sheet.headers : []
        const rows = Array.isArray(sheet.rows) ? sheet.rows : []
        const aoa: unknown[][] = [headers, ...rows]
        totalRows += rows.length
        const ws = XLSX.utils.aoa_to_sheet(aoa)

        const colCount = Math.max(headers.length, ...rows.map((r) => r.length), 1)
        const cols: XLSX.ColInfo[] = []
        for (let c = 0; c < colCount; c += 1) {
          let maxW = computeDisplayWidth(String(headers[c] ?? ''))
          for (const row of rows.slice(0, 200)) {
            maxW = Math.max(maxW, computeDisplayWidth(String(row[c] ?? '')))
          }
          cols.push({ wch: Math.min(50, Math.max(10, maxW + 3)) })
        }
        ws['!cols'] = cols
        XLSX.utils.book_append_sheet(workbook, ws, uniqueName)
      }
      const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer
      return {
        buffer,
        ext: '.xlsx',
        category: 'spreadsheet',
        summaryLabel: `${sheets.length} Sheet · ${formatCompactCount(totalRows)} 行`,
      }
    }

    if (input.format === 'csv') {
      let csvText = ''
      let rowCount = 0
      if (input.sheets && input.sheets.length > 0) {
        const first = input.sheets[0]!
        const lines: string[] = []
        if (first.headers?.length) {
          lines.push(first.headers.map(escapeCsvCell).join(','))
        }
        for (const row of first.rows || []) {
          lines.push(row.map(escapeCsvCell).join(','))
          rowCount += 1
        }
        csvText = lines.join('\r\n')
      } else {
        csvText = String(input.content ?? '')
        rowCount = csvText ? csvText.split(/\r?\n/).length : 0
      }
      // 附加 UTF-8 BOM 以确保 Windows Excel 双击打开中文 CSV 零乱码
      const buffer = Buffer.from(`\uFEFF${csvText}`, 'utf8')
      return {
        buffer,
        ext: '.csv',
        category: 'spreadsheet',
        summaryLabel: `${formatCompactCount(rowCount)} 行 CSV`,
      }
    }

    if (input.format === 'json') {
      let formatted = String(input.content ?? '')
      try {
        formatted = JSON.stringify(JSON.parse(formatted), null, 2)
      } catch {
        // 保留原始文本，由上层按需校验
      }
      const lines = formatted ? formatted.split(/\r?\n/).length : 0
      return {
        buffer: Buffer.from(formatted, 'utf8'),
        ext: '.json',
        category: 'data',
        summaryLabel: `${formatCompactCount(lines)} 行 JSON`,
      }
    }

    const rawText = String(input.content ?? '')
    const lines = rawText ? rawText.split(/\r?\n/).length : 0
    const ext = input.format === 'md' ? '.md' : '.txt'
    return {
      buffer: Buffer.from(rawText, 'utf8'),
      ext,
      category: 'text',
      summaryLabel: `${formatCompactCount(lines)} 行`,
    }
  }
}
