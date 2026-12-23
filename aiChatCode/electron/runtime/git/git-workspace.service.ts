import fsp from 'node:fs/promises'
import path from 'node:path'
import { diffLines } from 'diff'
import type {
  GitCommitFileEntry,
  GitCommitSummary,
  GitDiffScope,
  GitFileDiffResult,
  GitFileLineStats,
  GitSyncResult,
  WorkspaceGitBranchesResult,
  WorkspaceGitSummary,
} from '../../ipc/protocol'
import { isBlockedOrSensitivePath } from '../security/workspace-guard'
import {
  execGit,
  execGitBuffer,
  normalizePathKey,
  validateSafeCommitHash,
  validateSafeGitBranchName,
} from './git-exec'

const MAX_DIFF_PREVIEW_BYTES = 1024 * 1024
const MAX_UNTRACKED_STAT_BYTES = 512 * 1024
const MAX_COMMIT_DRAFT_DIFF_CHARS = 8000

function normalizeRelativeGitPath(raw: string): string {
  const trimmed = raw.trim().replace(/^"+|"+$/g, '')
  return trimmed.replace(/\\/g, '/').replace(/^\.\//, '')
}

function isBinaryBuffer(buf: Buffer): boolean {
  const probeLen = Math.min(buf.length, 8192)
  for (let i = 0; i < probeLen; i += 1) {
    if (buf[i] === 0) return true
  }
  return false
}

function countTextLines(content: string): number {
  if (!content) return 0
  const normalized = content.replace(/\r\n/g, '\n')
  const parts = normalized.split('\n')
  return normalized.endsWith('\n') ? Math.max(0, parts.length - 1) : parts.length
}

function countDiffAdditionsAndDeletions(before: string, after: string): GitFileLineStats {
  const parts = diffLines(before, after)
  let additions = 0
  let deletions = 0
  for (const part of parts) {
    const count = part.count ?? 0
    if (part.added) additions += count
    if (part.removed) deletions += count
  }
  return { additions, deletions }
}

/**
 * 解析 git status -b 首行分支、上游及 ahead/behind 计数
 */
function parseBranchHeader(headerLine: string): {
  branch: string
  upstream?: string
  ahead: number
  behind: number
} {
  const body = headerLine.replace(/^##\s*/, '').trim()
  let ahead = 0
  let behind = 0
  let branchSpec = body

  const bracketMatch = body.match(/^(.*?)\s+\[([^\]]+)\]\s*$/)
  if (bracketMatch) {
    branchSpec = bracketMatch[1].trim()
    const tracking = bracketMatch[2]
    const aheadMatch = tracking.match(/ahead\s+(\d+)/)
    const behindMatch = tracking.match(/behind\s+(\d+)/)
    if (aheadMatch) ahead = Number(aheadMatch[1]) || 0
    if (behindMatch) behind = Number(behindMatch[1]) || 0
  }

  const noCommitsMatch = branchSpec.match(/^No commits yet on\s+(.+)$/i)
  if (noCommitsMatch) {
    return { branch: noCommitsMatch[1].trim(), ahead, behind }
  }
  const initialMatch = branchSpec.match(/^Initial commit on\s+(.+)$/i)
  if (initialMatch) {
    return { branch: initialMatch[1].trim(), ahead, behind }
  }
  if (branchSpec.startsWith('HEAD (')) {
    return { branch: 'HEAD', ahead, behind }
  }

  const dotsIdx = branchSpec.indexOf('...')
  if (dotsIdx >= 0) {
    const branch = branchSpec.slice(0, dotsIdx).trim()
    const upstream = branchSpec.slice(dotsIdx + 3).trim() || undefined
    return { branch, upstream, ahead, behind }
  }

  return { branch: branchSpec || 'HEAD', ahead, behind }
}

/**
 * 解析 git diff --numstat 输出为按路径映射的增删行统计
 */
function parseNumstatOutput(raw: string): Record<string, GitFileLineStats> {
  const stats: Record<string, GitFileLineStats> = {}
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue
    const parts = line.split('\t')
    if (parts.length < 3) continue
    const rawAdd = parts[0]
    const rawDel = parts[1]
    const rawPath = parts[parts.length - 1]
    const relPath = normalizeRelativeGitPath(
      rawPath.includes(' => ') ? rawPath.split(' => ').pop() || rawPath : rawPath,
    )
    if (!relPath) continue
    const additions = rawAdd === '-' ? 0 : Number(rawAdd) || 0
    const deletions = rawDel === '-' ? 0 : Number(rawDel) || 0
    stats[relPath] = { additions, deletions }
  }
  return stats
}

/**
 * 面向工作区全链路 Git 交付的运行时服务（状态、真实 Diff、暂存/丢弃、历史审查、远端同步）
 */
export class GitWorkspaceService {
  private async hasHeadCommit(repoRoot: string): Promise<boolean> {
    try {
      await execGit(repoRoot, ['rev-parse', '--verify', 'HEAD'])
      return true
    } catch {
      return false
    }
  }

  private async resolveWorktreeOrigin(repoRoot: string): Promise<{
    isWorktree: boolean
    parentRepoRoot?: string
  }> {
    try {
      const [gitDirRaw, commonDirRaw] = await Promise.all([
        execGit(repoRoot, ['rev-parse', '--git-dir']),
        execGit(repoRoot, ['rev-parse', '--git-common-dir']),
      ])
      const absGitDir = path.resolve(repoRoot, gitDirRaw.trim())
      const absCommonDir = path.resolve(repoRoot, commonDirRaw.trim())
      if (normalizePathKey(absGitDir) === normalizePathKey(absCommonDir)) {
        return { isWorktree: false }
      }
      const listOut = await execGit(repoRoot, ['worktree', 'list', '--porcelain'])
      const firstWorktreeLine = listOut
        .split(/\r?\n/)
        .find((line) => line.startsWith('worktree '))
      const parentRepoRoot = firstWorktreeLine
        ? path.resolve(firstWorktreeLine.slice('worktree '.length).trim())
        : path.dirname(absCommonDir)
      return { isWorktree: true, parentRepoRoot }
    } catch {
      return { isWorktree: false }
    }
  }

  private async readGitObjectBuffer(repoRoot: string, spec: string): Promise<Buffer | null> {
    try {
      return await execGitBuffer(repoRoot, ['show', spec])
    } catch {
      return null
    }
  }

  private async readDiskFileBuffer(repoRoot: string, relativePath: string): Promise<Buffer | null> {
    const absPath = path.resolve(repoRoot, relativePath)
    const rootKey = normalizePathKey(repoRoot)
    const targetKey = normalizePathKey(absPath)
    if (targetKey !== rootKey && !targetKey.startsWith(`${rootKey}/`)) {
      throw new Error(`路径越界，拒绝读取仓库外文件: ${relativePath}`)
    }
    try {
      const stat = await fsp.stat(absPath)
      if (!stat.isFile()) return null
      if (stat.size > MAX_DIFF_PREVIEW_BYTES) {
        return Buffer.alloc(MAX_DIFF_PREVIEW_BYTES + 1)
      }
      return await fsp.readFile(absPath)
    } catch {
      return null
    }
  }

  private buildDiffResultFromBuffers(params: {
    relativePath: string
    scope: GitDiffScope | 'commit'
    status: string
    beforeBuf: Buffer | null
    afterBuf: Buffer | null
    commitHash?: string
  }): GitFileDiffResult {
    const beforeSize = params.beforeBuf?.length ?? 0
    const afterSize = params.afterBuf?.length ?? 0
    if (beforeSize > MAX_DIFF_PREVIEW_BYTES || afterSize > MAX_DIFF_PREVIEW_BYTES) {
      return {
        relativePath: params.relativePath,
        scope: params.scope,
        status: params.status,
        beforeContent: '',
        afterContent: '',
        additions: 0,
        deletions: 0,
        isBinary: false,
        tooLarge: true,
        reason: '文件超过 1 MB，已跳过内联 Diff 渲染以保持界面流畅',
        commitHash: params.commitHash,
      }
    }

    const isBinary =
      (params.beforeBuf ? isBinaryBuffer(params.beforeBuf) : false) ||
      (params.afterBuf ? isBinaryBuffer(params.afterBuf) : false)
    if (isBinary) {
      return {
        relativePath: params.relativePath,
        scope: params.scope,
        status: params.status,
        beforeContent: '',
        afterContent: '',
        additions: 0,
        deletions: 0,
        isBinary: true,
        tooLarge: false,
        reason: '二进制文件不支持文本差异预览',
        commitHash: params.commitHash,
      }
    }

    const beforeContent = params.beforeBuf ? params.beforeBuf.toString('utf8') : ''
    const afterContent = params.afterBuf ? params.afterBuf.toString('utf8') : ''
    const { additions, deletions } = countDiffAdditionsAndDeletions(beforeContent, afterContent)

    return {
      relativePath: params.relativePath,
      scope: params.scope,
      status: params.status,
      beforeContent,
      afterContent,
      additions,
      deletions,
      isBinary: false,
      tooLarge: false,
      commitHash: params.commitHash,
    }
  }

  /**
   * 读取工作区完整 Git 状态（含 upstream/ahead/behind、Worktree 归属及真实全仓增删行统计）
   */
  async getStatus(repoRoot: string): Promise<WorkspaceGitSummary> {
    try {
      const inside = (await execGit(repoRoot, ['rev-parse', '--is-inside-work-tree'])).trim()
      if (inside !== 'true') {
        return {
          isGitRepo: false,
          branch: '',
          dirtyCount: 0,
          totalAdditions: 0,
          totalDeletions: 0,
          fileStatuses: {},
          fileStats: {},
          stagedPaths: [],
          unstagedPaths: [],
        }
      }
    } catch {
      return {
        isGitRepo: false,
        branch: '',
        dirtyCount: 0,
        totalAdditions: 0,
        totalDeletions: 0,
        fileStatuses: {},
        fileStats: {},
        stagedPaths: [],
        unstagedPaths: [],
      }
    }

    const [statusOut, remotesOut, worktreeOrigin, hasHead] = await Promise.all([
      execGit(repoRoot, ['status', '--porcelain=v1', '-b', '-uall']),
      execGit(repoRoot, ['remote']).catch(() => ''),
      this.resolveWorktreeOrigin(repoRoot),
      this.hasHeadCommit(repoRoot),
    ])

    const lines = statusOut.split(/\r?\n/).filter((line) => line.length > 0)
    const header = lines[0]?.startsWith('##')
      ? parseBranchHeader(lines[0])
      : { branch: 'HEAD', upstream: undefined, ahead: 0, behind: 0 }

    const fileStatuses: Record<string, string> = {}
    const stagedSet = new Set<string>()
    const unstagedSet = new Set<string>()
    const untrackedPaths: string[] = []

    for (const line of lines.slice(lines[0]?.startsWith('##') ? 1 : 0)) {
      if (line.length < 4) continue
      const x = line[0]
      const y = line[1]
      const rawFile = line.slice(3).trim()
      const filePart = rawFile.includes(' -> ') ? rawFile.split(' -> ').pop() || rawFile : rawFile
      const relPath = normalizeRelativeGitPath(filePart)
      if (!relPath) continue

      const primaryCode = x === '?' && y === '?' ? 'U' : y !== ' ' ? y : x
      fileStatuses[relPath] = primaryCode

      if (x === '?' && y === '?') {
        unstagedSet.add(relPath)
        untrackedPaths.push(relPath)
      } else {
        if (x !== ' ') stagedSet.add(relPath)
        if (y !== ' ') unstagedSet.add(relPath)
      }
    }

    const numstatArgs = hasHead
      ? ['diff', '--numstat', 'HEAD']
      : ['diff', '--numstat', '--cached']
    const numstatOut = await execGit(repoRoot, numstatArgs).catch(() => '')
    const fileStats = parseNumstatOutput(numstatOut)

    for (const relPath of untrackedPaths) {
      try {
        const absPath = path.resolve(repoRoot, relPath)
        const stat = await fsp.stat(absPath)
        if (!stat.isFile() || stat.size > MAX_UNTRACKED_STAT_BYTES) {
          fileStats[relPath] = { additions: 0, deletions: 0 }
          continue
        }
        const buf = await fsp.readFile(absPath)
        if (isBinaryBuffer(buf)) {
          fileStats[relPath] = { additions: 0, deletions: 0 }
          continue
        }
        fileStats[relPath] = {
          additions: countTextLines(buf.toString('utf8')),
          deletions: 0,
        }
      } catch {
        fileStats[relPath] = { additions: 0, deletions: 0 }
      }
    }

    let totalAdditions = 0
    let totalDeletions = 0
    for (const st of Object.values(fileStats)) {
      totalAdditions += st.additions
      totalDeletions += st.deletions
    }

    const remotes = remotesOut
      .split(/\r?\n/)
      .map((r) => r.trim())
      .filter(Boolean)

    return {
      isGitRepo: true,
      branch: header.branch,
      upstream: header.upstream,
      ahead: header.ahead,
      behind: header.behind,
      hasRemote: remotes.length > 0,
      isWorktree: worktreeOrigin.isWorktree,
      parentRepoRoot: worktreeOrigin.parentRepoRoot,
      dirtyCount: Object.keys(fileStatuses).length,
      totalAdditions,
      totalDeletions,
      fileStatuses,
      fileStats,
      stagedPaths: Array.from(stagedSet),
      unstagedPaths: Array.from(unstagedSet),
    }
  }

  /**
   * 列出当前仓库本地分支
   */
  async getBranches(repoRoot: string): Promise<WorkspaceGitBranchesResult> {
    try {
      const inside = (await execGit(repoRoot, ['rev-parse', '--is-inside-work-tree'])).trim()
      if (inside !== 'true') {
        return { isGitRepo: false, current: '', branches: [] }
      }
    } catch {
      return { isGitRepo: false, current: '', branches: [] }
    }

    const [headOut, listOut] = await Promise.all([
      execGit(repoRoot, ['symbolic-ref', '--short', 'HEAD']).catch(() =>
        execGit(repoRoot, ['rev-parse', '--abbrev-ref', 'HEAD']).catch(() => 'HEAD'),
      ),
      execGit(repoRoot, ['for-each-ref', '--format=%(refname:short)', 'refs/heads']).catch(() => ''),
    ])

    const current = headOut.trim()
    const branches = Array.from(
      new Set(
        listOut
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean),
      ),
    )
    if (current && current !== 'HEAD' && !branches.includes(current)) {
      branches.unshift(current)
    }

    return { isGitRepo: true, current, branches }
  }

  /**
   * 切换或新建本地分支
   */
  async checkoutBranch(
    repoRoot: string,
    branch: string,
    create?: boolean,
  ): Promise<WorkspaceGitSummary> {
    const safeBranch = validateSafeGitBranchName(branch)
    const args = create ? ['checkout', '-b', safeBranch] : ['checkout', safeBranch]
    await execGit(repoRoot, args)
    return this.getStatus(repoRoot)
  }

  /**
   * 暂存或取消暂存指定路径列表（兼容尚无 HEAD 提交的新仓）
   */
  async stageFiles(
    repoRoot: string,
    relativePaths: string[],
    stage: boolean,
  ): Promise<WorkspaceGitSummary> {
    const cleanPaths = relativePaths.map(normalizeRelativeGitPath).filter(Boolean)
    if (cleanPaths.length === 0) {
      return this.getStatus(repoRoot)
    }
    if (stage) {
      await execGit(repoRoot, ['add', '--', ...cleanPaths])
    } else {
      const hasHead = await this.hasHeadCommit(repoRoot)
      const args = hasHead
        ? ['restore', '--staged', '--', ...cleanPaths]
        : ['rm', '--cached', '--', ...cleanPaths]
      await execGit(repoRoot, args)
    }
    return this.getStatus(repoRoot)
  }

  /**
   * 丢弃指定路径的未提交变更（已跟踪文件恢复至 HEAD/Index，未跟踪文件直接删除）
   */
  async discardFiles(repoRoot: string, relativePaths: string[]): Promise<WorkspaceGitSummary> {
    const cleanPaths = relativePaths.map(normalizeRelativeGitPath).filter(Boolean)
    if (cleanPaths.length === 0) {
      return this.getStatus(repoRoot)
    }

    const hasHead = await this.hasHeadCommit(repoRoot)

    for (const relPath of cleanPaths) {
      const absPath = path.resolve(repoRoot, relPath)
      const rootKey = normalizePathKey(repoRoot)
      const targetKey = normalizePathKey(absPath)
      if (targetKey !== rootKey && !targetKey.startsWith(`${rootKey}/`)) {
        throw new Error(`路径越界，拒绝丢弃仓库外文件: ${relPath}`)
      }

      const singleStatus = await execGit(repoRoot, ['status', '--porcelain=v1', '--', relPath]).catch(
        () => '',
      )
      const statusLine = singleStatus.split(/\r?\n/).find((line) => line.length >= 3)
      if (!statusLine) continue

      if (statusLine.startsWith('??')) {
        await fsp.rm(absPath, { force: true, recursive: true })
        continue
      }

      const existsInHead = hasHead
        ? await this.readGitObjectBuffer(repoRoot, `HEAD:${relPath}`).then((b) => b !== null)
        : false

      if (existsInHead) {
        await execGit(repoRoot, ['restore', '--staged', '--worktree', '--source=HEAD', '--', relPath])
      } else {
        await execGit(repoRoot, ['rm', '--cached', '-f', '--', relPath]).catch(() => undefined)
        await fsp.rm(absPath, { force: true })
      }
    }

    return this.getStatus(repoRoot)
  }

  /**
   * 读取工作区单文件真实 Git Diff（支持 head / staged / unstaged 三种范围）
   */
  async getFileDiff(
    repoRoot: string,
    relativePath: string,
    scope: GitDiffScope = 'head',
  ): Promise<GitFileDiffResult> {
    const relPath = normalizeRelativeGitPath(relativePath)
    if (!relPath) {
      throw new Error('文件路径不能为空')
    }

    const status = await this.getStatus(repoRoot)
    const fileCode = status.fileStatuses[relPath] || 'M'
    const hasHead = await this.hasHeadCommit(repoRoot)

    let beforeBuf: Buffer | null = null
    let afterBuf: Buffer | null = null

    if (scope === 'staged') {
      beforeBuf = hasHead ? await this.readGitObjectBuffer(repoRoot, `HEAD:${relPath}`) : null
      afterBuf = await this.readGitObjectBuffer(repoRoot, `:0:${relPath}`)
    } else if (scope === 'unstaged') {
      const indexBuf = await this.readGitObjectBuffer(repoRoot, `:0:${relPath}`)
      beforeBuf =
        indexBuf !== null
          ? indexBuf
          : hasHead
            ? await this.readGitObjectBuffer(repoRoot, `HEAD:${relPath}`)
            : null
      afterBuf = await this.readDiskFileBuffer(repoRoot, relPath)
    } else {
      beforeBuf = hasHead ? await this.readGitObjectBuffer(repoRoot, `HEAD:${relPath}`) : null
      afterBuf = await this.readDiskFileBuffer(repoRoot, relPath)
    }

    return this.buildDiffResultFromBuffers({
      relativePath: relPath,
      scope,
      status: fileCode,
      beforeBuf,
      afterBuf,
    })
  }

  /**
   * 采集用于真实 LLM 拟稿的精简 Git diff 上下文，自动剔除敏感凭据与私钥文件
   */
  async getCommitDraftContext(repoRoot: string): Promise<{
    scope: 'staged' | 'working-tree'
    filePaths: string[]
    statText: string
    diffText: string
  }> {
    const status = await this.getStatus(repoRoot)
    const stagedRaw = status.stagedPaths || []
    const unstagedRaw = status.unstagedPaths || []
    const scope: 'staged' | 'working-tree' = stagedRaw.length > 0 ? 'staged' : 'working-tree'
    const rawTargets = scope === 'staged' ? stagedRaw : unstagedRaw
    if (rawTargets.length === 0) {
      throw new Error('当前工作区暂无可拟稿的 Git 变更')
    }

    const safePaths = rawTargets.filter((p) => !isBlockedOrSensitivePath(p))
    if (safePaths.length === 0) {
      throw new Error('当前变更仅涉及受保护敏感文件，已阻止发送至大模型拟稿')
    }

    const pathArgs = safePaths.slice(0, 40)
    const diffBaseArgs = scope === 'staged' ? ['diff', '--cached'] : ['diff']
    const [statOut, diffOut] = await Promise.all([
      execGit(repoRoot, [...diffBaseArgs, '--stat', '--', ...pathArgs]).catch(() => ''),
      execGit(repoRoot, [...diffBaseArgs, '--unified=2', '--no-color', '--', ...pathArgs]).catch(
        () => '',
      ),
    ])

    const untrackedPaths =
      scope === 'working-tree'
        ? safePaths.filter((p) => status.fileStatuses[p] === 'U' || status.fileStatuses[p] === '??')
        : []
    const untrackedSummary =
      untrackedPaths.length > 0 ? `\n未追踪新文件:\n${untrackedPaths.join('\n')}` : ''

    const combinedDiff = `${diffOut.trim()}${untrackedSummary}`.trim()
    const boundedDiff =
      combinedDiff.length > MAX_COMMIT_DRAFT_DIFF_CHARS
        ? `${combinedDiff.slice(0, MAX_COMMIT_DRAFT_DIFF_CHARS)}\n... [diff 已截断]`
        : combinedDiff

    return {
      scope,
      filePaths: safePaths,
      statText: statOut.trim() || safePaths.map((p) => `${status.fileStatuses[p] || 'M'} ${p}`).join('\n'),
      diffText: boundedDiff,
    }
  }

  /**
   * 提交暂存区改动（暂存区为空时显式报错，拒绝静默空提交）
   */
  async commit(repoRoot: string, message: string): Promise<GitSyncResult> {
    const cleanMessage = message.trim()
    if (!cleanMessage) {
      throw new Error('请填写非空的 Git 提交说明')
    }
    const currentStatus = await this.getStatus(repoRoot)
    if (!currentStatus.stagedPaths || currentStatus.stagedPaths.length === 0) {
      throw new Error('暂存区为空，请先暂存需要提交的文件后再提交')
    }
    const output = await execGit(repoRoot, ['commit', '-m', cleanMessage])
    const summary = await this.getStatus(repoRoot)
    return { output: output.trim(), summary }
  }

  /**
   * 查询近期提交历史并标记尚未推送至远端的提交
   */
  async getLog(repoRoot: string, limit = 30): Promise<GitCommitSummary[]> {
    const safeLimit = Math.min(100, Math.max(1, Math.floor(limit)))
    const hasHead = await this.hasHeadCommit(repoRoot)
    if (!hasHead) {
      return []
    }

    const [logOut, unpushedOut] = await Promise.all([
      execGit(repoRoot, [
        'log',
        `-n`,
        String(safeLimit),
        '--format=%H%x1f%h%x1f%s%x1f%an%x1f%at%x1e',
      ]),
      execGit(repoRoot, ['rev-list', '@{u}..HEAD']).catch(() => ''),
    ])

    const unpushedSet = new Set(
      unpushedOut
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean),
    )

    const commits: GitCommitSummary[] = []
    for (const record of logOut.split('\x1e')) {
      const trimmed = record.trim()
      if (!trimmed) continue
      const [hash, shortHash, subject, author, tsRaw] = trimmed.split('\x1f')
      if (!hash) continue
      commits.push({
        hash,
        shortHash: shortHash || hash.slice(0, 7),
        subject: subject || '(无提交说明)',
        author: author || 'unknown',
        timestamp: (Number(tsRaw) || 0) * 1000,
        unpushed: unpushedSet.has(hash),
      })
    }
    return commits
  }

  /**
   * 查询单次历史提交涉及的变更文件清单与行统计
   */
  async getCommitFiles(repoRoot: string, hash: string): Promise<GitCommitFileEntry[]> {
    const safeHash = validateSafeCommitHash(hash)
    const [statusOut, numstatOut] = await Promise.all([
      execGit(repoRoot, ['diff-tree', '--no-commit-id', '--name-status', '-r', '--root', safeHash]),
      execGit(repoRoot, ['diff-tree', '--no-commit-id', '--numstat', '-r', '--root', safeHash]),
    ])

    const statsMap = parseNumstatOutput(numstatOut)
    const entries: GitCommitFileEntry[] = []

    for (const line of statusOut.split(/\r?\n/)) {
      if (!line.trim()) continue
      const parts = line.split('\t')
      if (parts.length < 2) continue
      const rawCode = parts[0].trim()
      const statusCode = rawCode.charAt(0) || 'M'
      const rawPath = parts[parts.length - 1]
      const relPath = normalizeRelativeGitPath(rawPath)
      if (!relPath) continue
      const st = statsMap[relPath] || { additions: 0, deletions: 0 }
      entries.push({
        relativePath: relPath,
        status: statusCode,
        additions: st.additions,
        deletions: st.deletions,
      })
    }
    return entries
  }

  /**
   * 读取单次历史提交中某文件的只读内容差异（commit^ vs commit）
   */
  async getCommitFileDiff(
    repoRoot: string,
    hash: string,
    relativePath: string,
  ): Promise<GitFileDiffResult> {
    const safeHash = validateSafeCommitHash(hash)
    const relPath = normalizeRelativeGitPath(relativePath)
    if (!relPath) {
      throw new Error('文件路径不能为空')
    }

    const parentHash = await execGit(repoRoot, ['rev-parse', '--verify', `${safeHash}^`])
      .then((s) => s.trim())
      .catch(() => '')

    const [beforeBuf, afterBuf] = await Promise.all([
      parentHash ? this.readGitObjectBuffer(repoRoot, `${parentHash}:${relPath}`) : Promise.resolve(null),
      this.readGitObjectBuffer(repoRoot, `${safeHash}:${relPath}`),
    ])

    const status = beforeBuf === null ? 'A' : afterBuf === null ? 'D' : 'M'
    return this.buildDiffResultFromBuffers({
      relativePath: relPath,
      scope: 'commit',
      status,
      beforeBuf,
      afterBuf,
      commitHash: safeHash,
    })
  }

  /**
   * 从远端获取最新引用并清理失效远程追踪分支
   */
  async fetch(repoRoot: string): Promise<GitSyncResult> {
    const status = await this.getStatus(repoRoot)
    if (!status.isGitRepo) {
      throw new Error('当前工作区不是 Git 仓库')
    }
    if (!status.hasRemote) {
      throw new Error('当前仓库尚未配置远端地址（remote），无法执行拉取更新')
    }
    const output = await execGit(repoRoot, ['fetch', '--prune'], { remote: true })
    const summary = await this.getStatus(repoRoot)
    return { output: output.trim() || '已完成远端引用同步', summary }
  }

  /**
   * 严格 fast-forward 拉取（拒绝脏工作区与分叉分支静默合入）
   */
  async pullFastForwardOnly(repoRoot: string): Promise<GitSyncResult> {
    const status = await this.getStatus(repoRoot)
    if (!status.isGitRepo) {
      throw new Error('当前工作区不是 Git 仓库')
    }
    if (status.dirtyCount > 0) {
      throw new Error('当前工作区存在未提交更改，请先提交或清理后再拉取远端更新')
    }
    if (!status.upstream) {
      throw new Error(`分支 ${status.branch} 尚未绑定远端上游分支，请先推送或配置上游追踪`)
    }
    const output = await execGit(repoRoot, ['pull', '--ff-only'], { remote: true })
    const summary = await this.getStatus(repoRoot)
    return { output: output.trim() || '已完成 fast-forward 拉取', summary }
  }

  /**
   * 安全推送当前分支（首次自动绑定 -u，严禁隐式 force）
   */
  async push(repoRoot: string): Promise<GitSyncResult> {
    const status = await this.getStatus(repoRoot)
    if (!status.isGitRepo) {
      throw new Error('当前工作区不是 Git 仓库')
    }
    if (!status.branch || status.branch === 'HEAD') {
      throw new Error('当前处于游离 HEAD 状态，请先切换到具体分支后再推送')
    }
    if (!status.hasRemote) {
      throw new Error('当前仓库尚未配置远端地址（remote），请先在终端执行 git remote add origin')
    }

    let args: string[]
    if (status.upstream) {
      args = ['push']
    } else {
      const remotes = (await execGit(repoRoot, ['remote']))
        .split(/\r?\n/)
        .map((r) => r.trim())
        .filter(Boolean)
      const targetRemote = remotes.includes('origin') ? 'origin' : remotes[0]
      if (!targetRemote) {
        throw new Error('未检测到可用的远端仓库名称')
      }
      args = ['push', '-u', targetRemote, status.branch]
    }

    const output = await execGit(repoRoot, args, { remote: true })
    const summary = await this.getStatus(repoRoot)
    return { output: output.trim() || `已推送分支 ${status.branch}`, summary }
  }
}
