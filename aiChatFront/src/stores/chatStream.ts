import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { message } from 'ant-design-vue'
import {
  cancelSessionStream,
  getActiveChatRuns,
  sendStreamMessage,
  steerSessionMessage,
  subscribeSessionStream,
  type ActiveChatRunSnapshot,
  type StreamErrorMeta,
} from '@/api/chat'
import { getCurrentUserAccount } from '@/api/user'
import type { SearchSource, StreamChunk, StreamRequestController } from '@/interface/chat'
import type {
  Message,
  MessageAttachment,
  MessageChargeSummary,
  MessageReasoning,
  MessageUsageStats,
} from '@/interface/conversation'
import type { ServerFileInfo } from '@/interface/upload'
import type { PptStylePreference } from '@/interface/presentation'
import { useAuthStore } from '@/stores/auth'
import { useConversationStore } from '@/stores/conversation'
import { useToolsStore } from '@/stores/tools'
import { generateUUID } from '@/utils/common'
import logger from '@/utils/logger'

export interface ActiveSessionRunUIState {
  runId: string
  sessionId: string
  status: 'running' | 'awaiting_approval'
  assistantMessageId: string | null
  userMessageId: string | null
  lastSeq: number
  /** 本地是否已挂接 SSE 订阅（未挂接代表仅从服务端 active 列表同步到状态，切入该会话时自动附着） */
  attached: boolean
}

interface SessionStreamTask {
  sessionId: string
  runId: string
  modelId: string
  requestStartTime: number
  userMessageId: string | null
  assistantMessageId: string | null
  controller: StreamRequestController | null
  pendingAnswerDelta: string
  pendingReasoningDelta: string
  flushRafId: number | null
  latestReasoning: MessageReasoning | undefined
  latestSources: SearchSource[] | undefined
  lastSeq: number
  reconnectAttempt: number
  reconnectTimer: ReturnType<typeof setTimeout> | null
  explicitlyStopped: boolean
}

const MAX_RECONNECT_ATTEMPTS = 3
const RECONNECT_DELAYS_MS = [1000, 2000, 4000]

const mapFileTypeToAttachmentType = (mimeType: string): MessageAttachment['type'] => {
  if (mimeType.startsWith('image/')) return 'image'
  if (mimeType === 'application/pdf') return 'pdf'
  return 'document'
}

const convertServerFilesToAttachments = (serverFiles: ServerFileInfo[]): MessageAttachment[] => {
  return serverFiles.map((file) => ({
    id: file.id,
    type: file.category || mapFileTypeToAttachmentType(file.type),
    name: file.name,
    url: file.url,
    preview: file.url,
    mimeType: file.type,
    sizeBytes: file.sizeBytes,
    charCount: file.charCount ?? null,
    extractedText: file.extractedText ?? null,
  }))
}

const mapUsage = (usage: StreamChunk['usage']): MessageUsageStats | undefined => {
  if (!usage) return undefined
  const promptTokens = Number(usage.promptTokens || 0)
  const completionTokens = Number(usage.completionTokens || 0)
  return {
    promptTokens,
    completionTokens,
    totalTokens: Number(usage.totalTokens || 0) || promptTokens + completionTokens,
    estimatedInputCost: usage.estimatedInputCost,
    estimatedOutputCost: usage.estimatedOutputCost,
    estimatedTotalCost: usage.estimatedTotalCost,
  }
}

const mapCharge = (charge: StreamChunk['charge']): MessageChargeSummary | undefined => {
  if (!charge) return undefined
  return {
    id: charge.id,
    clientRequestId: charge.clientRequestId,
    modelId: charge.modelId,
    billingMode: charge.billingMode,
    credits: charge.credits,
    status: charge.status,
  }
}

const mapReasoning = (
  reasoning: StreamChunk['reasoning'],
  status: MessageReasoning['status'],
): MessageReasoning | undefined => {
  if (!reasoning) return undefined
  return {
    mode: reasoning.mode || 'raw',
    source: reasoning.source || 'none',
    title: reasoning.title,
    content: reasoning.content || '',
    status,
  }
}

const withReasoningDefaults = (
  reasoning: StreamChunk['reasoning'],
): NonNullable<StreamChunk['reasoning']> => ({
  mode: reasoning?.mode || 'raw',
  source: reasoning?.source || 'none',
  title: reasoning?.title,
  content: reasoning?.content || '',
})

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
        assistantMessageId: patch.assistantMessageId !== undefined ? patch.assistantMessageId : (prev?.assistantMessageId ?? null),
        userMessageId: patch.userMessageId !== undefined ? patch.userMessageId : (prev?.userMessageId ?? null),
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
    if (task.assistantMessageId) {
      return task.assistantMessageId
    }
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

  const scheduleFlushDelta = (task: SessionStreamTask) => {
    if (task.flushRafId !== null) return

    const flush = () => {
      task.flushRafId = null
      if (tasks.get(task.sessionId) !== task) {
        task.pendingAnswerDelta = ''
        task.pendingReasoningDelta = ''
        return
      }
      if (!task.assistantMessageId) return

      const conversationStore = useConversationStore()
      if (task.pendingReasoningDelta) {
        const delta = task.pendingReasoningDelta
        task.pendingReasoningDelta = ''
        conversationStore.appendMessageReasoningById(
          task.sessionId,
          task.assistantMessageId,
          delta,
          task.latestReasoning
            ? {
                mode: task.latestReasoning.mode,
                source: task.latestReasoning.source,
                title: task.latestReasoning.title,
                status: task.latestReasoning.status,
              }
            : undefined,
        )
      }

      if (task.pendingAnswerDelta) {
        const delta = task.pendingAnswerDelta
        task.pendingAnswerDelta = ''
        conversationStore.updateMessageContentById(
          task.sessionId,
          task.assistantMessageId,
          delta,
          true,
        )
      }
    }

    if (typeof requestAnimationFrame === 'function') {
      task.flushRafId = requestAnimationFrame(flush)
    } else {
      flush()
    }
  }

  /**
   * 消费服务端 run_snapshot 帧：用于 F5 刷新 / 跨标签页恢复用户消息与实时助手进度
   */
  const applyRunSnapshot = (task: SessionStreamTask, snapshot: ActiveChatRunSnapshot) => {
    const conversationStore = useConversationStore()
    const authStore = useAuthStore()
    const conversation = conversationStore.getConversationById(task.sessionId)
    if (!conversation) return

    task.runId = snapshot.runId
    task.modelId = snapshot.model || task.modelId
    task.lastSeq = Math.max(task.lastSeq, snapshot.lastSeq || 0)

    // 若本地尚未有本轮用户提问（典型场景：F5 刷新后刚拉回 PG 旧历史），幂等补齐用户气泡
    const hasUserMsgForRun =
      (task.userMessageId && conversation.messages.some((m) => m.id === task.userMessageId)) ||
      conversation.messages.some(
        (m) =>
          m.role === 'user' &&
          (m.runId === snapshot.runId ||
            (m.content === snapshot.userMessage &&
              conversation.messages[conversation.messages.length - 1]?.id === m.id)),
      )

    if (!hasUserMsgForRun && snapshot.userMessage) {
      const uid = generateUUID()
      task.userMessageId = uid
      conversationStore.addMessageToConversation(task.sessionId, {
        id: uid,
        role: 'user',
        content: snapshot.userMessage,
        timestamp: snapshot.startedAt || Date.now(),
        runId: snapshot.runId,
      })
    }

    const assistantId = ensureAssistantMessage(task)
    const isTerminal =
      snapshot.status === 'completed' ||
      snapshot.status === 'cancelled' ||
      snapshot.status === 'error'

    const mappedReasoning: MessageReasoning | undefined = snapshot.reasoning
      ? {
          mode: snapshot.reasoning.mode || 'raw',
          source: snapshot.reasoning.source || 'none',
          title: snapshot.reasoning.title,
          content: snapshot.reasoning.content || '',
          status:
            snapshot.reasoning.status ||
            (snapshot.status === 'cancelled' ? 'stopped' : isTerminal ? 'done' : 'streaming'),
        }
      : undefined
    task.latestReasoning = mappedReasoning
    if (snapshot.sources?.length) {
      task.latestSources = snapshot.sources
    }

    conversationStore.patchMessageById(task.sessionId, assistantId, {
      runId: snapshot.runId,
      content: snapshot.content || '',
      model: snapshot.model || task.modelId,
      streaming: !isTerminal,
      stopped: snapshot.status === 'cancelled' ? true : undefined,
      error: snapshot.status === 'error' ? snapshot.error || '流式请求失败' : undefined,
      traceId: snapshot.traceId,
      reasoning: mappedReasoning,
      toolCalls: snapshot.toolCalls?.length ? snapshot.toolCalls : undefined,
      agentTimeline: snapshot.agentTimeline?.length ? snapshot.agentTimeline : undefined,
      sources: snapshot.sources?.length ? snapshot.sources : undefined,
      searchQuery: snapshot.searchQuery,
      searchStatus: snapshot.searchStatus,
      memoryRecall: snapshot.memoryRecall || undefined,
      steers: snapshot.steers?.length ? snapshot.steers : undefined,
      failover: snapshot.failover || undefined,
      usage: mapUsage(snapshot.usage),
      charge: mapCharge(snapshot.charge),
      durationMs: snapshot.durationMs,
    })

    if (snapshot.creditsSnapshot) {
      authStore.setUserCredits(snapshot.creditsSnapshot)
    }

    if (isTerminal) {
      conversationStore.saveConversations({ immediate: true })
      disposeTask(task.sessionId, task.runId)
      return
    }

    setActiveRunUIState(task.sessionId, {
      runId: snapshot.runId,
      status: snapshot.status === 'awaiting_approval' ? 'awaiting_approval' : 'running',
      assistantMessageId: assistantId,
      userMessageId: task.userMessageId,
      lastSeq: task.lastSeq,
      attached: true,
    })
  }

  const handleTaskChunk = (task: SessionStreamTask, chunk: StreamChunk) => {
    if (tasks.get(task.sessionId) !== task) return

    const conversationStore = useConversationStore()
    const authStore = useAuthStore()

    if (typeof chunk.seq === 'number' && chunk.seq > task.lastSeq) {
      task.lastSeq = chunk.seq
      if (activeRunStates.value[task.sessionId]) {
        activeRunStates.value[task.sessionId]!.lastSeq = chunk.seq
      }
    }

    switch (chunk.type) {
      case 'run_snapshot': {
        if (chunk.snapshot) {
          applyRunSnapshot(task, chunk.snapshot)
        }
        return
      }
      case 'run_not_found': {
        const sid = task.sessionId
        disposeTask(sid, task.runId)
        // 后台可能已落库完成，尝试刷新最新服务端消息
        void conversationStore.loadMessagesForSession(sid)
        return
      }
      case 'cancelled': {
        clearTaskTimers(task)
        if (task.assistantMessageId) {
          const existing = findMessageInSession(task.sessionId, task.assistantMessageId)
          conversationStore.patchMessageById(task.sessionId, task.assistantMessageId, {
            streaming: false,
            stopped: true,
            ...(existing?.reasoning?.status === 'streaming'
              ? {
                  reasoning: {
                    ...existing.reasoning,
                    status: 'stopped',
                  },
                }
              : {}),
          })
          conversationStore.saveConversations({ immediate: true })
        }
        disposeTask(task.sessionId, task.runId)
        return
      }
      case 'trace_started': {
        const messageId = ensureAssistantMessage(task)
        if (chunk.traceId) {
          conversationStore.patchMessageById(task.sessionId, messageId, {
            traceId: chunk.traceId,
          })
        }
        return
      }
      case 'agent_timeline_event': {
        const messageId = ensureAssistantMessage(task)
        const evt = chunk.timelineEvent
        if (evt?.id) {
          const currentMsg = findMessageInSession(task.sessionId, messageId)
          const list = [...(currentMsg?.agentTimeline || [])]
          const idx = list.findIndex((item) => item.id === evt.id)
          if (idx >= 0) {
            list[idx] = evt
          } else {
            list.push(evt)
          }
          conversationStore.patchMessageById(task.sessionId, messageId, {
            agentTimeline: list,
          })
        }
        return
      }
      case 'tool_call_start':
      case 'tool_call_result':
      case 'tool_approval_required': {
        const messageId = ensureAssistantMessage(task)
        const toolCall = chunk.toolCall
        if (toolCall) {
          const currentMsg = findMessageInSession(task.sessionId, messageId)
          const existingTools = [...(currentMsg?.toolCalls || [])]
          const index = existingTools.findIndex(
            (t) => t.id === toolCall.id || (t.name === toolCall.name && t.status === 'calling'),
          )
          if (index >= 0) {
            existingTools[index] = { ...existingTools[index], ...toolCall }
          } else {
            existingTools.push(toolCall)
          }
          conversationStore.patchMessageById(task.sessionId, messageId, {
            toolCalls: existingTools,
          })

          const awaiting =
            chunk.type === 'tool_approval_required' ||
            existingTools.some((t) => t.status === 'pending_approval')
          setActiveRunUIState(task.sessionId, {
            runId: task.runId,
            status: awaiting ? 'awaiting_approval' : 'running',
          })

          if (chunk.type === 'tool_call_result' && toolCall.name === 'generate_presentation') {
            void getCurrentUserAccount()
              .then((res) => {
                if (res?.data?.user?.credits) {
                  authStore.setUserCredits(res.data.user.credits)
                }
              })
              .catch(() => {})
          }
        }
        return
      }
      case 'tool_result': {
        const messageId = ensureAssistantMessage(task)
        if (chunk.tool) {
          const currentMsg = findMessageInSession(task.sessionId, messageId)
          const existingTools = currentMsg?.toolCalls || []
          conversationStore.patchMessageById(task.sessionId, messageId, {
            toolCalls: [...existingTools, chunk.tool],
          })
        }
        return
      }
      case 'search_start': {
        const messageId = ensureAssistantMessage(task)
        conversationStore.patchMessageById(task.sessionId, messageId, {
          searchStatus: 'searching',
          searchQuery: chunk.query,
        })
        return
      }
      case 'search_sources': {
        const messageId = ensureAssistantMessage(task)
        task.latestSources = chunk.sources
        conversationStore.patchMessageById(task.sessionId, messageId, {
          searchStatus: 'done',
          sources: chunk.sources,
        })
        return
      }
      case 'reasoning_start': {
        const messageId = ensureAssistantMessage(task)
        task.latestReasoning = mapReasoning(withReasoningDefaults(chunk.reasoning), 'streaming')
        conversationStore.setMessageReasoningById(task.sessionId, messageId, task.latestReasoning)
        return
      }
      case 'reasoning_delta': {
        ensureAssistantMessage(task)
        const mappedReasoning = mapReasoning(withReasoningDefaults(chunk.reasoning), 'streaming')
        task.latestReasoning = {
          ...(task.latestReasoning ||
            mappedReasoning || {
              mode: 'raw',
              source: 'none',
              content: '',
            }),
          ...(mappedReasoning || {}),
          content: task.latestReasoning?.content || '',
          status: 'streaming',
        }
        task.pendingReasoningDelta += chunk.delta || ''
        scheduleFlushDelta(task)
        return
      }
      case 'reasoning_done': {
        if (!task.assistantMessageId || !task.latestReasoning) return
        task.latestReasoning = {
          ...task.latestReasoning,
          status: 'done',
        }
        conversationStore.setMessageReasoningById(
          task.sessionId,
          task.assistantMessageId,
          task.latestReasoning,
        )
        return
      }
      case 'steer_applied': {
        const messageId = ensureAssistantMessage(task)
        const steer = chunk.steer
        if (steer) {
          const currentMsg = findMessageInSession(task.sessionId, messageId)
          const existingSteers = [...(currentMsg?.steers || [])]
          existingSteers.push(steer)
          conversationStore.patchMessageById(task.sessionId, messageId, {
            steers: existingSteers,
          })
        }
        return
      }
      case 'memory_recalled': {
        const messageId = ensureAssistantMessage(task)
        if (chunk.memoryRecall) {
          conversationStore.patchMessageById(task.sessionId, messageId, {
            memoryRecall: chunk.memoryRecall,
          })
        }
        return
      }
      case 'failover_notice': {
        const messageId = ensureAssistantMessage(task)
        if (chunk.failover) {
          conversationStore.patchMessageById(task.sessionId, messageId, {
            failover: chunk.failover,
            model: chunk.failover.activeModelId,
          })
        }
        return
      }
      case 'answer_delta':
      default: {
        if (!chunk.delta) return
        ensureAssistantMessage(task)
        task.pendingAnswerDelta += chunk.delta
        scheduleFlushDelta(task)
      }
    }
  }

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
            void sendMessage(currentUserId, nextQueued.prompt, {
              targetSessionId: finishedSessionId,
              fileIds: nextQueued.fileIds,
              serverFiles: nextQueued.serverFiles,
              webSearch: nextQueued.webSearch,
              knowledgeBaseIds: nextQueued.knowledgeBaseIds,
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
    if (tasks.get(task.sessionId) !== task) return
    if (task.explicitlyStopped) return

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
            onChunk: (c) => handleTaskChunk(task, c),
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

  /**
   * 发起新流式对话（仅绑定目标 sessionId，绝不打断其他会话的后台生成）
   */
  const sendMessage = async (
    userId: string,
    content: string,
    options?: {
      targetSessionId?: string
      fileIds?: string[]
      serverFiles?: ServerFileInfo[]
      model?: string
      webSearch?: boolean
      enabledTools?: string[]
      knowledgeBaseIds?: string[]
      roleId?: string | null
      workflowId?: string | null
      pptStyle?: PptStylePreference
    },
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

    pausedQueueSessions.value = {
      ...pausedQueueSessions.value,
      [sessionId]: false,
    }

    let attachments: MessageAttachment[] | undefined
    if (serverFiles && serverFiles.length > 0) {
      attachments = convertServerFilesToAttachments(serverFiles)
    }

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
      const errorMessage =
        error instanceof Error ? error.message : '发送消息失败，请稍后重试'
      handleTaskError(task, errorMessage, { retryable: false })
    }
  }

  /**
   * 挂接并重连指定会话的后台运行流（用于 F5 刷新恢复或切回远程活跃会话）
   */
  const attachSessionRun = (sessionId: string, knownRunId?: string) => {
    if (!sessionId) return
    const existingTask = tasks.get(sessionId)
    if (existingTask && existingTask.controller) {
      return
    }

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
        onChunk: (chunk) => handleTaskChunk(task, chunk),
        onComplete: (chunk) => handleTaskComplete(task, chunk),
        onError: (err, meta) => handleTaskError(task, err, meta),
      },
    )
  }

  /**
   * 从服务端拉取当前用户全部活跃后台运行任务（F5 刷新 / 页面重入时调用）
   * - 点亮所有后台运行中会话的侧边栏状态
   * - 若当前正在查看的会话在活跃列表中且本地未挂接，立即自动重连续流
   */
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
          removeActiveRunUIState(sid)
        }
      }
    } catch (error) {
      logger.debug('同步活跃后台运行列表失败:', error)
    }
  }

  /**
   * 显式停止指定会话的流式生成（通知服务端中止并退还预占积分，仅影响目标会话）
   */
  const stopSession = async (sessionId: string, pauseQueue = false): Promise<void> => {
    if (!sessionId) return
    const conversationStore = useConversationStore()

    if (pauseQueue) {
      pausedQueueSessions.value = {
        ...pausedQueueSessions.value,
        [sessionId]: true,
      }
    }

    const task = tasks.get(sessionId)
    const uiState = activeRunStates.value[sessionId]

    if (task) {
      task.explicitlyStopped = true
    }

    const cancelPromise =
      task || uiState
        ? cancelSessionStream(sessionId)
            .then(() => getCurrentUserAccount())
            .then((res) => {
              if (res?.data?.user?.credits) {
                useAuthStore().setUserCredits(res.data.user.credits)
              }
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
          ? {
              reasoning: {
                ...existingMsg.reasoning,
                status: 'stopped',
              },
            }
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

  /**
   * 停止全部后台会话（仅在清空全部会话或退出登录时调用）
   */
  const stopAllSessions = () => {
    const ids = Array.from(
      new Set([...tasks.keys(), ...Object.keys(activeRunStates.value)]),
    )
    for (const sid of ids) {
      stopSession(sid, false)
    }
  }

  /**
   * 重试某条失败/已停止的消息
   */
  const retryMessage = async (
    sessionId: string,
    failedMessageId: string,
    overrideOptions?: {
      model?: string
      knowledgeBaseIds?: string[]
      roleId?: string | null
      workflowId?: string | null
    },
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
    if (userMessage.id) {
      conversationStore.deleteMessageById(sessionId, userMessage.id)
    }

    const fileIds = userMessage.attachments
      ?.map((a) => a.id)
      .filter((id): id is string => Boolean(id))

    await sendMessage(userId, userMessage.content, {
      targetSessionId: sessionId,
      model: overrideOptions?.model || failedMsg?.model,
      webSearch: hadWebSearch,
      fileIds,
      knowledgeBaseIds: overrideOptions?.knowledgeBaseIds ?? conversation.knowledgeBaseIds,
      roleId: overrideOptions?.roleId,
      workflowId: overrideOptions?.workflowId,
    })
  }

  /**
   * 对当前活跃流式会话发送即时干预指令 (Steering)
   */
  const sendSteer = async (sessionId: string, steerText: string): Promise<boolean> => {
    const trimmed = steerText.trim()
    if (!trimmed || !sessionId || !hasActiveRun(sessionId)) {
      return false
    }
    try {
      const res = await steerSessionMessage(sessionId, {
        message: trimmed,
        type: 'guide',
      })
      if (res.code === 0) {
        message.success('即时干预指令已送达，将在下一检查点生效')
        return true
      }
      message.warning(res.message || '干预指令发送失败')
      return false
    } catch (error: unknown) {
      logger.error('发送即时干预失败:', error)
      const errMsg = error instanceof Error ? error.message : '即时干预指令发送失败'
      message.error(errMsg)
      return false
    }
  }

  /**
   * 恢复指定会话的消息队列自动出队
   */
  const resumeQueue = (sessionId: string) => {
    const conversationStore = useConversationStore()
    const authStore = useAuthStore()
    pausedQueueSessions.value = {
      ...pausedQueueSessions.value,
      [sessionId]: false,
    }
    if (hasActiveRun(sessionId)) return

    const nextQueued = conversationStore.dequeueMessage(sessionId)
    const currentUserId = authStore.getUserId()
    if (nextQueued && currentUserId) {
      void sendMessage(currentUserId, nextQueued.prompt, {
        targetSessionId: sessionId,
        fileIds: nextQueued.fileIds,
        serverFiles: nextQueued.serverFiles,
        webSearch: nextQueued.webSearch,
        knowledgeBaseIds: nextQueued.knowledgeBaseIds,
        model: nextQueued.model,
      })
    }
  }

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
