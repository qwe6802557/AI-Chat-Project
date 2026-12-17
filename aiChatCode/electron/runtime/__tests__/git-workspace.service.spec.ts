// @vitest-environment node
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { buildNonInteractiveGitEnv, execGit } from '../git/git-exec'
import { GitWorkspaceService } from '../git/git-workspace.service'

const tempDirs: string[] = []

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

async function initRepoWithCommit(dir: string, branch = 'main'): Promise<void> {
  await execGit(dir, ['init', '-b', branch])
  await execGit(dir, ['config', 'user.email', 'tester@erj.local'])
  await execGit(dir, ['config', 'user.name', 'ERJ Tester'])
  await fsp.writeFile(path.join(dir, 'README.md'), 'line-1\nline-2\n', 'utf8')
  await execGit(dir, ['add', 'README.md'])
  await execGit(dir, ['commit', '-m', 'chore: initial commit'])
}

describe('GitWorkspaceService', () => {
  const service = new GitWorkspaceService()

  afterEach(async () => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()
      if (dir) {
        await fsp.rm(dir, { recursive: true, force: true }).catch(() => undefined)
      }
    }
  })

  it('非交互 Git 环境变量强制禁用凭据弹窗与交互式提示', () => {
    const env = buildNonInteractiveGitEnv()
    expect(env.GIT_TERMINAL_PROMPT).toBe('0')
    expect(env.GCM_INTERACTIVE).toBe('never')
    expect(env.GIT_SSH_COMMAND).toContain('BatchMode=yes')
  })

  it('真实解析工作区状态、增删行统计、三态 Diff、二进制保护、暂存与丢弃', async () => {
    const repo = await makeTempDir('erj-git-ws-')
    await initRepoWithCommit(repo)

    await fsp.writeFile(path.join(repo, 'README.md'), 'line-1\nline-2-edited\nline-3\n', 'utf8')
    await fsp.writeFile(path.join(repo, 'notes.txt'), 'alpha\nbeta\n', 'utf8')
    await fsp.writeFile(path.join(repo, 'asset.bin'), Buffer.from([0x00, 0x01, 0x02, 0x03]))

    const status = await service.getStatus(repo)
    expect(status.isGitRepo).toBe(true)
    expect(status.branch).toBe('main')
    expect(status.dirtyCount).toBe(3)
    expect(status.unstagedPaths).toEqual(expect.arrayContaining(['README.md', 'notes.txt', 'asset.bin']))
    expect(status.fileStatuses['notes.txt']).toBe('U')
    expect(status.fileStats?.['README.md']).toEqual({ additions: 2, deletions: 1 })
    expect(status.fileStats?.['notes.txt']).toEqual({ additions: 2, deletions: 0 })
    expect(status.totalAdditions).toBe(4)
    expect(status.totalDeletions).toBe(1)

    const headDiff = await service.getFileDiff(repo, 'README.md', 'head')
    expect(headDiff.isBinary).toBe(false)
    expect(headDiff.beforeContent).toBe('line-1\nline-2\n')
    expect(headDiff.afterContent).toBe('line-1\nline-2-edited\nline-3\n')
    expect(headDiff.additions).toBe(2)
    expect(headDiff.deletions).toBe(1)

    const binDiff = await service.getFileDiff(repo, 'asset.bin', 'head')
    expect(binDiff.isBinary).toBe(true)
    expect(binDiff.beforeContent).toBe('')

    const stagedStatus = await service.stageFiles(repo, ['README.md'], true)
    expect(stagedStatus.stagedPaths).toContain('README.md')
    const stagedDiff = await service.getFileDiff(repo, 'README.md', 'staged')
    expect(stagedDiff.afterContent).toContain('line-2-edited')

    await service.stageFiles(repo, ['README.md'], false)
    const afterDiscard = await service.discardFiles(repo, ['README.md', 'notes.txt', 'asset.bin'])
    expect(afterDiscard.dirtyCount).toBe(0)
    const restoredReadme = (await fsp.readFile(path.join(repo, 'README.md'), 'utf8')).replace(
      /\r\n/g,
      '\n',
    )
    expect(restoredReadme).toBe('line-1\nline-2\n')
    await expect(fsp.access(path.join(repo, 'notes.txt'))).rejects.toThrow()
  }, 30_000)

  it('兼容尚无 HEAD 的初始仓库取消暂存，并在暂存区为空时拒绝空提交', async () => {
    const repo = await makeTempDir('erj-git-empty-')
    await execGit(repo, ['init', '-b', 'main'])
    await fsp.writeFile(path.join(repo, 'first.ts'), 'export const a = 1\n', 'utf8')

    await service.stageFiles(repo, ['first.ts'], true)
    const unstaged = await service.stageFiles(repo, ['first.ts'], false)
    expect(unstaged.stagedPaths).toEqual([])
    expect(unstaged.unstagedPaths).toContain('first.ts')

    await expect(service.commit(repo, 'chore: empty')).rejects.toThrow('暂存区为空')
    expect(await service.getLog(repo)).toEqual([])
  }, 30_000)

  it('支持真实 bare 远端首次 push -u、提交历史与 Commit 文件 Diff、严格 --ff-only 拉取防分叉', async () => {
    const bareRemote = await makeTempDir('erj-git-remote-')
    await execGit(bareRemote, ['init', '--bare', '-b', 'main'])

    const repoA = await makeTempDir('erj-git-a-')
    await initRepoWithCommit(repoA, 'main')
    await execGit(repoA, ['remote', 'add', 'origin', bareRemote])

    const firstPush = await service.push(repoA)
    expect(firstPush.summary.upstream).toBe('origin/main')
    expect(firstPush.summary.ahead).toBe(0)

    const repoB = await makeTempDir('erj-git-b-')
    await execGit(repoB, ['clone', bareRemote, '.'])
    await execGit(repoB, ['config', 'user.email', 'peer@erj.local'])
    await execGit(repoB, ['config', 'user.name', 'Peer Dev'])

    await fsp.writeFile(path.join(repoA, 'feature.ts'), 'export const v = 2\n', 'utf8')
    await service.stageFiles(repoA, ['feature.ts'], true)
    await service.commit(repoA, 'feat(core): 新增 feature 模块')

    const logBeforePush = await service.getLog(repoA, 10)
    expect(logBeforePush[0]?.subject).toBe('feat(core): 新增 feature 模块')
    expect(logBeforePush[0]?.unpushed).toBe(true)

    const commitFiles = await service.getCommitFiles(repoA, logBeforePush[0].hash)
    expect(commitFiles).toEqual([
      { relativePath: 'feature.ts', status: 'A', additions: 1, deletions: 0 },
    ])
    const commitDiff = await service.getCommitFileDiff(repoA, logBeforePush[0].hash, 'feature.ts')
    expect(commitDiff.beforeContent).toBe('')
    expect(commitDiff.afterContent).toBe('export const v = 2\n')

    await service.push(repoA)

    const fetchedB = await service.fetch(repoB)
    expect(fetchedB.summary.behind).toBe(1)

    // 脏工作区拒绝拉取
    await fsp.writeFile(path.join(repoB, 'dirty.txt'), 'uncommitted\n', 'utf8')
    await expect(service.pullFastForwardOnly(repoB)).rejects.toThrow('未提交更改')
    await fsp.rm(path.join(repoB, 'dirty.txt'))

    // 干净工作区 fast-forward 拉取成功
    const pulledB = await service.pullFastForwardOnly(repoB)
    expect(pulledB.summary.behind).toBe(0)
    expect(
      (await fsp.readFile(path.join(repoB, 'feature.ts'), 'utf8')).replace(/\r\n/g, '\n'),
    ).toBe('export const v = 2\n')

    // 制造分叉：repoA 与 repoB 各自提交，验证 --ff-only 明确拒绝不写冲突标记
    await fsp.writeFile(path.join(repoA, 'a.txt'), 'from A\n', 'utf8')
    await service.stageFiles(repoA, ['a.txt'], true)
    await service.commit(repoA, 'chore: commit A')
    await service.push(repoA)

    await fsp.writeFile(path.join(repoB, 'b.txt'), 'from B\n', 'utf8')
    await service.stageFiles(repoB, ['b.txt'], true)
    await service.commit(repoB, 'chore: commit B')

    await expect(service.pullFastForwardOnly(repoB)).rejects.toThrow('已分叉')
  }, 60_000)
})
