import fs from 'node:fs/promises'
import path from 'node:path'
import { encodeWorkspaceTextBuffer } from '../files/text-encoding.helper'
import { requireWorkspaceGuard, type ILocalTool } from './tool.interface'

export const writeFileTool: ILocalTool = {
  name: 'write_file',
  title: '写入或新建文件',
  readonly: false,
  definition: {
    type: 'function',
    function: {
      name: 'write_file',
      description:
        '在工作区内新建文件或整文件写入内容（自动创建缺失父目录并记录 Checkpoint 快照）。对已有大文件建议优先使用 edit_file。',
      parameters: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: '相对工作区的目标文件路径',
          },
          content: {
            type: 'string',
            description: '完整文件内容',
          },
        },
        required: ['path', 'content'],
      },
    },
  },
  async execute(args, ctx) {
    const rawPath = String(args.path || '').trim()
    const content = String(args.content ?? '')
    const { absolutePath, relativePath } = requireWorkspaceGuard(ctx).resolveSafePath(rawPath)

    const baseline = await ctx.checkpointService.captureBaseline(
      ctx.turnId,
      absolutePath,
      relativePath,
    )

    const targetEncoding = baseline.existedBefore ? baseline.encodingBefore : 'utf-8'
    await fs.mkdir(path.dirname(absolutePath), { recursive: true })
    await fs.writeFile(
      absolutePath,
      encodeWorkspaceTextBuffer(content, targetEncoding),
    )

    const diffRecord = ctx.checkpointService.recordDiff(
      ctx.turnId,
      baseline,
      content,
    )
    ctx.onFileChanged?.(diffRecord)

    const verb = baseline.existedBefore ? '覆写' : '新建'
    return {
      ok: true,
      summary: `${verb} ${relativePath} (+${diffRecord.additions} / -${diffRecord.deletions})`,
      content: `已${verb} ${relativePath}（+${diffRecord.additions} / -${diffRecord.deletions} 行，Checkpoint 已记录）。`,
      changedFilePath: relativePath,
      additions: diffRecord.additions,
      deletions: diffRecord.deletions,
    }
  },
}
