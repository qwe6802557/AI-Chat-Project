import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FileDiffRecord } from '../../../electron/ipc/protocol'
import { runtimeBridge } from '@/services/runtime-bridge'
import { useDiffReviewStore } from '../diffReview'
import { useWorkspaceStore } from '../workspace'

describe('useDiffReviewStore & dirty conflict protection', () => {
  beforeEach(() => {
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
})
