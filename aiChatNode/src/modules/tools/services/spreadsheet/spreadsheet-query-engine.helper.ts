import { BadRequestException } from '@nestjs/common';
import path from 'node:path';
import type {
  CellScalar,
  ParsedSheetData,
  ParsedWorkbookCacheEntry,
  SheetRowRecord,
  SpreadsheetQueryInput,
} from './spreadsheet-parser.helper';

/** 定位指定工作簿与目标 Sheet */
export function resolveTargetSheet(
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
      matchedWb.sheets.find((s) =>
        s.sheetName.toLowerCase().includes(sheetNeedle),
      )
    : matchedWb.sheets[0];

  if (!matchedSheet) {
    throw new BadRequestException(
      `文件 "${matchedWb.fileName}" 中未找到工作表 "${sheetName}"，可用 Sheet: ${matchedWb.sheets.map((s) => s.sheetName).join(', ')}`,
    );
  }

  return { fileName: matchedWb.fileName, sheet: matchedSheet };
}

function toComparableNumber(val: unknown): number | null {
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val === 'string' && val.trim() !== '') {
    const cleaned = val.replace(/[,%\s]/g, '');
    const num = Number(cleaned);
    if (Number.isFinite(num)) return num;
  }
  return null;
}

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

function matchFilter(
  row: SheetRowRecord,
  filter: NonNullable<SpreadsheetQueryInput['filters']>[number],
): boolean {
  const cell = row[filter.column] ?? null;
  const target = filter.value;

  switch (filter.op) {
    case 'eq':
      return stringifyUnknown(cell) === stringifyUnknown(target);
    case 'neq':
      return stringifyUnknown(cell) !== stringifyUnknown(target);
    case 'contains':
      return stringifyUnknown(cell)
        .toLowerCase()
        .includes(stringifyUnknown(target).toLowerCase());
    case 'in': {
      const list = Array.isArray(target)
        ? target.map(stringifyUnknown)
        : [stringifyUnknown(target)];
      return list.includes(stringifyUnknown(cell));
    }
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte': {
      const leftNum = toComparableNumber(cell);
      const rightNum = toComparableNumber(target);
      if (leftNum === null || rightNum === null) {
        const leftStr = stringifyUnknown(cell);
        const rightStr = stringifyUnknown(target);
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

function roundMetric(num: number): number {
  return Math.round(num * 10000) / 10000;
}

function applySpreadsheetJoin(
  workbooks: ParsedWorkbookCacheEntry[],
  workingRows: SheetRowRecord[],
  join: NonNullable<SpreadsheetQueryInput['join']>,
): { rows: SheetRowRecord[]; joinedColumns: Set<string> } {
  const rightTarget = resolveTargetSheet(
    workbooks,
    join.fileName,
    join.sheetName,
  );
  const joinPrefix =
    join.prefix ??
    `${path.basename(rightTarget.fileName, path.extname(rightTarget.fileName))}_`;
  const rightIndex = new Map<string, SheetRowRecord[]>();

  for (const rRow of rightTarget.sheet.rows) {
    const rightKey: string = String(rRow[join.rightKey] ?? '').trim();
    if (!rightKey) continue;
    const bucket = rightIndex.get(rightKey) ?? [];
    bucket.push(rRow);
    rightIndex.set(rightKey, bucket);
  }

  const joined: SheetRowRecord[] = [];
  const joinedColumns = new Set<string>();
  const joinType = join.type ?? 'left';

  for (const lRow of workingRows) {
    const leftKey: string = String(lRow[join.leftKey] ?? '').trim();
    const matches: SheetRowRecord[] | undefined = leftKey
      ? rightIndex.get(leftKey)
      : undefined;
    if (!matches || matches.length === 0) {
      if (joinType === 'left') {
        joined.push({ ...lRow });
      }
      continue;
    }
    for (const rRow of matches) {
      const merged: SheetRowRecord = { ...lRow };
      for (const [k, v] of Object.entries(rRow)) {
        if (k === join.rightKey && k in merged) continue;
        const targetKey: string = k in merged ? `${joinPrefix}${k}` : k;
        merged[targetKey] = v;
        joinedColumns.add(targetKey);
      }
      joined.push(merged);
    }
  }

  return { rows: joined, joinedColumns };
}

/** 执行确定性跨表关联、筛选、分组聚合、衍生指标计算与排序截断 */
export function executeSpreadsheetQuery(
  workbooks: ParsedWorkbookCacheEntry[],
  query: SpreadsheetQueryInput,
) {
  const primary = resolveTargetSheet(
    workbooks,
    query.source.fileName,
    query.source.sheetName,
  );

  let workingRows: SheetRowRecord[] = primary.sheet.rows.map((r) => ({ ...r }));
  let joinedColumns = new Set<string>();

  if (query.join) {
    const joinResult = applySpreadsheetJoin(workbooks, workingRows, query.join);
    workingRows = joinResult.rows;
    joinedColumns = joinResult.joinedColumns;
  }

  if (query.filters?.length) {
    workingRows = workingRows.filter((row) =>
      query.filters!.every((f) => matchFilter(row, f)),
    );
  }

  const totalMatchedRows = workingRows.length;
  let resultRows: Array<Record<string, CellScalar>> = [];

  if (
    (query.groupBy && query.groupBy.length > 0) ||
    (query.aggregations && query.aggregations.length > 0)
  ) {
    const groupKeys = query.groupBy ?? [];
    const groups = new Map<
      string,
      { keyValues: Record<string, CellScalar>; rows: SheetRowRecord[] }
    >();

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

    const aggs = query.aggregations ?? [
      { column: '*', op: 'count', alias: 'count' },
    ];

    for (const group of groups.values()) {
      const outRow: Record<string, CellScalar> = { ...group.keyValues };
      for (const agg of aggs) {
        const alias = agg.alias || `${agg.op}_${agg.column}`;
        if (agg.op === 'count') {
          outRow[alias] =
            agg.column === '*'
              ? group.rows.length
              : group.rows.filter(
                  (r) => r[agg.column] !== null && r[agg.column] !== undefined,
                ).length;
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
          .map((r) => toComparableNumber(r[agg.column]))
          .filter((n): n is number => n !== null);
        if (nums.length === 0) {
          outRow[alias] = null;
          continue;
        }
        if (agg.op === 'sum') {
          outRow[alias] = roundMetric(nums.reduce((a, b) => a + b, 0));
        } else if (agg.op === 'avg') {
          outRow[alias] = roundMetric(
            nums.reduce((a, b) => a + b, 0) / nums.length,
          );
        } else if (agg.op === 'min') {
          outRow[alias] = Math.min(...nums);
        } else if (agg.op === 'max') {
          outRow[alias] = Math.max(...nums);
        }
      }
      // 保留跨表关联中组内值唯一的维表字段，避免被 groupBy 丢弃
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
          const firstUnique = uniqueNonNull.values().next();
          outRow[col] = !firstUnique.done ? firstUnique.value : null;
        }
      }
      resultRows.push(outRow);
    }
  } else {
    resultRows = workingRows;
  }

  if (query.derivedMetrics?.length) {
    const rowMetrics = query.derivedMetrics.filter(
      (m) => m.formula !== 'pct_of_total',
    );
    const totalShareMetrics = query.derivedMetrics.filter(
      (m) => m.formula === 'pct_of_total',
    );

    if (rowMetrics.length > 0) {
      resultRows = resultRows.map((row) => {
        const next = { ...row };
        for (const metric of rowMetrics) {
          const num = toComparableNumber(next[metric.numerator]);
          const den = metric.denominator
            ? toComparableNumber(next[metric.denominator])
            : null;
          if (num === null || den === null) {
            next[metric.alias] = null;
            continue;
          }
          if (metric.formula === 'diff') {
            next[metric.alias] = roundMetric(num - den);
          } else if (metric.formula === 'multiply') {
            const scale =
              typeof metric.scale === 'number' && Number.isFinite(metric.scale)
                ? metric.scale
                : 1;
            next[metric.alias] = roundMetric(num * den * scale);
          } else if (den === 0) {
            next[metric.alias] = null;
          } else if (metric.formula === 'ratio') {
            next[metric.alias] = roundMetric(num / den);
          } else if (metric.formula === 'pct') {
            next[metric.alias] = roundMetric((num / den) * 100);
          } else if (metric.formula === 'pct_change') {
            next[metric.alias] = roundMetric(
              ((num - den) / Math.abs(den)) * 100,
            );
          }
        }
        return next;
      });
    }

    if (totalShareMetrics.length > 0) {
      for (const metric of totalShareMetrics) {
        const total = resultRows.reduce((sum, row) => {
          const val = toComparableNumber(row[metric.numerator]);
          return sum + (val ?? 0);
        }, 0);
        resultRows = resultRows.map((row) => {
          const val = toComparableNumber(row[metric.numerator]);
          return {
            ...row,
            [metric.alias]:
              val === null || total === 0
                ? null
                : roundMetric((val / total) * 100),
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
      const an = toComparableNumber(av);
      const bn = toComparableNumber(bv);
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
