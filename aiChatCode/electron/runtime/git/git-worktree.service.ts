import crypto from 'node:crypto'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import type {
  GitWorktreeCreateResult,
  GitWorktreeInfo,
  GitWorktreeMergeResult,
  GitWorktreeMergeStrategy,
} from '../../ipc/protocol'
import { execGit, normalizePathKey, validateSafeGitBranchName } from './git-exec'

export interface CreateWorktreeParams {
  repoRoot: string
  branch: string
  baseBranch?: string
  copyEnvFiles?: boolean
}

export interface MergeWorktreeBackParams {
  worktreePath: string
  targetBranch: string
  strategy: GitWorktreeMergeStrategy
  commitMessage?: string
  cleanupAfterMerge?: boolean
  releaseHandles?: (dirPath: string) => Promise<void>
}

export interface RemoveWorktreeParams {
  repoRoot: string
  worktreePath: string
  deleteBranch?: boolean
  forceDeleteBranch?: boolean
  forceRemove?: boolean
  releaseHandles?: (dirPath: string) => Promise<void>
}

export interface FinalizeWorkerWorktreeParams {
  repoRoot: string
  worktreePath: string
  baseBranch?: string
  role: string
  discard?: boolean
  releaseHandles?: (dirPath: string) => Promise<void>
}

export interface FinalizeWorkerWorktreeResult {
  outcome: 'cleaned' | 'committed' | 'kept'
  commitHash?: string
}

function slugifyBranchName(branch: string): string {
  const cleaned = branch
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
  return cleaned || 'worktree'
}

/**
 * 解析 git worktree list --porcelain 输出
 */
function parseWorktreeListPorcelain(
  raw: string,
  currentRepoPath: string,
  managedBaseDir: string,
): GitWorktreeInfo[] {
  const blocks = raw
    .split(/\r?\n\r?\n/)
    .map((b) => b.trim())
    .filter(Boolean)

  const currentKey = normalizePathKey(currentRepoPath)
  const managedKey = normalizePathKey(managedBaseDir)
  const managedPrefix = managedKey.endsWith('/') ? managedKey : `${managedKey}/`

  const items: GitWorktreeInfo[] = []
  blocks.forEach((block, index) => {
    let wtPath = ''
    let head = ''
    let branch = ''
    let isLocked = false
    let prunable = false

    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith('worktree ')) {
        wtPath = path.resolve(line.slice('worktree '.length).trim())
      } else if (line.startsWith('HEAD ')) {
        head = line.slice('HEAD '.length).trim()
      } else if (line.startsWith('branch ')) {
        branch = line
          .slice('branch '.length)
          .trim()
          .replace(/^refs\/heads\//, '')
      } else if (line === 'detached') {
        branch = 'HEAD'
      } else if (line === 'locked' || line.startsWith('locked ')) {
        isLocked = true
      } else if (line === 'prunable' || line.startsWith('prunable ')) {
        prunable = true
      }
    }

    if (!wtPath) return
    const itemKey = normalizePathKey(wtPath)
    items.push({
      path: wtPath,
      head,
      branch: branch || 'HEAD',
      isMain: index === 0,
      isCurrent: itemKey === currentKey,
      isManaged: itemKey.startsWith(managedPrefix),
      isLocked,
      prunable,
    })
  })

  return items
}

/**
 * 托管于应用数据隔离目录的 Git Worktree 生命周期服务
 */
export class GitWorktreeService {
  private readonly worktreesBaseDir: string

  constructor(storageBaseDir: string) {
    this.worktreesBaseDir = path.join(path.resolve(storageBaseDir), 'worktrees')
  }

  getWorktreesBaseDir(): string {
    return this.worktreesBaseDir
  }

  /**
   * 列出当前仓库关联的全部 Worktree（包含主仓与托管隔离目录）
   */
  async listWorktrees(repoPath: string): Promise<GitWorktreeInfo[]> {
    const out = await execGit(repoPath, ['worktree', 'list', '--porcelain'])
    return parseWorktreeListPorcelain(out, repoPath, this.worktreesBaseDir)
  }

  /**
   * 追溯主仓库物理根路径（从任一 Worktree 内调用均返回主仓路径）
   */
  async resolveMainRepoRoot(repoPath: string): Promise<string> {
    const items = await this.listWorktrees(repoPath)
    const main = items.find((item) => item.isMain)
    if (!main) {
      throw new Error('未能解析当前 Git 主仓库根目录')
    }
    return main.path
  }

  /**
   * 在应用数据隔离目录下创建新 Worktree（干净检出，按需浅拷贝主仓根 .env* 文件）
   */
  async createWorktree(params: CreateWorktreeParams): Promise<GitWorktreeCreateResult> {
    const safeBranch = validateSafeGitBranchName(params.branch)
    const mainRepoRoot = await this.resolveMainRepoRoot(params.repoRoot)

    const existingBranchRef = await execGit(mainRepoRoot, [
      'show-ref',
      '--verify',
      `refs/heads/${safeBranch}`,
    ])
      .then(() => true)
      .catch(() => false)
    if (existingBranchRef) {
      throw new Error(`本地分支 ${safeBranch} 已存在，请更换新的隔离分支名`)
    }

    const resolvedBaseBranch = params.baseBranch?.trim()
      ? validateSafeGitBranchName(params.baseBranch)
      : (
          await execGit(mainRepoRoot, ['symbolic-ref', '--short', 'HEAD']).catch(() =>
            execGit(mainRepoRoot, ['rev-parse', '--abbrev-ref', 'HEAD']),
          )
        ).trim()

    const repoHash = crypto
      .createHash('sha1')
      .update(normalizePathKey(mainRepoRoot))
      .digest('hex')
      .slice(0, 12)
    const shortId = crypto.randomBytes(3).toString('hex')
    const folderName = `${slugifyBranchName(safeBranch)}-${shortId}`
    const targetPath = path.join(this.worktreesBaseDir, repoHash, folderName)

    await fsp.mkdir(path.dirname(targetPath), { recursive: true })
    await execGit(mainRepoRoot, [
      'worktree',
      'add',
      '-b',
      safeBranch,
      targetPath,
      resolvedBaseBranch || 'HEAD',
    ])

    const copiedEnvFiles: string[] = []
    if (params.copyEnvFiles) {
      const entries = await fsp.readdir(mainRepoRoot, { withFileTypes: true })
      for (const entry of entries) {
        if (!entry.isFile() || !entry.name.startsWith('.env')) continue
        const src = path.join(mainRepoRoot, entry.name)
        const dst = path.join(targetPath, entry.name)
        const dstExists = await fsp
          .access(dst)
          .then(() => true)
          .catch(() => false)
        if (!dstExists) {
          await fsp.copyFile(src, dst)
          copiedEnvFiles.push(entry.name)
        }
      }
    }

    let canonicalTargetPath = targetPath
    try {
      canonicalTargetPath = fs.realpathSync.native(targetPath)
    } catch {
      // 保留绝对路径
    }

    return {
      worktreePath: canonicalTargetPath,
      parentRepoRoot: mainRepoRoot,
      branch: safeBranch,
      baseBranch: resolvedBaseBranch || 'HEAD',
      copiedEnvFiles,
    }
  }

  /**
   * 检查仓库工作区是否完全干净且无进行中的 merge/rebase
   */
  private async assertCleanRepoForMerge(repoPath: string, label: string): Promise<void> {
    const statusOut = await execGit(repoPath, ['status', '--porcelain=v1'])
    if (statusOut.trim().length > 0) {
      throw new Error(`${label}存在未提交更改，请先提交或清理后再执行合并`)
    }
    const gitDirRaw = (await execGit(repoPath, ['rev-parse', '--git-dir'])).trim()
    const absGitDir = path.resolve(repoPath, gitDirRaw)
    for (const marker of ['MERGE_HEAD', 'REBASE_HEAD', 'CHERRY_PICK_HEAD']) {
      const exists = await fsp
        .access(path.join(absGitDir, marker))
        .then(() => true)
        .catch(() => false)
      if (exists) {
        throw new Error(`${label}存在未完成的 Git 操作（${marker}），请先在终端处理完成`)
      }
    }
  }

  /**
   * 提取冲突文件列表并立刻回滚未完成的合并状态，确保主仓绝不残留在半冲突态
   */
  private async abortFailedMergeAndBuildResult(params: {
    mainRepoRoot: string
    worktreePath: string
    sourceBranch: string
    targetBranch: string
    strategy: GitWorktreeMergeStrategy
    rawErr: unknown
  }): Promise<GitWorktreeMergeResult> {
    const { mainRepoRoot, worktreePath, sourceBranch, targetBranch, strategy, rawErr } = params
    const conflictOut = await execGit(mainRepoRoot, [
      'diff',
      '--name-only',
      '--diff-filter=U',
    ]).catch(() => '')
    const conflictFiles = conflictOut
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)

    if (strategy === 'squash') {
      await execGit(mainRepoRoot, ['reset', '--hard', 'HEAD']).catch(() => undefined)
    } else {
      await execGit(mainRepoRoot, ['merge', '--abort']).catch(async () => {
        await execGit(mainRepoRoot, ['reset', '--hard', 'HEAD']).catch(() => undefined)
      })
    }

    const postStatusOut = await execGit(mainRepoRoot, ['status', '--porcelain=v1']).catch(() => 'dirty')
    const abortedCleanly = postStatusOut.trim().length === 0

    if (conflictFiles.length > 0) {
      const preview = conflictFiles.slice(0, 6).join('、')
      const suffix = conflictFiles.length > 6 ? ` 等 ${conflictFiles.length} 个文件` : ''
      const message = `合并存在冲突（${preview}${suffix}），已自动回滚并保持主仓工作区干净。请在 Worktree 分支同步基线解决冲突后再合并`
      return {
        merged: false,
        targetBranch,
        sourceBranch,
        strategy,
        cleanedUp: false,
        parentRepoRoot: mainRepoRoot,
        conflict: {
          sourceBranch,
          targetBranch,
          strategy,
          files: conflictFiles,
          worktreePath,
          parentRepoRoot: mainRepoRoot,
          abortedCleanly,
        },
        message,
      }
    }
    const detail = rawErr instanceof Error ? rawErr.message : String(rawErr)
    throw new Error(`合并失败并已保持主仓干净：${detail}`)
  }

  /**
   * 将隔离 Worktree 分支安全合并回目标分支（支持 Squash / 普通 Merge，并可选一键清理 Worktree 与临时分支）
   */
  async mergeWorktreeBack(params: MergeWorktreeBackParams): Promise<GitWorktreeMergeResult> {
    const targetBranch = validateSafeGitBranchName(params.targetBranch)
    const items = await this.listWorktrees(params.worktreePath)
    const targetKey = normalizePathKey(params.worktreePath)
    const wtItem = items.find((item) => normalizePathKey(item.path) === targetKey)
    const mainItem = items.find((item) => item.isMain)

    if (!wtItem || !mainItem) {
      throw new Error('未找到指定的 Worktree 目录记录')
    }
    if (wtItem.isMain) {
      throw new Error('不能对主仓库执行 Worktree 回流合并操作')
    }
    if (!wtItem.branch || wtItem.branch === 'HEAD') {
      throw new Error('当前 Worktree 处于游离 HEAD 状态，无法回流合并')
    }
    if (wtItem.branch === targetBranch) {
      throw new Error('源分支与目标分支相同，无需合并')
    }

    const sourceBranch = wtItem.branch
    const mainRepoRoot = mainItem.path

    await this.assertCleanRepoForMerge(wtItem.path, '当前 Worktree')
    await this.assertCleanRepoForMerge(mainRepoRoot, '主仓库')

    const aheadCountRaw = (
      await execGit(mainRepoRoot, ['rev-list', '--count', `${targetBranch}..${sourceBranch}`])
    ).trim()
    if (Number(aheadCountRaw) === 0) {
      throw new Error(`目标分支 ${targetBranch} 已包含 ${sourceBranch} 的全部提交，无需重复合并`)
    }

    const mainCurrentBranch = (
      await execGit(mainRepoRoot, ['symbolic-ref', '--short', 'HEAD']).catch(() => 'HEAD')
    ).trim()
    if (mainCurrentBranch !== targetBranch) {
      await execGit(mainRepoRoot, ['checkout', targetBranch])
    }

    const finalMessage =
      params.commitMessage?.trim() ||
      (params.strategy === 'squash'
        ? `feat(worktree): 合并隔离分支 ${sourceBranch} 的变更`
        : `merge: 合并隔离分支 ${sourceBranch} 至 ${targetBranch}`)

    if (params.strategy === 'squash') {
      try {
        await execGit(mainRepoRoot, ['merge', '--squash', sourceBranch])
      } catch (err) {
        return this.abortFailedMergeAndBuildResult({
          mainRepoRoot,
          worktreePath: wtItem.path,
          sourceBranch,
          targetBranch,
          strategy: 'squash',
          rawErr: err,
        })
      }
      const stagedAfterSquash = (
        await execGit(mainRepoRoot, ['diff', '--cached', '--name-only'])
      ).trim()
      if (!stagedAfterSquash) {
        throw new Error('Squash 合并后无净变更差异，已取消空提交')
      }
      await execGit(mainRepoRoot, ['commit', '-m', finalMessage])
    } else {
      try {
        await execGit(mainRepoRoot, ['merge', '--no-ff', '-m', finalMessage, sourceBranch])
      } catch (err) {
        return this.abortFailedMergeAndBuildResult({
          mainRepoRoot,
          worktreePath: wtItem.path,
          sourceBranch,
          targetBranch,
          strategy: 'merge',
          rawErr: err,
        })
      }
    }

    const commitHash = (await execGit(mainRepoRoot, ['rev-parse', '--short', 'HEAD'])).trim()
    let cleanedUp = false

    if (params.cleanupAfterMerge) {
      await this.removeWorktree({
        repoRoot: mainRepoRoot,
        worktreePath: wtItem.path,
        deleteBranch: true,
        forceDeleteBranch: params.strategy === 'squash',
        releaseHandles: params.releaseHandles,
      })
      cleanedUp = true
    }

    return {
      merged: true,
      targetBranch,
      sourceBranch,
      strategy: params.strategy,
      commitHash,
      cleanedUp,
      parentRepoRoot: mainRepoRoot,
    }
  }

  /**
   * 卸载并删除指定 Worktree（前置回调释放 watcher/PTY 句柄防 Windows 文件锁）
   */
  async removeWorktree(params: RemoveWorktreeParams): Promise<{
    removedPath: string
    deletedBranch?: string
    parentRepoRoot: string
  }> {
    const items = await this.listWorktrees(params.repoRoot)
    const targetKey = normalizePathKey(params.worktreePath)
    const target = items.find((item) => normalizePathKey(item.path) === targetKey)
    const mainItem = items.find((item) => item.isMain)

    if (!mainItem) {
      throw new Error('未能解析主仓库路径')
    }
    if (!target) {
      throw new Error(`未找到对应的 Worktree 记录: ${params.worktreePath}`)
    }
    if (target.isMain) {
      throw new Error('禁止删除主仓库目录')
    }

    if (params.releaseHandles) {
      await params.releaseHandles(target.path)
    }

    const removeArgs = params.forceRemove
      ? ['worktree', 'remove', '--force', target.path]
      : ['worktree', 'remove', target.path]
    await execGit(mainItem.path, removeArgs)
    await execGit(mainItem.path, ['worktree', 'prune']).catch(() => undefined)

    let deletedBranch: string | undefined
    if (params.deleteBranch && target.branch && target.branch !== 'HEAD') {
      const mainBranch = (
        await execGit(mainItem.path, ['symbolic-ref', '--short', 'HEAD']).catch(() => '')
      ).trim()
      if (mainBranch !== target.branch) {
        const flag = params.forceDeleteBranch ? '-D' : '-d'
        await execGit(mainItem.path, ['branch', flag, target.branch])
        deletedBranch = target.branch
      }
    }

    return {
      removedPath: target.path,
      deletedBranch,
      parentRepoRoot: mainItem.path,
    }
  }

  /**
   * 收尾 worker 子代理的隔离 Worktree：失败/无净改动自动卸载清理，有改动自动提交快照以衔接回流合并
   */
  async finalizeWorkerWorktree(
    params: FinalizeWorkerWorktreeParams,
  ): Promise<FinalizeWorkerWorktreeResult> {
    if (params.discard) {
      await this.removeWorktree({
        repoRoot: params.repoRoot,
        worktreePath: params.worktreePath,
        deleteBranch: true,
        forceDeleteBranch: true,
        forceRemove: true,
        releaseHandles: params.releaseHandles,
      })
      return { outcome: 'cleaned' }
    }

    const statusOut = (
      await execGit(params.worktreePath, ['status', '--porcelain=v1'])
    ).trim()
    if (statusOut.length > 0) {
      await execGit(params.worktreePath, ['add', '-A'])
      const staged = (
        await execGit(params.worktreePath, ['diff', '--cached', '--name-only'])
      ).trim()
      if (staged.length > 0) {
        const userName = (
          await execGit(params.worktreePath, ['config', '--get', 'user.name']).catch(() => '')
        ).trim()
        const userEmail = (
          await execGit(params.worktreePath, ['config', '--get', 'user.email']).catch(() => '')
        ).trim()
        const identityArgs =
          userName && userEmail
            ? []
            : ['-c', 'user.name=ERJ Worker', '-c', 'user.email=worker@erjcode.local']
        await execGit(params.worktreePath, [
          ...identityArgs,
          'commit',
          '-m',
          `chore(subagent): ${params.role} 隔离变更快照`,
        ])
        const commitHash = (
          await execGit(params.worktreePath, ['rev-parse', '--short', 'HEAD'])
        ).trim()
        return { outcome: 'committed', commitHash }
      }
    }

    const baseRef = params.baseBranch?.trim()
    let aheadCount = 0
    if (baseRef && baseRef !== 'HEAD') {
      const aheadRaw = (
        await execGit(params.worktreePath, ['rev-list', '--count', `${baseRef}..HEAD`]).catch(
          () => '0',
        )
      ).trim()
      aheadCount = Number(aheadRaw) || 0
    }

    if (aheadCount === 0) {
      await this.removeWorktree({
        repoRoot: params.repoRoot,
        worktreePath: params.worktreePath,
        deleteBranch: true,
        forceDeleteBranch: true,
        forceRemove: true,
        releaseHandles: params.releaseHandles,
      })
      return { outcome: 'cleaned' }
    }

    return { outcome: 'kept' }
  }
}
