import fs from 'node:fs/promises'
import {
  decodeWorkspaceTextBuffer,
  encodeWorkspaceTextBuffer,
  looksLikeBinaryBuffer,
} from '../files/text-encoding.helper'
import { requireWorkspaceGuard, type ILocalTool } from './tool.interface'

interface EditHunkInput {
  target: string
  replacement: string
  replaceAll?: boolean
}

interface ResolvedSpanReplacement {
  start: number
  end: number
  replacement: string
  hunkIndex: number
}

function buildNearbyAnchorHint(normalizedContent: string, normalizedTarget: string): string {
  const lines = normalizedContent.split('\n')
  const totalLines = lines.length
  const firstAnchorLine = normalizedTarget
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l.length >= 4)
  if (!firstAnchorLine) return ''
  const probe = firstAnchorLine.slice(0, 60)
  const hitIdx = lines.findIndex((l) => l.includes(probe))
  if (hitIdx === -1) return ''
  const from = Math.max(0, hitIdx - 8)
  const to = Math.min(totalLines, hitIdx + 12)
  const snippet = lines
    .slice(from, to)
    .map((l, i) => `${from + i + 1} | ${l.slice(0, 300)}`)
    .join('\n')
  return `\n最接近锚点（第 ${from + 1}-${to} 行）：\n${snippet}`
}

function normalizeEditHunks(args: Record<string, unknown>): EditHunkInput[] | null {
  if (Array.isArray(args.edits) && args.edits.length > 0) {
    return args.edits.map((item) => {
      const rec = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>
      return {
        target: String(rec.target ?? ''),
        replacement: String(rec.replacement ?? ''),
        replaceAll: Boolean(rec.replaceAll),
      }
    })
  }
  if (args.target !== undefined || args.replacement !== undefined) {
    return [
      {
        target: String(args.target ?? ''),
        replacement: String(args.replacement ?? ''),
        replaceAll: Boolean(args.replaceAll),
      },
    ]
  }
  return null
}

export const editFileTool: ILocalTool = {
  name: 'edit_file',
  title: '精确编辑源码',
  readonly: false,
  definition: {
    type: 'function',
    function: {
      name: 'edit_file',
      description:
        '对工作区内已有文件执行单处或多处原子块替换（修改前自动保存 Checkpoint 快照并生成 Diff）。改一处传 target+replacement；改同文件多处优先传 edits 数组一次原子完成（任一块失配则零写入并上报全部失配位置）。',
      parameters: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: '相对工作区的文件路径',
          },
          target: {
            type: 'string',
            description: '单处替换时待替换的精确原始片段（含缩进与换行）',
          },
          replacement: {
            type: 'string',
            description: '单处替换后的新片段（传入空字符串表示删除该片段）',
          },
          replaceAll: {
            type: 'boolean',
            description: '单处替换时是否替换全部命中项（默认 false，要求唯一匹配）',
          },
          edits: {
            type: 'array',
            description: '同文件原子多块替换数组（全部基于原始文件定位，互不重叠，全部校验通过再一次性写盘）',
            items: {
              type: 'object',
              properties: {
                target: { type: 'string', description: '待替换的精确原始片段' },
                replacement: { type: 'string', description: '替换后的新片段' },
                replaceAll: { type: 'boolean', description: '是否替换该 target 全部命中项' },
              },
              required: ['target', 'replacement'],
            },
          },
        },
        required: ['path'],
      },
    },
  },
  async execute(args, ctx) {
    const rawPath = String(args.path || '').trim()
    const hunks = normalizeEditHunks(args)

    if (!hunks || hunks.length === 0) {
      return {
        ok: false,
        summary: '缺少编辑内容',
        content: 'edit_file 要求提供 target+replacement 或非空的 edits 数组；若需新建或整文件覆写请使用 write_file。',
      }
    }

    for (let i = 0; i < hunks.length; i += 1) {
      if (!hunks[i].target) {
        return {
          ok: false,
          summary: 'target 不能为空',
          content:
            hunks.length > 1
              ? `edits[${i}].target 不能为空；若需新建或整文件覆写请使用 write_file。`
              : 'edit_file 要求 target 非空；若需新建或整文件覆写请使用 write_file。',
        }
      }
    }

    const { absolutePath, relativePath } = requireWorkspaceGuard(ctx).resolveSafePath(rawPath)
    let rawBuf: Buffer
    try {
      rawBuf = await fs.readFile(absolutePath)
    } catch {
      return {
        ok: false,
        summary: `文件不存在 ${relativePath}`,
        content: `目标文件 ${relativePath} 不存在，请先确认路径或改用 write_file 创建。`,
      }
    }

    if (looksLikeBinaryBuffer(rawBuf)) {
      return {
        ok: false,
        summary: `跳过二进制文件 ${relativePath}`,
        content: `目标文件 ${relativePath} 为二进制文件，禁止执行文本块替换。`,
      }
    }

    const { text: currentContent, encoding } = decodeWorkspaceTextBuffer(rawBuf)
    const usesCrlf = currentContent.includes('\r\n')
    const normalizedContent = currentContent.replace(/\r\n/g, '\n')
    const totalLines = normalizedContent.split('\n').length

    // 预检全部 hunk 命中位置与重叠情况，任意失败零写盘并一次性汇总上报
    const spans: ResolvedSpanReplacement[] = []
    const errors: string[] = []

    for (let hunkIndex = 0; hunkIndex < hunks.length; hunkIndex += 1) {
      const hunk = hunks[hunkIndex]
      const normalizedTarget = hunk.target.replace(/\r\n/g, '\n')
      const normalizedReplacement = hunk.replacement.replace(/\r\n/g, '\n')

      const matchPositions: number[] = []
      let searchFrom = 0
      while (true) {
        const idx = normalizedContent.indexOf(normalizedTarget, searchFrom)
        if (idx === -1) break
        matchPositions.push(idx)
        searchFrom = idx + normalizedTarget.length
      }

      const prefix = hunks.length > 1 ? `edits[${hunkIndex}]: ` : ''
      if (matchPositions.length === 0) {
        const nearbyHint = buildNearbyAnchorHint(normalizedContent, normalizedTarget)
        errors.push(
          `${prefix}在 ${relativePath}（共 ${totalLines} 行）中未找到完全匹配的 target 片段，请核对最新源码后重试。${nearbyHint}`,
        )
        continue
      }

      if (!hunk.replaceAll && matchPositions.length > 1) {
        errors.push(
          `${prefix}target 在 ${relativePath} 中匹配到 ${matchPositions.length} 处，请补充更多前后上下文行以确保唯一匹配，或显式设置 replaceAll: true。`,
        )
        continue
      }

      for (const pos of matchPositions) {
        spans.push({
          start: pos,
          end: pos + normalizedTarget.length,
          replacement: normalizedReplacement,
          hunkIndex,
        })
      }
    }

    if (errors.length > 0) {
      return {
        ok: false,
        summary:
          hunks.length > 1
            ? `批量编辑校验失败 (${errors.length}/${hunks.length} 块) ${relativePath}`
            : errors[0].includes('匹配到')
              ? `命中多处不唯一 ${relativePath}`
              : `未找到目标片段 ${relativePath}`,
        content: errors.join('\n\n'),
      }
    }

    // 校验多块替换区间是否存在重叠，防止同一段源码被两个 hunk 互相踩踏
    spans.sort((a, b) => a.start - b.start)
    for (let i = 1; i < spans.length; i += 1) {
      if (spans[i].start < spans[i - 1].end) {
        return {
          ok: false,
          summary: `多块编辑区间重叠 ${relativePath}`,
          content: `edits[${spans[i - 1].hunkIndex}] 与 edits[${spans[i].hunkIndex}] 匹配的源码区间存在重叠，已拒绝写入磁盘，请合并为单个编辑块后重试。`,
        }
      }
    }

    const baseline = await ctx.checkpointService.captureBaseline(
      ctx.turnId,
      absolutePath,
      relativePath,
    )

    // 按偏移倒序一次性应用全部替换，保持前序下标稳定
    let updatedNormalized = normalizedContent
    for (let i = spans.length - 1; i >= 0; i -= 1) {
      const span = spans[i]
      updatedNormalized =
        updatedNormalized.slice(0, span.start) +
        span.replacement +
        updatedNormalized.slice(span.end)
    }

    const finalContent = usesCrlf
      ? updatedNormalized.replace(/\n/g, '\r\n')
      : updatedNormalized

    await fs.writeFile(
      absolutePath,
      encodeWorkspaceTextBuffer(finalContent, encoding),
    )
    const diffRecord = ctx.checkpointService.recordDiff(
      ctx.turnId,
      baseline,
      finalContent,
    )
    ctx.onFileChanged?.(diffRecord)

    const hunkNote = hunks.length > 1 ? ` · 共应用 ${hunks.length} 处原子替换` : ''
    return {
      ok: true,
      summary: `编辑 ${relativePath} (+${diffRecord.additions} / -${diffRecord.deletions})${hunkNote}`,
      content: `已成功更新 ${relativePath}（+${diffRecord.additions} / -${diffRecord.deletions} 行${hunkNote}，Checkpoint 已记录）。\n\n${diffRecord.patch.slice(0, 4000)}`,
      changedFilePath: relativePath,
      additions: diffRecord.additions,
      deletions: diffRecord.deletions,
    }
  },
}
