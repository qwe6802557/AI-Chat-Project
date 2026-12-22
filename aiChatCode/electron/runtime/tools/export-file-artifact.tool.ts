import type { ILocalTool } from './tool.interface'

const ALLOWED_FORMATS = new Set(['xlsx', 'csv', 'txt', 'md', 'json'])

/**
 * 将分析、清洗、汇总或转换后的数据结构化导出为可下载/可打开的本地文件产物
 */
export const exportFileArtifactTool: ILocalTool = {
  name: 'export_file_artifact',
  title: '导出处理文件',
  readonly: false,
  definition: {
    type: 'function',
    function: {
      name: 'export_file_artifact',
      description:
        '将处理后的数据或文档导出为本地文件（支持 xlsx 多工作表、带 UTF-8 BOM 防中文乱码的 csv、txt、md、json），并向用户展示可一键预览/打开/另存为的交付卡片。独立自由会话与项目会话均可用。',
      parameters: {
        type: 'object',
        properties: {
          fileName: {
            type: 'string',
            description: '输出文件名（如 "销售汇总报表.xlsx" 或 "错误日志提取.csv"）',
          },
          format: {
            type: 'string',
            enum: ['xlsx', 'csv', 'txt', 'md', 'json'],
            description: '输出文件格式',
          },
          sheets: {
            type: 'array',
            description: '导出 xlsx（或结构化 csv）时的工作表列表',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string', description: '工作表名称（如 "汇总"）' },
                headers: {
                  type: 'array',
                  items: { type: 'string' },
                  description: '表头列名数组',
                },
                rows: {
                  type: 'array',
                  items: {
                    type: 'array',
                    items: { type: 'string' },
                  },
                  description: '二维数据行数组（数字、字符串均可）',
                },
              },
              required: ['name', 'headers', 'rows'],
            },
          },
          content: {
            type: 'string',
            description: '导出 txt / md / json 或纯文本 csv 时的完整正文内容',
          },
          workspaceRelativePath: {
            type: 'string',
            description: '可选：仅在已关联本地工作区且用户明确要求写入项目目录时填写相对路径；默认输出至会话产物目录',
          },
        },
        required: ['fileName', 'format'],
      },
    },
  },
  async execute(args, ctx) {
    if (!ctx.fileAttachmentService) {
      return {
        ok: false,
        summary: '文件产物导出服务未就绪',
        content: '当前运行环境不支持导出文件产物。',
      }
    }
    const fileName = String(args.fileName || '').trim()
    const format = String(args.format || '').trim().toLowerCase()
    if (!fileName || !ALLOWED_FORMATS.has(format)) {
      return {
        ok: false,
        summary: '导出参数不合法',
        content: '请提供合法的 fileName 与 format（仅支持 xlsx/csv/txt/md/json）。',
      }
    }

    const sheets = Array.isArray(args.sheets)
      ? args.sheets
          .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
          .map((item) => ({
            name: String(item.name || 'Sheet1'),
            headers: Array.isArray(item.headers) ? item.headers.map((h) => String(h ?? '')) : [],
            rows: Array.isArray(item.rows)
              ? item.rows.map((r) =>
                  Array.isArray(r)
                    ? r.map((cell) =>
                        cell === null || cell === undefined
                          ? ''
                          : typeof cell === 'number' || typeof cell === 'boolean'
                            ? cell
                            : String(cell),
                      )
                    : [String(r ?? '')],
                )
              : [],
          }))
      : undefined

    const artifact = await ctx.fileAttachmentService.exportArtifact({
      fileName,
      format: format as 'xlsx' | 'csv' | 'txt' | 'md' | 'json',
      content: typeof args.content === 'string' ? args.content : undefined,
      sheets,
      workspaceRelativePath:
        typeof args.workspaceRelativePath === 'string' && args.workspaceRelativePath.trim()
          ? args.workspaceRelativePath.trim()
          : undefined,
    })

    ctx.onArtifactCreated?.(artifact)

    const locationNote = artifact.relativePath
      ? `工作区路径：${artifact.relativePath}（绝对路径：${artifact.absolutePath}）`
      : `已保存至会话产物目录（${artifact.absolutePath}），消息下方已渲染一键打开与另存为卡片`

    return {
      ok: true,
      summary: `已生成 ${artifact.name}（${artifact.summaryLabel}）`,
      content: `成功导出文件：${artifact.name}\n规格：${artifact.summaryLabel}，大小 ${artifact.sizeBytes} bytes\n${locationNote}`,
      ...(artifact.relativePath ? { changedFilePath: artifact.relativePath } : {}),
    }
  },
}
