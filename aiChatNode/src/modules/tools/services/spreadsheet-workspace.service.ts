import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import { FilesService } from '../../files/files.service';
import type { ToolExecutionContext } from '../types/tools.types';

export type CellScalar = string | number | boolean | null;
export type SheetRowRecord = Record<string, CellScalar>;

interface ParsedSheetData {
  sheetName: string;
  headers: string[];
  rows: SheetRowRecord[];
  truncated: boolean;
}

interface ParsedWorkbookCacheEntry {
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
    formula: 'ratio' | 'pct' | 'diff' | 'pct_change' | 'multiply' | 'pct_of_total';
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

/**
 * 会话级多表格确定性工作区服务
 * - 读取当前用户及会话关联的 .xlsx / .xls / .csv 附件并提供结构探查与精确跨表统计
 */
@Injectable()
export class SpreadsheetWorkspaceService {
  private readonly logger = new Logger(SpreadsheetWorkspaceService.name);
  private readonly MAX_ROWS_PER_SHEET = 50_000;
  private readonly MAX_COLS_PER_SHEET = 100;
  private readonly CACHE_MAX_ENTRIES = 12;
  private readonly CACHE_TTL_MS = 15 * 60 * 1000;
  private readonly workbookCache = new Map<string, ParsedWorkbookCacheEntry>();

  constructor(private readonly filesService: FilesService) {}

  private normalizeCellScalar(raw: unknown): CellScalar {
    if (raw === null || raw === undefined) return null;
    if (raw instanceof Date) return raw.toISOString().slice(0, 10);
    if (typeof raw === 'number') {
      return Number.isFinite(raw) ? raw : null;
    }
    if (typeof raw === 'boolean') return raw;
    if (typeof raw === 'object') {
      const record = raw as Record<string, unknown>;
      if ('result' in record && record.result !== undefined) {
        return this.normalizeCellScalar(record.result);
      }
      if ('text' in record && typeof record.text === 'string') {
        const trimmed = record.text.trim();
        return trimmed === '' ? null : trimmed;
      }
      if (Array.isArray(record.richText)) {
        const text = record.richText
          .map((item) =>
            typeof item === 'object' && item && 'text' in item
              ? String((item as { text: unknown }).text ?? '')
              : '',
          )
          .join('')
          .trim();
        return text === '' ? null : text;
      }
    }
    const str = String(raw).trim();
    if (str === '') return null;
    const numericCandidate = str.replace(/,/g, '');
    if (/^-?\d+(\.\d+)?$/.test(numericCandidate)) {
      const parsed = Number(numericCandidate);
      if (Number.isFinite(parsed)) return parsed;
    }
    return str;
  }

  private parseCsvMatrix(rawText: string): CellScalar[][] {
    const text = rawText.replace(/^\uFEFF/, '');
    const rows: CellScalar[][] = [];
    let currentRow: string[] = [];
    let currentField = '';
    let inQuotes = false;

    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i]!;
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
          rows.push(currentRow.map((c) => this.normalizeCellScalar(c)));
        }
        currentRow = [];
        currentField = '';
        if (rows.length > this.MAX_ROWS_PER_SHEET + 1) break;
      } else {
        currentField += ch;
      }
    }

    if (currentField.length > 0 || currentRow.length > 0) {
      currentRow.push(currentField);
      if (currentRow.some((cell) => cell.trim() !== '')) {
        rows.push(currentRow.map((c) => this.normalizeCellScalar(c)));
      }
    }

    return rows;
  }

  private matrixToSheetData(
    sheetName: string,
    matrix: CellScalar[][],
    truncated: boolean,
  ): ParsedSheetData {
    if (matrix.length === 0) {
      return { sheetName, headers: [], rows: [], truncated };
    }

    const rawHeaderRow = matrix[0]!.slice(0, this.MAX_COLS_PER_SHEET);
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
    const dataLimit = Math.min(matrix.length, this.MAX_ROWS_PER_SHEET + 1);
    for (let r = 1; r < dataLimit; r += 1) {
      const rawRow = matrix[r]!;
      const record: SheetRowRecord = {};
      let hasValue = false;
      for (let c = 0; c < headers.length; c += 1) {
        const val = c < rawRow.length ? rawRow[c]! : null;
        if (val !== null) hasValue = true;
        record[headers[c]!] = val;
      }
      if (hasValue) {
        rows.push(record);
      }
    }

    return { sheetName, headers, rows, truncated };
  }

  private async loadWorkbookFromDisk(params: {
    id: string;
    originalName: string;
    absolutePath: string;
  }): Promise<ParsedWorkbookCacheEntry> {
    const cached = this.workbookCache.get(params.id);
    const now = Date.now();
    if (cached && now - cached.loadedAt < this.CACHE_TTL_MS) {
      return cached;
    }

    const buffer = await fs.readFile(params.absolutePath);
    const ext = path.extname(params.originalName || '').toLowerCase();
    const sheets: ParsedSheetData[] = [];

    if (ext === '.csv') {
      const matrix = this.parseCsvMatrix(buffer.toString('utf8'));
      const truncated = matrix.length > this.MAX_ROWS_PER_SHEET + 1;
      sheets.push(this.matrixToSheetData('Sheet1', matrix, truncated));
    } else if (ext === '.xls') {
      const wb = XLSX.read(buffer, {
        type: 'buffer',
        sheetRows: this.MAX_ROWS_PER_SHEET + 2,
      });
      for (const name of wb.SheetNames) {
        const sheet = wb.Sheets[name];
        if (!sheet) continue;
        const rawMatrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
          header: 1,
          defval: null,
        });
        const truncated = rawMatrix.length > this.MAX_ROWS_PER_SHEET + 1;
        const matrix = rawMatrix.map((row) =>
          (Array.isArray(row) ? row : [])
            .slice(0, this.MAX_COLS_PER_SHEET)
            .map((cell) => this.normalizeCellScalar(cell)),
        );
        sheets.push(this.matrixToSheetData(name, matrix, truncated));
      }
    } else {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(
        buffer as unknown as Parameters<typeof wb.xlsx.load>[0],
      );
      for (const ws of wb.worksheets) {
        const matrix: CellScalar[][] = [];
        const maxRows = Math.min(ws.rowCount, this.MAX_ROWS_PER_SHEET + 1);
        const colCount = Math.min(
          Math.max(ws.columnCount || 1, 1),
          this.MAX_COLS_PER_SHEET,
        );
        for (let r = 1; r <= maxRows; r += 1) {
          const row = ws.getRow(r);
          const cells: CellScalar[] = [];
          for (let c = 1; c <= colCount; c += 1) {
            cells.push(this.normalizeCellScalar(row.getCell(c).value));
          }
          if (r === 1 || cells.some((v) => v !== null)) {
            matrix.push(cells);
          }
        }
        sheets.push(
          this.matrixToSheetData(
            ws.name,
            matrix,
            ws.rowCount > this.MAX_ROWS_PER_SHEET + 1,
          ),
        );
      }
    }

    const entry: ParsedWorkbookCacheEntry = {
      fileId: params.id,
      fileName: params.originalName,
      sheets,
      loadedAt: now,
    };

    if (this.workbookCache.size >= this.CACHE_MAX_ENTRIES) {
      const oldestKey = this.workbookCache.keys().next().value;
      if (oldestKey) this.workbookCache.delete(oldestKey);
    }
    this.workbookCache.set(params.id, entry);
    return entry;
  }

  private async loadSessionWorkbooks(
    context?: ToolExecutionContext,
  ): Promise<ParsedWorkbookCacheEntry[]> {
    if (!context?.userId) {
      throw new BadRequestException('缺少用户身份上下文，无法读取表格附件');
    }

    const attachments = await this.filesService.findUserSpreadsheetAttachments({
      userId: context.userId,
      sessionId: context.sessionId,
      attachmentIds: context.attachmentIds,
    });

    if (attachments.length === 0) {
      throw new BadRequestException(
        '当前会话未找到可用的表格文件（支持 .xlsx / .xls / .csv）',
      );
    }

    const workbooks: ParsedWorkbookCacheEntry[] = [];
    for (const att of attachments) {
      try {
        workbooks.push(await this.loadWorkbookFromDisk(att));
      } catch (err) {
        this.logger.warn(
          `加载表格失败 ${att.originalName}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
    return workbooks;
  }

  private inferColumnType(values: CellScalar[]): 'number' | 'date' | 'boolean' | 'string' {
    const nonNull = values.filter((v) => v !== null);
    if (nonNull.length === 0) return 'string';
    if (nonNull.every((v) => typeof v === 'number')) return 'number';
    if (nonNull.every((v) => typeof v === 'boolean')) return 'boolean';
    if (
      nonNull.every(
        (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v),
      )
    ) {
      return 'date';
    }
    return 'string';
  }

  /**
   * 探查会话内全部（或指定）表格的 Sheet 结构、字段类型、缺失统计与样例行
   */
  async inspectWorkbooks(
    context?: ToolExecutionContext,
    options?: { fileName?: string; sampleRows?: number },
  ) {
    const workbooks = await this.loadSessionWorkbooks(context);
    const sampleLimit = Math.min(Math.max(options?.sampleRows ?? 5, 1), 15);
    const filterName = options?.fileName?.trim().toLowerCase();

    const filtered = filterName
      ? workbooks.filter((w) => w.fileName.toLowerCase().includes(filterName))
      : workbooks;

    if (filtered.length === 0) {
      throw new BadRequestException(
        `未找到匹配文件 "${options?.fileName}"，当前可用文件: ${workbooks.map((w) => w.fileName).join(', ')}`,
      );
    }

    return {
      fileCount: filtered.length,
      files: filtered.map((wb, fileIndex) => ({
        fileIndex: fileIndex + 1,
        fileName: wb.fileName,
        sheetCount: wb.sheets.length,
        sheets: wb.sheets.map((sheet) => ({
          sheetName: sheet.sheetName,
          rowCount: sheet.rows.length,
          truncated: sheet.truncated,
          columns: sheet.headers.map((col) => {
            const colValues = sheet.rows.map((r) => r[col] ?? null);
            const nonNullValues = colValues.filter((v) => v !== null);
            const uniqueSamples = Array.from(
              new Set(nonNullValues.map((v) => String(v))),
            ).slice(0, 5);
            return {
              name: col,
              type: this.inferColumnType(colValues),
              nonNullCount: nonNullValues.length,
              nullCount: colValues.length - nonNullValues.length,
              uniqueCount: new Set(nonNullValues.map((v) => String(v))).size,
              sampleValues: uniqueSamples,
            };
          }),
          previewRows: sheet.rows.slice(0, sampleLimit),
        })),
      })),
    };
  }

  private resolveTargetSheet(
    workbooks: ParsedWorkbookCacheEntry[],
    fileName: string,
    sheetName?: string,
  ): { fileName: string; sheet: ParsedSheetData } {
    const needle = (fileName || '').trim().toLowerCase();
    const matchedWb =
      workbooks.find((w) => w.fileName.toLowerCase() === needle) ||
      workbooks.find((w) => w.fileName.toLowerCase().includes(needle));

    if (!matchedWb) {
      throw new BadRequestException(
        `未找到表格文件 "${fileName}"，可选文件: ${workbooks.map((w) => w.fileName).join(', ')}`,
      );
    }

    if (matchedWb.sheets.length === 0) {
      throw new BadRequestException(`表格 "${matchedWb.fileName}" 不包含工作表`);
    }

    const sheetNeedle = sheetName?.trim().toLowerCase();
    const matchedSheet = sheetNeedle
      ? matchedWb.sheets.find((s) => s.sheetName.toLowerCase() === sheetNeedle) ||
        matchedWb.sheets.find((s) => s.sheetName.toLowerCase().includes(sheetNeedle))
      : matchedWb.sheets[0];

    if (!matchedSheet) {
      throw new BadRequestException(
        `文件 "${matchedWb.fileName}" 中未找到工作表 "${sheetName}"，可用 Sheet: ${matchedWb.sheets.map((s) => s.sheetName).join(', ')}`,
      );
    }

    return { fileName: matchedWb.fileName, sheet: matchedSheet };
  }

  private toComparableNumber(val: unknown): number | null {
    if (typeof val === 'number') return Number.isFinite(val) ? val : null;
    if (typeof val === 'string' && val.trim() !== '') {
      const cleaned = val.replace(/[,%\s]/g, '');
      const num = Number(cleaned);
      if (Number.isFinite(num)) return num;
    }
    return null;
  }

  private matchFilter(
    row: SheetRowRecord,
    filter: NonNullable<SpreadsheetQueryInput['filters']>[number],
  ): boolean {
    const cell = row[filter.column] ?? null;
    const target = filter.value;

    switch (filter.op) {
      case 'eq':
        return String(cell ?? '') === String(target ?? '');
      case 'neq':
        return String(cell ?? '') !== String(target ?? '');
      case 'contains':
        return String(cell ?? '')
          .toLowerCase()
          .includes(String(target ?? '').toLowerCase());
      case 'in': {
        const list = Array.isArray(target) ? target.map(String) : [String(target ?? '')];
        return list.includes(String(cell ?? ''));
      }
      case 'gt':
      case 'gte':
      case 'lt':
      case 'lte': {
        const leftNum = this.toComparableNumber(cell);
        const rightNum = this.toComparableNumber(target);
        if (leftNum === null || rightNum === null) {
          const leftStr = String(cell ?? '');
          const rightStr = String(target ?? '');
          if (filter.op === 'gt') return leftStr > rightStr;
          if (filter.op === 'gte') return leftStr >= rightStr;
          if (filter.op === 'lt') return leftStr < rightStr;
          return leftStr <= rightStr;
        }
        if (filter.op === 'gt') return leftNum > rightNum;
        if (filter.op === 'gte') return leftNum >= rightNum;
        if (filter.op === 'lt') return leftNum < rightNum;
        return leftNum <= rightNum;
      }
      default:
        return true;
    }
  }

  private roundMetric(num: number): number {
    return Math.round(num * 10000) / 10000;
  }

  /**
   * 确定性跨表关联、筛选、分组聚合与衍生比率计算引擎
   */
  async queryWorkbooks(
    context: ToolExecutionContext | undefined,
    query: SpreadsheetQueryInput,
  ) {
    const workbooks = await this.loadSessionWorkbooks(context);
    const primary = this.resolveTargetSheet(
      workbooks,
      query.source.fileName,
      query.source.sheetName,
    );

    let workingRows: SheetRowRecord[] = primary.sheet.rows.map((r) => ({ ...r }));
    const joinedColumns = new Set<string>();

    if (query.join) {
      const rightTarget = this.resolveTargetSheet(
        workbooks,
        query.join.fileName,
        query.join.sheetName,
      );
      const joinPrefix = query.join.prefix ?? `${path.basename(rightTarget.fileName, path.extname(rightTarget.fileName))}_`;
      const rightIndex = new Map<string, SheetRowRecord[]>();
      for (const rRow of rightTarget.sheet.rows) {
        const key = String(rRow[query.join.rightKey] ?? '').trim();
        if (!key) continue;
        const bucket = rightIndex.get(key) ?? [];
        bucket.push(rRow);
        rightIndex.set(key, bucket);
      }

      const joined: SheetRowRecord[] = [];
      const joinType = query.join.type ?? 'left';
      for (const lRow of workingRows) {
        const key = String(lRow[query.join.leftKey] ?? '').trim();
        const matches = key ? rightIndex.get(key) : undefined;
        if (!matches || matches.length === 0) {
          if (joinType === 'left') {
            joined.push({ ...lRow });
          }
          continue;
        }
        for (const rRow of matches) {
          const merged: SheetRowRecord = { ...lRow };
          for (const [k, v] of Object.entries(rRow) as Array<[string, CellScalar]>) {
            if (k === query.join.rightKey && k in merged) continue;
            const targetKey = k in merged ? `${joinPrefix}${k}` : k;
            merged[targetKey] = v;
            joinedColumns.add(targetKey);
          }
          joined.push(merged);
        }
      }
      workingRows = joined;
    }

    if (query.filters?.length) {
      workingRows = workingRows.filter((row) =>
        query.filters!.every((f) => this.matchFilter(row, f)),
      );
    }

    const totalMatchedRows = workingRows.length;
    let resultRows: Array<Record<string, CellScalar>> = [];

    if ((query.groupBy && query.groupBy.length > 0) || (query.aggregations && query.aggregations.length > 0)) {
      const groupKeys = query.groupBy ?? [];
      const groups = new Map<string, { keyValues: Record<string, CellScalar>; rows: SheetRowRecord[] }>();

      for (const row of workingRows) {
        const keyObj: Record<string, CellScalar> = {};
        const keyParts: string[] = [];
        for (const col of groupKeys) {
          const val = row[col] ?? null;
          keyObj[col] = val;
          keyParts.push(String(val ?? '__NULL__'));
        }
        const compositeKey = keyParts.join('||');
        let group = groups.get(compositeKey);
        if (!group) {
          group = { keyValues: keyObj, rows: [] };
          groups.set(compositeKey, group);
        }
        group.rows.push(row);
      }

      const aggs = query.aggregations ?? [{ column: '*', op: 'count', alias: 'count' }];

      for (const group of groups.values()) {
        const outRow: Record<string, CellScalar> = { ...group.keyValues };
        for (const agg of aggs) {
          const alias = agg.alias || `${agg.op}_${agg.column}`;
          if (agg.op === 'count') {
            outRow[alias] =
              agg.column === '*'
                ? group.rows.length
                : group.rows.filter((r) => r[agg.column] !== null && r[agg.column] !== undefined).length;
            continue;
          }
          if (agg.op === 'distinct_count') {
            outRow[alias] = new Set(
              group.rows
                .map((r) => r[agg.column])
                .filter((v) => v !== null && v !== undefined)
                .map(String),
            ).size;
            continue;
          }

          const nums = group.rows
            .map((r) => this.toComparableNumber(r[agg.column]))
            .filter((n): n is number => n !== null);
          if (nums.length === 0) {
            outRow[alias] = null;
            continue;
          }
          if (agg.op === 'sum') {
            outRow[alias] = this.roundMetric(nums.reduce((a, b) => a + b, 0));
          } else if (agg.op === 'avg') {
            outRow[alias] = this.roundMetric(nums.reduce((a, b) => a + b, 0) / nums.length);
          } else if (agg.op === 'min') {
            outRow[alias] = Math.min(...nums);
          } else if (agg.op === 'max') {
            outRow[alias] = Math.max(...nums);
          }
        }
        // 自动保留跨表关联中组内值唯一的维表字段（如预算目标、毛利率、负责人），避免被 groupBy 丢弃
        for (const col of joinedColumns) {
          if (col in outRow) continue;
          const uniqueNonNull = new Set<CellScalar>();
          for (const row of group.rows) {
            const val = row[col];
            if (val !== null && val !== undefined) {
              uniqueNonNull.add(val);
              if (uniqueNonNull.size > 1) break;
            }
          }
          if (uniqueNonNull.size === 1) {
            outRow[col] = uniqueNonNull.values().next().value ?? null;
          }
        }
        resultRows.push(outRow);
      }
    } else {
      resultRows = workingRows;
    }

    if (query.derivedMetrics?.length) {
      const rowMetrics = query.derivedMetrics.filter((m) => m.formula !== 'pct_of_total');
      const totalShareMetrics = query.derivedMetrics.filter((m) => m.formula === 'pct_of_total');

      if (rowMetrics.length > 0) {
        resultRows = resultRows.map((row) => {
          const next = { ...row };
          for (const metric of rowMetrics) {
            const num = this.toComparableNumber(next[metric.numerator]);
            const den = metric.denominator
              ? this.toComparableNumber(next[metric.denominator])
              : null;
            if (num === null || den === null) {
              next[metric.alias] = null;
              continue;
            }
            if (metric.formula === 'diff') {
              next[metric.alias] = this.roundMetric(num - den);
            } else if (metric.formula === 'multiply') {
              const scale =
                typeof metric.scale === 'number' && Number.isFinite(metric.scale)
                  ? metric.scale
                  : 1;
              next[metric.alias] = this.roundMetric(num * den * scale);
            } else if (den === 0) {
              next[metric.alias] = null;
            } else if (metric.formula === 'ratio') {
              next[metric.alias] = this.roundMetric(num / den);
            } else if (metric.formula === 'pct') {
              next[metric.alias] = this.roundMetric((num / den) * 100);
            } else if (metric.formula === 'pct_change') {
              next[metric.alias] = this.roundMetric(((num - den) / Math.abs(den)) * 100);
            }
          }
          return next;
        });
      }

      if (totalShareMetrics.length > 0) {
        for (const metric of totalShareMetrics) {
          const total = resultRows.reduce((sum, row) => {
            const val = this.toComparableNumber(row[metric.numerator]);
            return sum + (val ?? 0);
          }, 0);
          resultRows = resultRows.map((row) => {
            const val = this.toComparableNumber(row[metric.numerator]);
            return {
              ...row,
              [metric.alias]:
                val === null || total === 0
                  ? null
                  : this.roundMetric((val / total) * 100),
            };
          });
        }
      }
    }

    if (query.selectColumns?.length) {
      const derivedAliases = (query.derivedMetrics ?? []).map((m) => m.alias);
      const projectedCols = Array.from(
        new Set([...query.selectColumns, ...derivedAliases]),
      );
      resultRows = resultRows.map((row) => {
        const picked: Record<string, CellScalar> = {};
        for (const col of projectedCols) {
          picked[col] = row[col] ?? null;
        }
        return picked;
      });
    }

    if (query.sortBy?.column) {
      const sortCol = query.sortBy.column;
      const factor = query.sortBy.order === 'asc' ? 1 : -1;
      resultRows.sort((a, b) => {
        const av = a[sortCol] ?? null;
        const bv = b[sortCol] ?? null;
        if (av === bv) return 0;
        if (av === null) return 1;
        if (bv === null) return -1;
        const an = this.toComparableNumber(av);
        const bn = this.toComparableNumber(bv);
        if (an !== null && bn !== null) {
          return (an - bn) * factor;
        }
        return String(av).localeCompare(String(bv), 'zh-CN') * factor;
      });
    }

    const limit = Math.min(Math.max(query.limit ?? 50, 1), 200);
    const slicedRows = resultRows.slice(0, limit);

    return {
      sourceFile: primary.fileName,
      sourceSheet: primary.sheet.sheetName,
      totalMatchedRows,
      returnedRows: slicedRows.length,
      totalResultGroups: resultRows.length,
      truncated: resultRows.length > limit,
      rows: slicedRows,
    };
  }
}
