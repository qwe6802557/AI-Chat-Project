import fsSync from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import { createTwoFilesPatch, diffLines } from 'diff'
import type { FileDiffRecord } from '../../ipc/protocol'
import {
  decodeWorkspaceTextBuffer,
  looksLikeBinaryBuffer,
  type WorkspaceTextEncoding,
} from '../files/text-encoding.helper'

const MAX_PERSISTED_TURNS = 30
const MAX_PERSISTED_FILE_BYTES = 4 * 1024 * 1024

interface FileBaselineSnapshot {
  filePath: string
  relativePath: string
  existedBefore: boolean
  contentBefore: string
  rawBytesBefore: Buffer | null
  encodingBefore: WorkspaceTextEncoding
  baselineOmitted?: boolean
  originalByteLength?: number
}

interface PersistedBaselineEntry {
  filePath: string
  relativePath: string
  existedBefore: boolean
  contentBefore: string
  encodingBefore: WorkspaceTextEncoding
  rawBytesBeforeBase64: string | null
  baselineOmitted?: boolean
  originalByteLength?: number
}

interface PersistedTurnFile {
  turnId: string
  updatedAt: number
  baselines: PersistedBaselineEntry[]
  diffs: FileDiffRecord[]
}

function sanitizeTurnFileKey(turnId: string): string {
  return turnId.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'turn'
}

/**
 * 本地文件 Checkpoint 快照与一键回滚服务
 * 按 turnId 记录每个文件在首次被修改前的原始快照，支持磁盘轻量持久化与重启后无损回滚
 */
export class CheckpointService {
  private readonly baselinesByTurn = new Map<
    string,
    Map<string, FileBaselineSnapshot>
  >()
  private readonly latestDiffsByTurn = new Map<
    string,
    Map<string, FileDiffRecord>
  >()
  private readonly writeQueueByTurn = new Map<string, Promise<void>>()

  constructor(private readonly persistenceDir?: string) {}

  private getTurnFilePath(turnId: string): string | null {
    if (!this.persistenceDir) return null
    return path.join(this.persistenceDir, `${sanitizeTurnFileKey(turnId)}.json`)
  }

  private buildPersistedPayload(turnId: string): PersistedTurnFile {
    const turnMap = this.baselinesByTurn.get(turnId)
    const diffMap = this.latestDiffsByTurn.get(turnId)
    const baselines: PersistedBaselineEntry[] = []
    if (turnMap) {
      for (const snap of turnMap.values()) {
        const byteLength = snap.rawBytesBefore?.byteLength ?? snap.originalByteLength ?? 0
        const baselineOmitted =
          Boolean(snap.baselineOmitted) ||
          (snap.existedBefore &&
            (snap.rawBytesBefore === null || byteLength > MAX_PERSISTED_FILE_BYTES))
        const shouldPersistBytes =
          !baselineOmitted && snap.existedBefore && snap.rawBytesBefore !== null
        baselines.push({
          filePath: snap.filePath,
          relativePath: snap.relativePath,
          existedBefore: snap.existedBefore,
          contentBefore:
            !baselineOmitted && snap.contentBefore.length <= MAX_PERSISTED_FILE_BYTES
              ? snap.contentBefore
              : '',
          encodingBefore: snap.encodingBefore,
          rawBytesBeforeBase64: shouldPersistBytes
            ? snap.rawBytesBefore!.toString('base64')
            : null,
          ...(baselineOmitted ? { baselineOmitted: true } : {}),
          ...(byteLength > 0 ? { originalByteLength: byteLength } : {}),
        })
      }
    }
    const diffs: FileDiffRecord[] = []
    if (diffMap) {
      for (const item of diffMap.values()) {
        diffs.push({
          ...item,
          beforeContent:
            item.beforeContent.length <= MAX_PERSISTED_FILE_BYTES
              ? item.beforeContent
              : '[内容超过 4MB，已省略持久化预览]',
          afterContent:
            item.afterContent.length <= MAX_PERSISTED_FILE_BYTES
              ? item.afterContent
              : '[内容超过 4MB，已省略持久化预览]',
          patch:
            item.patch.length <= MAX_PERSISTED_FILE_BYTES
              ? item.patch
              : '[补丁超过 4MB，已省略持久化预览]',
        })
      }
    }
    return {
      turnId,
      updatedAt: Date.now(),
      baselines,
      diffs,
    }
  }

  private schedulePersistTurn(turnId: string): Promise<void> {
    const filePath = this.getTurnFilePath(turnId)
    if (!filePath || !this.persistenceDir) return Promise.resolve()

    const prev = this.writeQueueByTurn.get(turnId) ?? Promise.resolve()
    const next = prev
      .catch(() => undefined)
      .then(async () => {
        const turnMap = this.baselinesByTurn.get(turnId)
        const diffMap = this.latestDiffsByTurn.get(turnId)
        if ((!turnMap || turnMap.size === 0) && (!diffMap || diffMap.size === 0)) {
          await fs.rm(filePath, { force: true })
          return
        }
        await fs.mkdir(this.persistenceDir!, { recursive: true })
        const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`
        const payload = this.buildPersistedPayload(turnId)
        await fs.writeFile(tmpPath, JSON.stringify(payload), 'utf8')
        await fs.rename(tmpPath, filePath)
        await this.pruneOldTurnFiles()
      })
    this.writeQueueByTurn.set(turnId, next)
    return next
  }

  private async pruneOldTurnFiles(): Promise<void> {
    if (!this.persistenceDir) return
    try {
      const entries = await fs.readdir(this.persistenceDir, { withFileTypes: true })
      const candidates: Array<{ fullPath: string; mtimeMs: number }> = []
      for (const entry of entries) {
        if (!entry.isFile() || !entry.name.endsWith('.json') || entry.name.startsWith('_')) {
          continue
        }
        const fullPath = path.join(this.persistenceDir, entry.name)
        const stat = await fs.stat(fullPath).catch(() => null)
        if (stat) candidates.push({ fullPath, mtimeMs: stat.mtimeMs })
      }
      if (candidates.length <= MAX_PERSISTED_TURNS) return
      candidates.sort((a, b) => b.mtimeMs - a.mtimeMs)
      for (const stale of candidates.slice(MAX_PERSISTED_TURNS)) {
        await fs.rm(stale.fullPath, { force: true }).catch(() => undefined)
      }
    } catch {
      // 忽略清理异常，不影响主快照落盘
    }
  }

  private applyHydratedPayload(parsed: PersistedTurnFile): void {
    const turnMap = new Map<string, FileBaselineSnapshot>()
    for (const item of parsed.baselines || []) {
      const hasRawBase64 = typeof item.rawBytesBeforeBase64 === 'string'
      // 兼容识别 v0.3.1 历史落盘的超 4MB 省略条目，并与真实 0 字节文件（""）严格区分
      const isLegacyOmitted =
        item.baselineOmitted === undefined &&
        item.existedBefore &&
        item.rawBytesBeforeBase64 === null &&
        item.contentBefore === ''
      const baselineOmitted = Boolean(item.baselineOmitted) || isLegacyOmitted
      turnMap.set(item.relativePath, {
        filePath: item.filePath,
        relativePath: item.relativePath,
        existedBefore: item.existedBefore,
        contentBefore: item.contentBefore,
        encodingBefore: item.encodingBefore || 'utf-8',
        rawBytesBefore: hasRawBase64
          ? Buffer.from(item.rawBytesBeforeBase64!, 'base64')
          : null,
        ...(baselineOmitted ? { baselineOmitted: true } : {}),
        ...(typeof item.originalByteLength === 'number'
          ? { originalByteLength: item.originalByteLength }
          : {}),
      })
    }
    this.baselinesByTurn.set(parsed.turnId, turnMap)

    const diffMap = new Map<string, FileDiffRecord>()
    for (const diff of parsed.diffs || []) {
      diffMap.set(diff.relativePath, diff)
    }
    this.latestDiffsByTurn.set(parsed.turnId, diffMap)
  }

  private async hydrateTurnFromDisk(turnId: string): Promise<void> {
    if (this.baselinesByTurn.has(turnId) || this.latestDiffsByTurn.has(turnId)) return
    const filePath = this.getTurnFilePath(turnId)
    if (!filePath) return
    try {
      const raw = await fs.readFile(filePath, 'utf8')
      const parsed = JSON.parse(raw) as PersistedTurnFile
      if (parsed && parsed.turnId === turnId) {
        this.applyHydratedPayload(parsed)
      }
    } catch {
      // 磁盘不存在该轮次快照时保持空态
    }
  }

  private hydrateTurnFromDiskSync(turnId: string): void {
    if (this.latestDiffsByTurn.has(turnId)) return
    const filePath = this.getTurnFilePath(turnId)
    if (!filePath) return
    try {
      const raw = fsSync.readFileSync(filePath, 'utf8')
      const parsed = JSON.parse(raw) as PersistedTurnFile
      if (parsed && parsed.turnId === turnId) {
        this.applyHydratedPayload(parsed)
      }
    } catch {
      // 磁盘无对应快照时返回空数组
    }
  }

  /**
   * 等待当前所有待写入磁盘的 Checkpoint 快照落盘完成
   */
  async flush(): Promise<void> {
    await Promise.all(Array.from(this.writeQueueByTurn.values()).map((p) => p.catch(() => undefined)))
  }

  /**
   * 在写入磁盘前记录文件原始基线（同一 turn 内同一文件只记录首次修改前状态）
   */
  async captureBaseline(
    turnId: string,
    absolutePath: string,
    relativePath: string,
  ): Promise<FileBaselineSnapshot> {
    await this.hydrateTurnFromDisk(turnId)
    let turnMap = this.baselinesByTurn.get(turnId)
    if (!turnMap) {
      turnMap = new Map()
      this.baselinesByTurn.set(turnId, turnMap)
    }

    const existing = turnMap.get(relativePath)
    if (existing) {
      return existing
    }

    let existedBefore = false
    let contentBefore = ''
    let rawBytesBefore: Buffer | null = null
    let encodingBefore: WorkspaceTextEncoding = 'utf-8'
    try {
      rawBytesBefore = await fs.readFile(absolutePath)
      const decoded = looksLikeBinaryBuffer(rawBytesBefore)
        ? { text: '', encoding: 'utf-8' as const }
        : decodeWorkspaceTextBuffer(rawBytesBefore)
      contentBefore = decoded.text
      encodingBefore = decoded.encoding
      existedBefore = true
    } catch {
      existedBefore = false
      contentBefore = ''
      rawBytesBefore = null
      encodingBefore = 'utf-8'
    }

    const snapshot: FileBaselineSnapshot = {
      filePath: absolutePath,
      relativePath,
      existedBefore,
      contentBefore,
      rawBytesBefore,
      encodingBefore,
      ...(rawBytesBefore && rawBytesBefore.byteLength > MAX_PERSISTED_FILE_BYTES
        ? { baselineOmitted: true, originalByteLength: rawBytesBefore.byteLength }
        : rawBytesBefore
          ? { originalByteLength: rawBytesBefore.byteLength }
          : {}),
    }
    turnMap.set(relativePath, snapshot)
    await this.schedulePersistTurn(turnId)
    return snapshot
  }

  /**
   * 计算修改前后差异并生成 FileDiffRecord
   */
  recordDiff(
    turnId: string,
    baseline: FileBaselineSnapshot,
    afterContent: string,
  ): FileDiffRecord {
    const changes = diffLines(baseline.contentBefore, afterContent)
    let additions = 0
    let deletions = 0
    for (const part of changes) {
      const lineCount = part.count ?? 0
      if (part.added) additions += lineCount
      if (part.removed) deletions += lineCount
    }

    const patch = createTwoFilesPatch(
      `a/${baseline.relativePath}`,
      `b/${baseline.relativePath}`,
      baseline.contentBefore,
      afterContent,
      'before',
      'after',
      { context: 3 },
    )

    const record: FileDiffRecord = {
      turnId,
      filePath: baseline.filePath,
      relativePath: baseline.relativePath,
      existedBefore: baseline.existedBefore,
      beforeContent: baseline.contentBefore,
      afterContent,
      additions,
      deletions,
      patch,
      updatedAt: Date.now(),
    }

    let diffMap = this.latestDiffsByTurn.get(turnId)
    if (!diffMap) {
      diffMap = new Map()
      this.latestDiffsByTurn.set(turnId, diffMap)
    }
    diffMap.set(baseline.relativePath, record)
    void this.schedulePersistTurn(turnId)
    return record
  }

  /**
   * 写盘前校验快照是否可安全无损恢复，防止超 4MB 省略条目跨重启误写 0 字节文件
   */
  private assertBaselineRecoverable(baseline: FileBaselineSnapshot): void {
    if (baseline.existedBefore && baseline.baselineOmitted && baseline.rawBytesBefore === null) {
      throw new Error(
        `无法回滚 ${baseline.relativePath}：原始文件超过 4MB 未持久化完整字节快照，已拒绝覆盖磁盘以防数据丢失（请通过 Git 还原）`,
      )
    }
  }

  /**
   * 还原指定轮次下的单个文件
   */
  async revertFile(
    turnId: string,
    relativePath: string,
  ): Promise<{ restored: boolean; relativePath: string; existedBefore: boolean }> {
    await this.hydrateTurnFromDisk(turnId)
    const turnMap = this.baselinesByTurn.get(turnId)
    const baseline = turnMap?.get(relativePath)
    if (!baseline) {
      throw new Error(`未找到该文件的 Checkpoint 快照: ${relativePath}`)
    }

    this.assertBaselineRecoverable(baseline)

    if (baseline.existedBefore) {
      await fs.mkdir(path.dirname(baseline.filePath), { recursive: true })
      // 优先写回原始字节流，避免回滚时破坏 GB18030/BOM/CRLF 字节特征
      await fs.writeFile(
        baseline.filePath,
        baseline.rawBytesBefore ?? Buffer.from(baseline.contentBefore, 'utf8'),
      )
    } else {
      await fs.rm(baseline.filePath, { force: true })
    }

    turnMap?.delete(relativePath)
    this.latestDiffsByTurn.get(turnId)?.delete(relativePath)
    await this.schedulePersistTurn(turnId)

    return {
      restored: true,
      relativePath,
      existedBefore: baseline.existedBefore,
    }
  }

  /**
   * 回滚整轮（turnId）涉及的全部修改文件
   */
  async revertTurn(turnId: string): Promise<string[]> {
    await this.hydrateTurnFromDisk(turnId)
    const turnMap = this.baselinesByTurn.get(turnId)
    if (!turnMap || turnMap.size === 0) {
      return []
    }

    // 在修改磁盘前统一预检整轮基线，确保含超大省略文件时原子拒绝而不产生半回滚
    for (const baseline of turnMap.values()) {
      this.assertBaselineRecoverable(baseline)
    }

    const revertedPaths: string[] = []
    for (const relPath of Array.from(turnMap.keys())) {
      await this.revertFile(turnId, relPath)
      revertedPaths.push(relPath)
    }

    this.baselinesByTurn.delete(turnId)
    this.latestDiffsByTurn.delete(turnId)
    await this.schedulePersistTurn(turnId)
    return revertedPaths
  }

  /**
   * 异步按传入顺序批量水合并返回多个轮次的存活变更快照
   */
  async getDiffsForTurns(turnIds: string[]): Promise<FileDiffRecord[]> {
    const seen = new Set<string>()
    const result: FileDiffRecord[] = []
    for (const rawId of turnIds) {
      const turnId = rawId.trim()
      if (!turnId || seen.has(turnId)) continue
      seen.add(turnId)
      await this.hydrateTurnFromDisk(turnId)
      const diffMap = this.latestDiffsByTurn.get(turnId)
      if (diffMap) {
        result.push(...diffMap.values())
      }
    }
    return result
  }

  /**
   * 获取指定轮次的变更文件列表
   */
  getTurnDiffs(turnId: string): FileDiffRecord[] {
    this.hydrateTurnFromDiskSync(turnId)
    const diffMap = this.latestDiffsByTurn.get(turnId)
    return diffMap ? Array.from(diffMap.values()) : []
  }
}
