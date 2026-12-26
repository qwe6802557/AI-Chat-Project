import fs from 'node:fs/promises'
import {
  decodeWorkspaceTextBuffer,
  encodeWorkspaceTextBuffer,
  looksLikeBinaryBuffer,
} from '../files/text-encoding.helper'
import { requireWorkspaceGuard, type ILocalTool } from './tool.interface'

export const editFileTool: ILocalTool = {
  name: 'edit_file',
  title: '精确编辑源码',
  readonly: false,
  definition: {
    type: 'function',
    function: {
      name: 'edit_file',
      description:
        '对工作区内已有文件执行精确块替换，修改前自动保存 Checkpoint 快照并生成 Diff。target 必须与文件当前文本完全匹配。',
      parameters: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: '相对工作区的文件路径',
          },
          target: {
            type: 'string',
            description: '文件中待替换的精确原始片段（含缩进与换行）',
          },
          replacement: {
            type: 'string',
            description: '替换后的新片段（传入空字符串表示删除该片段）',
          },
          replaceAll: {
            type: 'boolean',
            description: '是否替换全部命中项（默认 false，要求唯一匹配）',
          },
        },
        required: ['path', 'target', 'replacement'],
      },
    },
  },
  async execute(args, ctx) {
    const rawPath = String(args.path || '').trim()
    const target = String(args.target ?? '')
    const replacement = String(args.replacement ?? '')
    const replaceAll = Boolean(args.replaceAll)

    if (!target) {
      return {
        ok: false,
        summary: 'target 不能为空',
        content: 'edit_file 要求 target 非空；若需新建或整文件覆写请使用 write_file。',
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

    // 兼容 Windows CRLF 与 LF 换行符差异
    const usesCrlf = currentContent.includes('\r\n')
    const normalizedContent = currentContent.replace(/\r\n/g, '\n')
    const normalizedTarget = target.replace(/\r\n/g, '\n')
    const normalizedReplacement = replacement.replace(/\r\n/g, '\n')

    const matchPositions: number[] = []
    let searchFrom = 0
    while (true) {
      const idx = normalizedContent.indexOf(normalizedTarget, searchFrom)
      if (idx === -1) break
      matchPositions.push(idx)
      searchFrom = idx + normalizedTarget.length
    }

    if (matchPositions.length === 0) {
      const lines = normalizedContent.split('\n')
      const totalLines = lines.length
      // 根据 target 首个非空关键行定位最接近位置，附带附近 ±8 行上下文减少盲猜重试
      const firstAnchorLine = normalizedTarget
        .split('\n')
        .map((l) => l.trim())
        .find((l) => l.length >= 4)
      let nearbyHint = ''
      if (firstAnchorLine) {
        const probe = firstAnchorLine.slice(0, 60)
        const hitIdx = lines.findIndex((l) => l.includes(probe))
        if (hitIdx !== -1) {
          const from = Math.max(0, hitIdx - 8)
          const to = Math.min(totalLines, hitIdx + 12)
          const snippet = lines
            .slice(from, to)
            .map((l, i) => `${from + i + 1} | ${l.slice(0, 300)}`)
            .join('\n')
          nearbyHint = `\n\n最接近锚点（第 ${from + 1}-${to} 行）：\n${snippet}`
        }
      }
      return {
        ok: false,
        summary: `未找到目标片段 ${relativePath}`,
        content: `在 ${relativePath}（共 ${totalLines} 行）中未找到完全匹配的 target 片段，请核对最新源码后重试。${nearbyHint}`,
      }
    }

    if (!replaceAll && matchPositions.length > 1) {
      return {
        ok: false,
        summary: `命中 ${matchPositions.length} 处不唯一`,
        content: `target 在 ${relativePath} 中匹配到 ${matchPositions.length} 处，请补充更多前后上下文行以确保唯一匹配，或显式设置 replaceAll: true。`,
      }
    }

    const baseline = await ctx.checkpointService.captureBaseline(
      ctx.turnId,
      absolutePath,
      relativePath,
    )

    const updatedNormalized = replaceAll
      ? normalizedContent.split(normalizedTarget).join(normalizedReplacement)
      : normalizedContent.slice(0, matchPositions[0]) +
        normalizedReplacement +
        normalizedContent.slice(matchPositions[0] + normalizedTarget.length)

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

    return {
      ok: true,
      summary: `编辑 ${relativePath} (+${diffRecord.additions} / -${diffRecord.deletions})`,
      content: `已成功更新 ${relativePath}（+${diffRecord.additions} / -${diffRecord.deletions} 行，Checkpoint 已记录）。\n\n${diffRecord.patch.slice(0, 4000)}`,
      changedFilePath: relativePath,
      additions: diffRecord.additions,
      deletions: diffRecord.deletions,
    }
  },
}
