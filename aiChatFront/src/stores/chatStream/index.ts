import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { message } from 'ant-design-vue'
import { sendStreamMessage } from '@/api/chat'
import type { Message, MessageAttachment } from '@/interface/conversation'
import { useConversationStore } from '@/stores/conversation'
import { useToolsStore } from '@/stores/tools'
import { generateUUID } from '@/utils/common'
import logger from '@/utils/logger'
import { convertServerFilesToAttachments } from './mappers'
import { createSessionControls } from './session-controls'
import { createStreamChunkDispatcher } from './snapshot-and-chunks'
import { createStreamLifecycleHandlers } from './task-lifecycle'
import type {
  ActiveSessionRunUIState,
  SendMessageStreamOptions,
  SessionStreamTask,
  StreamDispatcherContext,
} from './types'

export type { ActiveSessionRunUIState } from './types'

/**
 * 全局多会话流式运行管理器（Pinia 单例）
 * - 支持切换会话、切换页面路由时在后台持续保活 SSE 流，互不干扰
 * - 支持 F5 刷新后自动调用 GET /chat/runs/active 并挂接断线重连快照回放
 * - 显式停止时调用 POST /chat/sessions/:sessionId/cancel 真正中止服务端并退费
 */
export const useChatStreamStore = defineStore('chatStream', () => {
  const tasks = new Map<string, SessionStreamTask>()
  const activeRunStates = ref<Record<string, ActiveSessionRunUIState>>({})
  const pausedQueueSessions = ref<Record<string, boolean>>({})

  const activeSessionIds = computed(() => Object.keys(activeRunStates.value))

  const hasActiveRun = (sessionId?: string | null): boolean => {
    if (!sessionId) return false
    return Boolean(activeRunStates.value[sessionId])
  }

  const getActiveRunState = (sessionId?: string | null): ActiveSessionRunUIState | null => {
    if (!sessionId) return null
    return activeRunStates.value[sessionId] || null
  }

  const isQueuePausedForSession = (sessionId?: string | null): boolean => {
    if (!sessionId) return false
    return Boolean(pausedQueueSessions.value[sessionId])
  }

  const setActiveRunUIState = (
    sessionId: string,
    patch: Partial<ActiveSessionRunUIState> & { runId: string },
  ) => {
    const prev = activeRunStates.value[sessionId]
    activeRunStates.value = {
      ...activeRunStates.value,
      [sessionId]: {
        runId: patch.runId,
        sessionId,
        status: patch.status ?? prev?.status ?? 'running',
        assistantMessageId:
          patch.assistantMessageId !== undefined
            ? patch.assistantMessageId
            : (prev?.assistantMessageId ?? null),
        userMessageId:
          patch.userMessageId !== undefined
            ? patch.userMessageId
            : (prev?.userMessageId ?? null),
        lastSeq: patch.lastSeq ?? prev?.lastSeq ?? 0,
        attached: patch.attached ?? prev?.attached ?? true,
      },
    }
  }

  const removeActiveRunUIState = (sessionId: string) => {
    if (!(sessionId in activeRunStates.value)) return
    const next = { ...activeRunStates.value }
    delete next[sessionId]
    activeRunStates.value = next
  }

  const clearTaskTimers = (task: SessionStreamTask) => {
    if (task.flushRafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(task.flushRafId)
      task.flushRafId = null
    }
    if (task.reconnectTimer !== null) {
      clearTimeout(task.reconnectTimer)
      task.reconnectTimer = null
    }
    task.pendingAnswerDelta = ''
    task.pendingReasoningDelta = ''
  }

  const disposeTask = (sessionId: string, expectedRunId?: string) => {
    const task = tasks.get(sessionId)
    if (!task) {
      if (!expectedRunId || activeRunStates.value[sessionId]?.runId === expectedRunId) {
        removeActiveRunUIState(sessionId)
      }
      return
    }
    if (expectedRunId && task.runId !== expectedRunId) {
      return
    }
    clearTaskTimers(task)
    task.controller?.close()
    task.controller = null
    tasks.delete(sessionId)
    removeActiveRunUIState(sessionId)
  }

  const findMessageInSession = (sessionId: string, messageId: string): Message | undefined => {
    const conversationStore = useConversationStore()
    return conversationStore
      .getConversationById(sessionId)
      ?.messages.find((m) => m.id === messageId)
  }

  const ensureAssistantMessage = (task: SessionStreamTask): string => {
    if (task.assistantMessageId) return task.assistantMessageId
    const conversationStore = useConversationStore()
    const existing = conversationStore
      .getConversationById(task.sessionId)
      ?.messages.find((m) => m.role === 'assistant' && m.runId === task.runId)

    if (existing) {
      task.assistantMessageId = existing.id
    } else {
      const id = generateUUID()
      task.assistantMessageId = id
      conversationStore.addMessageToConversation(task.sessionId, {
        id,
        role: 'assistant',
        content: '',
        timestamp: Date.now(),
        runId: task.runId,
        model: task.modelId || undefined,
        streaming: true,
      })
    }

    setActiveRunUIState(task.sessionId, {
      runId: task.runId,
      assistantMessageId: task.assistantMessageId,
      attached: true,
    })
    return task.assistantMessageId
  }

  const dispatcherContext: StreamDispatcherContext = {
    tasks,
    activeRunStates,
    pausedQueueSessions,
    setActiveRunUIState,
    clearTaskTimers,
    disposeTask,
    findMessageInSession,
    ensureAssistantMessage,
  }

  const { handleTaskChunk } = createStreamChunkDispatcher(dispatcherContext)

  /** 发起新流式对话（仅绑定目标 sessionId，绝不打断其他会话的后台生成） */
  const sendMessage = async (
    userId: string,
    content: string,
    options?: SendMessageStreamOptions,
  ) => {
    const conversationStore = useConversationStore()
    const toolsStore = useToolsStore()
    const {
      targetSessionId,
      fileIds,
      serverFiles,
      model: selectedModelId = 'deepseek/deepseek-v4.1-flash-1214',
      webSearch = false,
      enabledTools = toolsStore.enabledTools,
      knowledgeBaseIds,
      useCloudNotes,
      roleId,
      workflowId,
      pptStyle,
    } = options || {}

    if (!userId) {
      message.error('请先登录')
      return
    }

    const hasContent = content.trim().length > 0
    const hasFileIds = Boolean(fileIds && fileIds.length > 0)
    if (!hasContent && !hasFileIds) {
      message.error('请输入消息内容或上传文件')
      return
    }

    const firstFileName = serverFiles?.[0]?.name
    const title = hasContent ? content : firstFileName ? `[${firstFileName}]` : '新对话'
    const sessionId =
      targetSessionId || (await conversationStore.ensureServerSession(userId, title))
    if (!sessionId) {
      message.error('创建会话失败，请稍后重试')
      return
    }

    if (tasks.has(sessionId)) {
      message.info('当前会话正在后台生成中，可发送即时干预或等待完成')
      return
    }

    pausedQueueSessions.value = { ...pausedQueueSessions.value, [sessionId]: false }

    const attachments: MessageAttachment[] | undefined =
      serverFiles && serverFiles.length > 0
        ? convertServerFilesToAttachments(serverFiles)
        : undefined

    const runId = generateUUID()
    const userMessageId = generateUUID()
    conversationStore.addMessageToConversation(sessionId, {
      id: userMessageId,
      role: 'user',
      content: content || '',
      timestamp: Date.now(),
      runId,
      attachments,
    })

    const task: SessionStreamTask = {
      sessionId,
      runId,
      modelId: selectedModelId,
      requestStartTime: Date.now(),
      userMessageId,
      assistantMessageId: null,
      controller: null,
      pendingAnswerDelta: '',
      pendingReasoningDelta: '',
      flushRafId: null,
      latestReasoning: undefined,
      latestSources: undefined,
      lastSeq: 0,
      reconnectAttempt: 0,
      reconnectTimer: null,
      explicitlyStopped: false,
    }

    tasks.set(sessionId, task)
    setActiveRunUIState(sessionId, {
      runId,
      status: 'running',
      assistantMessageId: null,
      userMessageId,
      lastSeq: 0,
      attached: true,
    })

    try {
      task.controller = sendStreamMessage(
        {
          userId,
          sessionId,
          clientRequestId: runId,
          message: content || '请分析这些文件',
          model: selectedModelId,
          fileIds: hasFileIds ? fileIds : undefined,
          webSearch,
          enabledTools,
          knowledgeBaseIds,
          ...(useCloudNotes !== undefined ? { useCloudNotes } : {}),
          ...(roleId !== undefined ? { roleId } : {}),
          ...(workflowId !== undefined ? { workflowId } : {}),
          ...(pptStyle ? { pptStyle } : {}),
        },
        {
          onChunk: (chunk) => handleTaskChunk(task, chunk),
          onComplete: (chunk) => handleTaskComplete(task, chunk),
          onError: (err, meta) => handleTaskError(task, err, meta),
        },
      )
    } catch (error: unknown) {
      logger.error('发送消息失败:', error)
      const errorMessage = error instanceof Error ? error.message : '发送消息失败，请稍后重试'
      handleTaskError(task, errorMessage, { retryable: false })
    }
  }

  const { handleTaskComplete, handleTaskError } = createStreamLifecycleHandlers(
    dispatcherContext,
    {
      onChunk: handleTaskChunk,
      onSendQueued: (userId, content, options) => {
        void sendMessage(userId, content, options)
      },
    },
  )

  const {
    attachSessionRun,
    syncActiveRuns,
    stopSession,
    stopAllSessions,
    retryMessage,
    sendSteer,
    resumeQueue,
  } = createSessionControls(dispatcherContext, {
    hasActiveRun,
    removeActiveRunUIState,
    onChunk: handleTaskChunk,
    onComplete: handleTaskComplete,
    onError: handleTaskError,
    onSendMessage: sendMessage,
  })

  return {
    activeRunStates,
    activeSessionIds,
    hasActiveRun,
    getActiveRunState,
    isQueuePausedForSession,
    sendMessage,
    attachSessionRun,
    syncActiveRuns,
    stopSession,
    stopAllSessions,
    retryMessage,
    sendSteer,
    resumeQueue,
  }
})
