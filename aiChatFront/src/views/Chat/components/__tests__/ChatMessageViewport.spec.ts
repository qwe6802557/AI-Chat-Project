import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

const mockResetUserScrolling = vi.fn()
const mockScrollToBottom = vi.fn()
const mockForceScrollToBottom = vi.fn()

vi.mock('@/hooks/useScrollManager', () => ({
  useScrollManager: () => ({
    isUserScrolling: ref(false),
    showScrollButton: ref(false),
    distanceFromBottom: ref(0),
    scrollToBottom: mockScrollToBottom,
    forceScrollToBottom: mockForceScrollToBottom,
    handleStreamingScroll: vi.fn(),
    isNearBottom: vi.fn(() => true),
    resetUserScrolling: mockResetUserScrolling,
  }),
}))

vi.mock('@/hooks/useInfiniteScroll', () => ({
  useInfiniteScroll: () => ({
    isLoading: ref(false),
    hasMore: ref(false),
  }),
}))

vi.mock('@/views/Chat/hooks/useMessageListWatcher', () => ({
  useMessageListWatcher: vi.fn(),
}))

import ChatMessageViewport from '../ChatMessageViewport'

describe('ChatMessageViewport', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders welcome screen when message list is empty', () => {
    const wrapper = mount(ChatMessageViewport, {
      props: {
        messages: [],
        loading: false,
      },
      shallow: true,
      global: {
        stubs: {
          BrandLogoMark: false,
          ChatWelcomeHero: false,
          'a-avatar': true,
          'a-image': true,
          'a-image-preview-group': true,
        },
      },
    })

    expect(wrapper.text()).toContain('ERJ Chat')
    expect(wrapper.text()).toContain('今天想探索或构建什么？')
    expect(wrapper.text()).toContain('免费开放的多模态智能工作台')
    expect(wrapper.text()).not.toContain('AICHAT')
    expect(wrapper.findAll('button.example-card')).toHaveLength(4)
  })

  it('emits prompt-click when welcome card is clicked', async () => {
    const wrapper = mount(ChatMessageViewport, {
      props: {
        messages: [],
        loading: false,
      },
      shallow: true,
      global: {
        stubs: {
          ChatWelcomeHero: false,
          'a-avatar': true,
          'a-image': true,
          'a-image-preview-group': true,
        },
      },
    })

    await wrapper.find('button.example-card').trigger('click')

    expect(wrapper.emitted('prompt-click')?.[0]).toEqual([
      '请帮我梳理高并发 Node.js + PostgreSQL 服务常见的性能瓶颈与排查清单',
    ])
  })

  it('reacts to scroll signal by restoring auto-follow and scrolling to bottom', async () => {
    const wrapper = mount(ChatMessageViewport, {
      props: {
        messages: [
          {
            id: 'user-1',
            role: 'user',
            content: 'hello',
            timestamp: Date.now(),
          },
        ],
        loading: false,
        scrollSignal: 0,
      },
      shallow: true,
      global: {
        stubs: ['a-avatar', 'a-image', 'a-image-preview-group'],
      },
    })

    await wrapper.setProps({ scrollSignal: 1 })

    expect(mockResetUserScrolling).toHaveBeenCalledTimes(1)
    expect(mockScrollToBottom).toHaveBeenCalledWith(true)
  })

  it('triggers forceScrollToBottom and resets user scrolling when currentSessionId changes', async () => {
    const wrapper = mount(ChatMessageViewport, {
      props: {
        messages: [
          {
            id: 'm-1',
            role: 'user',
            content: 'hi',
            timestamp: Date.now(),
          },
        ],
        loading: false,
        currentSessionId: 'session-1',
      },
      shallow: true,
      global: {
        stubs: ['a-avatar', 'a-image', 'a-image-preview-group'],
      },
    })

    await wrapper.setProps({ currentSessionId: 'session-2' })

    expect(mockResetUserScrolling).toHaveBeenCalled()
    expect(mockForceScrollToBottom).toHaveBeenCalled()
  })

  it('renders assistant usage metadata when available', () => {
    const wrapper = mount(ChatMessageViewport, {
      props: {
        messages: [
          {
            id: 'assistant-1',
            role: 'assistant',
            content: 'hello',
            timestamp: Date.now(),
            model: 'GLM-5',
            durationMs: 8520,
            usage: {
              promptTokens: 10,
              completionTokens: 5,
              totalTokens: 15,
              estimatedTotalCost: 0.03,
            },
            charge: {
              id: 'charge-1',
              clientRequestId: 'request-1',
              modelId: 'GLM-5',
              billingMode: 'flat_per_request',
              credits: 100,
              status: 'captured',
            },
          },
        ],
        loading: false,
      },
      shallow: true,
      global: {
        stubs: {
          ChatAssistantFooterBar: false,
          'a-avatar': true,
          'a-image': true,
          'a-image-preview-group': true,
          MarkdownMessage: true,
          'a-tooltip': {
            props: ['title'],
            template: '<span class="a-tooltip-stub" :data-title="title"><slot /></span>',
          },
        },
      },
    })

    expect(wrapper.text()).toContain('GLM-5')
    expect(wrapper.text()).toContain('15 tok')
    expect(wrapper.text()).toContain('耗时 8.5s')
    expect(wrapper.find('.a-tooltip-stub').attributes('data-title')).toBe(
      '输入 10 tok · 输出 5 tok · 总计 15 tok',
    )
    // 估算成本 chip 已暂时隐藏
    expect(wrapper.text()).not.toContain('估算')
    expect(wrapper.text()).not.toContain('扣费 100 积分')
  })

  it('does not render duplicate plain-text block for streaming assistant message', () => {
    const wrapper = mount(ChatMessageViewport, {
      props: {
        messages: [
          {
            id: 'assistant-streaming-1',
            role: 'assistant',
            content: '流式内容',
            timestamp: Date.now(),
            streaming: true,
          },
        ],
        loading: false,
      },
      shallow: true,
      global: {
        stubs: ['a-avatar', 'a-image', 'a-image-preview-group', 'MarkdownMessage', 'ChatReasoningPanel'],
      },
    })

    expect(wrapper.find('.user-message-content').exists()).toBe(false)
  })

  it('renders assistant-error-card and emits retry-message on click', async () => {
    const wrapper = mount(ChatMessageViewport, {
      props: {
        messages: [
          {
            id: 'assistant-error-1',
            role: 'assistant',
            content: '',
            timestamp: Date.now(),
            streaming: false,
            error: '客户端请求ID格式不正确',
          },
        ],
        loading: false,
      },
      global: {
        stubs: [
          'a-avatar',
          'a-image',
          'a-image-preview-group',
          'MarkdownMessage',
          'ChatReasoningPanel',
          'DocumentPreviewModal',
        ],
      },
    })

    expect(wrapper.find('.assistant-error-card').exists()).toBe(true)
    expect(wrapper.find('.error-title').text()).toBe('生成遇到问题')
    expect(wrapper.find('.error-desc').text()).toBe('客户端请求ID格式不正确')

    await wrapper.find('.error-retry-btn').trigger('click')
    expect(wrapper.emitted('retry-message')?.[0]).toEqual(['assistant-error-1'])
  })

  it('renders SearchSourceGallery when assistant message has sources or searching status', () => {
    const wrapper = mount(ChatMessageViewport, {
      props: {
        messages: [
          {
            id: 'assistant-sources-1',
            role: 'assistant',
            content: '根据检索结果...',
            timestamp: Date.now(),
            streaming: false,
            sources: [
              { id: 1, title: '测试来源', url: 'https://test.com', snippet: '内容' },
            ],
            searchStatus: 'done',
          },
        ],
        loading: false,
      },
      shallow: true,
      global: {
        stubs: ['a-avatar', 'a-image', 'a-image-preview-group', 'MarkdownMessage', 'ChatReasoningPanel', 'SearchSourceGallery'],
      },
    })

    expect(wrapper.findComponent({ name: 'SearchSourceGallery' }).exists()).toBe(true)
  })

  it('renders document attachment pill cards with format badge and parsed character count', () => {
    const wrapper = mount(ChatMessageViewport, {
      props: {
        messages: [
          {
            id: 'user-doc-1',
            role: 'user',
            content: '请总结这份架构文档',
            timestamp: Date.now(),
            attachments: [
              {
                type: 'pdf',
                name: 'architecture-spec.pdf',
                preview: 'http://localhost:3000/files/pdf-1',
                url: 'http://localhost:3000/files/pdf-1',
                sizeBytes: 2048,
                charCount: 1580,
                extractedText: '架构设计正文...',
              },
            ],
          },
        ],
        loading: false,
      },
      global: {
        stubs: {
          'a-avatar': true,
          'a-image': true,
          'a-image-preview-group': { template: '<div><slot /></div>' },
          DocumentPreviewModal: true,
        },
      },
    })

    expect(wrapper.find('.attachment-file').exists()).toBe(true)
    expect(wrapper.find('.doc-badge').text()).toBe('PDF')
    expect(wrapper.text()).toContain('architecture-spec.pdf')
    expect(wrapper.text()).toContain('2 KB')
    expect(wrapper.text()).toContain('已解析 1,580 字')
  })

  it('renders inline stopped status bar without empty markdown bubble and emits retry-message', async () => {
    const wrapper = mount(ChatMessageViewport, {
      props: {
        messages: [
          {
            id: 'assistant-stopped-1',
            role: 'assistant',
            content: '',
            timestamp: Date.now(),
            streaming: false,
            stopped: true,
          },
        ],
        loading: false,
      },
      global: {
        stubs: [
          'a-avatar',
          'a-image',
          'a-image-preview-group',
          'MarkdownMessage',
          'ChatReasoningPanel',
          'DocumentPreviewModal',
          'KnowledgeSourceDrawer',
        ],
      },
    })

    expect(wrapper.find('.markdown-content').exists()).toBe(false)
    expect(wrapper.find('.assistant-status-bar.is-stopped').exists()).toBe(true)
    expect(wrapper.text()).toContain('已停止生成')

    await wrapper.find('.status-bar-retry-btn').trigger('click')
    expect(wrapper.emitted('retry-message')?.[0]).toEqual(['assistant-stopped-1'])
  })

  it('renders empty completed notice bar instead of blank markdown pill when content is empty', () => {
    const wrapper = mount(ChatMessageViewport, {
      props: {
        messages: [
          {
            id: 'assistant-empty-1',
            role: 'assistant',
            content: '',
            timestamp: Date.now(),
            streaming: false,
            model: 'qwen/qwen4-max',
          },
        ],
        loading: false,
      },
      global: {
        stubs: [
          'a-avatar',
          'a-image',
          'a-image-preview-group',
          'MarkdownMessage',
          'ChatReasoningPanel',
          'DocumentPreviewModal',
          'KnowledgeSourceDrawer',
        ],
      },
    })

    expect(wrapper.find('.markdown-content').exists()).toBe(false)
    expect(wrapper.find('.assistant-status-bar.is-empty').exists()).toBe(true)
    expect(wrapper.text()).toContain('模型本次未返回正文内容')
  })

  it('keeps partial content and shows stopped chip in footer when stopped mid-stream', () => {
    const wrapper = mount(ChatMessageViewport, {
      props: {
        messages: [
          {
            id: 'assistant-stopped-partial',
            role: 'assistant',
            content: '已生成的一半正文',
            timestamp: Date.now(),
            streaming: false,
            stopped: true,
          },
        ],
        loading: false,
      },
      global: {
        stubs: [
          'a-avatar',
          'a-image',
          'a-image-preview-group',
          'MarkdownMessage',
          'ChatReasoningPanel',
          'DocumentPreviewModal',
          'KnowledgeSourceDrawer',
        ],
      },
    })

    expect(wrapper.find('.markdown-content').exists()).toBe(true)
    expect(wrapper.find('.assistant-status-bar').exists()).toBe(false)
    expect(wrapper.find('.stopped-inline-chip').text()).toContain('已停止生成')
  })

  it('unifies regular tool calls into ChatReasoningPanel when assistant message has visible reasoning', () => {
    const toolCalls = [
      {
        id: 'call_calc_1',
        name: 'calculator',
        status: 'completed' as const,
        arguments: { expression: '6*7' },
        result: { result: 42 },
        durationMs: 1,
      },
    ]

    const wrapper = mount(ChatMessageViewport, {
      props: {
        messages: [
          {
            id: 'assistant-unified-1',
            role: 'assistant',
            content: '6 * 7 = 42',
            timestamp: Date.now(),
            streaming: false,
            toolCalls,
            reasoning: {
              mode: 'raw',
              title: '思考过程',
              content: '调用计算器核对 6 * 7',
              status: 'done',
            },
          },
        ],
        loading: false,
      },
      shallow: true,
      global: {
        stubs: [
          'a-avatar',
          'a-image',
          'a-image-preview-group',
          'MarkdownMessage',
          'ChatReasoningPanel',
          'ToolExecutionCard',
          'PresentationDeliveryCard',
          'DocumentPreviewModal',
          'KnowledgeSourceDrawer',
        ],
      },
    })

    const toolCard = wrapper.findComponent({ name: 'ToolExecutionCard' })
    const reasoningPanel = wrapper.findComponent({ name: 'ChatReasoningPanel' })
    expect(toolCard.exists()).toBe(true)
    expect(toolCard.props('onlyPendingApprovals')).toBe(true)
    expect(reasoningPanel.exists()).toBe(true)
    expect(reasoningPanel.props('toolCalls')).toEqual(toolCalls)
  })

  it('keeps standalone ToolExecutionCard active when assistant message has no visible reasoning', () => {
    const toolCalls = [
      {
        id: 'call_calc_2',
        name: 'calculator',
        status: 'completed' as const,
        arguments: { expression: '6*7' },
        durationMs: 1,
      },
    ]

    const wrapper = mount(ChatMessageViewport, {
      props: {
        messages: [
          {
            id: 'assistant-no-reasoning-1',
            role: 'assistant',
            content: '42',
            timestamp: Date.now(),
            streaming: false,
            toolCalls,
            reasoning: {
              mode: 'raw',
              title: '思考过程',
              content: '',
              status: 'done',
            },
          },
        ],
        loading: false,
      },
      shallow: true,
      global: {
        stubs: [
          'a-avatar',
          'a-image',
          'a-image-preview-group',
          'MarkdownMessage',
          'ChatReasoningPanel',
          'ToolExecutionCard',
          'PresentationDeliveryCard',
          'DocumentPreviewModal',
          'KnowledgeSourceDrawer',
        ],
      },
    })

    const toolCard = wrapper.findComponent({ name: 'ToolExecutionCard' })
    const reasoningPanel = wrapper.findComponent({ name: 'ChatReasoningPanel' })
    expect(toolCard.exists()).toBe(true)
    expect(toolCard.props('onlyPendingApprovals')).toBe(false)
    expect(reasoningPanel.exists()).toBe(false)
  })
})
