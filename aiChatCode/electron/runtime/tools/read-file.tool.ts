import fs from 'node:fs/promises'
import {
  decodeWorkspaceTextBuffer,
  looksLikeBinaryBuffer,
} from '../files/text-encoding.helper'
import { requireWorkspaceGuard, type ILocalTool } from './tool.interface'

const MAX_READ_LINES = 400
const DEFAULT_READ_LINES = 250
const MAX_READ_BYTES = 32 * 1024
/** 单行最大字符护栏，防止读取 minified JS/JSON 单行瞬间耗尽整个字节预算 */
const MAX_SINGLE_LINE_CHARS = 2_000

export const readFileTool: ILocalTool = {
  name: 'read_file',
  title: '读取源码文件',
  readonly: true,
  definition: {
    type: 'function',
    function: {
      name: 'read_file',
      description:
        '按行范围读取工作区内的文本/代码文件，返回带 1-based 行号的内容。单次最多读取 400 行或 32 KB。',
      parameters: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: '相对工作区的文件路径',
          },
          startLine: {
            type: 'number',
            description: '起始行号（1-based，默认 1）',
          },
          endLine: {
            type: 'number',
            description: '结束行号（1-based，含该行；默认 startLine + 249）',
          },
        },
        required: ['path'],
      },
    },
  },
  async execute(args, ctx) {
    const rawPath = String(args.path || '').trim()
    const { absolutePath, relativePath } = requireWorkspaceGuard(ctx).resolveSafePath(rawPath)

    const buf = await fs.readFile(absolutePath)
    if (ctx.fileAttachmentService?.isStructuredDocumentPath(relativePath)) {
      const startLine = args.startLine !== undefined ? Math.trunc(Number(args.startLine)) : undefined
      const endLine = args.endLine !== undefined ? Math.trunc(Number(args.endLine)) : undefined
      const parsed = await ctx.fileAttachmentService.readStructuredWorkspaceDocument(
        absolutePath,
        relativePath,
        { startLine, endLine },
      )
      return {
        ok: true,
        summary: parsed.summary,
        content: parsed.content,
      }
    }
    if (looksLikeBinaryBuffer(buf)) {
      return {
        ok: false,
        summary: `跳过二进制文件 ${relativePath}`,
        content: `文件 ${relativePath} 为二进制文件（${buf.length} bytes），不支持按文本读取。`,
      }
    }

    const { text, encoding } = decodeWorkspaceTextBuffer(buf)
    const allLines = text.split(/\r?\n/)
    const totalLines = allLines.length

    const startLine = Math.max(1, Math.trunc(Number(args.startLine ?? 1)))
    const requestedEnd =
      args.endLine !== undefined
        ? Math.trunc(Number(args.endLine))
        : startLine + DEFAULT_READ_LINES - 1
    const endLine = Math.min(
      totalLines,
      Math.max(startLine, Math.min(requestedEnd, startLine + MAX_READ_LINES - 1)),
    )

    const outputLines: string[] = []
    let byteCount = 0
    let actualEnd = startLine - 1
    let byteTruncated = false

    for (let lineNo = startLine; lineNo <= endLine; lineNo += 1) {
      const rawLine = allLines[lineNo - 1] ?? ''
      const displayLine =
        rawLine.length > MAX_SINGLE_LINE_CHARS
          ? `${rawLine.slice(0, MAX_SINGLE_LINE_CHARS)} ... [单行共 ${rawLine.length} 字符，已截断]`
          : rawLine
      const formatted = `${lineNo} | ${displayLine}`
      const lineBytes = Buffer.byteLength(formatted, 'utf8') + 1
      if (byteCount + lineBytes > MAX_READ_BYTES && outputLines.length > 0) {
        byteTruncated = true
        break
      }
      outputLines.push(formatted)
      byteCount += lineBytes
      actualEnd = lineNo
    }

    const encodingTag = encoding !== 'utf-8' ? `，编码 ${encoding.toUpperCase()}` : ''
    const meta = `文件: ${relativePath}（显示第 ${startLine}-${actualEnd} 行 / 共 ${totalLines} 行${encodingTag}${byteTruncated ? '，已触发 32KB 字节截断' : ''}）`
    return {
      ok: true,
      summary: `${relativePath} L${startLine}-${actualEnd}`,
      content: `${meta}\n${outputLines.join('\n')}`,
    }
  },
}
