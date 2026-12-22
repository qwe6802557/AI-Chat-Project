import type { ILocalTool } from './tool.interface'

/**
 * 按需分页/过滤/统计深读会话内用户上传的本地附件文件（支持 xlsx/xls/csv/pdf/docx/pptx/txt/代码等）
 */
export const readAttachmentFileTool: ILocalTool = {
  name: 'read_attachment_file',
  title: '读取附件文件',
  readonly: true,
  definition: {
    type: 'function',
    function: {
      name: 'read_attachment_file',
      description:
        '按需分片读取本会话中用户上传的本地附件（支持 .xlsx/.xls/.csv/.tsv 表格分页、列筛选、关键词检索与数值列聚合统计；.pdf/.pptx 按页切片；.docx/.txt/.log/.json/源码按行分页或检索）。',
      parameters: {
        type: 'object',
        properties: {
          fileId: {
            type: 'string',
            description: '附件唯一 ID（或文件名），取自上下文中的 <attached_file id="...">',
          },
          sheet: {
            type: 'string',
            description: '电子表格目标工作表名称（省略时读取首个工作表）',
          },
          startRow: {
            type: 'number',
            description: '电子表格起始 Excel 行号（1-based，第 1 行为表头，数据行默认从 2 开始）',
          },
          endRow: {
            type: 'number',
            description: '电子表格结束 Excel 行号（含该行，默认一次最多返回 80 行）',
          },
          columns: {
            type: 'array',
            items: { type: 'string' },
            description: '仅返回指定列名的列投影（可节省上下文并聚焦关键字段）',
          },
          summarizeColumn: {
            type: 'string',
            description: '对电子表格指定列名执行全量统计（总行数、非空、去重数、数值求和/均值/最值、高频值）',
          },
          startPage: {
            type: 'number',
            description: 'PDF / PPTX 起始页码（1-based）',
          },
          endPage: {
            type: 'number',
            description: 'PDF / PPTX 结束页码（含该页）',
          },
          startLine: {
            type: 'number',
            description: 'Word / 文本 / 日志 / 代码起始行号（1-based）',
          },
          endLine: {
            type: 'number',
            description: 'Word / 文本 / 日志 / 代码结束行号（含该行）',
          },
          query: {
            type: 'string',
            description: '关键词过滤（忽略大小写；表格按行筛选、PDF/PPT 按页筛选、文本按行筛选）',
          },
        },
        required: ['fileId'],
      },
    },
  },
  async execute(args, ctx) {
    if (!ctx.fileAttachmentService) {
      return {
        ok: false,
        summary: '本地附件解析服务未就绪',
        content: '当前运行环境不支持本地附件文件解析。',
      }
    }
    const fileId = String(args.fileId || '').trim()
    if (!fileId) {
      return {
        ok: false,
        summary: '缺少 fileId 参数',
        content: '请提供有效的 fileId（或附件文件名）。',
      }
    }
    const columns = Array.isArray(args.columns)
      ? args.columns.map((c) => String(c ?? '').trim()).filter(Boolean)
      : undefined
    return ctx.fileAttachmentService.readAttachmentSlice({
      fileId,
      sheet: typeof args.sheet === 'string' ? args.sheet : undefined,
      startRow: typeof args.startRow === 'number' ? args.startRow : undefined,
      endRow: typeof args.endRow === 'number' ? args.endRow : undefined,
      columns,
      summarizeColumn:
        typeof args.summarizeColumn === 'string' ? args.summarizeColumn : undefined,
      startPage: typeof args.startPage === 'number' ? args.startPage : undefined,
      endPage: typeof args.endPage === 'number' ? args.endPage : undefined,
      startLine: typeof args.startLine === 'number' ? args.startLine : undefined,
      endLine: typeof args.endLine === 'number' ? args.endLine : undefined,
      query: typeof args.query === 'string' ? args.query : undefined,
    })
  },
}
