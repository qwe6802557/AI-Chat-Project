import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type { FileDiffRecord } from '../../electron/ipc/protocol'
import { runtimeBridge } from '@/services/runtime-bridge'
import { useAuthStore } from './auth'
import { useWorkspaceStore } from './workspace'

/**
 * 按轮次聚合的 Checkpoint 时间轴节点
 */
export interface CheckpointTimelineItem {
  label: string
  turnId: string
  summary: string
  fileCount: number
  additions: number
  deletions: number
  updatedAt: number
  files: string[]
}

const ACCEPTED_DIFF_KEYS_STORAGE = 'erj_code_accepted_diffs_v1'
const MAX_ACCEPTED_DIFF_KEYS = 300

function buildDiffAcceptKey(turnId: string, relativePath: string): string {
  return `${turnId}::${relativePath}`
}

function loadAcceptedKeysFromStorage(): string[] {
  try {
    const raw = localStorage.getItem(ACCEPTED_DIFF_KEYS_STORAGE)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((item): item is string => typeof item === 'string' && item.includes('::'))
      .slice(-MAX_ACCEPTED_DIFF_KEYS)
  } catch {
    return []
  }
}

function saveAcceptedKeysToStorage(keys: string[]): void {
  try {
    localStorage.setItem(
      ACCEPTED_DIFF_KEYS_STORAGE,
      JSON.stringify(keys.slice(-MAX_ACCEPTED_DIFF_KEYS)),
    )
  } catch {
    // 忽略本地存储配额或隐私模式异常
  }
}

/**
 * 本次工作区编码会话的 Diff 审阅与 Checkpoint 回滚状态
 * 底层 diffsByTurn 维护全部尚未回滚的轮次快照事实源，diffsByPath 仅派生最新待审阅视图
 */
export const useDiffReviewStore = defineStore('diffReview', () => {
  const diffsByTurn = ref<Record<string, Record<string, FileDiffRecord>>>({})
  const turnOrder = ref<string[]>([])
  const acceptedKeyList = ref<string[]>(loadAcceptedKeysFromStorage())

  const acceptedKeySet = computed(() => new Set(acceptedKeyList.value))

  const latestDiffByPath = computed<Record<string, FileDiffRecord>>(() => {
    const merged: Record<string, FileDiffRecord> = {}
    for (const turnId of turnOrder.value) {
      const turnMap = diffsByTurn.value[turnId]
      if (!turnMap) continue
      for (const [relPath, record] of Object.entries(turnMap)) {
        merged[relPath] = record
      }
    }
    return merged
  })

  const diffsByPath = computed<Record<string, FileDiffRecord>>(() => {
    const pending: Record<string, FileDiffRecord> = {}
    for (const [relPath, record] of Object.entries(latestDiffByPath.value)) {
      if (!acceptedKeySet.value.has(buildDiffAcceptKey(record.turnId, relPath))) {
        pending[relPath] = record
      }
    }
    return pending
  })

  const latestTurnId = computed<string>(() => {
    for (let i = turnOrder.value.length - 1; i >= 0; i -= 1) {
      const tid = turnOrder.value[i]
      const turnMap = diffsByTurn.value[tid]
      if (turnMap && Object.keys(turnMap).length > 0) {
        return tid
      }
    }
    return ''
  })

  const changedFiles = computed<FileDiffRecord[]>(() =>
    Object.values(diffsByPath.value).sort((a, b) => b.updatedAt - a.updatedAt),
  )

  const totalAdditions = computed(() =>
    changedFiles.value.reduce((sum, item) => sum + item.additions, 0),
  )

  const totalDeletions = computed(() =>
    changedFiles.value.reduce((sum, item) => sum + item.deletions, 0),
  )

  const checkpoints = computed<CheckpointTimelineItem[]>(() => {
    const orderedAsc: Array<[string, FileDiffRecord[]]> = []
    for (const turnId of turnOrder.value) {
      const turnMap = diffsByTurn.value[turnId]
      if (!turnMap) continue
      const items = Object.values(turnMap)
      if (items.length === 0) continue
      orderedAsc.push([turnId, items])
    }
    return orderedAsc
      .map(([turnId, items], idx) => {
        const additions = items.reduce((s, x) => s + x.additions, 0)
        const deletions = items.reduce((s, x) => s + x.deletions, 0)
        const updatedAt = Math.max(...items.map((x) => x.updatedAt))
        const firstName = items[0]?.relativePath.split('/').pop() || '变更快照'
        const summary =
          items.length > 1 ? `${firstName} 等 ${items.length} 个文件` : firstName
        return {
          label: `CP-${String(idx + 1).padStart(2, '0')}`,
          turnId,
          summary,
          fileCount: items.length,
          additions,
          deletions,
          updatedAt,
          files: items.map((x) => x.relativePath),
        }
      })
      .reverse()
  })

  const removeAcceptedKeys = (keysToRemove: Set<string>) => {
    if (keysToRemove.size === 0) return
    const next = acceptedKeyList.value.filter((k) => !keysToRemove.has(k))
    if (next.length !== acceptedKeyList.value.length) {
      acceptedKeyList.value = next
      saveAcceptedKeysToStorage(next)
    }
  }

  const removeTurnFileEntry = (turnId: string, relativePath: string) => {
    const currentTurn = diffsByTurn.value[turnId]
    if (!currentTurn || !(relativePath in currentTurn)) return
    const nextTurn = { ...currentTurn }
    delete nextTurn[relativePath]
    const nextAll = { ...diffsByTurn.value }
    if (Object.keys(nextTurn).length === 0) {
      delete nextAll[turnId]
      turnOrder.value = turnOrder.value.filter((id) => id !== turnId)
    } else {
      nextAll[turnId] = nextTurn
    }
    diffsByTurn.value = nextAll
  }

  const getDiffByPath = (relativePath: string): FileDiffRecord | null => {
    return diffsByPath.value[relativePath] || null
  }

  const getTurnFileDiff = (
    turnId: string | undefined,
    relativePath: string,
  ): FileDiffRecord | null => {
    if (turnId) {
      return diffsByTurn.value[turnId]?.[relativePath] || null
    }
    return getDiffByPath(relativePath)
  }

  /**
   * 按逆序（LIFO）解析待撤回轮次集合中仍存活的底层 Checkpoint 目标
   */
  const getRewindTargetsForTurns = (
    turnIdsDesc: string[],
  ): { affectedTurnIds: string[]; affectedFiles: string[] } => {
    const affectedTurnIds: string[] = []
    const affectedFiles: string[] = []
    const seenFiles = new Set<string>()
    for (const tid of turnIdsDesc) {
      const turnMap = diffsByTurn.value[tid]
      if (!turnMap) continue
      const items = Object.values(turnMap)
      if (items.length === 0) continue
      affectedTurnIds.push(tid)
      for (const item of items) {
        if (!seenFiles.has(item.relativePath)) {
          seenFiles.add(item.relativePath)
          affectedFiles.push(item.relativePath)
        }
      }
    }
    return { affectedTurnIds, affectedFiles }
  }

  const recordAgentDiff = (diff: FileDiffRecord) => {
    const existingTurn = diffsByTurn.value[diff.turnId]
    diffsByTurn.value = {
      ...diffsByTurn.value,
      [diff.turnId]: {
        ...(existingTurn || {}),
        [diff.relativePath]: diff,
      },
    }
    if (!turnOrder.value.includes(diff.turnId)) {
      turnOrder.value = [...turnOrder.value, diff.turnId]
    }
    removeAcceptedKeys(new Set([buildDiffAcceptKey(diff.turnId, diff.relativePath)]))
  }

  /**
   * 以会话级快照集合原子替换当前视图状态（保留跨重启的已接受审阅记录）
   */
  const replaceSessionDiffs = (diffs: FileDiffRecord[]) => {
    const nextByTurn: Record<string, Record<string, FileDiffRecord>> = {}
    const nextOrder: string[] = []
    const seenTurns = new Set<string>()
    for (const item of diffs) {
      if (!item?.turnId || !item?.relativePath) continue
      if (!seenTurns.has(item.turnId)) {
        seenTurns.add(item.turnId)
        nextOrder.push(item.turnId)
      }
      if (!nextByTurn[item.turnId]) {
        nextByTurn[item.turnId] = {}
      }
      nextByTurn[item.turnId][item.relativePath] = item
    }
    diffsByTurn.value = nextByTurn
    turnOrder.value = nextOrder
  }

  /**
   * 标记单文件当前最新版本审阅已接受（移出待审阅队列，底层快照保留供消息撤回使用）
   */
  const acceptFileDiff = (relativePath: string) => {
    const latest = latestDiffByPath.value[relativePath]
    if (latest) {
      const acceptKey = buildDiffAcceptKey(latest.turnId, relativePath)
      const next = [
        ...acceptedKeyList.value.filter((k) => k !== acceptKey),
        acceptKey,
      ].slice(-MAX_ACCEPTED_DIFF_KEYS)
      acceptedKeyList.value = next
      saveAcceptedKeysToStorage(next)
    }
    const workspaceStore = useWorkspaceStore()
    workspaceStore.setTabViewMode(relativePath, 'code')
  }

  /**
   * 通过 Checkpoint 按 LIFO 栈序还原单个文件（传 targetTurnId 时同步回滚该轮及之后的同文件变更）
   */
  const revertFile = async (relativePath: string, targetTurnId?: string) => {
    const matchingTurnsAsc = turnOrder.value.filter(
      (tid) => Boolean(diffsByTurn.value[tid]?.[relativePath]),
    )
    if (matchingTurnsAsc.length === 0) return

    const targetIdx =
      targetTurnId && matchingTurnsAsc.includes(targetTurnId)
        ? matchingTurnsAsc.indexOf(targetTurnId)
        : matchingTurnsAsc.length - 1
    const turnsToRevertDesc = matchingTurnsAsc.slice(targetIdx).reverse()

    const authStore = useAuthStore()
    const workspaceStore = useWorkspaceStore()
    if (authStore.isUiPreviewMode) {
      const oldestTurn = turnsToRevertDesc[turnsToRevertDesc.length - 1]
      const oldestRecord = diffsByTurn.value[oldestTurn]?.[relativePath]
      const keysToRemove = new Set<string>()
      for (const tid of turnsToRevertDesc) {
        removeTurnFileEntry(tid, relativePath)
        keysToRemove.add(buildDiffAcceptKey(tid, relativePath))
      }
      removeAcceptedKeys(keysToRemove)
      const tab = workspaceStore.openTabs.find((t) => t.relativePath === relativePath)
      if (tab && oldestRecord) {
        tab.content = oldestRecord.beforeContent
        tab.savedContent = oldestRecord.beforeContent
        tab.isDirty = false
        tab.viewMode = 'code'
      }
      return
    }

    const keysToRemove = new Set<string>()
    try {
      for (const tid of turnsToRevertDesc) {
        await runtimeBridge.invoke({
          type: 'checkpoint:revert-file',
          turnId: tid,
          relativePath,
        })
        removeTurnFileEntry(tid, relativePath)
        keysToRemove.add(buildDiffAcceptKey(tid, relativePath))
      }
    } finally {
      removeAcceptedKeys(keysToRemove)
    }
    await workspaceStore.reloadOpenTabFromDisk(relativePath)
    await workspaceStore.refreshGitStatus()
  }

  /**
   * 按 LIFO 栈序一键回滚目标轮次及其后的全部存活 Checkpoint 改动
   */
  const revertTurn = async (turnId?: string) => {
    const targetTurn = turnId || latestTurnId.value
    if (!targetTurn) return

    const targetIdx = turnOrder.value.indexOf(targetTurn)
    const turnsToRevertDesc =
      targetIdx >= 0
        ? turnOrder.value
            .slice(targetIdx)
            .filter((tid) => {
              const map = diffsByTurn.value[tid]
              return Boolean(map && Object.keys(map).length > 0)
            })
            .reverse()
        : [targetTurn]

    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode) {
      for (const tid of turnsToRevertDesc) {
        const targets = Object.keys(diffsByTurn.value[tid] || {})
        for (const rel of targets) {
          await revertFile(rel, tid)
        }
      }
      return
    }

    const revertedSet = new Set<string>()
    const keysToRemove = new Set<string>()
    try {
      for (const tid of turnsToRevertDesc) {
        const res = await runtimeBridge.invoke<{ reverted: string[] }>({
          type: 'checkpoint:revert-turn',
          turnId: tid,
        })
        const revertedPaths = Array.isArray(res?.reverted) ? res.reverted : []
        for (const rel of revertedPaths) {
          revertedSet.add(rel)
          keysToRemove.add(buildDiffAcceptKey(tid, rel))
        }
        const existingMap = diffsByTurn.value[tid]
        if (existingMap) {
          for (const rel of Object.keys(existingMap)) {
            keysToRemove.add(buildDiffAcceptKey(tid, rel))
          }
        }
        const nextAll = { ...diffsByTurn.value }
        delete nextAll[tid]
        diffsByTurn.value = nextAll
        turnOrder.value = turnOrder.value.filter((id) => id !== tid)
      }
    } finally {
      removeAcceptedKeys(keysToRemove)
    }

    const workspaceStore = useWorkspaceStore()
    for (const rel of revertedSet) {
      await workspaceStore.reloadOpenTabFromDisk(rel)
    }
    await Promise.all([
      workspaceStore.refreshTree(),
      workspaceStore.refreshGitStatus(),
    ])
  }

  const clearAll = () => {
    diffsByTurn.value = {}
    turnOrder.value = []
  }

  return {
    diffsByTurn,
    diffsByPath,
    latestTurnId,
    changedFiles,
    totalAdditions,
    totalDeletions,
    checkpoints,
    getDiffByPath,
    getTurnFileDiff,
    getRewindTargetsForTurns,
    recordAgentDiff,
    replaceSessionDiffs,
    acceptFileDiff,
    revertFile,
    revertTurn,
    clearAll,
  }
})
