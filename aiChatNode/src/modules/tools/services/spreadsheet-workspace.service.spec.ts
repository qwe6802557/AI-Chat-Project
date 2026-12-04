import { BadRequestException } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { FilesService } from '../../files/files.service';
import { SpreadsheetWorkspaceService } from './spreadsheet-workspace.service';

describe('SpreadsheetWorkspaceService', () => {
  let tempDir: string;
  let salesPath: string;
  let budgetPath: string;
  let costCsvPath: string;

  const findUserSpreadsheetAttachmentsMock = jest.fn();
  const mockFilesService = {
    findUserSpreadsheetAttachments: findUserSpreadsheetAttachmentsMock,
  } as unknown as FilesService;

  let service: SpreadsheetWorkspaceService;

  beforeAll(async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'erj-sheets-'));

    const salesWb = new ExcelJS.Workbook();
    const salesSheet = salesWb.addWorksheet('销售明细');
    salesSheet.addRow(['区域', '产品线', '实际营收', '订单数']);
    salesSheet.addRow(['华东', '云服务', 600, 12]);
    salesSheet.addRow(['华东', '智能硬件', 400, 8]);
    salesSheet.addRow(['华南', '云服务', 500, 10]);
    salesPath = path.join(tempDir, 'Q3区域销售.xlsx');
    await salesWb.xlsx.writeFile(salesPath);

    const budgetWb = new ExcelJS.Workbook();
    const budgetSheet = budgetWb.addWorksheet('年度预算');
    budgetSheet.addRow(['区域', '预算目标']);
    budgetSheet.addRow(['华东', 800]);
    budgetSheet.addRow(['华南', 500]);
    budgetPath = path.join(tempDir, '区域预算目标.xlsx');
    await budgetWb.xlsx.writeFile(budgetPath);

    costCsvPath = path.join(tempDir, '产品线成本.csv');
    await writeFile(
      costCsvPath,
      '\uFEFF产品线,毛利率\n云服务,72%\n"智能硬件,旗舰",45%\n',
      'utf8',
    );
  });

  afterAll(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  beforeEach(() => {
    jest.clearAllMocks();
    service = new SpreadsheetWorkspaceService(mockFilesService);
    findUserSpreadsheetAttachmentsMock.mockResolvedValue([
      {
        id: 'att-1',
        originalName: 'Q3区域销售.xlsx',
        storageMime:
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        absolutePath: salesPath,
        sizeBytes: 1024,
        createdAt: new Date(),
      },
      {
        id: 'att-2',
        originalName: '区域预算目标.xlsx',
        storageMime:
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        absolutePath: budgetPath,
        sizeBytes: 1024,
        createdAt: new Date(),
      },
      {
        id: 'att-3',
        originalName: '产品线成本.csv',
        storageMime: 'text/csv; charset=utf-8',
        absolutePath: costCsvPath,
        sizeBytes: 256,
        createdAt: new Date(),
      },
    ]);
  });

  it('inspects multiple .xlsx and .csv files with column types and sample rows', async () => {
    const res = await service.inspectWorkbooks({
      userId: 'user-1',
      sessionId: 'sess-1',
    });

    expect(res.fileCount).toBe(3);
    expect(res.files[0]?.fileName).toBe('Q3区域销售.xlsx');
    expect(res.files[0]?.sheets[0]?.rowCount).toBe(3);
    expect(res.files[0]?.sheets[0]?.columns.map((c) => c.name)).toEqual([
      '区域',
      '产品线',
      '实际营收',
      '订单数',
    ]);
    expect(res.files[2]?.sheets[0]?.previewRows[1]?.['产品线']).toBe(
      '智能硬件,旗舰',
    );
  });

  it('executes cross-table join, group aggregation, and derived pct_change accurately', async () => {
    const res = await service.queryWorkbooks(
      { userId: 'user-1', sessionId: 'sess-1' },
      {
        source: { fileName: 'Q3区域销售.xlsx' },
        join: {
          fileName: '区域预算目标.xlsx',
          leftKey: '区域',
          rightKey: '区域',
        },
        groupBy: ['区域'],
        aggregations: [
          { column: '实际营收', op: 'sum', alias: '总营收' },
          { column: '预算目标', op: 'max', alias: '预算目标' },
        ],
        derivedMetrics: [
          {
            alias: '超额完成率',
            formula: 'pct_change',
            numerator: '总营收',
            denominator: '预算目标',
          },
        ],
        sortBy: { column: '总营收', order: 'desc' },
      },
    );

    expect(res.totalMatchedRows).toBe(3);
    expect(res.rows).toEqual([
      { 区域: '华东', 总营收: 1000, 预算目标: 800, 超额完成率: 25 },
      { 区域: '华南', 总营收: 500, 预算目标: 500, 超额完成率: 0 },
    ]);
  });

  it('auto-retains single-valued joined columns under groupBy and computes pct, multiply, pct_of_total with selectColumns', async () => {
    const res = await service.queryWorkbooks(
      { userId: 'user-1', sessionId: 'sess-1' },
      {
        source: { fileName: 'Q3区域销售.xlsx' },
        join: {
          fileName: '区域预算目标.xlsx',
          leftKey: '区域',
          rightKey: '区域',
        },
        groupBy: ['区域'],
        aggregations: [{ column: '实际营收', op: 'sum', alias: '总营收' }],
        derivedMetrics: [
          {
            alias: '预算达成率',
            formula: 'pct',
            numerator: '总营收',
            denominator: '预算目标',
          },
          {
            alias: '营收占比',
            formula: 'pct_of_total',
            numerator: '总营收',
          },
          {
            alias: '估算净利',
            formula: 'multiply',
            numerator: '总营收',
            denominator: '预算达成率',
            scale: 0.001,
          },
        ],
        selectColumns: ['区域', '总营收', '预算目标', '预算达成率', '营收占比', '估算净利'],
        sortBy: { column: '总营收', order: 'desc' },
      },
    );

    expect(res.rows).toEqual([
      {
        区域: '华东',
        总营收: 1000,
        预算目标: 800,
        预算达成率: 125,
        营收占比: 66.6667,
        估算净利: 125,
      },
      {
        区域: '华南',
        总营收: 500,
        预算目标: 500,
        预算达成率: 100,
        营收占比: 33.3333,
        估算净利: 50,
      },
    ]);
  });

  it('rejects requests without user context', async () => {
    await expect(service.inspectWorkbooks({})).rejects.toThrow(
      BadRequestException,
    );
  });
});
