import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CheckpointService } from '../checkpoint/checkpoint.service'
import {
  decodeWorkspaceTextBuffer,
  encodeWorkspaceTextBuffer,
} from '../files/text-encoding.helper'
import { WorkspaceGuard } from '../security/workspace-guard'
import { TerminalManagerService } from '../terminal/terminal-manager.service'
import { editFileTool } from '../tools/edit-file.tool'
import { listDirTool } from '../tools/list-dir.tool'
import { readFileTool } from '../tools/read-file.tool'
import { writeFileTool } from '../tools/write-file.tool'
import {
  buildDirectoryTree,
  listWorkspaceFiles,
  searchWorkspaceText,
} from '../workspace-fs.helpers'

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

  it('无损读写 GB18030 中文遗留文件并支持 Checkpoint 字节级回滚', async () => {
    const gbkOriginalText = "-- 中文遗留注释\r\nSELECT '测试数据' AS label;\r\n"
    const gbkOriginalBuf = encodeWorkspaceTextBuffer(gbkOriginalText, 'gb18030')
    const sqlPath = path.join(tmpRoot, 'src', 'legacy.sql')
    await fs.writeFile(sqlPath, gbkOriginalBuf)

    const guard = new WorkspaceGuard(tmpRoot)
    const checkpoint = new CheckpointService()
    const ctx = {
      turnId: 'turn_gbk',
      workspaceGuard: guard,
      checkpointService: checkpoint,
      terminalManager: new TerminalManagerService(),
      abortSignal: new AbortController().signal,
    }

    const readRes = await readFileTool.execute({ path: 'src/legacy.sql' }, ctx)
    expect(readRes.ok).toBe(true)
    expect(readRes.content).toContain('-- 中文遗留注释')
    expect(readRes.content).toContain('GB18030')
    expect(readRes.content).not.toContain('\uFFFD')

    const editRes = await editFileTool.execute(
      {
        path: 'src/legacy.sql',
        target: "'测试数据'",
        replacement: "'更新后数据'",
      },
      ctx,
    )
    expect(editRes.ok).toBe(true)
    const editedRaw = await fs.readFile(sqlPath)
    const editedDecoded = decodeWorkspaceTextBuffer(editedRaw)
    expect(editedDecoded.encoding).toBe('gb18030')
    expect(editedDecoded.text).toContain("'更新后数据'")
    expect(editedDecoded.text).not.toContain('\uFFFD')

    await checkpoint.revertFile('turn_gbk', 'src/legacy.sql')
    const revertedRaw = await fs.readFile(sqlPath)
    expect(revertedRaw.equals(gbkOriginalBuf)).toBe(true)
  })

  it('Windows 下非交互命令输出中文无乱码', async () => {
    if (process.platform !== 'win32') return
    const terminalManager = new TerminalManagerService()
    const res = await terminalManager.execCommandOnce({
      command: 'Write-Output "中文命令输出测试_9527"',
      cwd: tmpRoot,
    })
    expect(res.exitCode).toBe(0)
    expect(res.output).toContain('中文命令输出测试_9527')
    expect(res.output).not.toContain('\uFFFD')
  })

  it('支持深层目录树懒加载标记、全仓文件/全文检索与嵌套子目录 .gitignore', async () => {
    const deepDir = path.join(tmpRoot, 'packages', 'web', 'src', 'views', 'Workbench', 'components')
    await fs.mkdir(deepDir, { recursive: true })
    await fs.writeFile(
      path.join(deepDir, 'DeepFeature.vue'),
      '<template><div>DEEP_LEVEL_7_MARKER</div></template>\n',
      'utf8',
    )
    await fs.writeFile(
      path.join(tmpRoot, 'packages', 'web', '.gitignore'),
      'sub-ignored.tmp\n',
      'utf8',
    )
    await fs.writeFile(path.join(tmpRoot, 'packages', 'web', 'sub-ignored.tmp'), 'skip me\n', 'utf8')

    const guard = new WorkspaceGuard(tmpRoot)
    const tree = await buildDirectoryTree(tmpRoot, tmpRoot, 1, 3)
    const pkgNode = tree.find((n) => n.name === 'packages')
    const webNode = pkgNode?.children?.find((n) => n.name === 'web')
    const srcNode = webNode?.children?.find((n) => n.name === 'src')
    expect(srcNode?.hasChildren).toBe(true)
    expect(srcNode?.children).toBeUndefined()

    const allFiles = await listWorkspaceFiles(guard)
    expect(allFiles).toContain('packages/web/src/views/Workbench/components/DeepFeature.vue')
    expect(allFiles).not.toContain('packages/web/sub-ignored.tmp')

    const hits = await searchWorkspaceText(guard, 'DEEP_LEVEL_7_MARKER', 10)
    expect(hits.some((h) => h.relativePath.endsWith('DeepFeature.vue'))).toBe(true)

    const listRes = await listDirTool.execute(
      { path: 'packages/web', maxDepth: 2 },
      {
        turnId: 'turn_ig',
        workspaceGuard: guard,
        checkpointService: new CheckpointService(),
        terminalManager: new TerminalManagerService(),
        abortSignal: new AbortController().signal,
      },
    )
    expect(listRes.ok).toBe(true)
    expect(listRes.content).not.toContain('sub-ignored.tmp')
  })

  it('跨重启支持 getDiffsForTurns 批量水合、0 字节精确回滚与 >4MB 大文件原子拒写保护', async () => {
    const persistDir = path.join(tmpRoot, '.checkpoints')
    const hugePath = path.join(tmpRoot, 'src', 'huge.txt')
    const emptyPath = path.join(tmpRoot, 'src', 'empty.txt')
    const hugeOriginal = Buffer.alloc(4 * 1024 * 1024 + 1024, 'A')
    await fs.writeFile(hugePath, hugeOriginal)
    await fs.writeFile(emptyPath, Buffer.alloc(0))

    const writer = new CheckpointService(persistDir)
    const emptyBase = await writer.captureBaseline('turn_empty', emptyPath, 'src/empty.txt')
    await fs.writeFile(emptyPath, 'filled-content\n', 'utf8')
    writer.recordDiff('turn_empty', emptyBase, 'filled-content\n')

    const hugeBase = await writer.captureBaseline('turn_huge', hugePath, 'src/huge.txt')
    const hugeModified = Buffer.concat([hugeOriginal, Buffer.from('\nTAIL')])
    await fs.writeFile(hugePath, hugeModified)
    writer.recordDiff('turn_huge', hugeBase, 'updated-huge-preview')

    // 同时记录同轮次另一小文件，验证 revertTurn 整轮原子预检不会产生半回滚
    const companionPath = path.join(tmpRoot, 'src', 'math.ts')
    const companionBase = await writer.captureBaseline('turn_huge', companionPath, 'src/math.ts')
    await fs.writeFile(companionPath, 'export const changed = true\n', 'utf8')
    writer.recordDiff('turn_huge', companionBase, 'export const changed = true\n')

    await writer.flush()

    const reader = new CheckpointService(persistDir)
    const hydrated = await reader.getDiffsForTurns(['turn_huge', 'turn_empty', 'turn_missing', 'turn_huge'])
    expect(hydrated.map((item) => `${item.turnId}:${item.relativePath}`)).toEqual([
      'turn_huge:src/huge.txt',
      'turn_huge:src/math.ts',
      'turn_empty:src/empty.txt',
    ])

    await expect(reader.revertFile('turn_huge', 'src/huge.txt')).rejects.toThrow('超过 4MB')
    const afterRejectHuge = await fs.readFile(hugePath)
    expect(afterRejectHuge.byteLength).toBe(hugeModified.byteLength)

    await expect(reader.revertTurn('turn_huge')).rejects.toThrow('超过 4MB')
    const companionAfterReject = await fs.readFile(companionPath, 'utf8')
    expect(companionAfterReject).toBe('export const changed = true\n')

    await reader.revertFile('turn_empty', 'src/empty.txt')
    const restoredEmpty = await fs.readFile(emptyPath)
    expect(restoredEmpty.byteLength).toBe(0)
  })

  it('兼容识别 v0.3.1 历史落盘的超 4MB 省略条目并拒绝覆盖为 0 字节', async () => {
    const persistDir = path.join(tmpRoot, '.checkpoints-legacy')
    await fs.mkdir(persistDir, { recursive: true })
    const legacyTarget = path.join(tmpRoot, 'src', 'legacy-big.bin')
    const originalData = Buffer.from('KEEP_ME_INTACT')
    await fs.writeFile(legacyTarget, originalData)

    await fs.writeFile(
      path.join(persistDir, 'turn_legacy.json'),
      JSON.stringify({
        turnId: 'turn_legacy',
        updatedAt: Date.now(),
        baselines: [
          {
            filePath: legacyTarget,
            relativePath: 'src/legacy-big.bin',
            existedBefore: true,
            contentBefore: '',
            encodingBefore: 'utf-8',
            rawBytesBeforeBase64: null,
          },
        ],
        diffs: [],
      }),
      'utf8',
    )

    const reader = new CheckpointService(persistDir)
    await expect(reader.revertFile('turn_legacy', 'src/legacy-big.bin')).rejects.toThrow('超过 4MB')
    expect((await fs.readFile(legacyTarget)).equals(originalData)).toBe(true)
  })
})
