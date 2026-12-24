import fs from 'node:fs/promises'
import path from 'node:path'
import type {
  DraftFileInspectionResult,
  LocalFileAttachmentMeta,
  LocalFilePreviewPayload,
} from '../../ipc/protocol'
import {
  type DocumentSliceQuery,
  type DocumentSliceResult,
  MAX_FILE_ATTACHMENT_BYTES,
  MAX_INLINE_FILE_CHARS,
  MAX_INLINE_TURN_CHARS,
  classifyFileExtension,
  decodeTextBuffer,
  estimateTokensFromChars,
  formatCompactCount,
  isStructuredDocumentPath,
  parseDocxText,
  parsePdfPages,
  parsePptxSlides,
  sliceDocumentPages,
  sliceDocumentTextLines,
} from './office-pdf-document.parser'
import {
  type ExportBufferInput,
  type ExportBufferResult,
  type ExportSheetInput,
  buildDocumentExportBuffer,
  formatMarkdownTable,
  parseSpreadsheetBuffer,
  sliceSpreadsheetBuffer,
} from './spreadsheet-document.parser'

export {
  MAX_FILE_ATTACHMENT_BYTES,
  MAX_INLINE_FILE_CHARS,
  MAX_INLINE_TURN_CHARS,
  classifyFileExtension,
  decodeTextBuffer,
  isStructuredDocumentPath,
}
export type {
  DocumentSliceQuery,
  DocumentSliceResult,
  ExportBufferInput,
  ExportBufferResult,
  ExportSheetInput,
}

const DEFAULT_PREVIEW_ROWS = 100
const DEFAULT_PREVIEW_LINES = 400

/**
 * 纯 JS 本地多格式文档解析与结构化产物生成门面服务
 * 按文档格式将解析、切片与导出分别委托至 spreadsheet 与 office-pdf 解析模块
 */
export class DocumentParserService {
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
      const { sheets, encoding } = parseSpreadsheetBuffer(buf, ext)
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
      const pages = await parsePdfPages(buf)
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
      const text = await parseDocxText(buf)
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
      const slides = parsePptxSlides(buf)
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
      const { sheets, encoding } = parseSpreadsheetBuffer(buf, ext)
      const targetSheet = sheets.find((s) => s.name === options?.sheet) || sheets[0]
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
      const pages = category === 'pdf' ? await parsePdfPages(buf) : parsePptxSlides(buf)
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
      const text = await parseDocxText(buf)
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

  async readDocumentSlice(
    filePath: string,
    displayName: string,
    params: DocumentSliceQuery = {},
  ): Promise<DocumentSliceResult> {
    const buf = await fs.readFile(filePath)
    const { ext, category } = classifyFileExtension(displayName, buf)

    if (category === 'spreadsheet') {
      return sliceSpreadsheetBuffer(buf, ext, displayName, params)
    }
    if (category === 'pdf' || category === 'presentation') {
      const pages = category === 'pdf' ? await parsePdfPages(buf) : parsePptxSlides(buf)
      return sliceDocumentPages(pages, displayName, category === 'pdf' ? 'PDF' : 'PPT', params)
    }
    if (category === 'word') {
      const text = await parseDocxText(buf)
      return sliceDocumentTextLines(text, displayName, 'UTF-8', params)
    }
    const { text, encoding } = decodeTextBuffer(buf)
    return sliceDocumentTextLines(text, displayName, encoding, params)
  }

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
          const { sheets } = parseSpreadsheetBuffer(buf, meta.ext)
          const fullParts = sheets.map(
            (s) =>
              `### Sheet: ${s.name}（共 ${s.rows.length} 行数据，${s.totalCols} 列）\n${formatMarkdownTable(s.headers, s.rows)}`,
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
          const pages = meta.category === 'pdf' ? await parsePdfPages(buf) : parsePptxSlides(buf)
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
          meta.category === 'word' ? await parseDocxText(buf) : decodeTextBuffer(buf).text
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

  buildExportBuffer(input: ExportBufferInput): ExportBufferResult {
    return buildDocumentExportBuffer(input)
  }
}
