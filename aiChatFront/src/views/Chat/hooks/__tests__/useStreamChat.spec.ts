import { defineComponent, nextTick } from 'vue'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

const {
  mockSendStreamMessage,
  mockCancelSessionStream,
  mockCreateSession,
  mockMessageError,
} = vi.hoisted(() => ({
  mockSendStreamMessage: vi.fn(),
  mockCancelSessionStream: vi.fn(),
  mockCreateSession: vi.fn(),
  mockMessageError: vi.fn(),
}))

vi.mock('@/api/chat', async () => {
  const actual = await vi.importActual<typeof import('@/api/chat')>('@/api/chat')
  return {
    ...actual,
    sendStreamMessage: mockSendStreamMessage,
    cancelSessionStream: mockCancelSessionStream,
    createSession: mockCreateSession,
  }
})

vi.mock('ant-design-vue', () => ({
  message: {
    error: mockMessageError,
  },
}))

describe('useStreamChat', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    setActivePinia(createPinia())
    mockCreateSession.mockResolvedValue({
      code: 0,
      data: { id: 'session-1' },
      message: 'ok',
    })
    mockCancelSessionStream.mockResolvedValue({
      code: 0,
      data: { sessionId: 'session-1', cancelled: true },
      message: 'ok',
    })
  })

  it('keeps active stream running in background when conversation id changes and stops only on explicit cancel', async () => {
    const { useConversationStore } = await import('@/stores')
    const store = useConversationStore()
    store.createConversation()

    const close = vi.fn()
    let callbacks: {
      onChunk: (chunk: {
        type?: string
        delta?: string
        message?: string
      }) => void
      onComplete: (chunk: {
        type?: string
        message?: string
        model?: string
      }) => void
      onError: (error: string) => void
    } | undefined

    mockSendStreamMessage.mockImplementation((_data, cb) => {
      callbacks = cb
      return { close }
    })

    const { useStreamChat } = await import('../useStreamChat')
    const Harness = defineComponent({
      setup(_, { expose }) {
        const api = useStreamChat()
        expose(api)
        return () => null
      },
    })

    const wrapper = mount(Harness)
    const api = wrapper.vm as unknown as {
      sendMessage: (
        userId: string,
        content: string,
        options?: { fileIds?: string[]; serverFiles?: Array<{ id: string; url: string; name: string; type: string }> }
      ) => Promise<void>
    }

    await api.sendMessage('user-1', '你好', {
      fileIds: ['file-1'],
      serverFiles: [{ id: 'file-1', url: '/files/1', name: 'demo.png', type: 'image/png' }],
    })
    const payload = mockSendStreamMessage.mock.calls[0]?.[0]

    expect(payload).toMatchObject({
      userId: 'user-1',
      sessionId: 'session-1',
      message: '你好',
      fileIds: ['file-1'],
    })
    expect(payload.files).toBeUndefined()

    callbacks?.onChunk({
      type: 'answer_delta',
      delta: 'hello',
    })
    await nextTick()

    store.currentConversationId = 'session-2'
    await nextTick()

    // 切走会话后 session-1 保持后台运行，不触发 close
    expect(close).not.toHaveBeenCalled()
    let assistantMessage = store.getConversationById('session-1')?.messages.find((item) => item.role === 'assistant')
    expect(assistantMessage?.streaming).toBe(true)

    // 切回后显式取消才中断并通知后端 cancel
    store.currentConversationId = 'session-1'
    await nextTick()
    const cancelApi = wrapper.vm as unknown as { cancelCurrentStream: (pause?: boolean) => Promise<void> }
    await cancelApi.cancelCurrentStream(true)

    expect(close).toHaveBeenCalledTimes(1)
    expect(mockCancelSessionStream).toHaveBeenCalledWith('session-1')
    assistantMessage = store.getConversationById('session-1')?.messages.find((item) => item.role === 'assistant')
    expect(assistantMessage?.streaming).toBe(false)
    expect(assistantMessage?.stopped).toBe(true)
  })

  it('passes webSearch option and updates message with search_start and search_sources events', async () => {
    const { useConversationStore } = await import('@/stores')
    const store = useConversationStore()
    store.createConversation()

    let callbacks: {
      onChunk: (chunk: any) => void
      onComplete: (chunk: any) => void
      onError: (error: string) => void
    } | undefined

    mockSendStreamMessage.mockImplementation((_data, cb) => {
      callbacks = cb
      return { close: vi.fn() }
    })

    const { useStreamChat } = await import('../useStreamChat')
    const Harness = defineComponent({
      setup(_, { expose }) {
        const api = useStreamChat()
        expose(api)
        return () => null
      },
    })

    const wrapper = mount(Harness)
    const api = wrapper.vm as unknown as {
      sendMessage: (
        userId: string,
        content: string,
        options?: { webSearch?: boolean }
      ) => Promise<void>
    }

    await api.sendMessage('user-1', '今天天气如何', { webSearch: true })
    const payload = mockSendStreamMessage.mock.calls[0]?.[0]
    expect(payload.webSearch).toBe(true)

    // 发送 search_start
    callbacks?.onChunk({
      type: 'search_start',
      query: '今天天气',
    })
    await nextTick()

    let assistantMsg = store.getConversationById('session-1')?.messages.find((m) => m.role === 'assistant')
    expect(assistantMsg?.searchStatus).toBe('searching')
    expect(assistantMsg?.searchQuery).toBe('今天天气')

    // 发送 search_sources
    const mockSources = [
      { id: 1, title: '天气网', url: 'https://weather.com', snippet: '晴天' },
    ]
    callbacks?.onChunk({
      type: 'search_sources',
      sources: mockSources,
    })
    await nextTick()

    assistantMsg = store.getConversationById('session-1')?.messages.find((m) => m.role === 'assistant')
    expect(assistantMsg?.searchStatus).toBe('done')
    expect(assistantMsg?.sources).toEqual(mockSources)

    // 完成
    callbacks?.onComplete({
      type: 'done',
      message: '今天天气晴朗',
      sources: mockSources,
    })
    await nextTick()

    assistantMsg = store.getConversationById('session-1')?.messages.find((m) => m.role === 'assistant')
    expect(assistantMsg?.sources).toEqual(mockSources)
    expect(assistantMsg?.content).toBe('今天天气晴朗')
  })

  it('retryMessage uses override model, orchestration context, and recovers uploaded fileIds', async () => {
    const { useAuthStore, useConversationStore } = await import('@/stores')
    const authStore = useAuthStore()
    authStore.setAuthSession({
      token: 'token-retry',
      user: {
        id: 'user-1',
        username: 'tester',
        credits: { total: 2000, consumed: 0, remaining: 2000, reserved: 0 },
        role: 'user',
        isActive: true,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    })

    const store = useConversationStore()
    store.createConversation()

    let firstCallbacks: { onError: (error: string) => void } | undefined
    mockSendStreamMessage.mockImplementation((_data, cb) => {
      if (!firstCallbacks) {
        firstCallbacks = cb
      }
      return { close: vi.fn() }
    })

    const { useStreamChat } = await import('../useStreamChat')
    const Harness = defineComponent({
      setup(_, { expose }) {
        const api = useStreamChat()
        expose(api)
        return () => null
      },
    })

    const wrapper = mount(Harness)
    const api = wrapper.vm as unknown as {
      sendMessage: (
        userId: string,
        content: string,
        options?: {
          model?: string
          fileIds?: string[]
          serverFiles?: Array<{ id: string; url: string; name: string; type: string }>
        },
      ) => Promise<void>
      retryMessage: (
        sessionId: string,
        failedMessageId: string,
        overrideOptions?: {
          model?: string
          knowledgeBaseIds?: string[]
          roleId?: string | null
          workflowId?: string | null
        },
      ) => Promise<void>
    }

    await api.sendMessage('user-1', '请基于附件生成 PPT', {
      model: 'z-ai/glm-5.4',
      fileIds: ['sheet-1', 'sheet-2'],
      serverFiles: [
        {
          id: 'sheet-1',
          url: '/files/sheet-1',
          name: 'Q3_sales.xlsx',
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        },
        {
          id: 'sheet-2',
          url: '/files/sheet-2',
          name: 'Q3_budget.xlsx',
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        },
      ],
    })

    firstCallbacks?.onError('429 rate limit')
    await nextTick()

    const failedAssistant = store
      .getConversationById('session-1')
      ?.messages.find((m) => m.role === 'assistant')
    expect(failedAssistant?.id).toBeTruthy()

    await api.retryMessage('session-1', failedAssistant!.id, {
      model: 'qiniu/conatus-free',
      knowledgeBaseIds: ['kb-1'],
      roleId: 'role-analyst',
      workflowId: null,
    })

    const retryPayload = mockSendStreamMessage.mock.calls[1]?.[0]
    expect(retryPayload).toMatchObject({
      model: 'qiniu/conatus-free',
      fileIds: ['sheet-1', 'sheet-2'],
      knowledgeBaseIds: ['kb-1'],
      roleId: 'role-analyst',
    })
  })
})
