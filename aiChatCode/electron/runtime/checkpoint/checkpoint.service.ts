import fs from 'node:fs/promises'
import path from 'node:path'
import { createTwoFilesPatch, diffLines } from 'diff'
import type { FileDiffRecord } from '../../ipc/protocol'

interface FileBaselineSnapshot {
  filePath: string
  relativePath: string
  existedBefore: boolean
  contentBefore: string
}

/**
 * 本地文件 Checkpoint 快照与一键回滚服务
 * 按 turnId 记录每个文件在首次被修改前的原始快照，支持单文件还原与整轮无损回滚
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

  /**
   * 在写入磁盘前记录文件原始基线（同一 turn 内同一文件只记录首次修改前状态）
   */
  async captureBaseline(
    turnId: string,
    absolutePath: string,
    relativePath: string,
  ): Promise<FileBaselineSnapshot> {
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
    try {
      contentBefore = await fs.readFile(absolutePath, 'utf8')
      existedBefore = true
    } catch {
      existedBefore = false
      contentBefore = ''
    }

    const snapshot: FileBaselineSnapshot = {
      filePath: absolutePath,
      relativePath,
      existedBefore,
      contentBefore,
    }
    turnMap.set(relativePath, snapshot)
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
    return record
  }

  /**
   * 还原指定轮次下的单个文件
   */
  async revertFile(
    turnId: string,
    relativePath: string,
  ): Promise<{ restored: boolean; relativePath: string; existedBefore: boolean }> {
    const turnMap = this.baselinesByTurn.get(turnId)
    const baseline = turnMap?.get(relativePath)
    if (!baseline) {
      throw new Error(`未找到该文件的 Checkpoint 快照: ${relativePath}`)
    }

    if (baseline.existedBefore) {
      await fs.mkdir(path.dirname(baseline.filePath), { recursive: true })
      await fs.writeFile(baseline.filePath, baseline.contentBefore, 'utf8')
    } else {
      await fs.rm(baseline.filePath, { force: true })
    }

    turnMap?.delete(relativePath)
    this.latestDiffsByTurn.get(turnId)?.delete(relativePath)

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
    const turnMap = this.baselinesByTurn.get(turnId)
    if (!turnMap || turnMap.size === 0) {
      return []
    }

    const revertedPaths: string[] = []
    for (const relPath of Array.from(turnMap.keys())) {
      await this.revertFile(turnId, relPath)
      revertedPaths.push(relPath)
    }

    this.baselinesByTurn.delete(turnId)
    this.latestDiffsByTurn.delete(turnId)
    return revertedPaths
  }

  /**
   * 获取指定轮次的变更文件列表
   */
  getTurnDiffs(turnId: string): FileDiffRecord[] {
    const diffMap = this.latestDiffsByTurn.get(turnId)
    return diffMap ? Array.from(diffMap.values()) : []
  }
}
