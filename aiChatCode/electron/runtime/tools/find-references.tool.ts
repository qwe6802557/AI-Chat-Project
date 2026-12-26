import { findSymbolReferences } from './code-navigation.helper'
import { requireWorkspaceGuard, type ILocalTool } from './tool.interface'

/**
 * 跨文件符号定义与引用定位工具：按词边界精准定位符号的定义处与全部调用点，按文件聚合展示影响面
 */
export const findReferencesTool: ILocalTool = {
  name: 'find_references',
  title: '定位符号定义与引用',
  readonly: true,
  definition: {
    type: 'function',
    function: {
      name: 'find_references',
      description:
        '按词边界在工作区内精准检索指定类、函数、接口或变量名，自动区分「定义处」与「引用/调用处（按文件聚合）」以便快速评估重构与修改影响面。',
      parameters: {
        type: 'object',
        properties: {
          symbol: {
            type: 'string',
            description: '要追踪的精确标识符名称（如 AgentLoopEngine 或 compactSessionHistory）',
          },
          path: {
            type: 'string',
            description: '限定检索的子目录（相对工作区，默认 "."）',
          },
          glob: {
            type: 'string',
            description: '可选文件通配过滤（如 "*.ts" 或 "*.vue"）',
          },
          maxResults: {
            type: 'number',
            description: '引用最大返回条数（默认 60，上限 120）',
          },
        },
        required: ['symbol'],
      },
    },
  },
  async execute(args, ctx) {
    const symbol = String(args.symbol || '').trim()
    if (!symbol) {
      return { ok: false, summary: 'symbol 不能为空', content: '请提供要检索的精确符号名称。' }
    }

    const guard = requireWorkspaceGuard(ctx)
    const relTarget = typeof args.path === 'string' && args.path.trim() ? args.path.trim() : '.'
    const glob = typeof args.glob === 'string' && args.glob.trim() ? args.glob.trim() : undefined
    const maxResults = typeof args.maxResults === 'number' ? args.maxResults : 60

    const { definitions, references } = await findSymbolReferences({
      guard,
      symbol,
      relTarget,
      glob,
      maxResults,
    })

    if (definitions.length === 0 && references.length === 0) {
      return {
        ok: true,
        summary: `"${symbol}" · 0 命中`,
        content: `工作区内未找到符号 "${symbol}" 的定义或引用。`,
      }
    }

    const sections: string[] = [
      `符号引用检索: \`${symbol}\`（定义 ${definitions.length} 处 · 引用 ${references.length} 处）`,
    ]

    if (definitions.length > 0) {
      sections.push(
        '\n### 定义位置',
        ...definitions.map((d) => `- ${d.relativePath}:${d.line} | ${d.preview}`),
      )
    }

    if (references.length > 0) {
      const grouped = new Map<string, Array<{ line: number; preview: string }>>()
      for (const ref of references) {
        const list = grouped.get(ref.relativePath) ?? []
        list.push({ line: ref.line, preview: ref.preview })
        grouped.set(ref.relativePath, list)
      }
      sections.push('\n### 引用位置（按文件聚合）')
      for (const [file, items] of grouped.entries()) {
        sections.push(`- ${file} (${items.length} 处)`)
        for (const item of items.slice(0, 10)) {
          sections.push(`  - L${item.line}: ${item.preview}`)
        }
        if (items.length > 10) {
          sections.push(`  - ... 其余 ${items.length - 10} 处略`)
        }
      }
    }

    return {
      ok: true,
      summary: `"${symbol}" · ${definitions.length} 定义 / ${references.length} 引用`,
      content: sections.join('\n'),
    }
  },
}
