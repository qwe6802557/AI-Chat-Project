import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { CheckpointService } from '../checkpoint/checkpoint.service'
import { execGit } from '../git/git-exec'
import { GitWorkspaceService } from '../git/git-workspace.service'

const tempDirs: string[] = []

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'erj-p2-'))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    await fs.rm(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe('Checkpoint 持久化落盘与 Git 提交拟稿上下文隔离', () => {
  it('重启新建 CheckpointService 实例后仍可字节无损回滚历史轮次', async () => {
    const root = await makeTempDir()
    const persistDir = path.join(root, 'checkpoints')
    const targetFile = path.join(root, 'legacy.txt')
    const rawOriginal = Buffer.from([0xc4, 0xe3, 0xba, 0xc3, 0x0d, 0x0a]) // GBK "你好\r\n"
    await fs.writeFile(targetFile, rawOriginal)

    const writer = new CheckpointService(persistDir)
    const baseline = await writer.captureBaseline('turn_persist_1', targetFile, 'legacy.txt')
    await fs.writeFile(targetFile, Buffer.from('overwritten', 'utf8'))
    writer.recordDiff('turn_persist_1', baseline, 'overwritten')
    await writer.flush()

    const readerAfterRestart = new CheckpointService(persistDir)
    const diffs = readerAfterRestart.getTurnDiffs('turn_persist_1')
    expect(diffs).toHaveLength(1)
    expect(diffs[0].relativePath).toBe('legacy.txt')

    await readerAfterRestart.revertTurn('turn_persist_1')
    const restoredBytes = await fs.readFile(targetFile)
    expect(restoredBytes.equals(rawOriginal)).toBe(true)
  })

  it('GitWorkspaceService.getCommitDraftContext 采集真实 diff 并过滤敏感凭据文件', async () => {
    const repo = await makeTempDir()
    await execGit(repo, ['init', '-b', 'main'])
    await execGit(repo, ['config', 'user.email', 'test@erj.local'])
    await execGit(repo, ['config', 'user.name', 'ERJ Test'])
    await fs.writeFile(path.join(repo, 'app.ts'), 'export const v = 1\n', 'utf8')
    await execGit(repo, ['add', 'app.ts'])
    await execGit(repo, ['commit', '-m', 'chore: init'])

    await fs.writeFile(path.join(repo, 'app.ts'), 'export const v = 2\n', 'utf8')
    await fs.writeFile(path.join(repo, '.env'), 'SECRET_KEY=super-secret\n', 'utf8')
    await execGit(repo, ['add', 'app.ts', '.env'])

    const svc = new GitWorkspaceService()
    const ctx = await svc.getCommitDraftContext(repo)
    expect(ctx.scope).toBe('staged')
    expect(ctx.filePaths).toEqual(['app.ts'])
    expect(ctx.diffText).toContain('export const v = 2')
    expect(ctx.diffText).not.toContain('super-secret')
    expect(ctx.statText).not.toContain('.env')
  })

  it('变更仅含敏感文件时拒绝采集拟稿上下文', async () => {
    const repo = await makeTempDir()
    await execGit(repo, ['init', '-b', 'main'])
    await execGit(repo, ['config', 'user.email', 'test@erj.local'])
    await execGit(repo, ['config', 'user.name', 'ERJ Test'])
    await fs.writeFile(path.join(repo, 'README.md'), '# demo\n', 'utf8')
    await execGit(repo, ['add', 'README.md'])
    await execGit(repo, ['commit', '-m', 'chore: init'])

    await fs.writeFile(path.join(repo, '.env'), 'TOKEN=123456\n', 'utf8')
    await execGit(repo, ['add', '.env'])

    const svc = new GitWorkspaceService()
    await expect(svc.getCommitDraftContext(repo)).rejects.toThrow('受保护敏感文件')
  })
})
