// @vitest-environment node
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { execGit, normalizePathKey } from '../git/git-exec'
import { GitWorkspaceService } from '../git/git-workspace.service'
import { GitWorktreeService } from '../git/git-worktree.service'
import { SessionStoreService } from '../persistence/session-store.service'

const tempDirs: string[] = []

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

async function initMainRepo(dir: string): Promise<void> {
  await execGit(dir, ['init', '-b', 'main'])
  await execGit(dir, ['config', 'user.email', 'tester@erj.local'])
  await execGit(dir, ['config', 'user.name', 'ERJ Tester'])
  await fsp.writeFile(path.join(dir, 'app.ts'), 'export const version = 1\n', 'utf8')
  await fsp.writeFile(path.join(dir, '.env.local'), 'API_SECRET=local-demo\n', 'utf8')
  await fsp.mkdir(path.join(dir, 'node_modules', 'demo-pkg'), { recursive: true })
  await fsp.writeFile(path.join(dir, 'node_modules', 'demo-pkg', 'index.js'), 'module.exports = 1\n', 'utf8')
  await fsp.writeFile(path.join(dir, '.gitignore'), '.env*\nnode_modules/\n', 'utf8')
  await execGit(dir, ['add', 'app.ts', '.gitignore'])
  await execGit(dir, ['commit', '-m', 'chore: init main repo'])
}

describe('GitWorktreeService', () => {
  afterEach(async () => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()
      if (dir) {
        await fsp.rm(dir, { recursive: true, force: true }).catch(() => undefined)
      }
    }
  })

  it('在应用隔离目录创建干净 Worktree，按需拷贝 .env 且绝不软链 node_modules，支持 Squash 合并与清理', async () => {
    const mainRepo = await makeTempDir('erj-wt-main-')
    const userDataDir = await makeTempDir('erj-wt-data-')
    await initMainRepo(mainRepo)

    const wtService = new GitWorktreeService(userDataDir)
    const wsService = new GitWorkspaceService()

    const created = await wtService.createWorktree({
      repoRoot: mainRepo,
      branch: 'wt/feat-auth',
      baseBranch: 'main',
      copyEnvFiles: true,
    })

    expect(normalizePathKey(created.worktreePath)).toContain(
      normalizePathKey(path.join(userDataDir, 'worktrees')),
    )
    expect(created.copiedEnvFiles).toEqual(['.env.local'])
    await expect(fsp.access(path.join(created.worktreePath, '.env.local'))).resolves.toBeUndefined()
    await expect(fsp.access(path.join(created.worktreePath, 'node_modules'))).rejects.toThrow()

    const wtStatus = await wsService.getStatus(created.worktreePath)
    expect(wtStatus.isWorktree).toBe(true)
    expect(normalizePathKey(wtStatus.parentRepoRoot || '')).toBe(normalizePathKey(mainRepo))

    // 在 Worktree 中修改并提交，主仓保持不受污染
    await fsp.writeFile(path.join(created.worktreePath, 'app.ts'), 'export const version = 2\n', 'utf8')
    await wsService.stageFiles(created.worktreePath, ['app.ts'], true)
    await wsService.commit(created.worktreePath, 'feat(auth): 升级版本至 2')

    expect(await fsp.readFile(path.join(mainRepo, 'app.ts'), 'utf8')).toBe('export const version = 1\n')

    // 主仓存在未提交更改时必须拒绝合并
    await fsp.writeFile(path.join(mainRepo, 'dirty-main.txt'), 'wip\n', 'utf8')
    await expect(
      wtService.mergeWorktreeBack({
        worktreePath: created.worktreePath,
        targetBranch: 'main',
        strategy: 'squash',
        cleanupAfterMerge: true,
      }),
    ).rejects.toThrow('主仓库存在未提交更改')
    await fsp.rm(path.join(mainRepo, 'dirty-main.txt'))

    // 干净主仓执行 Squash 回流合并 + 自动回调释放句柄 + 清理 Worktree 与临时分支
    const releaseHandles = vi.fn().mockResolvedValue(undefined)
    const merged = await wtService.mergeWorktreeBack({
      worktreePath: created.worktreePath,
      targetBranch: 'main',
      strategy: 'squash',
      commitMessage: 'feat(auth): 合入隔离开发成果',
      cleanupAfterMerge: true,
      releaseHandles,
    })

    expect(merged.merged).toBe(true)
    expect(merged.cleanedUp).toBe(true)
    expect(releaseHandles).toHaveBeenCalledWith(created.worktreePath)
    expect(
      (await fsp.readFile(path.join(mainRepo, 'app.ts'), 'utf8')).replace(/\r\n/g, '\n'),
    ).toBe('export const version = 2\n')
    await expect(fsp.access(created.worktreePath)).rejects.toThrow()

    const branches = await wsService.getBranches(mainRepo)
    expect(branches.branches).not.toContain('wt/feat-auth')
  }, 30_000)

  it('合并遇到冲突时立即自动回滚保持主仓干净并返回结构化冲突清单（覆盖 merge 与 squash）', async () => {
    const mainRepo = await makeTempDir('erj-wt-conflict-main-')
    const userDataDir = await makeTempDir('erj-wt-conflict-data-')
    await initMainRepo(mainRepo)

    const wtService = new GitWorktreeService(userDataDir)
    const wsService = new GitWorkspaceService()

    const created = await wtService.createWorktree({
      repoRoot: mainRepo,
      branch: 'wt/conflict-branch',
    })

    // 主仓和 Worktree 同时修改同一行制造冲突
    await fsp.writeFile(path.join(mainRepo, 'app.ts'), 'export const version = 100\n', 'utf8')
    await wsService.stageFiles(mainRepo, ['app.ts'], true)
    await wsService.commit(mainRepo, 'chore: main edit')

    await fsp.writeFile(path.join(created.worktreePath, 'app.ts'), 'export const version = 200\n', 'utf8')
    await wsService.stageFiles(created.worktreePath, ['app.ts'], true)
    await wsService.commit(created.worktreePath, 'chore: wt edit')

    const mergeRes = await wtService.mergeWorktreeBack({
      worktreePath: created.worktreePath,
      targetBranch: 'main',
      strategy: 'merge',
      cleanupAfterMerge: false,
    })
    expect(mergeRes.merged).toBe(false)
    if (!mergeRes.merged) {
      expect(mergeRes.cleanedUp).toBe(false)
      expect(mergeRes.conflict.files).toEqual(['app.ts'])
      expect(mergeRes.conflict.sourceBranch).toBe('wt/conflict-branch')
      expect(mergeRes.conflict.targetBranch).toBe('main')
      expect(mergeRes.conflict.strategy).toBe('merge')
      expect(mergeRes.conflict.abortedCleanly).toBe(true)
    }

    const squashRes = await wtService.mergeWorktreeBack({
      worktreePath: created.worktreePath,
      targetBranch: 'main',
      strategy: 'squash',
      cleanupAfterMerge: true,
    })
    expect(squashRes.merged).toBe(false)
    if (!squashRes.merged) {
      expect(squashRes.conflict.strategy).toBe('squash')
      expect(squashRes.conflict.files).toEqual(['app.ts'])
      expect(squashRes.conflict.abortedCleanly).toBe(true)
    }

    // 验证主仓已干净回滚，无残留冲突标记且隔离目录未被误删
    const mainStatus = await wsService.getStatus(mainRepo)
    expect(mainStatus.dirtyCount).toBe(0)
    expect(
      (await fsp.readFile(path.join(mainRepo, 'app.ts'), 'utf8')).replace(/\r\n/g, '\n'),
    ).toBe('export const version = 100\n')
    await expect(fsp.access(created.worktreePath)).resolves.toBeUndefined()
  }, 30_000)

  it('SessionStoreService 将 Worktree 会话归属父仓存储并在清理后准确标记 cleanedAt', async () => {
    const storageDir = await makeTempDir('erj-wt-session-')
    const mainRepo = path.join(storageDir, 'repo-main')
    const wtPath = path.join(storageDir, 'worktrees', 'abc123', 'wt-demo')
    const store = new SessionStoreService(storageDir)

    await store.saveSession({
      id: 'sess-wt-1',
      title: '在隔离分支实现认证改造',
      workspaceRoot: mainRepo,
      updatedAt: Date.now(),
      messageCount: 1,
      worktree: {
        worktreePath: wtPath,
        parentWorkspaceRoot: mainRepo,
        branch: 'wt/demo',
        baseBranch: 'main',
        createdAt: Date.now(),
      },
      messages: [
        {
          id: 'm1',
          turnId: 't1',
          role: 'user',
          content: 'test',
          timestamp: Date.now(),
          status: 'done',
        },
      ],
    })

    const beforeList = await store.listSessions(mainRepo)
    expect(beforeList).toHaveLength(1)
    expect(beforeList[0]?.worktree?.branch).toBe('wt/demo')
    expect(beforeList[0]?.worktree?.cleanedAt).toBeUndefined()

    const updated = await store.markWorktreeCleaned(mainRepo, wtPath)
    expect(updated).toBe(1)

    const afterList = await store.listSessions(mainRepo)
    expect(afterList[0]?.worktree?.cleanedAt).toBeGreaterThan(0)
  })
})
