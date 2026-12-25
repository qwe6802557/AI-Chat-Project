import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { FilesService } from '../../files/files.service';
import type { ToolExecutionContext } from '../types/tools.types';
import {
  inferColumnType,
  parseWorkbookFromDisk,
  type CellScalar,
  type ParsedWorkbookCacheEntry,
  type SheetRowRecord,
  type SpreadsheetQueryInput,
} from './spreadsheet/spreadsheet-parser.helper';
import { executeSpreadsheetQuery } from './spreadsheet/spreadsheet-query-engine.helper';

export type { CellScalar, SheetRowRecord, SpreadsheetQueryInput };

/**
 * 会话级多表格确定性工作区服务
 * 负责工作簿缓存管理、结构探查与精确跨表统计调度
 */
@Injectable()
export class SpreadsheetWorkspaceService {
  private readonly logger = new Logger(SpreadsheetWorkspaceService.name);
  private readonly CACHE_MAX_ENTRIES = 12;
  private readonly CACHE_TTL_MS = 15 * 60 * 1000;
  private readonly workbookCache = new Map<string, ParsedWorkbookCacheEntry>();

  constructor(private readonly filesService: FilesService) {}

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

    const sheets = await parseWorkbookFromDisk(params);
    const entry: ParsedWorkbookCacheEntry = {
      fileId: params.id,
      fileName: params.originalName,
      sheets,
      loadedAt: now,
    };

    if (this.workbookCache.size >= this.CACHE_MAX_ENTRIES) {
      const oldest = this.workbookCache.keys().next();
      if (!oldest.done) this.workbookCache.delete(oldest.value);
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

  /** 探查会话内全部（或指定）表格的 Sheet 结构、字段类型、缺失统计与样例行 */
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
              type: inferColumnType(colValues),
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

  /** 确定性跨表关联、筛选、分组聚合与衍生比率计算入口 */
  async queryWorkbooks(
    context: ToolExecutionContext | undefined,
    query: SpreadsheetQueryInput,
  ) {
    const workbooks = await this.loadSessionWorkbooks(context);
    return executeSpreadsheetQuery(workbooks, query);
  }
}
