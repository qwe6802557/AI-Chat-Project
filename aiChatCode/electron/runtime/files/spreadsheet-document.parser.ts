import * as XLSX from 'xlsx'
import type { LocalFileCategory } from '../../ipc/protocol'
import {
  type DocumentSliceQuery,
  type DocumentSliceResult,
  MAX_SLICE_CHARS,
  decodeTextBuffer,
  formatCompactCount,
} from './office-pdf-document.parser'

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

export interface ParsedSheetData {
  name: string
  headers: string[]
  rows: string[][]
  totalRows: number
  totalCols: number
}

export interface ParsedSpreadsheet {
  sheets: ParsedSheetData[]
  encoding?: string
}

export function escapeMarkdownCell(raw: unknown): string {
  const text = String(raw ?? '')
    .replace(/\r?\n/g, ' ')
    .replace(/\|/g, '\\|')
    .trim()
  return text.length > 160 ? `${text.slice(0, 157)}...` : text
}

export function formatMarkdownTable(headers: string[], rows: string[][], rowOffset = 2): string {
  const colCount = Math.max(headers.length, ...rows.map((r) => r.length), 1)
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
 * 解析 XLSX / XLS / CSV / TSV 为规整多表头工作表结构
 */
export function parseSpreadsheetBuffer(buf: Buffer, ext: string): ParsedSpreadsheet {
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

/**
 * 支持表格按 Sheet 分页、关键词筛选、列投影与单列聚合统计
 */
export function sliceSpreadsheetBuffer(
  buf: Buffer,
  ext: string,
  displayName: string,
  params: DocumentSliceQuery,
): DocumentSliceResult {
  const { sheets } = parseSpreadsheetBuffer(buf, ext)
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

/**
 * 将结构化表格或文本内容编译为可落盘交付的二进制缓冲区
 */
export function buildDocumentExportBuffer(input: ExportBufferInput): ExportBufferResult {
  if (input.format === 'xlsx') {
    const sheets = input.sheets?.filter((s) => s && s.name?.trim()) || []
    if (sheets.length === 0) {
      throw new Error('导出 xlsx 时必须提供至少一个包含 headers/rows 的工作表（sheets）')
    }
    const workbook = XLSX.utils.book_new()
    let totalRows = 0
    const usedNames = new Set<string>()
    for (const sheet of sheets) {
      const cleaned =
        sheet.name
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
