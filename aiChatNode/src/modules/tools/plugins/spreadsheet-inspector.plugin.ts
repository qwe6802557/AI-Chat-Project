import { Injectable } from '@nestjs/common';
import { SpreadsheetWorkspaceService } from '../services/spreadsheet-workspace.service';
import type {
  IToolPlugin,
  ToolExecutionContext,
  ToolExecutionResult,
  ToolMetadata,
} from '../types/tools.types';

/**
 * 表格结构探查插件：提取工作表名称、字段类型、空值统计与前几行样例
 */
@Injectable()
export class SpreadsheetInspectorPlugin implements IToolPlugin {
  readonly metadata: ToolMetadata = {
    id: 'inspect_spreadsheets',
    name: 'inspect_spreadsheets',
    title: '表格结构探查',
    description:
      '探查当前会话已上传的全部 Excel/CSV 表格结构，返回各文件的工作表名称、列名、字段类型、缺失值统计与前几行样例，用于数据分析前的摸底。',
    icon: 'table',
    category: 'data',
    supportsPresetMode: false,
    supportsFunctionCall: true,
    riskLevel: 'low',
    parametersSchema: {
      type: 'object',
      properties: {
        fileName: {
          type: 'string',
          description: '可选，按文件名筛选要探查的表格；不传则探查本会话全部表格',
        },
        sampleRows: {
          type: 'number',
          description: '每个工作表返回的样例行数（1~15，默认 5）',
        },
      },
      required: [],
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
      const result = await this.spreadsheetWorkspace.inspectWorkbooks(context, {
        fileName:
          typeof args.fileName === 'string' ? args.fileName.trim() : undefined,
        sampleRows:
          typeof args.sampleRows === 'number' ? args.sampleRows : undefined,
      });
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
          error instanceof Error ? error.message : '探查表格结构失败',
        durationMs: Date.now() - startTime,
      };
    }
  }
}
