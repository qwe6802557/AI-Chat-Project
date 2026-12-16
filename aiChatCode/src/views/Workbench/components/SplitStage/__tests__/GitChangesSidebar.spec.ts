import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import GitChangesSidebar from '../GitChangesSidebar.vue'

describe('GitChangesSidebar', () => {
  it('按已暂存与未暂存分组展示真实变更，支持暂存、取消暂存与丢弃二次确认', async () => {
    const wrapper = mount(GitChangesSidebar, {
      props: {
        stagedPaths: ['src/staged.ts'],
        unstagedPaths: ['src/modified.ts', 'src/new.ts'],
        fileStatuses: {
          'src/staged.ts': 'M',
          'src/modified.ts': 'M',
          'src/new.ts': 'U',
        },
        fileStats: {
          'src/staged.ts': { additions: 5, deletions: 2 },
          'src/modified.ts': { additions: 3, deletions: 1 },
          'src/new.ts': { additions: 10, deletions: 0 },
        },
        activePath: 'src/modified.ts',
        filterOpen: false,
        fileFilter: '',
      },
    })

    expect(wrapper.text()).toContain('已暂存更改')
    expect(wrapper.text()).toContain('staged.ts')
    expect(wrapper.text()).toContain('+5')
    expect(wrapper.text()).toContain('-2')

    // 点击已暂存文件打开 staged Diff
    const rows = wrapper.findAll('.git-file-row')
    await rows[0].trigger('click')
    expect(wrapper.emitted('open-file')?.[0]).toEqual(['src/staged.ts', 'staged'])

    // 点击未跟踪文件的丢弃按钮应弹出内联二次确认条，确认后才触发 discard
    const untrackedDiscardBtn = rows[2].find('.file-act-btn.danger')
    await untrackedDiscardBtn.trigger('click')
    expect(wrapper.find('.discard-confirm-strip').text()).toContain('将永久删除未跟踪文件')
    expect(wrapper.emitted('discard')).toBeUndefined()

    await wrapper.find('.discard-btn.danger').trigger('click')
    expect(wrapper.emitted('discard')?.[0]).toEqual([['src/new.ts']])

    // 点击全部暂存
    const stageAllBtn = wrapper
      .findAll('.group-act-btn')
      .find((b) => b.text().includes('全部暂存'))
    await stageAllBtn!.trigger('click')
    expect(wrapper.emitted('stage')?.[0]).toEqual([['src/modified.ts', 'src/new.ts'], true])
  })
})
