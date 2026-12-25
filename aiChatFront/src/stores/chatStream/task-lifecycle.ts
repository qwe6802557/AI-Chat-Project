import { subscribeSessionStream, type StreamErrorMeta } from '@/api/chat'
import type { StreamChunk } from '@/interface/chat'
import { useAuthStore } from '@/stores/auth'
import { useConversationStore } from '@/stores/conversation'
import { generateUUID } from '@/utils/common'
import logger from '@/utils/logger'
import { mapCharge, mapReasoning, mapUsage } from './mappers'
import {
  MAX_RECONNECT_ATTEMPTS,
  RECONNECT_DELAYS_MS,
  type SendMessageStreamOptions,
  type SessionStreamTask,
  type StreamDispatcherContext,
} from './types'

interface StreamLifecycleCallbacks {
  onChunk: (task: SessionStreamTask, chunk: StreamChunk) => void
  onSendQueued: (userId: string, content: string, options: SendMessageStreamOptions) => void
}

/**
 * 创建流式任务完成收敛与断线指数退避重连处理器
 */
export function createStreamLifecycleHandlers(
  ctx: StreamDispatcherContext,
  callbacks: StreamLifecycleCallbacks,
) {
  const {
    tasks,
    pausedQueueSessions,
    clearTaskTimers,
    disposeTask,
    findMessageInSession,
    ensureAssistantMessage,
  } = ctx

  const handleTaskComplete = (task: SessionStreamTask, chunk: StreamChunk) => {
    if (tasks.get(task.sessionId) !== task) return

    const conversationStore = useConversationStore()
    const authStore = useAuthStore()

    clearTaskTimers(task)

    const fullMessage = chunk.message || ''
    const finalModel = chunk.model || task.modelId
    const durationMs =
      typeof chunk.durationMs === 'number'
        ? chunk.durationMs
        : Math.max(0, Date.now() - task.requestStartTime)
    const reasoning =
      mapReasoning(chunk.reasoning, 'done') ||
      (task.latestReasoning
        ? {
            ...task.latestReasoning,
            status: 'done' as const,
          }
        : undefined)

    const finalSources = chunk.sources || task.latestSources
    const finalSearchStatus = finalSources?.length ? 'done' : undefined

    const existingBeforePatch = task.assistantMessageId
      ? findMessageInSession(task.sessionId, task.assistantMessageId)
      : undefined

    if (!task.assistantMessageId) {
      const id = generateUUID()
      task.assistantMessageId = id
      conversationStore.addMessageToConversation(task.sessionId, {
        id,
        role: 'assistant',
        content: fullMessage,
        timestamp: Date.now(),
        runId: task.runId,
        streaming: false,
        model: finalModel,
        failover: chunk.failover || undefined,
        usage: mapUsage(chunk.usage),
        charge: mapCharge(chunk.charge),
        reasoning,
        durationMs,
        sources: finalSources,
        searchStatus: finalSearchStatus,
        traceId: chunk.traceId || undefined,
        agentTimeline: chunk.agentTimeline || undefined,
        toolCalls: chunk.toolCalls || undefined,
      })
    } else {
      conversationStore.updateMessageContentById(
        task.sessionId,
        task.assistantMessageId,
        fullMessage,
        false,
      )
      conversationStore.patchMessageById(task.sessionId, task.assistantMessageId, {
        runId: task.runId,
        streaming: false,
        model: finalModel,
        ...(chunk.failover ? { failover: chunk.failover } : {}),
        usage: mapUsage(chunk.usage),
        charge: mapCharge(chunk.charge),
        reasoning,
        durationMs,
        sources: finalSources,
        searchStatus: finalSearchStatus,
        traceId: chunk.traceId || existingBeforePatch?.traceId,
        agentTimeline: chunk.agentTimeline || existingBeforePatch?.agentTimeline,
        toolCalls: chunk.toolCalls || existingBeforePatch?.toolCalls,
      })
    }

    if (chunk.creditsSnapshot) {
      authStore.setUserCredits(chunk.creditsSnapshot)
    }

    if (task.userMessageId) {
      conversationStore.clearMessageAttachmentBase64(task.sessionId, task.userMessageId)
    }
    conversationStore.saveConversations({ immediate: true })
    logger.debug('AI 回复完成，模型:', finalModel)

    const finishedSessionId = task.sessionId
    disposeTask(finishedSessionId, task.runId)

    // 处理该会话排队中的下一条消息
    if (!pausedQueueSessions.value[finishedSessionId]) {
      const nextQueued = conversationStore.dequeueMessage(finishedSessionId)
      if (nextQueued) {
        const currentUserId = authStore.getUserId()
        if (currentUserId) {
          setTimeout(() => {
            callbacks.onSendQueued(currentUserId, nextQueued.prompt, {
              targetSessionId: finishedSessionId,
              fileIds: nextQueued.fileIds,
              serverFiles: nextQueued.serverFiles,
              webSearch: nextQueued.webSearch,
              knowledgeBaseIds: nextQueued.knowledgeBaseIds,
              useCloudNotes: nextQueued.useCloudNotes,
              model: nextQueued.model,
            })
          }, 120)
        }
      }
    }
  }

  const handleTaskError = (
    task: SessionStreamTask,
    error: string,
    meta?: StreamErrorMeta,
  ) => {
    if (tasks.get(task.sessionId) !== task || task.explicitlyStopped) return

    // 弱网或瞬时断连时，按退避策略自动通过 GET /chat/sessions/:id/stream 续传
    if (meta?.retryable && task.reconnectAttempt < MAX_RECONNECT_ATTEMPTS) {
      const delay = RECONNECT_DELAYS_MS[task.reconnectAttempt] ?? 4000
      task.reconnectAttempt += 1
      task.controller?.close()
      task.controller = null
      logger.debug(
        `会话 ${task.sessionId} SSE 瞬时断开，${delay}ms 后执行第 ${task.reconnectAttempt} 次自动重连`,
      )
      task.reconnectTimer = setTimeout(() => {
        task.reconnectTimer = null
        if (tasks.get(task.sessionId) !== task || task.explicitlyStopped) return
        task.controller = subscribeSessionStream(
          task.sessionId,
          { afterSeq: task.lastSeq },
          {
            onChunk: (c) => callbacks.onChunk(task, c),
            onComplete: (c) => handleTaskComplete(task, c),
            onError: (e, m) => handleTaskError(task, e, m),
          },
        )
      }, delay)
      return
    }

    const conversationStore = useConversationStore()
    clearTaskTimers(task)

    const finalAssistantId = ensureAssistantMessage(task)
    conversationStore.patchMessageById(task.sessionId, finalAssistantId, {
      streaming: false,
      error: error || '流式请求失败，请稍后重试',
    })
    pausedQueueSessions.value = {
      ...pausedQueueSessions.value,
      [task.sessionId]: true,
    }
    conversationStore.saveConversations({ immediate: true })
    disposeTask(task.sessionId, task.runId)
  }

  return {
    handleTaskComplete,
    handleTaskError,
  }
}
