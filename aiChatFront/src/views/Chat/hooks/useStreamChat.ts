import { ref, onBeforeUnmount, watch } from 'vue'
import { message } from 'ant-design-vue'
import { sendStreamMessage, steerSessionMessage } from '@/api/chat'
import { getCurrentUserAccount } from '@/api/user'
import type { SearchSource, StreamChunk, StreamRequestController } from '@/interface/chat'
import { useConversationStore } from '@/stores/conversation'
import { useAuthStore } from '@/stores/auth'
import { useToolsStore } from '@/stores/tools'
import logger from '@/utils/logger'
import { generateUUID } from '@/utils/common'
import type {
  Message,
  MessageAttachment,
  MessageChargeSummary,
  MessageReasoning,
  MessageUsageStats,
} from '@/interface/conversation'
import type { ServerFileInfo } from '@/interface/upload'
import type { PptStylePreference } from '@/interface/presentation'

/**
 * 将文件类型映射为附件类型
 */
const mapFileTypeToAttachmentType = (mimeType: string): MessageAttachment['type'] => {
  if (mimeType.startsWith('image/')) return 'image'
  if (mimeType === 'application/pdf') return 'pdf'
  return 'document'
}

/**
 * 将服务端文件信息转换为 MessageAttachment
 */
const convertServerFilesToAttachments = (serverFiles: ServerFileInfo[]): MessageAttachment[] => {
  return serverFiles.map(file => ({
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

/**
 * 流式聊天 Hook
 */
export function useStreamChat() {
  const conversationStore = useConversationStore()
  const authStore = useAuthStore()

  const loading = ref(false)
  const isQueuePaused = ref(false)
  const activeRequestId = ref<string | null>(null)
  const activeController = ref<StreamRequestController | null>(null)
  const activeStreamContext = ref<{
    conversationId: string
    assistantMessageId: string | null
  } | null>(null)

  const createId = generateUUID

  const mapUsage = (
    usage: StreamChunk['usage'],
  ): MessageUsageStats | undefined => {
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

  const mapCharge = (
    charge: StreamChunk['charge'],
  ): MessageChargeSummary | undefined => {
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
  ): NonNullable<StreamChunk['reasoning']> => {
    return {
      mode: reasoning?.mode || 'raw',
      source: reasoning?.source || 'none',
      title: reasoning?.title,
      content: reasoning?.content || '',
    }
  }

  /**
   * 取消当前流式请求，并在界面上收敛为明确的停止状态
   */
  const cancelCurrentStream = (pauseQueue = false) => {
    if (pauseQueue) {
      isQueuePaused.value = true
    }
    const streamContext = activeStreamContext.value
    activeRequestId.value = null
    activeController.value?.close()
    activeController.value = null

    if (streamContext?.assistantMessageId) {
      const targetConversation = conversationStore.getConversationById(
        streamContext.conversationId,
      )
      const existingMsg = targetConversation?.messages.find(
        (m) => m.id === streamContext.assistantMessageId,
      )
      conversationStore.patchMessageById(
        streamContext.conversationId,
        streamContext.assistantMessageId,
        {
          streaming: false,
          stopped: true,
          ...(existingMsg?.reasoning?.status === 'streaming'
            ? {
                reasoning: {
                  ...existingMsg.reasoning,
                  status: 'done',
                },
              }
            : {}),
        },
      )
      conversationStore.saveConversations({ immediate: true })
    } else if (pauseQueue && streamContext?.conversationId) {
      // 用户在首个 SSE 帧到达前主动点击停止，写入轻量停止态消息供展示内联状态条与重试入口
      conversationStore.addMessageToConversation(streamContext.conversationId, {
        id: createId(),
        role: 'assistant',
        content: '',
        timestamp: Date.now(),
        streaming: false,
        stopped: true,
      })
      conversationStore.saveConversations({ immediate: true })
    }

    activeStreamContext.value = null
    loading.value = false
  }

  onBeforeUnmount(() => {
    cancelCurrentStream()
  })

  // 会话切换时兜底取消旧流
  watch(
    () => conversationStore.currentConversationId,
    (nextConversationId) => {
      const activeConversationId = activeStreamContext.value?.conversationId
      if (!activeConversationId) return
      if (nextConversationId === activeConversationId) return
      cancelCurrentStream()
    },
  )

  /**
   * 发送消息
   */
  const sendMessage = async (
    userId: string,
    content: string,
    options?: {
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
    cancelCurrentStream(false)
    isQueuePaused.value = false

    const toolsStore = useToolsStore()
    const {
      fileIds,
      serverFiles,
      model: selectedModelId = 'grok-chat-fast',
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
    const hasFileIds = !!(fileIds && fileIds.length > 0)
    const hasAnyFiles = hasFileIds

    if (!hasContent && !hasAnyFiles) {
      message.error('请输入消息内容或上传文件')
      return
    }

    const firstFileName = serverFiles?.[0]?.name
    const title = hasContent
      ? content
      : (firstFileName ? `[${firstFileName}]` : '新对话')

    const sessionId = await conversationStore.ensureServerSession(userId, title)
    if (!sessionId) {
      message.error('创建会话失败，请稍后重试')
      return
    }

    let attachments: MessageAttachment[] | undefined
    if (serverFiles && serverFiles.length > 0) {
      attachments = convertServerFilesToAttachments(serverFiles)
    }

    const userMessageId = createId()
    conversationStore.addMessageToConversation(sessionId, {
      id: userMessageId,
      role: 'user',
      content: content || '',
      timestamp: Date.now(),
      attachments,
    })

    loading.value = true
    const requestStartTime = Date.now()
    const requestId = createId()
    activeRequestId.value = requestId
    activeStreamContext.value = { conversationId: sessionId, assistantMessageId: null }

    let assistantMessageId: string | null = null
    let pendingAnswerDelta = ''
    let pendingReasoningDelta = ''
    let flushRafId: number | null = null
    let latestReasoning: MessageReasoning | undefined
    let latestSources: SearchSource[] | undefined

    const ensureAssistantMessage = (): string => {
      if (assistantMessageId) {
        return assistantMessageId
      }

      assistantMessageId = createId()
      if (activeStreamContext.value?.conversationId === sessionId) {
        activeStreamContext.value.assistantMessageId = assistantMessageId
      }

      conversationStore.addMessageToConversation(sessionId, {
        id: assistantMessageId,
        role: 'assistant',
        content: '',
        timestamp: Date.now(),
        streaming: true,
      })

      return assistantMessageId
    }

    const scheduleFlushDelta = () => {
      if (flushRafId !== null) return

      flushRafId = requestAnimationFrame(() => {
        flushRafId = null

        if (activeRequestId.value !== requestId) {
          pendingAnswerDelta = ''
          pendingReasoningDelta = ''
          return
        }

        if (!assistantMessageId) return

        if (pendingReasoningDelta) {
          const reasoningDelta = pendingReasoningDelta
          pendingReasoningDelta = ''
          conversationStore.appendMessageReasoningById(
            sessionId,
            assistantMessageId,
            reasoningDelta,
            latestReasoning ? {
              mode: latestReasoning.mode,
              source: latestReasoning.source,
              title: latestReasoning.title,
              status: latestReasoning.status,
            } : undefined,
          )
        }

        if (!pendingAnswerDelta) return

        const answerDelta = pendingAnswerDelta
        pendingAnswerDelta = ''
        conversationStore.updateMessageContentById(
          sessionId,
          assistantMessageId,
          answerDelta,
          true,
        )
      })
    }

    try {
      const controller = sendStreamMessage(
        {
          userId,
          sessionId,
          clientRequestId: requestId,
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
          onChunk: (chunk: StreamChunk) => {
            if (activeRequestId.value !== requestId) return

            switch (chunk.type) {
              case 'trace_started': {
                const messageId = ensureAssistantMessage()
                if (chunk.traceId) {
                  conversationStore.patchMessageById(sessionId, messageId, {
                    traceId: chunk.traceId,
                  })
                }
                return
              }
              case 'agent_timeline_event': {
                const messageId = ensureAssistantMessage()
                const evt = chunk.timelineEvent
                if (evt?.id) {
                  const currentMsg = conversationStore.currentConversation?.messages.find(
                    (m) => m.id === messageId,
                  )
                  const list = [...(currentMsg?.agentTimeline || [])]
                  const idx = list.findIndex((item) => item.id === evt.id)
                  if (idx >= 0) {
                    list[idx] = evt
                  } else {
                    list.push(evt)
                  }
                  conversationStore.patchMessageById(sessionId, messageId, {
                    agentTimeline: list,
                  })
                }
                return
              }
              case 'tool_call_start':
              case 'tool_call_result':
              case 'tool_approval_required': {
                const messageId = ensureAssistantMessage()
                const toolCall = chunk.toolCall
                if (toolCall) {
                  const currentMsg = conversationStore.currentConversation?.messages.find((m) => m.id === messageId)
                  const existingTools = [...(currentMsg?.toolCalls || [])]
                  const index = existingTools.findIndex(t => t.id === toolCall.id || (t.name === toolCall.name && t.status === 'calling'))
                  if (index >= 0) {
                    existingTools[index] = { ...existingTools[index], ...toolCall }
                  } else {
                    existingTools.push(toolCall)
                  }
                  conversationStore.patchMessageById(sessionId, messageId, {
                    toolCalls: existingTools,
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
                const messageId = ensureAssistantMessage()
                if (chunk.tool) {
                  const currentMsg = conversationStore.currentConversation?.messages.find((m) => m.id === messageId)
                  const existingTools = currentMsg?.toolCalls || []
                  conversationStore.patchMessageById(sessionId, messageId, {
                    toolCalls: [...existingTools, chunk.tool],
                  })
                }
                return
              }
              case 'search_start': {
                const messageId = ensureAssistantMessage()
                conversationStore.patchMessageById(sessionId, messageId, {
                  searchStatus: 'searching',
                  searchQuery: chunk.query,
                })
                return
              }
              case 'search_sources': {
                const messageId = ensureAssistantMessage()
                latestSources = chunk.sources
                conversationStore.patchMessageById(sessionId, messageId, {
                  searchStatus: 'done',
                  sources: chunk.sources,
                })
                return
              }
              case 'reasoning_start': {
                const messageId = ensureAssistantMessage()
                latestReasoning = mapReasoning(
                  withReasoningDefaults(chunk.reasoning),
                  'streaming',
                )
                conversationStore.setMessageReasoningById(
                  sessionId,
                  messageId,
                  latestReasoning,
                )
                return
              }
              case 'reasoning_delta': {
                ensureAssistantMessage()
                const mappedReasoning = mapReasoning(
                  withReasoningDefaults(chunk.reasoning),
                  'streaming',
                )
                latestReasoning = {
                  ...(latestReasoning || mappedReasoning || {
                    mode: 'raw',
                    source: 'none',
                    content: '',
                  }),
                  ...(mappedReasoning || {}),
                  content: latestReasoning?.content || '',
                  status: 'streaming',
                }
                pendingReasoningDelta += chunk.delta || ''
                scheduleFlushDelta()
                return
              }
              case 'reasoning_done':
                if (!assistantMessageId || !latestReasoning) return
                latestReasoning = {
                  ...latestReasoning,
                  status: 'done',
                }
                conversationStore.setMessageReasoningById(
                  sessionId,
                  assistantMessageId,
                  latestReasoning,
                )
                return
                            case 'steer_applied': {
                const messageId = ensureAssistantMessage()
                const steer = chunk.steer
                if (steer) {
                  const currentMsg = conversationStore.currentConversation?.messages.find((m) => m.id === messageId)
                  const existingSteers = [...(currentMsg?.steers || [])]
                  existingSteers.push(steer)
                  conversationStore.patchMessageById(sessionId, messageId, {
                    steers: existingSteers,
                  })
                }
                return
              }
              case 'memory_recalled': {
                const messageId = ensureAssistantMessage()
                if (chunk.memoryRecall) {
                  conversationStore.patchMessageById(sessionId, messageId, {
                    memoryRecall: chunk.memoryRecall,
                  })
                }
                return
              }
              case 'failover_notice': {
                const messageId = ensureAssistantMessage()
                if (chunk.failover) {
                  conversationStore.patchMessageById(sessionId, messageId, {
                    failover: chunk.failover,
                    model: chunk.failover.activeModelId,
                  })
                }
                return
              }
              case 'answer_delta':
              default:
                ensureAssistantMessage()
                pendingAnswerDelta += chunk.delta || ''
                scheduleFlushDelta()
            }
          },

          onComplete: (chunk: StreamChunk) => {
            if (activeRequestId.value !== requestId) return

            if (flushRafId !== null) {
              cancelAnimationFrame(flushRafId)
              flushRafId = null
              pendingAnswerDelta = ''
              pendingReasoningDelta = ''
            }

            const fullMessage = chunk.message || ''
            const finalModel = chunk.model || selectedModelId
            const usage = chunk.usage
            const creditsSnapshot = chunk.creditsSnapshot
            const charge = chunk.charge
            const durationMs =
              typeof chunk.durationMs === 'number'
                ? chunk.durationMs
                : Math.max(0, Date.now() - requestStartTime)
            const reasoning =
              mapReasoning(chunk.reasoning, 'done') ||
              (latestReasoning
                ? {
                    ...latestReasoning,
                    status: 'done',
                  }
                : undefined)

            const finalSources = chunk.sources || latestSources
            const finalSearchStatus = finalSources?.length ? 'done' : undefined

            if (!assistantMessageId) {
              assistantMessageId = createId()
              if (activeStreamContext.value?.conversationId === sessionId) {
                activeStreamContext.value.assistantMessageId = assistantMessageId
              }

              conversationStore.addMessageToConversation(sessionId, {
                id: assistantMessageId,
                role: 'assistant',
                content: fullMessage,
                timestamp: Date.now(),
                streaming: false,
                model: finalModel,
                failover: chunk.failover || undefined,
                usage: mapUsage(usage),
                charge: mapCharge(charge),
                reasoning,
                durationMs,
                sources: finalSources,
                searchStatus: finalSearchStatus,
                traceId: chunk.traceId || (assistantMessageId ? conversationStore.currentConversation?.messages.find((m) => m.id === assistantMessageId)?.traceId : undefined),
                agentTimeline: chunk.agentTimeline || (assistantMessageId ? conversationStore.currentConversation?.messages.find((m) => m.id === assistantMessageId)?.agentTimeline : undefined),
                toolCalls: chunk.toolCalls || (assistantMessageId ? conversationStore.currentConversation?.messages.find((m) => m.id === assistantMessageId)?.toolCalls : undefined),
              })
            } else {
              conversationStore.updateMessageContentById(
                sessionId,
                assistantMessageId,
                fullMessage,
                false,
              )
              conversationStore.patchMessageById(sessionId, assistantMessageId, {
                streaming: false,
                model: finalModel,
                ...(chunk.failover ? { failover: chunk.failover } : {}),
                usage: mapUsage(usage),
                charge: mapCharge(charge),
                reasoning,
                durationMs,
                sources: finalSources,
                searchStatus: finalSearchStatus,
                traceId: chunk.traceId || (assistantMessageId ? conversationStore.currentConversation?.messages.find((m) => m.id === assistantMessageId)?.traceId : undefined),
                agentTimeline: chunk.agentTimeline || (assistantMessageId ? conversationStore.currentConversation?.messages.find((m) => m.id === assistantMessageId)?.agentTimeline : undefined),
                toolCalls: chunk.toolCalls || (assistantMessageId ? conversationStore.currentConversation?.messages.find((m) => m.id === assistantMessageId)?.toolCalls : undefined),
              })
            }

            if (creditsSnapshot) {
              authStore.setUserCredits(creditsSnapshot)
            }

            conversationStore.clearMessageAttachmentBase64(sessionId, userMessageId)
            conversationStore.saveConversations({ immediate: true })
            loading.value = false
            logger.debug('AI 回复完成，模型:', finalModel)

            activeController.value = null
            activeRequestId.value = null
            activeStreamContext.value = null

            // 检查当前会话队列中是否有待发送消息并自动处理
            if (!isQueuePaused.value) {
              const nextQueued = conversationStore.dequeueMessage(sessionId)
              if (nextQueued) {
                const currentUserId = authStore.getUserId()
                if (currentUserId) {
                  logger.debug('流式生成结束，自动触发下一条排队消息:', nextQueued.prompt)
                  setTimeout(() => {
                    sendMessage(currentUserId, nextQueued.prompt, {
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
          },

          onError: (error: string) => {
            if (activeRequestId.value !== requestId) return

            if (flushRafId !== null) {
              cancelAnimationFrame(flushRafId)
              flushRafId = null
              pendingAnswerDelta = ''
              pendingReasoningDelta = ''
            }

            const finalAssistantId = ensureAssistantMessage()
            conversationStore.patchMessageById(sessionId, finalAssistantId, {
              streaming: false,
              error: error || '流式请求失败，请稍后重试',
            })
            loading.value = false
            isQueuePaused.value = true

            conversationStore.saveConversations({ immediate: true })
            activeController.value = null
            activeRequestId.value = null
            activeStreamContext.value = null
          },
        },
      )

      activeController.value = controller
    } catch (error: unknown) {
      logger.error('发送消息失败:', error)
      const errorMessage =
        error instanceof Error ? error.message : '发送消息失败，请稍后重试'
      const finalAssistantId = ensureAssistantMessage()
      conversationStore.patchMessageById(sessionId, finalAssistantId, {
        streaming: false,
        error: errorMessage,
      })
      loading.value = false

      conversationStore.saveConversations({ immediate: true })
      activeController.value = null
      activeRequestId.value = null
      activeStreamContext.value = null
    }
  }

  /**
   * 重试某条失败的消息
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
    const conversation = conversationStore.getConversationById(sessionId)
    if (!conversation) return

    const messages = conversation.messages
    const failedIndex = messages.findIndex((m) => m.id === failedMessageId)
    if (failedIndex === -1) return

    // 向上寻找对应的用户消息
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

    // 从原用户消息附件恢复服务端文件 ID，确保带表格/文档重试时上下文不丢失
    const recoveredServerFiles: ServerFileInfo[] = (userMessage.attachments || [])
      .filter((item): item is MessageAttachment & { id: string } => Boolean(item.id))
      .map((item) => ({
        id: item.id,
        url: item.url || item.preview,
        name: item.name,
        type: item.mimeType || '',
        category: item.type,
        sizeBytes: item.sizeBytes,
        charCount: item.charCount ?? null,
        extractedText: item.extractedText ?? null,
      }))
    const recoveredFileIds = recoveredServerFiles.map((item) => item.id)

    // 删除当前失败的助手消息
    conversationStore.deleteMessageById(sessionId, failedMessageId)

    const userId = authStore.getUserId()
    if (!userId) {
      message.warning('未获取到用户信息，请重新登录')
      return
    }

    await sendMessage(userId, userMessage.content, {
      model: overrideOptions?.model || userMessage.model || undefined,
      webSearch: hadWebSearch,
      fileIds: recoveredFileIds.length > 0 ? recoveredFileIds : undefined,
      serverFiles: recoveredServerFiles.length > 0 ? recoveredServerFiles : undefined,
      knowledgeBaseIds: overrideOptions?.knowledgeBaseIds,
      roleId: overrideOptions?.roleId,
      workflowId: overrideOptions?.workflowId,
    })
  }

  const resumeQueue = () => {
    isQueuePaused.value = false
    const currId = conversationStore.currentConversationId
    if (currId && !loading.value) {
      const nextQueued = conversationStore.dequeueMessage(currId)
      const currentUserId = authStore.getUserId()
      if (nextQueued && currentUserId) {
        sendMessage(currentUserId, nextQueued.prompt, {
          fileIds: nextQueued.fileIds,
          serverFiles: nextQueued.serverFiles,
          webSearch: nextQueued.webSearch,
          knowledgeBaseIds: nextQueued.knowledgeBaseIds,
          model: nextQueued.model,
        })
      }
    }
  }

  const sendSteer = async (steerText: string): Promise<boolean> => {
    const currentConvId = activeStreamContext.value?.conversationId || conversationStore.currentConversationId
    if (!currentConvId || !loading.value) {
      message.warning('当前无正在进行的流式生成，无法进行即时干预')
      return false
    }
    try {
      await steerSessionMessage(currentConvId, { message: steerText })
      message.success('已下发即时干预，将在下一个执行步骤生效')
      return true
    } catch (err: any) {
      const errMsg = err?.response?.data?.message || err?.message || '即时干预下发失败'
      message.error(errMsg)
      return false
    }
  }

  return {
    loading,
    sendSteer,
    isQueuePaused,
    resumeQueue,
    sendMessage,
    cancelCurrentStream,
    retryMessage,
  }
}
