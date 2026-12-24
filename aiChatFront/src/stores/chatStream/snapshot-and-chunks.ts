import type { ActiveChatRunSnapshot } from '@/api/chat'
import { getCurrentUserAccount } from '@/api/user'
import type { StreamChunk } from '@/interface/chat'
import type { MessageReasoning } from '@/interface/conversation'
import { useAuthStore } from '@/stores/auth'
import { useConversationStore } from '@/stores/conversation'
import { generateUUID } from '@/utils/common'
import { mapCharge, mapReasoning, mapUsage, withReasoningDefaults } from './mappers'
import type { SessionStreamTask, StreamDispatcherContext } from './types'

/**
 * 创建流式增量分帧调度器与 SSE Chunk 分发器
 */
export function createStreamChunkDispatcher(ctx: StreamDispatcherContext) {
  const {
    tasks,
    activeRunStates,
    setActiveRunUIState,
    clearTaskTimers,
    disposeTask,
    findMessageInSession,
    ensureAssistantMessage,
  } = ctx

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

  /** 消费服务端 run_snapshot 帧：用于 F5 刷新 / 跨标签页恢复用户消息与实时助手进度 */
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

  /** 分发单条 SSE 流事件块 */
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
        if (chunk.snapshot) applyRunSnapshot(task, chunk.snapshot)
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
              ? { reasoning: { ...existing.reasoning, status: 'stopped' } }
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
          conversationStore.patchMessageById(task.sessionId, messageId, { traceId: chunk.traceId })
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
          if (idx >= 0) list[idx] = evt
          else list.push(evt)
          conversationStore.patchMessageById(task.sessionId, messageId, { agentTimeline: list })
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
          if (index >= 0) existingTools[index] = { ...existingTools[index], ...toolCall }
          else existingTools.push(toolCall)
          conversationStore.patchMessageById(task.sessionId, messageId, { toolCalls: existingTools })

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
                if (res?.data?.user?.credits) authStore.setUserCredits(res.data.user.credits)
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
          ...(task.latestReasoning || mappedReasoning || { mode: 'raw', source: 'none', content: '' }),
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
        task.latestReasoning = { ...task.latestReasoning, status: 'done' }
        conversationStore.setMessageReasoningById(
          task.sessionId,
          task.assistantMessageId,
          task.latestReasoning,
        )
        return
      }
      case 'steer_applied': {
        const messageId = ensureAssistantMessage(task)
        if (chunk.steer) {
          const currentMsg = findMessageInSession(task.sessionId, messageId)
          const existingSteers = [...(currentMsg?.steers || []), chunk.steer]
          conversationStore.patchMessageById(task.sessionId, messageId, { steers: existingSteers })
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

  return {
    scheduleFlushDelta,
    applyRunSnapshot,
    handleTaskChunk,
  }
}
