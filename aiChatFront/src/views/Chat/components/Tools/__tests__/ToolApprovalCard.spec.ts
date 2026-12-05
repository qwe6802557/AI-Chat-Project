import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { CodeOutlined } from '@ant-design/icons-vue'
import type { ToolCallItem } from '@/interface/chat'
import ToolApprovalCard from '../ToolApprovalCard.vue'

function makeApprovalTool(overrides: Partial<ToolCallItem> = {}): ToolCallItem {
  return {
    id: overrides.id ?? 'call_hitl_1',
    name: overrides.name ?? 'code_interpreter',
    status: 'pending_approval',
    approvalId: overrides.approvalId ?? 'appr_2026_abcd1234',
    riskLevel: overrides.riskLevel ?? 'high',
    riskReason: overrides.riskReason ?? '检测到系统命令执行，需人工授权放行',
    arguments: overrides.arguments ?? { language: 'python', code: 'import os\nprint(os.getcwd())' },
  }
}

describe('ToolApprovalCard', () => {
  it('按风险等级渲染浅色建筑画廊语义卡片、代码审查井并触发放行/终止事件', async () => {
    const tool = makeApprovalTool()
    const wrapper = mount(ToolApprovalCard, {
      props: {
        tool,
        toolTitle: '代码解释器',
        toolIcon: CodeOutlined,
        hasArgs: true,
        codeArgPreview: {
          language: 'PYTHON',
          code: 'import os\nprint(os.getcwd())',
          extraArgs: null,
        },
      },
    })

    expect(wrapper.find('.tool-card.is-pending-approval').classes()).toContain('risk-surface-high')
    expect(wrapper.find('.risk-level-tag.risk-high').text()).toBe('HIGH RISK')
    expect(wrapper.find('.approval-ref-code').text()).toBe('#abcd1234')
    expect(wrapper.find('.code-arg-lang').text()).toBe('PYTHON')
    expect(wrapper.find('.code-arg-pre code').text()).toBe('import os\nprint(os.getcwd())')

    await wrapper.find('.code-copy-btn').trigger('click')
    expect(wrapper.emitted('copy-code')?.[0]).toEqual(['import os\nprint(os.getcwd())'])

    await wrapper.find('.stitch-btn-approve').trigger('click')
    expect(wrapper.emitted('decide')?.[0]).toEqual(['approved'])

    await wrapper.find('.stitch-btn-reject').trigger('click')
    expect(wrapper.emitted('decide')?.[1]).toEqual(['rejected'])
  })

  it('支持中低风险色系切换、裁决提交禁用态与折叠收起', async () => {
    const wrapper = mount(ToolApprovalCard, {
      props: {
        tool: makeApprovalTool({ riskLevel: 'medium' }),
        toolTitle: '网页抓取',
        toolIcon: CodeOutlined,
        hasArgs: true,
        rawArgs: { url: 'https://example.com' },
        decidingAction: 'approved',
      },
    })

    expect(wrapper.find('.tool-card').classes()).toContain('risk-surface-medium')
    expect(wrapper.find('.risk-level-tag.risk-medium').text()).toBe('MEDIUM RISK')
    expect(wrapper.find('.stitch-btn-approve').attributes('disabled')).toBeDefined()
    expect(wrapper.find('.stitch-btn-reject').attributes('disabled')).toBeDefined()

    // 点击卡片头部可折叠/展开
    await wrapper.find('.tool-card-header').trigger('click')
    expect(wrapper.find('.tool-card-body').exists()).toBe(false)
    await wrapper.find('.tool-card-header').trigger('click')
    expect(wrapper.find('.tool-card-body').exists()).toBe(true)
  })
})
