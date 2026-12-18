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

  it('在收到结构化冲突时渲染远端 Worktree 冲突引导卡并支持文件定位、终端打开与派发 Agent，切换分支后自动清空', async () => {
    const wrapper = mount(WorktreeMergeModal, {
      props: {
        open: true,
        worktreePath: 'ssh://prod/home/ubuntu/.erj-code-server/worktrees/demo',
        sourceBranch: 'wt/ssh-feat',
        defaultTargetBranch: 'main',
        branches: ['main', 'develop', 'wt/ssh-feat'],
        agentBusy: false,
      },
      global: {
        stubs: {
          Teleport: true,
        },
      },
    })

    const conflict = {
      sourceBranch: 'wt/ssh-feat',
      targetBranch: 'main',
      strategy: 'squash' as const,
      files: ['src/app.ts', 'src/ssh.ts'],
      worktreePath: 'ssh://prod/home/ubuntu/.erj-code-server/worktrees/demo',
      parentRepoRoot: 'ssh://prod/home/ubuntu/repo',
      abortedCleanly: true,
      isRemote: true,
    }
    ;(wrapper.vm as unknown as { setConflict: (c: typeof conflict | null) => void }).setConflict(
      conflict,
    )
    await wrapper.vm.$nextTick()

    expect(wrapper.text()).toContain('检测到 2 个文件合并冲突')
    expect(wrapper.text()).toContain('SSH 远端')
    expect(wrapper.text()).toContain('git merge main')

    await wrapper.find('.file-row').trigger('click')
    expect(wrapper.emitted('open-conflict-file')?.[0]).toEqual(['src/app.ts'])

    await wrapper.find('.act-ghost').trigger('click')
    expect(wrapper.emitted('open-terminal')).toHaveLength(1)

    await wrapper.find('.act-primary').trigger('click')
    expect(wrapper.emitted('delegate-agent')?.[0]).toEqual([conflict])

    // 切换目标基线分支自动清除旧冲突卡
    await wrapper.find('#wt-target-branch').setValue('develop')
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.wt-conflict-card').exists()).toBe(false)
  })
})
