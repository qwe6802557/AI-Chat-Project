import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import ConcurrentMissionSection from '../ConcurrentMissionSection.vue'

describe('ConcurrentMissionSection', () => {
  it('展示跨会话并发任务与待审批状态，支持点击聚焦与中止后台任务', async () => {
    const wrapper = mount(ConcurrentMissionSection, {
      props: {
        missions: [
          {
            sessionId: 'sess-approve',
            title: '修复网关超时重试',
            workspaceRoot: 'D:/repo',
            branch: 'wt/fix-retry',
            status: 'awaiting_approval',
            currentStepIndex: 2,
            hasPendingApproval: true,
            pendingToolTitle: '执行终端命令',
            unreadCompleted: false,
            isActive: false,
          },
          {
            sessionId: 'sess-bg',
            title: '调研前端打包体积',
            workspaceRoot: 'D:/repo',
            status: 'running',
            currentStepIndex: 4,
            hasPendingApproval: false,
            unreadCompleted: false,
            isActive: true,
          },
        ],
      },
    })

    expect(wrapper.text()).toContain('并发任务')
    expect(wrapper.text()).toContain('待审批 · 执行终端命令')
    expect(wrapper.text()).toContain('执行中 · 第 4 步')

    const rows = wrapper.findAll('.mission-row')
    await rows[0].trigger('click')
    expect(wrapper.emitted('select-session')?.[0]).toEqual(['sess-approve', 'D:/repo'])

    await rows[1].find('.mission-stop-btn').trigger('click')
    expect(wrapper.emitted('stop-session')?.[0]).toEqual(['sess-bg'])
  })

  it('无并发任务时自动隐藏不占空间', () => {
    const wrapper = mount(ConcurrentMissionSection, {
      props: { missions: [] },
    })
    expect(wrapper.find('.concurrent-block').exists()).toBe(false)
  })
})
