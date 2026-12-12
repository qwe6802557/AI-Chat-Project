import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import type { ProposedExecutionPlan } from '../../../../../../electron/ipc/protocol'
import PlanApprovalCard from '../PlanApprovalCard.vue'

const samplePlan: ProposedExecutionPlan = {
  summary: '加固 WorkspaceGuard 符号链接越界守卫',
  targetFiles: [
    'aiChatCode/electron/runtime/security/workspace-guard.ts',
    'aiChatCode/electron/runtime/__tests__/workspace-guard.spec.ts',
  ],
  steps: [
    '在 resolveContainedPath 补全父目录 realpath 递归回溯',
    '补充符号链接逃逸阻断单元测试并校验通过',
  ],
  verificationCommand: 'npx vitest run electron/runtime/__tests__/workspace-guard.spec.ts',
  status: 'pending',
}

describe('PlanApprovalCard', () => {
  it('渲染步骤编号、目标文件胶囊，并在点击文件/修订/批准按钮时触发对应事件', async () => {
    const wrapper = mount(PlanApprovalCard, {
      props: {
        plan: samplePlan,
        executorModelId: 'z-ai/glm-5.4',
        modelOptions: [
          { label: 'GLM 5.4', value: 'z-ai/glm-5.4' },
          { label: 'DeepSeek R1', value: 'deepseek/deepseek-r1' },
        ],
      },
      global: {
        stubs: {
          'a-dropdown': { template: '<div><slot /><slot name="overlay" /></div>' },
          'a-menu': { template: '<div><slot /></div>' },
          'a-menu-item': { template: '<div><slot /></div>' },
        },
      },
    })

    expect(wrapper.text()).toContain('加固 WorkspaceGuard 符号链接越界守卫')
    expect(wrapper.text()).toContain('01')
    expect(wrapper.text()).toContain('02')
    expect(wrapper.text()).toContain('npx vitest run')

    await wrapper.findAll('.file-pill')[0].trigger('click')
    expect(wrapper.emitted('open-file')?.[0]).toEqual([
      'aiChatCode/electron/runtime/security/workspace-guard.ts',
    ])

    await wrapper.find('.plan-btn.ghost').trigger('click')
    expect(wrapper.emitted('revise')?.[0]).toEqual([samplePlan])

    await wrapper.find('.plan-btn.primary').trigger('click')
    expect(wrapper.emitted('approve')?.length).toBe(1)
  })

  it('在 completed 状态下隐藏操作按钮并显示已执行完成态', () => {
    const wrapper = mount(PlanApprovalCard, {
      props: {
        plan: { ...samplePlan, status: 'completed' },
        executorModelId: 'z-ai/glm-5.4',
      },
      global: {
        stubs: {
          'a-dropdown': { template: '<div><slot /><slot name="overlay" /></div>' },
          'a-menu': { template: '<div><slot /></div>' },
          'a-menu-item': { template: '<div><slot /></div>' },
        },
      },
    })

    expect(wrapper.find('.plan-btn.primary').exists()).toBe(false)
    expect(wrapper.text()).toContain('已执行完成')
  })
})
