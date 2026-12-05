import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import type { AgentRole } from '@/api/channel'
import type { DagWorkflowNode } from '@/api/workflow'
import DagNodeInspector from '../DagNodeInspector.vue'

function makeRole(overrides: Partial<AgentRole>): AgentRole {
  return {
    id: overrides.id ?? 'r-1',
    userId: 'u-1',
    name: overrides.name ?? '微信专属角色',
    description: overrides.description ?? '从旧通道[微信]自动迁移的角色设定',
    boundModelId: overrides.boundModelId ?? 'kilo-auto/free',
    systemPrompt: overrides.systemPrompt ?? '迁移人设',
    knowledgeBaseIds: [],
    enabledTools: [],
    isDefault: overrides.isDefault ?? false,
    isTeam: overrides.isTeam ?? false,
    teamSubAgentRoleIds: null,
    teamRouterStrategy: null,
    teamMaxHandoffs: 3,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  }
}

const STUBS = {
  'a-button': { template: '<button><slot name="icon" /><slot /></button>' },
  'a-input': { template: '<input />' },
  'a-textarea': { template: '<textarea />' },
  'a-input-number': { template: '<input type="number" />' },
  'a-select': {
    name: 'ASelectStub',
    props: ['value'],
    emits: ['update:value'],
    template:
      '<div class="a-select-stub"><button type="button" class="stub-pick-ppt" @click="$emit(\'update:value\', \'generate_presentation\')">pick</button><slot /></div>',
  },
  'a-select-option': {
    props: ['value', 'label'],
    template: '<div class="a-select-option-stub" :data-val="value"><slot /></div>',
  },
}

describe('DagNodeInspector', () => {
  it('Agent 节点下拉自动归并重复迁移角色并展示归并提示', () => {
    const repeatedRoles = Array.from({ length: 10 }, (_, idx) =>
      makeRole({ id: `mig-${idx + 1}` }),
    )
    const node: DagWorkflowNode = {
      id: 'agent_1',
      type: 'agent',
      position: { x: 100, y: 100 },
      data: { label: '分析智能体' },
    }

    const wrapper = mount(DagNodeInspector, {
      props: {
        node,
        allNodes: [node],
        roleList: [
          makeRole({ id: 'custom-1', name: '首席投研专家', description: '自定义专家角色' }),
          ...repeatedRoles,
        ],
        modelList: [],
        kbList: [],
      },
      global: { stubs: STUBS },
    })

    expect(wrapper.text()).toContain('已归并 9 项重复')
    const roleSelect = wrapper.findAll('.a-select-stub')[0]!
    expect(roleSelect.findAll('.a-select-option-stub')).toHaveLength(2)
    expect(roleSelect.text()).toContain('(×10)')
  })

  it('Tool 节点同步全部 9 款内置工具并在选中 generate_presentation 时注入默认参数', async () => {
    const node: DagWorkflowNode = {
      id: 'tool_1',
      type: 'tool',
      position: { x: 100, y: 100 },
      data: { label: 'PPT 工具' },
    }

    const wrapper = mount(DagNodeInspector, {
      props: {
        node,
        allNodes: [node],
        roleList: [],
        modelList: [],
        kbList: [],
      },
      global: { stubs: STUBS },
    })

    const optionVals = wrapper
      .findAll('.a-select-option-stub')
      .map((n) => n.attributes('data-val'))
    expect(optionVals).toHaveLength(9)
    expect(optionVals).toContain('generate_presentation')

    await wrapper.find('.stub-pick-ppt').trigger('click')
    expect(wrapper.emitted('update-node-data')?.[0]).toEqual([
      'tool_1',
      {
        toolName: 'generate_presentation',
        argsTemplate: {
          title: '{{start.input}}',
          theme: 'editorial_cobalt',
        },
      },
    ])
  })
})
