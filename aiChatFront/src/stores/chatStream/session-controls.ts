import { message } from 'ant-design-vue'
import {
  cancelSessionStream,
  getActiveChatRuns,
  steerSessionMessage,
  subscribeSessionStream,
  type StreamErrorMeta,
} from '@/api/chat'
import { getCurrentUserAccount } from '@/api/user'
import type { StreamChunk } from '@/interface/chat'
import type { Message } from '@/interface/conversation'
import { useAuthStore } from '@/stores/auth'
import { useConversationStore } from '@/stores/conversation'
import { generateUUID } from '@/utils/common'
import logger from '@/utils/logger'
import type {
  RetryMessageStreamOptions,
  SendMessageStreamOptions,
  SessionStreamTask,
  StreamDispatcherContext,
} from './types'

interface SessionControlCallbacks {
  hasActiveRun: (sessionId?: string | null) => boolean
  removeActiveRunUIState: (sessionId: string) => void
  onChunk: (task: SessionStreamTask, chunk: StreamChunk) => void
  onComplete: (task: SessionStreamTask, chunk: StreamChunk) => void
  onError: (task: SessionStreamTask, err: string, meta?: StreamErrorMeta) => void
  onSendMessage: (
    userId: string,
    content: string,
    options?: SendMessageStreamOptions,
  ) => Promise<void>
}

/**
 * 创建多会话流控制动作（重连挂接、活跃任务同步、取消停止、重试、即时干预、恢复队列）
 */
export function createSessionControls(
  ctx: StreamDispatcherContext,
  callbacks: SessionControlCallbacks,
) {
  const {
    tasks,
    activeRunStates,
    pausedQueueSessions,
    setActiveRunUIState,
    disposeTask,
    findMessageInSession,
  } = ctx

  /** 挂接并重连指定会话的后台运行流（用于 F5 刷新恢复或切回远程活跃会话） */
  const attachSessionRun = (sessionId: string, knownRunId?: string) => {
    if (!sessionId) return
    const existingTask = tasks.get(sessionId)
    if (existingTask && existingTask.controller) return

    const uiState = activeRunStates.value[sessionId]
    const runId = knownRunId || uiState?.runId || generateUUID()

    const task: SessionStreamTask = existingTask || {
      sessionId,
      runId,
      modelId: '',
      requestStartTime: Date.now(),
      userMessageId: uiState?.userMessageId ?? null,
      assistantMessageId: uiState?.assistantMessageId ?? null,
      controller: null,
      pendingAnswerDelta: '',
      pendingReasoningDelta: '',
      flushRafId: null,
      latestReasoning: undefined,
      latestSources: undefined,
      lastSeq: uiState?.lastSeq ?? 0,
      reconnectAttempt: 0,
      reconnectTimer: null,
      explicitlyStopped: false,
    }

    tasks.set(sessionId, task)
    setActiveRunUIState(sessionId, {
      runId: task.runId,
      status: uiState?.status ?? 'running',
      attached: true,
    })

    task.controller = subscribeSessionStream(
      sessionId,
      { afterSeq: task.lastSeq },
      {
        onChunk: (chunk) => callbacks.onChunk(task, chunk),
        onComplete: (chunk) => callbacks.onComplete(task, chunk),
        onError: (err, meta) => callbacks.onError(task, err, meta),
      },
    )
  }

  /** 从服务端拉取当前用户全部活跃后台运行任务（F5 刷新 / 页面重入时调用） */
  const syncActiveRuns = async () => {
    const authStore = useAuthStore()
    const conversationStore = useConversationStore()
    if (!authStore.getToken()) return

    try {
      const response = await getActiveChatRuns()
      if (response.code !== 0 || !Array.isArray(response.data)) return

      const serverSessionSet = new Set<string>()
      for (const run of response.data) {
        serverSessionSet.add(run.sessionId)
        const localTask = tasks.get(run.sessionId)
        setActiveRunUIState(run.sessionId, {
          runId: run.runId,
          status:
            run.hasPendingApproval || run.status === 'awaiting_approval'
              ? 'awaiting_approval'
              : 'running',
          lastSeq: Math.max(localTask?.lastSeq ?? 0, run.lastSeq ?? 0),
          attached: Boolean(localTask?.controller),
        })

        // 当前正停留在该会话时自动挂接快照与增量流
        if (
          conversationStore.currentConversationId === run.sessionId &&
          !localTask?.controller
        ) {
          attachSessionRun(run.sessionId, run.runId)
        }
      }

      // 清理服务端已结束但未本地挂接的残留状态标记
      for (const [sid, state] of Object.entries(activeRunStates.value)) {
        if (!serverSessionSet.has(sid) && !state.attached) {
          callbacks.removeActiveRunUIState(sid)
        }
      }
    } catch (error) {
      logger.debug('同步活跃后台运行列表失败:', error)
    }
  }

  /** 显式停止指定会话的流式生成（通知服务端中止并退还预占积分，仅影响目标会话） */
  const stopSession = async (sessionId: string, pauseQueue = false): Promise<void> => {
    if (!sessionId) return
    const conversationStore = useConversationStore()
    if (pauseQueue) {
      pausedQueueSessions.value = { ...pausedQueueSessions.value, [sessionId]: true }
    }

    const task = tasks.get(sessionId)
    const uiState = activeRunStates.value[sessionId]
    if (task) task.explicitlyStopped = true

    const cancelPromise =
      task || uiState
        ? cancelSessionStream(sessionId)
            .then(() => getCurrentUserAccount())
            .then((res) => {
              if (res?.data?.user?.credits) useAuthStore().setUserCredits(res.data.user.credits)
            })
            .catch(() => {})
        : Promise.resolve()

    const assistantMessageId = task?.assistantMessageId || uiState?.assistantMessageId
    if (assistantMessageId) {
      const existingMsg = findMessageInSession(sessionId, assistantMessageId)
      conversationStore.patchMessageById(sessionId, assistantMessageId, {
        streaming: false,
        stopped: true,
        ...(existingMsg?.reasoning?.status === 'streaming'
          ? { reasoning: { ...existingMsg.reasoning, status: 'stopped' } }
          : {}),
      })
      conversationStore.saveConversations({ immediate: true })
    } else if (pauseQueue && (task || uiState)) {
      conversationStore.addMessageToConversation(sessionId, {
        id: generateUUID(),
        role: 'assistant',
        content: '',
        timestamp: Date.now(),
        runId: task?.runId || uiState?.runId,
        streaming: false,
        stopped: true,
      })
      conversationStore.saveConversations({ immediate: true })
    }

    disposeTask(sessionId)
    await cancelPromise
  }

  /** 停止全部后台会话（仅在清空全部会话或退出登录时调用） */
  const stopAllSessions = () => {
    const ids = Array.from(new Set([...tasks.keys(), ...Object.keys(activeRunStates.value)]))
    for (const sid of ids) {
      void stopSession(sid, false)
    }
  }

  /** 重试某条失败/已停止的消息 */
  const retryMessage = async (
    sessionId: string,
    failedMessageId: string,
    overrideOptions?: RetryMessageStreamOptions,
  ) => {
    const conversationStore = useConversationStore()
    const authStore = useAuthStore()
    const conversation = conversationStore.getConversationById(sessionId)
    if (!conversation) return

    const messages = conversation.messages
    const failedIndex = messages.findIndex((m) => m.id === failedMessageId)
    if (failedIndex === -1) return

    let userMessage: Message | undefined
    for (let i = failedIndex - 1; i >= 0; i--) {
      const msg = messages[i]
      if (msg && msg.role === 'user') {
        userMessage = msg
        break
      }
    }
    if (!userMessage) return

    const failedMsg = messages[failedIndex]
    const hadWebSearch = Boolean(failedMsg?.sources?.length || failedMsg?.searchQuery)
    const userId = authStore.getUserId()
    if (!userId) {
      message.error('请先登录')
      return
    }

    conversationStore.deleteMessageById(sessionId, failedMessageId)
    if (userMessage.id) conversationStore.deleteMessageById(sessionId, userMessage.id)

    const fileIds = userMessage.attachments
      ?.map((a) => a.id)
      .filter((id): id is string => Boolean(id))

    await callbacks.onSendMessage(userId, userMessage.content, {
      targetSessionId: sessionId,
      model: overrideOptions?.model || failedMsg?.model,
      webSearch: hadWebSearch,
      fileIds,
      knowledgeBaseIds: overrideOptions?.knowledgeBaseIds ?? conversation.knowledgeBaseIds,
      useCloudNotes: overrideOptions?.useCloudNotes ?? conversation.useCloudNotes,
      roleId: overrideOptions?.roleId,
      workflowId: overrideOptions?.workflowId,
    })
  }

  /** 对当前活跃流式会话发送即时干预指令 (Steering) */
  const sendSteer = async (sessionId: string, steerText: string): Promise<boolean> => {
    const trimmed = steerText.trim()
    if (!trimmed || !sessionId || !callbacks.hasActiveRun(sessionId)) return false
    try {
      const res = await steerSessionMessage(sessionId, { message: trimmed, type: 'guide' })
      if (res.code === 0) {
        message.success('即时干预指令已送达，将在下一检查点生效')
        return true
      }
      message.warning(res.message || '干预指令发送失败')
      return false
    } catch (error: unknown) {
      logger.error('发送即时干预失败:', error)
      message.error(error instanceof Error ? error.message : '即时干预指令发送失败')
      return false
    }
  }

  /** 恢复指定会话的消息队列自动出队 */
  const resumeQueue = (sessionId: string) => {
    const conversationStore = useConversationStore()
    const authStore = useAuthStore()
    pausedQueueSessions.value = { ...pausedQueueSessions.value, [sessionId]: false }
    if (callbacks.hasActiveRun(sessionId)) return

    const nextQueued = conversationStore.dequeueMessage(sessionId)
    const currentUserId = authStore.getUserId()
    if (nextQueued && currentUserId) {
      void callbacks.onSendMessage(currentUserId, nextQueued.prompt, {
        targetSessionId: sessionId,
        fileIds: nextQueued.fileIds,
        serverFiles: nextQueued.serverFiles,
        webSearch: nextQueued.webSearch,
        knowledgeBaseIds: nextQueued.knowledgeBaseIds,
        useCloudNotes: nextQueued.useCloudNotes,
        model: nextQueued.model,
      })
    }
  }

  return {
    attachSessionRun,
    syncActiveRuns,
    stopSession,
    stopAllSessions,
    retryMessage,
    sendSteer,
    resumeQueue,
  }
}
