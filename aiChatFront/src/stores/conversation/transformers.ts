import { getApiBaseUrl } from '@/utils/common'
import type { BackendChatMessage, BackendChatSession } from '@/interface/chat'
import type {
  Conversation,
  Message,
  MessageAttachment,
  MessageChargeSummary,
  MessageReasoning,
  MessageUsageStats,
} from '@/interface/conversation'
import { extractVisibleAssistantContent } from '@/views/Chat/utils/assistantContent'

/** 每个会话在本地 IndexedDB 最多保留的历史消息数 */
export const MAX_PERSISTED_MESSAGES_PER_CONVERSATION = 50

/** 本地记录当前选中会话 ID 的 localStorage 键名 */
export const CURRENT_CONVERSATION_STORAGE_KEY = 'currentConversationId'

/** 分页加载返回结构 */
export interface SessionPaginationInfo {
  hasMore: boolean
  total: number
  totalPages: number
}

/** 持久化保存选项 */
export interface SaveConversationsOptions {
  immediate?: boolean
  delayMs?: number
}

const isBlobUrl = (value: string | undefined): boolean =>
  typeof value === 'string' && value.startsWith('blob:')

const mapMimeToAttachmentType = (
  mimeType: string,
  category?: MessageAttachment['type'],
): MessageAttachment['type'] => {
  if (category) return category
  if (mimeType.startsWith('image/')) return 'image'
  if (mimeType === 'application/pdf') return 'pdf'
  return 'document'
}

const mapUsage = (
  usage: BackendChatMessage['usage'] | undefined | null,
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
  charge: BackendChatMessage['charge'] | undefined | null,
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
  reasoning: BackendChatMessage['reasoning'] | undefined | null,
): MessageReasoning | undefined => {
  if (!reasoning) return undefined
  return {
    mode: reasoning.mode,
    source: reasoning.source,
    title: reasoning.title,
    content: reasoning.content,
    status: 'done',
  }
}

/** 判断会话中是否包含需要向服务端刷新 URL 的附件 */
export function hasPersistedAttachments(conversation: Conversation | undefined): boolean {
  if (!conversation) return false
  return conversation.messages.some((message) => (message.attachments?.length || 0) > 0)
}

/** 判断是否为尚未同步到后端的本地临时对话 */
export function isTemporaryConversation(conv: Conversation): boolean {
  return !conv.sessionId || conv.id.startsWith('temp-')
}

/** 校验用户 ID 是否可用于服务端会话 API */
export function isValidServerUserId(userId?: string): userId is string {
  return Boolean(
    userId && userId !== 'null' && userId !== 'undefined' && userId.trim() !== '',
  )
}

/** 将后端消息列表转换为前端按时间递增的对话消息流 */
export function transformBackendMessages(backendMessages: BackendChatMessage[]): Message[] {
  const messages: Message[] = []
  const baseURL = getApiBaseUrl()

  const sortedMessages = [...backendMessages].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  )

  sortedMessages.forEach((msg) => {
    const timestamp = new Date(msg.createdAt).getTime()

    let attachments: MessageAttachment[] | undefined
    if (msg.attachments && msg.attachments.length > 0) {
      attachments = msg.attachments.map((att) => ({
        type: mapMimeToAttachmentType(att.type, att.category),
        name: att.name,
        preview: `${baseURL}${att.url}`,
        url: `${baseURL}${att.url}`,
        sizeBytes: att.sizeBytes,
        charCount: att.charCount ?? null,
        extractedText: att.extractedText ?? null,
      }))
    }

    if (msg.userMessage) {
      messages.push({
        id: `${msg.id}-user`,
        role: 'user',
        content: msg.userMessage,
        timestamp,
        attachments,
      })
    }

    if (msg.aiMessage) {
      const extracted = extractVisibleAssistantContent(msg.aiMessage)
      const reasoning = mapReasoning(msg.reasoning) || extracted.reasoning
      messages.push({
        id: `${msg.id}-assistant`,
        role: 'assistant',
        content: reasoning ? extracted.answer : msg.aiMessage,
        timestamp: timestamp + 1,
        model: msg.model,
        usage: mapUsage(msg.usage),
        charge: mapCharge(msg.charge),
        reasoning,
        durationMs: msg.durationMs ?? undefined,
        sources: msg.sources || undefined,
        toolCalls: msg.toolCalls && msg.toolCalls.length > 0 ? msg.toolCalls : undefined,
        traceId: msg.traceId || undefined,
        agentTimeline:
          msg.agentTimeline && msg.agentTimeline.length > 0 ? msg.agentTimeline : undefined,
      })
    }
  })

  return messages
}

/** 将后端会话条目转换为前端 Conversation 结构 */
export function transformBackendSession(session: BackendChatSession): Conversation {
  return {
    id: session.id,
    title: session.title,
    messages: [],
    usageSummary: session.usageSummary
      ? {
          lastModel: session.usageSummary.lastModel,
          totalPromptTokens: session.usageSummary.totalPromptTokens,
          totalCompletionTokens: session.usageSummary.totalCompletionTokens,
          totalTokens: session.usageSummary.totalTokens,
          totalEstimatedCost: session.usageSummary.totalEstimatedCost,
          totalChargedCredits: session.usageSummary.totalChargedCredits,
        }
      : undefined,
    createdAt: new Date(session.createdAt).getTime(),
    updatedAt: session.lastActiveAt
      ? new Date(session.lastActiveAt).getTime()
      : new Date(session.updatedAt).getTime(),
    sessionId: session.id,
    knowledgeBaseIds: session.knowledgeBaseIds || [],
    useCloudNotes: Boolean(session.useCloudNotes),
  }
}

/** 序列化会话列表用于 IndexedDB 持久化（截断超长历史并剥离瞬态 blob URL） */
export function serializeConversationsForStorage(value: Conversation[]): Conversation[] {
  return value.map((conv) => {
    const persistedMessages =
      conv.messages.length > MAX_PERSISTED_MESSAGES_PER_CONVERSATION
        ? conv.messages.slice(-MAX_PERSISTED_MESSAGES_PER_CONVERSATION)
        : conv.messages

    return {
      id: conv.id,
      title: conv.title,
      usageSummary: conv.usageSummary,
      createdAt: conv.createdAt,
      updatedAt: conv.updatedAt,
      sessionId: conv.sessionId,
      messages: persistedMessages.map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        timestamp: m.timestamp,
        model: m.model,
        usage: m.usage,
        charge: m.charge,
        reasoning: m.reasoning,
        durationMs: m.durationMs,
        sources: m.sources,
        traceId: m.traceId,
        agentTimeline: m.agentTimeline,
        attachments: m.attachments?.map((att) => ({
          type: att.type,
          name: att.name,
          url: att.url,
          preview: isBlobUrl(att.preview) ? '' : att.preview,
          sizeBytes: att.sizeBytes,
          charCount: att.charCount ?? null,
        })),
      })),
    }
  })
}
