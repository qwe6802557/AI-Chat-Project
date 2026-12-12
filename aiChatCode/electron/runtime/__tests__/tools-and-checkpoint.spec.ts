import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CheckpointService } from '../checkpoint/checkpoint.service'
import { WorkspaceGuard } from '../security/workspace-guard'
import { TerminalManagerService } from '../terminal/terminal-manager.service'
import { editFileTool } from '../tools/edit-file.tool'
import { listDirTool } from '../tools/list-dir.tool'
import { readFileTool } from '../tools/read-file.tool'
import { writeFileTool } from '../tools/write-file.tool'

describe('Local Coding Tools & CheckpointService', () => {
  let tmpRoot = ''

  beforeEach(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'erj-tools-'))
    await fs.mkdir(path.join(tmpRoot, 'src'), { recursive: true })
    await fs.writeFile(
      path.join(tmpRoot, 'src', 'math.ts'),
      'export function add(a: number, b: number) {\n  return a + b\n}\n',
      'utf8',
    )
  })

  afterEach(async () => {
    if (tmpRoot) {
      await fs.rm(tmpRoot, { recursive: true, force: true })
    }
  })

  it('完成目录浏览、行号读取、精准编辑、新建文件与 Checkpoint 整轮无损回滚', async () => {
    const guard = new WorkspaceGuard(tmpRoot)
    const checkpoint = new CheckpointService()
    const terminalManager = new TerminalManagerService()
    const changedDiffs: string[] = []
    const ctx = {
      turnId: 'turn_1',
      workspaceGuard: guard,
      checkpointService: checkpoint,
      terminalManager,
      abortSignal: new AbortController().signal,
      onFileChanged: (d: { relativePath: string }) => changedDiffs.push(d.relativePath),
    }

    const listRes = await listDirTool.execute({ path: '.' }, ctx)
    expect(listRes.ok).toBe(true)
    expect(listRes.content).toContain('src/math.ts')

    const readRes = await readFileTool.execute({ path: 'src/math.ts', startLine: 1, endLine: 10 }, ctx)
    expect(readRes.ok).toBe(true)
    expect(readRes.content).toContain('2 |   return a + b')

    const editRes = await editFileTool.execute(
      {
        path: 'src/math.ts',
        target: 'return a + b',
        replacement: 'return a + b + 1',
      },
      ctx,
    )
    expect(editRes.ok).toBe(true)
    expect(editRes.additions).toBeGreaterThan(0)

    const writeRes = await writeFileTool.execute(
      {
        path: 'src/extra.ts',
        content: 'export const version = 1\n',
      },
      ctx,
    )
    expect(writeRes.ok).toBe(true)
    expect(changedDiffs).toEqual(['src/math.ts', 'src/extra.ts'])

    const reverted = await checkpoint.revertTurn('turn_1')
    expect(reverted.sort()).toEqual(['src/extra.ts', 'src/math.ts'])

    const restoredMath = await fs.readFile(path.join(tmpRoot, 'src', 'math.ts'), 'utf8')
    expect(restoredMath).toContain('return a + b\n')
    await expect(fs.access(path.join(tmpRoot, 'src', 'extra.ts'))).rejects.toThrow()
  })
})
