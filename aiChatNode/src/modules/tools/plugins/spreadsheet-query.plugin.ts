import { Injectable } from '@nestjs/common';
import {
  SpreadsheetWorkspaceService,
  type SpreadsheetQueryInput,
} from '../services/spreadsheet-workspace.service';
import type {
  IToolPlugin,
  ToolExecutionContext,
  ToolExecutionResult,
  ToolMetadata,
} from '../types/tools.types';

/**
 * 跨表关联与聚合分析插件：提供确定性 Join、筛选、分组聚合与衍生比率计算
 */
@Injectable()
export class SpreadsheetQueryPlugin implements IToolPlugin {
  readonly metadata: ToolMetadata = {
    id: 'query_spreadsheets',
    name: 'query_spreadsheets',
    title: '多表聚合分析',
    description:
      '对已上传的 Excel/CSV 表格执行确定性跨表关联（join，分组聚合时自动保留组内唯一的右表维表列）、条件筛选（filters）、分组聚合（sum/avg/count/min/max/distinct_count）、衍生指标（ratio/pct/diff/pct_change/multiply/pct_of_total）及排序截断，确保所有统计数字 100% 精确。',
    icon: 'chart',
    category: 'data',
    supportsPresetMode: false,
    supportsFunctionCall: true,
    riskLevel: 'low',
    parametersSchema: {
      type: 'object',
      properties: {
        source: {
          type: 'object',
          description: '主数据源 { fileName: string, sheetName?: string }',
          properties: {
            fileName: { type: 'string' },
            sheetName: { type: 'string' },
          },
          required: ['fileName'],
        },
        join: {
          type: 'object',
          description: '可选，右表关联配置（用于跨多张表合并指标）',
          properties: {
            fileName: { type: 'string' },
            sheetName: { type: 'string' },
            leftKey: { type: 'string' },
            rightKey: { type: 'string' },
            type: { type: 'string', enum: ['left', 'inner'] },
          },
          required: ['fileName', 'leftKey', 'rightKey'],
        },
        filters: {
          type: 'array',
          description: '可选筛选条件数组',
          items: {
            type: 'object',
            properties: {
              column: { type: 'string' },
              op: {
                type: 'string',
                enum: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'contains', 'in'],
              },
              value: {},
            },
            required: ['column', 'op', 'value'],
          },
        },
        groupBy: {
          type: 'array',
          items: { type: 'string' },
          description: '分组字段列表',
        },
        aggregations: {
          type: 'array',
          description: '聚合计算字段列表',
          items: {
            type: 'object',
            properties: {
              column: { type: 'string' },
              op: {
                type: 'string',
                enum: ['sum', 'avg', 'count', 'min', 'max', 'distinct_count'],
              },
              alias: { type: 'string' },
            },
            required: ['column', 'op'],
          },
        },
        derivedMetrics: {
          type: 'array',
          description:
            '基于聚合结果或关联维表列计算衍生指标：ratio(比值)、pct(百分比=num/den*100)、diff(差值)、pct_change(变化率%)、multiply(乘积=num*den*scale，计算毛利额时可设 scale: 0.01)、pct_of_total(占结果集总计百分比，无需 denominator)',
          items: {
            type: 'object',
            properties: {
              alias: { type: 'string' },
              formula: {
                type: 'string',
                enum: ['ratio', 'pct', 'diff', 'pct_change', 'multiply', 'pct_of_total'],
              },
              numerator: { type: 'string' },
              denominator: { type: 'string' },
              scale: { type: 'number', description: '仅 multiply 可选缩放系数（如百分率列乘积填 0.01）' },
            },
            required: ['alias', 'formula', 'numerator'],
          },
        },
        selectColumns: {
          type: 'array',
          items: { type: 'string' },
        },
        sortBy: {
          type: 'object',
          properties: {
            column: { type: 'string' },
            order: { type: 'string', enum: ['asc', 'desc'] },
          },
          required: ['column'],
        },
        limit: {
          type: 'number',
          description: '返回最大行数（默认 50，上限 200）',
        },
      },
      required: ['source'],
    },
  };

  constructor(
    private readonly spreadsheetWorkspace: SpreadsheetWorkspaceService,
  ) {}

  async execute(
    args: Record<string, any>,
    context?: ToolExecutionContext,
  ): Promise<ToolExecutionResult> {
    const startTime = Date.now();
    try {
      if (!args.source || typeof args.source.fileName !== 'string') {
        return {
          status: 'error',
          output: null,
          error: '必须提供 source.fileName 指定目标表格文件',
          durationMs: Date.now() - startTime,
        };
      }
      const query = args as unknown as SpreadsheetQueryInput;
      const result = await this.spreadsheetWorkspace.queryWorkbooks(
        context,
        query,
      );
      return {
        status: 'success',
        output: result,
        durationMs: Date.now() - startTime,
      };
    } catch (error: unknown) {
      return {
        status: 'error',
        output: null,
        error:
          error instanceof Error ? error.message : '执行多表聚合分析失败',
        durationMs: Date.now() - startTime,
      };
    }
  }
}
