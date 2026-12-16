import { flushPromises, mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import GitHistorySidebar from '../GitHistorySidebar.vue'

describe('GitHistorySidebar', () => {
  it('展示提交列表与未推送标识，展开提交按需加载变更文件并触发选择事件', async () => {
    const loadFiles = vi.fn().mockResolvedValue([
      { relativePath: 'src/app.ts', status: 'M', additions: 8, deletions: 2 },
    ])

    const wrapper = mount(GitHistorySidebar, {
      props: {
        commits: [
          {
            hash: '1234567890abcdef1234567890abcdef12345678',
            shortHash: '1234567',
            subject: 'feat(git): 实现真实 Diff 审查',
            author: 'Alice',
            timestamp: Date.now() - 60_000,
            unpushed: true,
          },
        ],
        loading: false,
        loadFiles,
      },
    })

    expect(wrapper.text()).toContain('1234567')
    expect(wrapper.text()).toContain('↑')
    expect(wrapper.text()).toContain('feat(git): 实现真实 Diff 审查')

    await wrapper.find('.commit-row').trigger('click')
    await flushPromises()

    expect(loadFiles).toHaveBeenCalledWith('1234567890abcdef1234567890abcdef12345678')
    expect(wrapper.find('.commit-file-row').text()).toContain('app.ts')

    await wrapper.find('.commit-file-row').trigger('click')
    expect(wrapper.emitted('select-file')?.[0]).toEqual([
      '1234567890abcdef1234567890abcdef12345678',
      'src/app.ts',
    ])
  })
})
