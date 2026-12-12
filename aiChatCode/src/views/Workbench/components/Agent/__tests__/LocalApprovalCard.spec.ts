import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import LocalApprovalCard from '../LocalApprovalCard.vue'

describe('LocalApprovalCard', () => {
  it('展示高危命令预览并在点击放行/拒绝时回传审批与只读信任状态', async () => {
    const wrapper = mount(LocalApprovalCard, {
      props: {
        step: {
          id: 'call-1',
          name: 'run_command',
          title: '执行终端命令',
          status: 'pending_approval',
          args: { command: 'npm test' },
          riskLevel: 'high',
          riskReason: '终端命令需人工核准',
          approvalId: 'apr-01',
        },
      },
    })

    expect(wrapper.text()).toContain('HIGH RISK')
    expect(wrapper.text()).toContain('npm test')

    const checkbox = wrapper.find('input[type="checkbox"]')
    await checkbox.setValue(true)
    await wrapper.find('.action-btn.approve').trigger('click')

    expect(wrapper.emitted('decide')?.[0]).toEqual(['approved', true])

    await wrapper.find('.action-btn.reject').trigger('click')
    expect(wrapper.emitted('decide')?.[1]).toEqual(['rejected', true])
  })
})
