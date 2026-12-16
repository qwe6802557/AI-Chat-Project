import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import SubagentTraceDetail from '../SubagentTraceDetail.vue'

describe('SubagentTraceDetail', () => {
  it('渲染隔离写子代理的步数、Token、子步骤轨迹并触发进入审阅事件', async () => {
    const wrapper = mount(SubagentTraceDetail, {
      props: {
        subagent: {
          subagentId: 'sub_01',
          role: '路由审计员',
          task: '审查路由守卫并补充单元测试',
          mode: 'worker',
          status: 'done',
          currentStep: 3,
          maxSteps: 8,
          worktreeBranch: 'wt/sub-router',
          worktreePath: 'C:/AppData/worktrees/sub-router',
          changedFiles: ['src/router/index.ts'],
          usage: { promptTokens: 320, completionTokens: 120, totalTokens: 440 },
          childSteps: [
            {
              id: 'c1',
              name: 'read_file',
              title: '读取文件',
              status: 'success',
              summary: 'src/router/index.ts',
              durationMs: 14,
            },
            {
              id: 'c2',
              name: 'edit_file',
              title: '精准编辑',
              status: 'success',
              summary: '+12 / -2 行',
              durationMs: 28,
            },
          ],
        },
      },
    })

    expect(wrapper.text()).toContain('隔离写')
    expect(wrapper.text()).toContain('路由审计员')
    expect(wrapper.text()).toContain('3/8 步')
    expect(wrapper.text()).toContain('440 tok')
    expect(wrapper.text()).toContain('wt/sub-router')
    expect(wrapper.findAll('.child-step-row')).toHaveLength(2)

    await wrapper.find('.wt-jump-btn').trigger('click')
    expect(wrapper.emitted('open-worktree')?.[0]).toEqual([
      'C:/AppData/worktrees/sub-router',
      'wt/sub-router',
    ])
  })
})
