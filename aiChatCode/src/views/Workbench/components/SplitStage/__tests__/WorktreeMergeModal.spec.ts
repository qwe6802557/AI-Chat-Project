import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import WorktreeMergeModal from '../WorktreeMergeModal.vue'

describe('WorktreeMergeModal', () => {
  it('默认选中基线分支与 Squash 合并并清理 Worktree，支持切换策略与仅删除二次确认', async () => {
    const wrapper = mount(WorktreeMergeModal, {
      props: {
        open: false,
        worktreePath: 'C:/AppData/worktrees/demo',
        sourceBranch: 'wt/feat-auth',
        defaultTargetBranch: 'main',
        branches: ['main', 'develop', 'wt/feat-auth'],
      },
      global: {
        stubs: {
          Teleport: true,
        },
      },
    })

    await wrapper.setProps({ open: true })
    await wrapper.vm.$nextTick()

    const options = wrapper.findAll('#wt-target-branch option').map((o) => o.text())
    expect(options).toEqual(['main', 'develop'])

    // 切换为普通 Merge 并提交
    const strategyBtns = wrapper.findAll('.strategy-opt')
    await strategyBtns[1].trigger('click')
    await wrapper.find('#wt-merge-msg').setValue('merge: 合并 wt/feat-auth')
    await wrapper.find('.wt-primary-btn').trigger('click')

    expect(wrapper.emitted('merge')?.[0]).toEqual([
      {
        worktreePath: 'C:/AppData/worktrees/demo',
        targetBranch: 'main',
        strategy: 'merge',
        commitMessage: 'merge: 合并 wt/feat-auth',
        cleanupAfterMerge: true,
      },
    ])

    // 仅删除 Worktree 需二次确认
    await wrapper.find('.wt-danger-ghost').trigger('click')
    expect(wrapper.emitted('remove-only')).toBeUndefined()
    await wrapper.find('.wt-danger-solid').trigger('click')
    expect(wrapper.emitted('remove-only')?.[0]).toEqual([
      { worktreePath: 'C:/AppData/worktrees/demo' },
    ])
  })
})
