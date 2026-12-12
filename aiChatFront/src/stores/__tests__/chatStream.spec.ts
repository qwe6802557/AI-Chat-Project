import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { StreamCallbacks } from '@/api/chat'

const {
  mockSendStreamMessage,
  mockSubscribeSessionStream,
  mockGetActiveChatRuns,
  mockCancelSessionStream,
  mockGetSessionMessages,
  mockGetCurrentUserAccount,
} = vi.hoisted(() => ({
  mockSendStreamMessage: vi.fn(),
  mockSubscribeSessionStream: vi.fn(),
  mockGetActiveChatRuns: vi.fn(),
  mockCancelSessionStream: vi.fn(),
  mockGetSessionMessages: vi.fn(),
  mockGetCurrentUserAccount: vi.fn(),
}))

vi.mock('@/api/chat', async () => {
  const actual = await vi.importActual<typeof import('@/api/chat')>('@/api/chat')
  return {
    ...actual,
    sendStreamMessage: mockSendStreamMessage,
    subscribeSessionStream: mockSubscribeSessionStream,
    getActiveChatRuns: mockGetActiveChatRuns,
    cancelSessionStream: mockCancelSessionStream,
    getSessionMessages: mockGetSessionMessages,
  }
})

vi.mock('@/api/user', () => ({
  getCurrentUserAccount: mockGetCurrentUserAccount,
}))

vi.mock('ant-design-vue', () => ({
  message: {
    error: vi.fn(),
    info: vi.fn(),
    success: vi.fn(),
    warning: vi.fn(),
  },
}))

const waitForRaf = async () => {
  await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)))
}

describe('useChatStreamStore (多会话并发保活与 F5 快照续流)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    setActivePinia(createPinia())
    mockCancelSessionStream.mockResolvedValue({ code: 0, data: { cancelled: true } })
    mockGetCurrentUserAccount.mockResolvedValue({ code: 0, data: { user: null } })
    mockGetSessionMessages.mockResolvedValue({
      code: 0,
      data: { messages: [], total: 0, page: 1, pageSize: 5, totalPages: 1 },
    })
  })

  it('会话 A 思考中切到会话 B 并发发送，两边流互不干扰且不覆盖实时进度', async () => {
    const callbacksBySession = new Map<string, StreamCallbacks>()
    const closeBySession = new Map<string, ReturnType<typeof vi.fn>>()

    mockSendStreamMessage.mockImplementation((payload: { sessionId: string }, cbs: StreamCallbacks) => {
      const close = vi.fn()
      callbacksBySession.set(payload.sessionId, cbs)
      closeBySession.set(payload.sessionId, close)
      return { close }
    })

    const { useAuthStore, useConversationStore, useChatStreamStore } = await import('@/stores')
    const authStore = useAuthStore()
    authStore.setAuthSession({
      token: 'tk-1',
      user: {
        id: 'u-1',
        username: 'tester',
        credits: { total: 2000, consumed: 0, remaining: 2000, reserved: 0 },
        role: 'user',
        isActive: true,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    })

    const convStore = useConversationStore()
    const streamStore = useChatStreamStore()

    convStore.conversations.push(
      { id: 'sess-A', sessionId: 'sess-A', title: '会话A', createdAt: 1, updatedAt: 1, messages: [] },
      { id: 'sess-B', sessionId: 'sess-B', title: '会话B', createdAt: 2, updatedAt: 2, messages: [] },
    )
    await convStore.selectConversation('sess-A')

    await streamStore.sendMessage('u-1', '生成PPT', { targetSessionId: 'sess-A', model: 'glm-5.4' })
    callbacksBySession.get('sess-A')?.onChunk({
      type: 'reasoning_start',
      seq: 1,
      finish_reason: null,
      reasoning: { mode: 'raw', source: 'provider_block', content: '' },
    })
    callbacksBySession.get('sess-A')?.onChunk({
      type: 'reasoning_delta',
      seq: 2,
      finish_reason: null,
      delta: '构思大纲中...',
    })
    await waitForRaf()

    // 切去会话 B，不关闭会话 A，且可在会话 B 并发发起新对话
    await convStore.selectConversation('sess-B')
    expect(closeBySession.get('sess-A')).not.toHaveBeenCalled()
    expect(streamStore.hasActiveRun('sess-A')).toBe(true)
    expect(streamStore.hasActiveRun('sess-B')).toBe(false)

    await streamStore.sendMessage('u-1', '查天气', { targetSessionId: 'sess-B', model: 'glm-5.4' })
    expect(streamStore.hasActiveRun('sess-A')).toBe(true)
    expect(streamStore.hasActiveRun('sess-B')).toBe(true)

    // 后台会话 A 收到最终完成，切回会话 A 后结果完整保留
    callbacksBySession.get('sess-A')?.onComplete({
      type: 'done',
      seq: 3,
      finish_reason: 'stop',
      message: '6 页战略蓝图 PPT 已生成完成',
      model: 'glm-5.4',
    })
    expect(streamStore.hasActiveRun('sess-A')).toBe(false)
    expect(streamStore.hasActiveRun('sess-B')).toBe(true)

    await convStore.selectConversation('sess-A')
    const convA = convStore.getConversationById('sess-A')
    const assistantA = convA?.messages.find((m) => m.role === 'assistant')
    expect(assistantA?.content).toBe('6 页战略蓝图 PPT 已生成完成')
    expect(assistantA?.stopped).toBeFalsy()
  })

  it('F5 刷新后通过 syncActiveRuns + run_snapshot 幂等恢复进行中的用户气泡与思考内容', async () => {
    let subCallbacks: StreamCallbacks | undefined
    mockGetActiveChatRuns.mockResolvedValue({
      code: 0,
      data: [
        {
          runId: 'run-f5-1',
          sessionId: 'sess-f5',
          status: 'running',
          model: 'glm-5.4',
          startedAt: 1000,
          updatedAt: 2000,
          lastSeq: 5,
          hasPendingApproval: false,
        },
      ],
    })
    mockSubscribeSessionStream.mockImplementation((_sid: string, _opts: unknown, cbs: StreamCallbacks) => {
      subCallbacks = cbs
      return { close: vi.fn() }
    })

    const { useAuthStore, useConversationStore, useChatStreamStore } = await import('@/stores')
    const authStore = useAuthStore()
    authStore.setAuthSession({
      token: 'tk-1',
      user: {
        id: 'u-1',
        username: 'tester',
        credits: { total: 2000, consumed: 0, remaining: 2000, reserved: 0 },
        role: 'user',
        isActive: true,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    })

    const convStore = useConversationStore()
    const streamStore = useChatStreamStore()

    convStore.conversations.push({
      id: 'sess-f5',
      sessionId: 'sess-f5',
      title: 'F5恢复测试',
      createdAt: 1,
      updatedAt: 1,
      messages: [],
    })
    await convStore.selectConversation('sess-f5')

    await streamStore.syncActiveRuns()
    expect(mockSubscribeSessionStream).toHaveBeenCalledWith(
      'sess-f5',
      { afterSeq: 5 },
      expect.any(Object),
    )

    subCallbacks?.onChunk({
      type: 'run_snapshot',
      seq: 5,
      runId: 'run-f5-1',
      finish_reason: null,
      snapshot: {
        runId: 'run-f5-1',
        sessionId: 'sess-f5',
        userId: 'u-1',
        userMessage: '帮我分析架构',
        model: 'glm-5.4',
        status: 'running',
        startedAt: 1000,
        updatedAt: 2000,
        lastSeq: 5,
        traceId: 'tr-1',
        content: '正在输出前半段',
        reasoning: { mode: 'raw', source: 'provider_block', content: '已有思考内容', status: 'streaming' },
        toolCalls: [],
        agentTimeline: [],
        sources: [],
        steers: [],
      },
    })

    const conv = convStore.getConversationById('sess-f5')!
    expect(conv.messages).toHaveLength(2)
    expect(conv.messages[0]?.role).toBe('user')
    expect(conv.messages[0]?.content).toBe('帮我分析架构')
    expect(conv.messages[1]?.content).toBe('正在输出前半段')
    expect(conv.messages[1]?.reasoning?.content).toBe('已有思考内容')

    // 显式停止应通知后端 cancel 并将思考态置为 stopped（非 done）
    await streamStore.stopSession('sess-f5', true)
    expect(mockCancelSessionStream).toHaveBeenCalledWith('sess-f5')
    expect(conv.messages[1]?.stopped).toBe(true)
    expect(conv.messages[1]?.reasoning?.status).toBe('stopped')
  })
})
