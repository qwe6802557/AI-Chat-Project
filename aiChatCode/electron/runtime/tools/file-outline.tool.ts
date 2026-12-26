import fs from 'node:fs/promises'
import {
  decodeWorkspaceTextBuffer,
  looksLikeBinaryBuffer,
} from '../files/text-encoding.helper'
import { extractFileOutline } from './code-navigation.helper'
import { requireWorkspaceGuard, type ILocalTool } from './tool.interface'

/**
 * 源码文件语义大纲提取工具：在读取大文件前以极少 Token 定位类、接口、函数、方法及精确行号区间
 */
export const fileOutlineTool: ILocalTool = {
  name: 'file_outline',
  title: '提取文件符号大纲',
  readonly: true,
  definition: {
    type: 'function',
    function: {
      name: 'file_outline',
      description:
        '提取单个源码文件的符号结构大纲（类、接口、类型、函数、方法及其起止行号和签名）。阅读超过 300 行的大文件前建议先调用本工具定位目标区间，再用 read_file 精准读取。',
      parameters: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: '相对工作区的文件路径',
          },
          includePrivate: {
            type: 'boolean',
            description: '是否包含类私有方法与非导出顶层变量（默认 true）',
          },
          maxSymbols: {
            type: 'number',
            description: '最多返回的符号数量（默认 120，上限 200）',
          },
        },
        required: ['path'],
      },
    },
  },
  async execute(args, ctx) {
    const rawPath = String(args.path || '').trim()
    const guard = requireWorkspaceGuard(ctx)
    const { absolutePath, relativePath } = guard.resolveSafePath(rawPath)

    const buf = await fs.readFile(absolutePath)
    if (looksLikeBinaryBuffer(buf)) {
      return {
        ok: false,
        summary: `跳过二进制文件 ${relativePath}`,
        content: `文件 ${relativePath} 为二进制文件，无法提取符号大纲。`,
      }
    }

    const { text } = decodeWorkspaceTextBuffer(buf)
    const outline = extractFileOutline({
      relativePath,
      workspaceRoot: guard.getRoot(),
      content: text,
      includePrivate: args.includePrivate !== false,
      maxSymbols: typeof args.maxSymbols === 'number' ? args.maxSymbols : undefined,
    })

    if (outline.symbols.length === 0) {
      return {
        ok: true,
        summary: `${relativePath} · 未检测到顶层符号`,
        content: `文件: ${relativePath}（共 ${outline.totalLines} 行，引擎: ${outline.engine}）未检测到结构化符号，请直接调用 read_file 查看。`,
      }
    }

    const lines = outline.symbols.map((sym) => {
      const range =
        sym.endLine > sym.startLine ? `L${sym.startLine}-${sym.endLine}` : `L${sym.startLine}`
      const expTag = sym.exported ? 'export ' : ''
      const sig = sym.signature ? ` ${sym.signature}` : ''
      const indent = sym.parent ? '  ' : ''
      return `${indent}- [${range}] ${expTag}${sym.kind} ${sym.name}${sig}`
    })

    return {
      ok: true,
      summary: `${relativePath} · ${outline.symbols.length} 个符号 (${outline.totalLines} 行)`,
      content: `文件大纲: ${relativePath}（共 ${outline.totalLines} 行，解析引擎: ${outline.engine}，提取 ${outline.symbols.length} 项）\n${lines.join('\n')}`,
    }
  },
}
