import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import type { DagWorkflowNode } from '@/api/workflow'
import DagNodeEmptyInspector from '../DagNodeEmptyInspector.vue'

const SAMPLE_NODES: DagWorkflowNode[] = [
  { id: 'start', type: 'start', position: { x: 0, y: 0 }, data: { label: '用户提问入口' } },
  { id: 'agent_1', type: 'agent', position: { x: 200, y: 0 }, data: { label: '核心分析专家' } },
  { id: 'end', type: 'end', position: { x: 420, y: 0 }, data: { label: '最终回答输出' } },
]

describe('DagNodeEmptyInspector', () => {
  it('展示工作流拓扑概览并支持点击节点、快捷添加与跳转调试', async () => {
    const wrapper = mount(DagNodeEmptyInspector, {
      props: {
        workflowName: '商业分析编排流',
        workflowStatus: 'published',
        workflowVersion: 2,
        nodes: SAMPLE_NODES,
        edgeCount: 2,
      },
    })

    expect(wrapper.text()).toContain('商业分析编排流')
    expect(wrapper.text()).toContain('已发布 v2')
    expect(wrapper.text()).toContain('3 / 20')

    await wrapper.find('[data-outline-node-id="agent_1"]').trigger('click')
    expect(wrapper.emitted('select-node')?.[0]).toEqual(['agent_1'])

    await wrapper.find('[data-quick-add="rag"]').trigger('click')
    expect(wrapper.emitted('add-node')?.[0]).toEqual(['rag'])

    await wrapper.find('[data-quick-debug]').trigger('click')
    expect(wrapper.emitted('open-debug')).toHaveLength(1)
  })
})
