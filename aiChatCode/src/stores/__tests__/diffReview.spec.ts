import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FileDiffRecord } from '../../../electron/ipc/protocol'
import { runtimeBridge } from '@/services/runtime-bridge'
import { useDiffReviewStore } from '../diffReview'
import { useWorkspaceStore } from '../workspace'

describe('useDiffReviewStore & dirty conflict protection', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('未脏标签自动切入 Diff 视图；已脏标签弹出非破坏性冲突保护', () => {
    const workspace = useWorkspaceStore()
    const diffStore = useDiffReviewStore()

    const diffA: FileDiffRecord = {
      turnId: 'turn_1',
      filePath: '/repo/src/a.ts',
      relativePath: 'src/a.ts',
      existedBefore: true,
      beforeContent: 'const a = 1',
      afterContent: 'const a = 2',
      additions: 1,
      deletions: 1,
      patch: '',
      updatedAt: Date.now(),
    }

    diffStore.recordAgentDiff(diffA)
    workspace.handleAgentDiskChange(diffA)

    expect(workspace.activeTab?.relativePath).toBe('src/a.ts')
    expect(workspace.activeTab?.viewMode).toBe('diff')
    expect(workspace.activeTab?.diskConflict).toBeNull()

    // 模拟用户手动修改（标脏）后 Agent 再次写入磁盘
    workspace.updateTabContent('src/a.ts', 'const a = 999')
    expect(workspace.activeTab?.isDirty).toBe(true)

    const diffA2: FileDiffRecord = { ...diffA, afterContent: 'const a = 3' }
    workspace.handleAgentDiskChange(diffA2)

    expect(workspace.activeTab?.content).toBe('const a = 999')
    expect(workspace.activeTab?.diskConflict?.afterContent).toBe('const a = 3')

    workspace.acceptDiskConflict('src/a.ts')
    expect(workspace.activeTab?.content).toBe('const a = 3')
    expect(workspace.activeTab?.isDirty).toBe(false)
    expect(workspace.activeTab?.diskConflict).toBeNull()
  })

  it('调用 revertFile 应通过 Runtime 还原磁盘并移除待审阅记录', async () => {
    const invokeSpy = vi
      .spyOn(runtimeBridge, 'invoke')
      .mockResolvedValue({ restored: true, relativePath: 'src/b.ts', content: 'old' })

    const diffStore = useDiffReviewStore()
    diffStore.recordAgentDiff({
      turnId: 'turn_2',
      filePath: '/repo/src/b.ts',
      relativePath: 'src/b.ts',
      existedBefore: true,
      beforeContent: 'old',
      afterContent: 'new',
      additions: 1,
      deletions: 1,
      patch: '',
      updatedAt: Date.now(),
    })

    await diffStore.revertFile('src/b.ts')
    expect(diffStore.changedFiles).toHaveLength(0)
    expect(invokeSpy).toHaveBeenCalledWith({
      type: 'checkpoint:revert-file',
      turnId: 'turn_2',
      relativePath: 'src/b.ts',
    })
    invokeSpy.mockRestore()
  })

  it('同文件多轮改动保留双层快照，acceptFileDiff 不丢失撤回追踪，且回退后暴露早期轮次', async () => {
    const invokeSpy = vi
      .spyOn(runtimeBridge, 'invoke')
      .mockResolvedValue({ restored: true, relativePath: 'src/a.ts', existedBefore: true })

    const diffStore = useDiffReviewStore()
    const baseTime = 1_700_000_000_000
    diffStore.recordAgentDiff({
      turnId: 'turn_1',
      filePath: '/repo/src/a.ts',
      relativePath: 'src/a.ts',
      existedBefore: true,
      beforeContent: 'v0',
      afterContent: 'v1',
      additions: 1,
      deletions: 1,
      patch: '',
      updatedAt: baseTime,
    })
    diffStore.recordAgentDiff({
      turnId: 'turn_2',
      filePath: '/repo/src/a.ts',
      relativePath: 'src/a.ts',
      existedBefore: true,
      beforeContent: 'v1',
      afterContent: 'v2',
      additions: 1,
      deletions: 1,
      patch: '',
      updatedAt: baseTime + 1000,
    })

    expect(diffStore.checkpoints.map((c) => c.turnId)).toEqual(['turn_2', 'turn_1'])
    expect(diffStore.getTurnFileDiff('turn_1', 'src/a.ts')?.afterContent).toBe('v1')
    expect(diffStore.getTurnFileDiff('turn_2', 'src/a.ts')?.afterContent).toBe('v2')

    diffStore.acceptFileDiff('src/a.ts')
    expect(diffStore.changedFiles).toHaveLength(0)
    expect(diffStore.checkpoints).toHaveLength(2)
    expect(diffStore.getRewindTargetsForTurns(['turn_2', 'turn_1'])).toEqual({
      affectedTurnIds: ['turn_2', 'turn_1'],
      affectedFiles: ['src/a.ts'],
    })

    await diffStore.revertFile('src/a.ts')
    expect(invokeSpy).toHaveBeenCalledWith({
      type: 'checkpoint:revert-file',
      turnId: 'turn_2',
      relativePath: 'src/a.ts',
    })
    expect(diffStore.diffsByPath['src/a.ts']?.turnId).toBe('turn_1')
    expect(diffStore.checkpoints.map((c) => c.turnId)).toEqual(['turn_1'])
    invokeSpy.mockRestore()
  })

  it('切换不同工作区时自动清空上一项目的 Diff 与 Checkpoint 时间轴', async () => {
    const invokeSpy = vi.spyOn(runtimeBridge, 'invoke').mockImplementation(async (payload) => {
      if (payload.type === 'workspace:set-root') {
        return { workspaceRoot: payload.rootPath }
      }
      if (payload.type === 'workspace:list-tree') return []
      if (payload.type === 'workspace:list-files') return []
      if (payload.type === 'workspace:git-status') {
        return {
          isGitRepo: false,
          branch: '',
          dirtyCount: 0,
          fileStatuses: {},
        }
      }
      if (payload.type === 'workspace:git-branches') {
        return { isGitRepo: false, current: '', branches: [] }
      }
      if (payload.type === 'workspace:git-worktree-list') return []
      return {}
    })

    const workspace = useWorkspaceStore()
    const diffStore = useDiffReviewStore()
    await workspace.openWorkspace('/repo-a')

    diffStore.recordAgentDiff({
      turnId: 'turn_repo_a',
      filePath: '/repo-a/src/index.ts',
      relativePath: 'src/index.ts',
      existedBefore: true,
      beforeContent: 'a0',
      afterContent: 'a1',
      additions: 1,
      deletions: 1,
      patch: '',
      updatedAt: Date.now(),
    })
    expect(diffStore.checkpoints).toHaveLength(1)

    await workspace.openWorkspace('/repo-b')
    expect(diffStore.checkpoints).toHaveLength(0)
    expect(diffStore.changedFiles).toHaveLength(0)
    invokeSpy.mockRestore()
  })
})
