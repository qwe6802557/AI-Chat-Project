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

/**
 * 本次工作区编码会话的 Diff 审阅与 Checkpoint 回滚状态
 */
export const useDiffReviewStore = defineStore('diffReview', () => {
  const diffsByPath = ref<Record<string, FileDiffRecord>>({})
  const latestTurnId = ref<string>('')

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
    const groups = new Map<string, FileDiffRecord[]>()
    for (const item of changedFiles.value) {
      const list = groups.get(item.turnId) || []
      list.push(item)
      groups.set(item.turnId, list)
    }
    const orderedAsc = Array.from(groups.entries()).sort((a, b) => {
      const timeA = Math.max(...a[1].map((x) => x.updatedAt))
      const timeB = Math.max(...b[1].map((x) => x.updatedAt))
      return timeA - timeB
    })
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

  const getDiffByPath = (relativePath: string): FileDiffRecord | null => {
    return diffsByPath.value[relativePath] || null
  }

  const recordAgentDiff = (diff: FileDiffRecord) => {
    latestTurnId.value = diff.turnId
    diffsByPath.value = {
      ...diffsByPath.value,
      [diff.relativePath]: diff,
    }
  }

  /**
   * 标记单文件审阅已接受（将改动从待审阅队列移除，磁盘保持最新内容）
   */
  const acceptFileDiff = (relativePath: string) => {
    const next = { ...diffsByPath.value }
    delete next[relativePath]
    diffsByPath.value = next
    const workspaceStore = useWorkspaceStore()
    workspaceStore.setTabViewMode(relativePath, 'code')
  }

  /**
   * 通过 Checkpoint 还原单个文件至本轮编辑前状态
   */
  const revertFile = async (relativePath: string) => {
    const record = diffsByPath.value[relativePath]
    if (!record) return
    const authStore = useAuthStore()
    const workspaceStore = useWorkspaceStore()
    if (authStore.isUiPreviewMode) {
      const next = { ...diffsByPath.value }
      delete next[relativePath]
      diffsByPath.value = next
      const tab = workspaceStore.openTabs.find((t) => t.relativePath === relativePath)
      if (tab) {
        tab.content = record.beforeContent
        tab.savedContent = record.beforeContent
        tab.isDirty = false
        tab.viewMode = 'code'
      }
      return
    }
    await runtimeBridge.invoke({
      type: 'checkpoint:revert-file',
      turnId: record.turnId,
      relativePath,
    })
    const next = { ...diffsByPath.value }
    delete next[relativePath]
    diffsByPath.value = next
    await workspaceStore.reloadOpenTabFromDisk(relativePath)
    await workspaceStore.refreshGitStatus()
  }

  /**
   * 一键回滚整轮 Checkpoint 改动
   */
  const revertTurn = async (turnId?: string) => {
    const targetTurn = turnId || latestTurnId.value
    if (!targetTurn) return
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode) {
      const targets = Object.values(diffsByPath.value)
        .filter((item) => item.turnId === targetTurn)
        .map((item) => item.relativePath)
      for (const rel of targets) {
        await revertFile(rel)
      }
      return
    }
    const res = await runtimeBridge.invoke<{ reverted: string[] }>({
      type: 'checkpoint:revert-turn',
      turnId: targetTurn,
    })
    const next = { ...diffsByPath.value }
    for (const rel of res.reverted) {
      delete next[rel]
    }
    diffsByPath.value = next

    const workspaceStore = useWorkspaceStore()
    for (const rel of res.reverted) {
      await workspaceStore.reloadOpenTabFromDisk(rel)
    }
    await Promise.all([
      workspaceStore.refreshTree(),
      workspaceStore.refreshGitStatus(),
    ])
  }

  const clearAll = () => {
    diffsByPath.value = {}
    latestTurnId.value = ''
  }

  return {
    diffsByPath,
    latestTurnId,
    changedFiles,
    totalAdditions,
    totalDeletions,
    checkpoints,
    getDiffByPath,
    recordAgentDiff,
    acceptFileDiff,
    revertFile,
    revertTurn,
    clearAll,
  }
})
