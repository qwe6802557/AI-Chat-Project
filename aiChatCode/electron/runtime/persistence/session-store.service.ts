import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import type { LocalSessionDetail, LocalSessionSummary } from '../../ipc/protocol'

/**
 * 本地会话持久化存储（按工作区路径哈希隔离，原子写 JSON 防半写损坏）
 */
export class SessionStoreService {
  constructor(private readonly storageBaseDir: string) {}

  private getWorkspaceDir(workspaceRoot: string): string {
    const hash = crypto
      .createHash('sha1')
      .update(workspaceRoot.toLowerCase())
      .digest('hex')
      .slice(0, 16)
    return path.join(this.storageBaseDir, 'workspaces', hash, 'sessions')
  }

  private getSessionPath(workspaceRoot: string, sessionId: string): string {
    const safeId = sessionId.replace(/[^a-zA-Z0-9_-]/g, '')
    return path.join(this.getWorkspaceDir(workspaceRoot), `${safeId}.json`)
  }

  async saveSession(detail: LocalSessionDetail): Promise<void> {
    const dir = this.getWorkspaceDir(detail.workspaceRoot)
    await fs.mkdir(dir, { recursive: true })
    const filePath = this.getSessionPath(detail.workspaceRoot, detail.id)
    const tmpPath = `${filePath}.${process.pid}.tmp`
    await fs.writeFile(tmpPath, JSON.stringify(detail, null, 2), 'utf8')
    await fs.rename(tmpPath, filePath)
  }

  async loadSession(
    workspaceRoot: string,
    sessionId: string,
  ): Promise<LocalSessionDetail | null> {
    try {
      const raw = await fs.readFile(
        this.getSessionPath(workspaceRoot, sessionId),
        'utf8',
      )
      return JSON.parse(raw) as LocalSessionDetail
    } catch {
      return null
    }
  }

  async listSessions(workspaceRoot: string): Promise<LocalSessionSummary[]> {
    const dir = this.getWorkspaceDir(workspaceRoot)
    try {
      const files = await fs.readdir(dir)
      const summaries: LocalSessionSummary[] = []
      for (const file of files) {
        if (!file.endsWith('.json')) continue
        try {
          const raw = await fs.readFile(path.join(dir, file), 'utf8')
          const parsed = JSON.parse(raw) as LocalSessionDetail
          summaries.push({
            id: parsed.id,
            title: parsed.title,
            workspaceRoot: parsed.workspaceRoot,
            updatedAt: parsed.updatedAt,
            messageCount: parsed.messages.length,
            pinned: Boolean(parsed.pinned),
            worktree: parsed.worktree,
          })
        } catch {
          // 忽略损坏单文件
        }
      }
      return summaries.sort((a, b) => b.updatedAt - a.updatedAt)
    } catch {
      return []
    }
  }

  async listSessionsAcrossWorkspaces(
    workspaceRoots: string[],
  ): Promise<LocalSessionSummary[]> {
    const uniqueRoots = Array.from(
      new Set(workspaceRoots.map((r) => r.trim()).filter(Boolean)),
    )
    const all: LocalSessionSummary[] = []
    for (const root of uniqueRoots) {
      const items = await this.listSessions(root)
      all.push(...items)
    }
    return all.sort((a, b) => b.updatedAt - a.updatedAt)
  }

  async togglePinSession(
    workspaceRoot: string,
    sessionId: string,
  ): Promise<boolean> {
    const detail = await this.loadSession(workspaceRoot, sessionId)
    if (!detail) return false
    const nextPinned = !detail.pinned
    await this.saveSession({
      ...detail,
      pinned: nextPinned,
    })
    return nextPinned
  }

  async deleteSession(workspaceRoot: string, sessionId: string): Promise<void> {
    await fs.rm(this.getSessionPath(workspaceRoot, sessionId), { force: true })
  }

  /**
   * 当隔离 Worktree 被合并清理或移除后，为归属父仓的关联会话打上 cleanedAt 标记，保留完整对话记录
   */
  async markWorktreeCleaned(workspaceRoot: string, worktreePath: string): Promise<number> {
    const dir = this.getWorkspaceDir(workspaceRoot)
    const targetKey = path.resolve(worktreePath).replace(/\\/g, '/').toLowerCase()
    let updatedCount = 0
    let files: string[]
    try {
      files = await fs.readdir(dir)
    } catch {
      return 0
    }
    for (const file of files) {
      if (!file.endsWith('.json')) continue
      try {
        const fullPath = path.join(dir, file)
        const parsed = JSON.parse(await fs.readFile(fullPath, 'utf8')) as LocalSessionDetail
        if (!parsed.worktree?.worktreePath) continue
        const itemKey = path
          .resolve(parsed.worktree.worktreePath)
          .replace(/\\/g, '/')
          .toLowerCase()
        if (itemKey === targetKey && !parsed.worktree.cleanedAt) {
          parsed.worktree = {
            ...parsed.worktree,
            cleanedAt: Date.now(),
          }
          await this.saveSession(parsed)
          updatedCount += 1
        }
      } catch {
        // 忽略损坏单文件
      }
    }
    return updatedCount
  }
}
