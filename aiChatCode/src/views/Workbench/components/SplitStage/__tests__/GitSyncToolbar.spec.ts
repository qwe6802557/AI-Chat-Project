import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import GitSyncToolbar from '../GitSyncToolbar.vue'

describe('GitSyncToolbar', () => {
  it('展示当前分支、ahead/behind 遥测计数，并触发 fetch/pull/push 与 Worktree 合并事件', async () => {
    const wrapper = mount(GitSyncToolbar, {
      props: {
        gitSummary: {
          isGitRepo: true,
          branch: 'wt/feat-git',
          upstream: 'origin/wt/feat-git',
          ahead: 2,
          behind: 1,
          hasRemote: true,
          isWorktree: true,
          parentRepoRoot: 'D:/repo',
          dirtyCount: 1,
          fileStatuses: { 'a.ts': 'M' },
        },
        syncAction: '',
        workspaceRoot: 'C:/AppData/worktrees/demo',
      },
    })

    expect(wrapper.find('.branch-chip').text()).toContain('wt/feat-git')
    expect(wrapper.find('.branch-chip').text()).toContain('WT')
    expect(wrapper.find('.sync-counts').text()).toContain('↑2')
    expect(wrapper.find('.sync-counts').text()).toContain('↓1')

    const syncButtons = wrapper.findAll('.sync-icon-btn')
    expect(syncButtons).toHaveLength(3)
    await syncButtons[0].trigger('click')
    await syncButtons[1].trigger('click')
    await syncButtons[2].trigger('click')
    await wrapper.find('.wt-merge-btn').trigger('click')
    await wrapper.find('.wt-back-btn').trigger('click')

    expect(wrapper.emitted('fetch')).toHaveLength(1)
    expect(wrapper.emitted('pull')).toHaveLength(1)
    expect(wrapper.emitted('push')).toHaveLength(1)
    expect(wrapper.emitted('open-worktree-merge')).toHaveLength(1)
    expect(wrapper.emitted('exit-worktree')).toHaveLength(1)
  })

  it('无远程仓库时禁用 fetch/pull/push 按钮且不展示合并回流按钮', () => {
    const wrapper = mount(GitSyncToolbar, {
      props: {
        gitSummary: {
          isGitRepo: true,
          branch: 'main',
          hasRemote: false,
          isWorktree: false,
          dirtyCount: 0,
          fileStatuses: {},
        },
        syncAction: '',
        workspaceRoot: 'D:/repo',
      },
    })

    for (const btn of wrapper.findAll('.sync-icon-btn')) {
      expect((btn.element as HTMLButtonElement).disabled).toBe(true)
    }
    expect(wrapper.find('.wt-merge-btn').exists()).toBe(false)
  })
})
