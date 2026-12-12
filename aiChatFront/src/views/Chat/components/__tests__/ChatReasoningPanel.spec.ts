import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { mount } from '@vue/test-utils'
import ChatReasoningPanel from '../ChatReasoningPanel.vue'

describe('ChatReasoningPanel', () => {
  const globalOptions = {
    stubs: {
      MarkdownMessage: {
        props: ['content'],
        template: '<div class="markdown-stub">{{ content }}</div>',
      },
      BulbOutlined: true,
      RightOutlined: true,
    },
  }

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-26T15:50:00.000Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('流式思考默认展开、无重复预览且显示 Shimmer 与实时耗时', async () => {
    const wrapper = mount(ChatReasoningPanel, {
      props: {
        messageId: 'msg-1',
        reasoning: {
          mode: 'raw',
          title: '思考过程',
          content: '第一步分析问题',
          status: 'streaming',
        },
      },
      global: globalOptions,
    })

    expect(wrapper.find('.reasoning-panel').classes()).toContain('expanded')
    expect(wrapper.find('.reasoning-label').text()).toBe('深度思考中')
    expect(wrapper.find('.reasoning-label').classes()).toContain('is-shimmer')
    expect(wrapper.find('.reasoning-preview').exists()).toBe(false)
    expect(wrapper.find('.reasoning-body').classes()).toContain('is-streaming-scroll')

    await vi.advanceTimersByTimeAsync(1200)
    await nextTick()
    expect(wrapper.find('.reasoning-duration').text()).toBe('1.2s')
  })

  it('思考结束后自动收起为紧凑胶囊并冻结总耗时', async () => {
    const wrapper = mount(ChatReasoningPanel, {
      props: {
        messageId: 'msg-2',
        reasoning: {
          mode: 'raw',
          title: '思考过程',
          content: '推理推演中',
          status: 'streaming',
        },
      },
      global: globalOptions,
    })

    await vi.advanceTimersByTimeAsync(1200)
    await wrapper.setProps({
      reasoning: {
        mode: 'raw',
        title: '思考过程',
        content: '推理推演完成',
        status: 'done',
      },
    })

    expect(wrapper.find('.reasoning-panel').classes()).not.toContain('expanded')
    expect(wrapper.find('.reasoning-label').text()).toBe('已深度思考')
    expect(wrapper.find('.reasoning-label').classes()).not.toContain('is-shimmer')
    expect(wrapper.find('.reasoning-duration').text()).toBe('用时 1.2s')
  })

  it('思考中途被主动中断时显示「思考已中断」与中性停止徽章，避免误显绿色已完成', () => {
    const wrapper = mount(ChatReasoningPanel, {
      props: {
        messageId: 'msg-stopped-reasoning',
        reasoning: {
          mode: 'raw',
          source: 'provider_block',
          title: '思考过程',
          content: '推导到一半被用户取消',
          status: 'stopped',
        },
      },
      global: globalOptions,
    })

    expect(wrapper.find('.reasoning-label').text()).toBe('思考已中断')
    expect(wrapper.find('.reasoning-badge').classes()).toContain('is-stopped')
    expect(wrapper.find('.reasoning-panel').classes()).not.toContain('streaming')
  })

  it('历史已完成消息默认折叠且不伪造耗时，点击后懒挂载展开', async () => {
    const wrapper = mount(ChatReasoningPanel, {
      props: {
        messageId: 'msg-3',
        reasoning: {
          mode: 'raw',
          title: '思考过程',
          content: '历史思考记录内容',
          status: 'done',
        },
      },
      global: globalOptions,
    })

    expect(wrapper.find('.reasoning-panel').classes()).not.toContain('expanded')
    expect(wrapper.find('.reasoning-duration').exists()).toBe(false)
    expect(wrapper.find('.markdown-stub').exists()).toBe(false)

    await wrapper.find('.reasoning-toggle').trigger('click')
    expect(wrapper.find('.reasoning-panel').classes()).toContain('expanded')
    expect(wrapper.find('.markdown-stub').text()).toBe('历史思考记录内容')
  })

  it('用户手动折叠后，思考结束不会覆盖用户的折叠状态', async () => {
    const wrapper = mount(ChatReasoningPanel, {
      props: {
        messageId: 'msg-4',
        reasoning: {
          mode: 'raw',
          title: '思考过程',
          content: '正在推理',
          status: 'streaming',
        },
      },
      global: globalOptions,
    })

    await wrapper.find('.reasoning-toggle').trigger('click')
    expect(wrapper.find('.reasoning-panel').classes()).not.toContain('expanded')

    await wrapper.find('.reasoning-toggle').trigger('click')
    expect(wrapper.find('.reasoning-panel').classes()).toContain('expanded')

    await wrapper.setProps({
      reasoning: {
        mode: 'raw',
        title: '思考过程',
        content: '推理完成',
        status: 'done',
      },
    })
    expect(wrapper.find('.reasoning-panel').classes()).toContain('expanded')
  })

  it('将常规工具调用统一收纳至深度思考顶栏与展开区，并支持展开查看单步详情', async () => {
    const wrapper = mount(ChatReasoningPanel, {
      props: {
        messageId: 'msg-unified-1',
        reasoning: {
          mode: 'raw',
          title: '思考过程',
          content: '先通过 Python 沙箱计算 6 * 7，再输出最终答案。',
          status: 'done',
        },
        toolCalls: [
          {
            id: 'call_code_1',
            name: 'code_interpreter',
            title: '代码解释器',
            status: 'completed',
            arguments: { language: 'python', code: 'print(6 * 7)' },
            result: { status: 'success', rawOutput: '42\n' },
            durationMs: 32,
          },
        ],
      },
      global: globalOptions,
    })

    // 折叠态一行即可展示思考标签、工具摘要芯片与耗时
    expect(wrapper.find('.reasoning-panel').classes()).not.toContain('expanded')
    expect(wrapper.find('.reasoning-tool-chip').text()).toBe('已运行代码「PYTHON · 1 行」')
    expect(wrapper.find('.reasoning-tool-meta').text()).toBe('32ms')
    expect(wrapper.find('.tool-timeline').exists()).toBe(false)

    // 展开后同时展示嵌入式工具时间轴与思考过程正文
    await wrapper.find('.reasoning-toggle').trigger('click')
    expect(wrapper.find('.reasoning-panel').classes()).toContain('expanded')
    expect(wrapper.find('.tool-timeline.is-embedded').exists()).toBe(true)
    expect(wrapper.find('.tool-group-panel').exists()).toBe(false)
    expect(wrapper.text()).toContain('工具调用 · 1 项')
    expect(wrapper.text()).toContain('思考过程')
    expect(wrapper.find('.markdown-stub').text()).toContain('先通过 Python 沙箱计算 6 * 7')

    // 点击嵌入的工具步骤可继续查看调用参数与执行输出
    await wrapper.find('.tool-step-row').trigger('click')
    expect(wrapper.find('.tool-step-detail').exists()).toBe(true)
    expect(wrapper.text()).toContain('print(6 * 7)')
    expect(wrapper.text()).toContain('42')
  })

  it('工具仍在执行时保持展开并展示进度，待思考与工具全部完成后自动收起', async () => {
    const wrapper = mount(ChatReasoningPanel, {
      props: {
        messageId: 'msg-unified-run',
        reasoning: {
          mode: 'raw',
          title: '思考过程',
          content: '正在检索资料',
          status: 'done',
        },
        toolCalls: [
          {
            id: 'call_1',
            name: 'web_search_v2',
            title: '网络搜索',
            status: 'completed',
            arguments: { query: 'A' },
            durationMs: 120,
          },
          {
            id: 'call_2',
            name: 'web_search_v2',
            title: '网络搜索',
            status: 'executing',
            arguments: { query: 'AI 架构' },
          },
        ],
      },
      global: globalOptions,
    })

    expect(wrapper.find('.reasoning-panel').classes()).toContain('expanded')
    expect(wrapper.find('.reasoning-label').text()).toBe('深度思考中')
    expect(wrapper.find('.reasoning-tool-chip').text()).toBe('正在搜索「AI 架构」')
    expect(wrapper.find('.reasoning-tool-meta').text()).toBe('2/2')

    await wrapper.setProps({
      toolCalls: [
        {
          id: 'call_1',
          name: 'web_search_v2',
          title: '网络搜索',
          status: 'completed',
          arguments: { query: 'A' },
          durationMs: 120,
        },
        {
          id: 'call_2',
          name: 'web_search_v2',
          title: '网络搜索',
          status: 'completed',
          arguments: { query: 'AI 架构' },
          durationMs: 240,
        },
      ],
    })

    expect(wrapper.find('.reasoning-panel').classes()).not.toContain('expanded')
    expect(wrapper.find('.reasoning-label').text()).toBe('已深度思考')
    expect(wrapper.find('.reasoning-tool-chip').text()).toBe('已完成 2 次网络搜索')
    expect(wrapper.find('.reasoning-tool-meta').text()).toBe('360ms')
  })

  it('高危待审批工具不收纳进思考面板，保持外置独立审批', () => {
    const wrapper = mount(ChatReasoningPanel, {
      props: {
        messageId: 'msg-unified-hitl',
        reasoning: {
          mode: 'raw',
          title: '思考过程',
          content: '等待用户授权执行高危脚本',
          status: 'done',
        },
        toolCalls: [
          {
            id: 'call_hitl_1',
            name: 'code_interpreter',
            status: 'pending_approval',
            approvalId: 'app_999',
            arguments: { language: 'python', code: 'import os' },
          },
        ],
      },
      global: globalOptions,
    })

    expect(wrapper.find('.reasoning-tool-chip').exists()).toBe(false)
    expect(wrapper.find('.reasoning-tool-meta').exists()).toBe(false)
  })
})
