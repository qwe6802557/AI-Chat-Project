import { promises as fs } from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';

export type CellScalar = string | number | boolean | null;
export type SheetRowRecord = Record<string, CellScalar>;

export interface ParsedSheetData {
  sheetName: string;
  headers: string[];
  rows: SheetRowRecord[];
  truncated: boolean;
}

export interface ParsedWorkbookCacheEntry {
  fileId: string;
  fileName: string;
  sheets: ParsedSheetData[];
  loadedAt: number;
}

export interface SpreadsheetQueryInput {
  source: {
    fileName: string;
    sheetName?: string;
  };
  join?: {
    fileName: string;
    sheetName?: string;
    leftKey: string;
    rightKey: string;
    type?: 'inner' | 'left';
    prefix?: string;
  };
  filters?: Array<{
    column: string;
    op: 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'contains' | 'in';
    value: unknown;
  }>;
  groupBy?: string[];
  aggregations?: Array<{
    column: string;
    op: 'sum' | 'avg' | 'count' | 'min' | 'max' | 'distinct_count';
    alias?: string;
  }>;
  derivedMetrics?: Array<{
    alias: string;
    formula:
      | 'ratio'
      | 'pct'
      | 'diff'
      | 'pct_change'
      | 'multiply'
      | 'pct_of_total';
    numerator: string;
    denominator?: string;
    scale?: number;
  }>;
  selectColumns?: string[];
  sortBy?: {
    column: string;
    order?: 'asc' | 'desc';
  };
  limit?: number;
}

export const MAX_ROWS_PER_SHEET = 50_000;
export const MAX_COLS_PER_SHEET = 100;

function stringifyUnknown(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    typeof value === 'bigint'
  ) {
    return String(value);
  }
  return JSON.stringify(value);
}

/** 将单元格原始值归一化为确定性标量（支持公式结果、富文本、日期与千分位数字） */
export function normalizeCellScalar(raw: unknown): CellScalar {
  if (raw === null || raw === undefined) return null;
  if (raw instanceof Date) return raw.toISOString().slice(0, 10);
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'object') {
    const record = raw as Record<string, unknown>;
    if ('result' in record && record.result !== undefined) {
      return normalizeCellScalar(record.result);
    }
    if ('text' in record && typeof record.text === 'string') {
      const trimmed = record.text.trim();
      return trimmed === '' ? null : trimmed;
    }
    if (Array.isArray(record.richText)) {
      const text = record.richText
        .map((item) =>
          typeof item === 'object' && item && 'text' in item
            ? stringifyUnknown((item as { text: unknown }).text)
            : '',
        )
        .join('')
        .trim();
      return text === '' ? null : text;
    }
  }
  const str = stringifyUnknown(raw).trim();
  if (str === '') return null;
  const numericCandidate = str.replace(/,/g, '');
  if (/^-?\d+(\.\d+)?$/.test(numericCandidate)) {
    const parsed = Number(numericCandidate);
    if (Number.isFinite(parsed)) return parsed;
  }
  return str;
}

/** 解析 RFC 4180 CSV 文本为二维标量矩阵 */
export function parseCsvMatrix(rawText: string): CellScalar[][] {
  const text = rawText.replace(/^\uFEFF/, '');
  const rows: CellScalar[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          currentField += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      currentRow.push(currentField);
      if (currentRow.some((cell) => cell.trim() !== '')) {
        rows.push(currentRow.map((c) => normalizeCellScalar(c)));
      }
      currentRow = [];
      currentField = '';
      if (rows.length > MAX_ROWS_PER_SHEET + 1) break;
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    if (currentRow.some((cell) => cell.trim() !== '')) {
      rows.push(currentRow.map((c) => normalizeCellScalar(c)));
    }
  }

  return rows;
}

/** 将二维矩阵转为去重表头与对象行集合 */
export function matrixToSheetData(
  sheetName: string,
  matrix: CellScalar[][],
  truncated: boolean,
): ParsedSheetData {
  if (matrix.length === 0) {
    return { sheetName, headers: [], rows: [], truncated };
  }

  const rawHeaderRow = matrix[0].slice(0, MAX_COLS_PER_SHEET);
  const seenHeaders = new Map<string, number>();
  const headers: string[] = [];

  for (let i = 0; i < rawHeaderRow.length; i += 1) {
    const base =
      rawHeaderRow[i] !== null && String(rawHeaderRow[i]).trim() !== ''
        ? String(rawHeaderRow[i]).trim()
        : `Column_${i + 1}`;
    const count = seenHeaders.get(base) ?? 0;
    seenHeaders.set(base, count + 1);
    headers.push(count === 0 ? base : `${base}_${count + 1}`);
  }

  const rows: SheetRowRecord[] = [];
  const dataLimit = Math.min(matrix.length, MAX_ROWS_PER_SHEET + 1);
  for (let r = 1; r < dataLimit; r += 1) {
    const rawRow = matrix[r];
    const record: SheetRowRecord = {};
    let hasValue = false;
    for (let c = 0; c < headers.length; c += 1) {
      const val = c < rawRow.length ? rawRow[c]! : null;
      if (val !== null) hasValue = true;
      record[headers[c]] = val;
    }
    if (hasValue) {
      rows.push(record);
    }
  }

  return { sheetName, headers, rows, truncated };
}

/** 从磁盘读取并解析 .csv / .xls / .xlsx 工作簿全部工作表 */
export async function parseWorkbookFromDisk(params: {
  originalName: string;
  absolutePath: string;
}): Promise<ParsedSheetData[]> {
  const buffer = await fs.readFile(params.absolutePath);
  const ext = path.extname(params.originalName || '').toLowerCase();
  const sheets: ParsedSheetData[] = [];

  if (ext === '.csv') {
    const matrix = parseCsvMatrix(buffer.toString('utf8'));
    const truncated = matrix.length > MAX_ROWS_PER_SHEET + 1;
    sheets.push(matrixToSheetData('Sheet1', matrix, truncated));
    return sheets;
  }

  if (ext === '.xls') {
    const wb = XLSX.read(buffer, {
      type: 'buffer',
      sheetRows: MAX_ROWS_PER_SHEET + 2,
    });
    for (const name of wb.SheetNames) {
      const sheet = wb.Sheets[name];
      if (!sheet) continue;
      const rawMatrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
        header: 1,
        defval: null,
      });
      const truncated = rawMatrix.length > MAX_ROWS_PER_SHEET + 1;
      const matrix = rawMatrix.map((row) =>
        (Array.isArray(row) ? row : [])
          .slice(0, MAX_COLS_PER_SHEET)
          .map((cell) => normalizeCellScalar(cell)),
      );
      sheets.push(matrixToSheetData(name, matrix, truncated));
    }
    return sheets;
  }

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as Parameters<typeof wb.xlsx.load>[0]);
  for (const ws of wb.worksheets) {
    const matrix: CellScalar[][] = [];
    const maxRows = Math.min(ws.rowCount, MAX_ROWS_PER_SHEET + 1);
    const colCount = Math.min(
      Math.max(ws.columnCount || 1, 1),
      MAX_COLS_PER_SHEET,
    );
    for (let r = 1; r <= maxRows; r += 1) {
      const row = ws.getRow(r);
      const cells: CellScalar[] = [];
      for (let c = 1; c <= colCount; c += 1) {
        cells.push(normalizeCellScalar(row.getCell(c).value));
      }
      if (r === 1 || cells.some((v) => v !== null)) {
        matrix.push(cells);
      }
    }
    sheets.push(
      matrixToSheetData(ws.name, matrix, ws.rowCount > MAX_ROWS_PER_SHEET + 1),
    );
  }
  return sheets;
}

/** 推断数据列的主导类型 */
export function inferColumnType(
  values: CellScalar[],
): 'number' | 'date' | 'boolean' | 'string' {
  const nonNull = values.filter((v) => v !== null);
  if (nonNull.length === 0) return 'string';
  if (nonNull.every((v) => typeof v === 'number')) return 'number';
  if (nonNull.every((v) => typeof v === 'boolean')) return 'boolean';
  if (
    nonNull.every((v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v))
  ) {
    return 'date';
  }
  return 'string';
}
