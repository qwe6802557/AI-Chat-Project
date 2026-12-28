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

    expect(wrapper.text()).toContain('执行终端命令')
    expect(wrapper.text()).toContain('npm test')

    const checkbox = wrapper.find('input[type="checkbox"]')
    await checkbox.setValue(true)
    await wrapper.find('.action-btn.approve').trigger('click')

    expect(wrapper.emitted('decide')?.[0]).toEqual(['approved', true])

    await wrapper.find('.action-btn.reject').trigger('click')
    expect(wrapper.emitted('decide')?.[1]).toEqual(['rejected', false])

    await wrapper.setProps({
      step: {
        id: 'call-2',
        name: 'edit_file',
        title: '应用精准补丁',
        status: 'pending_approval',
        args: { path: 'src/App.vue' },
        approvalId: 'apr-02',
      },
    })
    expect(wrapper.find('.action-btn.approve').text()).toBe('允许写入')
  })

  it('针对标注为只读的外部 MCP 工具展示服务来源并支持本会话放行勾选', async () => {
    const wrapper = mount(LocalApprovalCard, {
      props: {
        step: {
          id: 'call-mcp-1',
          name: 'mcp__context7__query_docs',
          title: '查询文档',
          status: 'pending_approval',
          args: { libraryId: '/vuejs/core' },
          source: 'mcp',
          serverId: 'srv-ctx7',
          serverName: 'context7',
          originalToolName: 'query_docs',
          mcpReadOnlyHint: true,
          approvalId: 'apr-mcp-01',
        },
      },
    })

    expect(wrapper.text()).toContain('MCP · context7/query_docs')
    const checkbox = wrapper.find('input[type="checkbox"]')
    await checkbox.setValue(true)
    await wrapper.find('.action-btn.approve').trigger('click')

    expect(wrapper.emitted('decide')?.[0]).toEqual(['approved', false, 'srv-ctx7'])
  })

  it('存在 suggestedAllowRule 时展示三键决策并回传 alwaysAllowRule', async () => {
    const wrapper = mount(LocalApprovalCard, {
      props: {
        step: {
          id: 'call-rule-1',
          name: 'run_command',
          title: '执行终端命令',
          status: 'pending_approval',
          args: { command: 'npx vitest run a.spec.ts' },
          suggestedAllowRule: 'run_command(npx vitest*)',
          approvalId: 'apr-rule-01',
        },
      },
    })

    expect(wrapper.find('.action-btn.approve').text()).toBe('仅本次允许')
    const alwaysBtn = wrapper.find('.action-btn.always')
    expect(alwaysBtn.exists()).toBe(true)
    expect(alwaysBtn.text()).toContain('始终允许')
    expect(alwaysBtn.text()).toContain('npx vitest*')

    await alwaysBtn.trigger('click')
    expect(wrapper.emitted('decide')?.[0]).toEqual([
      'approved',
      false,
      undefined,
      'run_command(npx vitest*)',
    ])
  })
})
