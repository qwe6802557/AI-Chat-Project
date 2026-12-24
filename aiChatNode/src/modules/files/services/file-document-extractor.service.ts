import { BadRequestException, Injectable } from '@nestjs/common';
import path from 'node:path';
import pdfParse from 'pdf-parse';
import * as mammoth from 'mammoth';
import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import { FILE_LIMITS, type UploadFileKind } from '../types/files.types';

/**
 * 文档文本抽取、首尾智能截断与电子表格轻量 Schema 概览提取服务
 */
@Injectable()
export class FileDocumentExtractorService {
  /** 清洗并按 30,000 字符上限执行首尾智能截断 */
  truncateExtractedText(rawText: string): {
    text: string;
    charCount: number;
    truncated: boolean;
  } {
    const cleaned = (rawText || '')
      .split('\0')
      .join('')
      .replace(/\r\n/g, '\n')
      .trim();

    if (!cleaned) {
      throw new BadRequestException(
        '无法从该文档中提取有效文本内容（如纯扫描件 PDF 请转为图片上传）',
      );
    }

    const charCount = cleaned.length;
    if (charCount <= FILE_LIMITS.MAX_EXTRACTED_TEXT_CHARS) {
      return { text: cleaned, charCount, truncated: false };
    }

    const head = cleaned.slice(0, FILE_LIMITS.TRUNCATE_HEAD_CHARS);
    const tail = cleaned.slice(-FILE_LIMITS.TRUNCATE_TAIL_CHARS);
    const omittedCount = charCount - FILE_LIMITS.MAX_EXTRACTED_TEXT_CHARS;

    return {
      text: `${head}\n\n...[文档过长，中间已省略 ${omittedCount} 字符，仅保留首尾核心内容]...\n\n${tail}`,
      charCount,
      truncated: true,
    };
  }

  /** 提取 PDF / DOCX / 电子表格 / 纯文本与代码文件的内容 */
  async extractDocumentText(
    buffer: Buffer,
    kind: Exclude<UploadFileKind, 'image'>,
    originalName: string,
  ): Promise<{
    text: string;
    charCount: number;
    truncated: boolean;
    storageMime: string;
    extension: string;
  }> {
    const ext = path.extname(originalName || '').toLowerCase();

    if (kind === 'pdf') {
      try {
        const parsed = await pdfParse(buffer);
        const truncated = this.truncateExtractedText(parsed.text || '');
        return {
          ...truncated,
          storageMime: 'application/pdf',
          extension: 'pdf',
        };
      } catch (error) {
        if (error instanceof BadRequestException) throw error;
        throw new BadRequestException(`PDF 文档解析失败: ${originalName}`);
      }
    }

    if (kind === 'docx') {
      try {
        const parsed = await mammoth.extractRawText({ buffer });
        const truncated = this.truncateExtractedText(parsed.value || '');
        return {
          ...truncated,
          storageMime:
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          extension: 'docx',
        };
      } catch (error) {
        if (error instanceof BadRequestException) throw error;
        throw new BadRequestException(`Word 文档解析失败: ${originalName}`);
      }
    }

    if (kind === 'spreadsheet') {
      try {
        const summary = await this.extractSpreadsheetSummary(
          buffer,
          ext,
          originalName,
        );
        const truncated = this.truncateExtractedText(summary);
        const isXls = ext === '.xls';
        return {
          ...truncated,
          storageMime: isXls
            ? 'application/vnd.ms-excel'
            : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          extension: isXls ? 'xls' : 'xlsx',
        };
      } catch (error) {
        if (error instanceof BadRequestException) throw error;
        throw new BadRequestException(`电子表格解析失败: ${originalName}`);
      }
    }

    const rawText = buffer.toString('utf8');
    const truncated = this.truncateExtractedText(rawText);
    const normalizedExt = ext ? ext.slice(1) : 'txt';
    const storageMime =
      ext === '.md' || ext === '.markdown'
        ? 'text/markdown; charset=utf-8'
        : ext === '.json'
          ? 'application/json; charset=utf-8'
          : ext === '.csv'
            ? 'text/csv; charset=utf-8'
            : 'text/plain; charset=utf-8';

    return { ...truncated, storageMime, extension: normalizedExt };
  }

  private normalizeSpreadsheetCell(raw: unknown): string {
    if (raw === null || raw === undefined) return '';
    if (raw instanceof Date) return raw.toISOString().slice(0, 10);
    if (
      typeof raw === 'string' ||
      typeof raw === 'number' ||
      typeof raw === 'boolean'
    ) {
      return String(raw).replace(/\s+/g, ' ').trim();
    }
    if (typeof raw === 'object') {
      const record = raw as Record<string, unknown>;
      if ('result' in record && record.result !== undefined) {
        return this.normalizeSpreadsheetCell(record.result);
      }
      if ('text' in record && typeof record.text === 'string') {
        return record.text.trim();
      }
      if (Array.isArray(record.richText)) {
        return record.richText
          .map((item) => {
            if (typeof item === 'object' && item && 'text' in item) {
              const textVal = (item as { text: unknown }).text;
              return typeof textVal === 'string' || typeof textVal === 'number'
                ? String(textVal)
                : '';
            }
            return '';
          })
          .join('')
          .trim();
      }
      try {
        return JSON.stringify(raw).replace(/\s+/g, ' ').trim();
      } catch {
        return '';
      }
    }
    return '';
  }

  private async extractSpreadsheetSummary(
    buffer: Buffer,
    ext: string,
    originalName: string,
  ): Promise<string> {
    const sheets: Array<{ name: string; totalRows: number; rows: string[][] }> =
      [];

    if (ext === '.xls') {
      const workbook = XLSX.read(buffer, { type: 'buffer', sheetRows: 200 });
      for (const sheetName of workbook.SheetNames.slice(0, 8)) {
        const sheet = workbook.Sheets[sheetName];
        if (!sheet) continue;
        const rawRows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
          header: 1,
          defval: '',
        });
        const cleanRows = rawRows
          .slice(0, 6)
          .map((row) =>
            (Array.isArray(row) ? row : [])
              .slice(0, 20)
              .map((cell) => this.normalizeSpreadsheetCell(cell)),
          );
        sheets.push({
          name: sheetName,
          totalRows: Math.max(0, rawRows.length - 1),
          rows: cleanRows,
        });
      }
    } else {
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(
        buffer as unknown as Parameters<typeof workbook.xlsx.load>[0],
      );
      for (const worksheet of workbook.worksheets.slice(0, 8)) {
        const cleanRows: string[][] = [];
        const maxPreview = Math.min(worksheet.rowCount, 6);
        for (let r = 1; r <= maxPreview; r += 1) {
          const row = worksheet.getRow(r);
          const colLimit = Math.min(Math.max(row.cellCount, 1), 20);
          const cells: string[] = [];
          for (let c = 1; c <= colLimit; c += 1) {
            cells.push(this.normalizeSpreadsheetCell(row.getCell(c).value));
          }
          cleanRows.push(cells);
        }
        sheets.push({
          name: worksheet.name,
          totalRows: Math.max(0, worksheet.rowCount - 1),
          rows: cleanRows,
        });
      }
    }

    if (sheets.length === 0) {
      throw new BadRequestException(
        `电子表格不包含有效工作表: ${originalName}`,
      );
    }

    const blocks = sheets.map((sheet) => {
      const headers = sheet.rows[0] || [];
      const colNames = headers.map((h, i) => h || `Column_${i + 1}`);
      const previewLines = sheet.rows
        .slice(1, 6)
        .map(
          (row) =>
            `| ${colNames.map((_, idx) => row[idx] || '').join(' | ')} |`,
        );
      const headerLine = `| ${colNames.join(' | ')} |`;
      const sepLine = `| ${colNames.map(() => '---').join(' | ')} |`;
      return [
        `### 工作表: ${sheet.name} (估算数据行数: ${sheet.totalRows}, 列数: ${colNames.length})`,
        `字段列表: ${colNames.join(', ') || '(无表头)'}`,
        ...(previewLines.length > 0
          ? [headerLine, sepLine, ...previewLines]
          : ['(暂无数据行)']),
      ].join('\n');
    });

    return [
      `[电子表格概览] 文件: ${originalName} (共 ${sheets.length} 个工作表)`,
      ...blocks,
      '提示: 如需跨表关联与精确统计，请调用 inspect_spreadsheets / query_spreadsheets 工具处理原始数据。',
    ].join('\n\n');
  }
}
