import type { Ref } from 'vue'
import { generateUUID } from '@/utils/common'
import type {
  Conversation,
  Message,
  MessageReasoning,
  QueuedMessage,
} from '@/interface/conversation'
import type { SaveConversationsOptions } from './transformers'

export interface ConversationMessageActionsDeps {
  conversations: Ref<Conversation[]>
  getConversationById: (conversationId: string) => Conversation | undefined
  setCurrentConversationId: (conversationId: string) => void
  saveConversations: (options?: SaveConversationsOptions) => void
  clearPersistedConversations: () => void
}

/**
 * 会话内消息增删改、思考流追加、本地状态重置与待发送消息排队队列管理
 */
export function createConversationMessageActions(deps: ConversationMessageActionsDeps) {
  const {
    conversations,
    getConversationById,
    setCurrentConversationId,
    saveConversations,
    clearPersistedConversations,
  } = deps

  /** 添加消息到指定对话 */
  const addMessageToConversation = (conversationId: string, message: Message): void => {
    const conversation = getConversationById(conversationId)
    if (!conversation) return

    conversation.messages.push(message)
    conversation.updatedAt = Date.now()

    if (conversation.messages.length === 1 && message.role === 'user') {
      const content = message.content
      conversation.title = content.slice(0, 30) + (content.length > 30 ? '...' : '')
    }

    if (!message.streaming) {
      saveConversations()
    }
  }

  /** 更新消息内容 */
  const updateMessageContentById = (
    conversationId: string,
    messageId: string,
    content: string,
    isAppend = false,
  ): void => {
    const conversation = getConversationById(conversationId)
    if (!conversation) return

    const msg = conversation.messages.find((m) => m.id === messageId)
    if (!msg) return

    msg.content = isAppend ? msg.content + content : content
    conversation.updatedAt = Date.now()
  }

  /** 局部更新消息 */
  const patchMessageById = (
    conversationId: string,
    messageId: string,
    patch: Partial<Message>,
  ): void => {
    const conversation = getConversationById(conversationId)
    if (!conversation) return

    const msg = conversation.messages.find((m) => m.id === messageId)
    if (!msg) return

    Object.assign(msg, patch)
    conversation.updatedAt = Date.now()
  }

  /** 设置消息的思考过程 */
  const setMessageReasoningById = (
    conversationId: string,
    messageId: string,
    reasoning?: MessageReasoning,
  ): void => {
    const conversation = getConversationById(conversationId)
    if (!conversation) return

    const msg = conversation.messages.find((m) => m.id === messageId)
    if (!msg) return

    msg.reasoning = reasoning
    conversation.updatedAt = Date.now()
  }

  /** 追加消息的思考过程内容 */
  const appendMessageReasoningById = (
    conversationId: string,
    messageId: string,
    delta: string,
    patch?: Partial<MessageReasoning>,
  ): void => {
    const conversation = getConversationById(conversationId)
    if (!conversation) return

    const msg = conversation.messages.find((m) => m.id === messageId)
    if (!msg) return

    const nextReasoning: MessageReasoning = {
      mode: msg.reasoning?.mode || 'raw',
      source: msg.reasoning?.source || 'none',
      title: msg.reasoning?.title,
      content: `${msg.reasoning?.content || ''}${delta}`,
      status: msg.reasoning?.status,
      ...patch,
    }

    msg.reasoning = nextReasoning
    conversation.updatedAt = Date.now()
  }

  /** 清理消息附件 base64 */
  const clearMessageAttachmentBase64 = (conversationId: string, messageId: string): void => {
    const conversation = getConversationById(conversationId)
    if (!conversation) return

    const msg = conversation.messages.find((m) => m.id === messageId)
    if (!msg?.attachments) return

    msg.attachments.forEach((att) => {
      att.base64 = undefined
    })
  }

  /** 删除消息 */
  const deleteMessageById = (conversationId: string, messageId: string): void => {
    const conversation = getConversationById(conversationId)
    if (!conversation) return

    const index = conversation.messages.findIndex((m) => m.id === messageId)
    if (index === -1) return

    conversation.messages.splice(index, 1)
    saveConversations()
  }

  /**
   * 清空本地会话状态（不触发后端删除）
   * 用于退出登录后的本地状态清理，避免会话残留到下一个登录会话
   */
  const resetLocalState = (): void => {
    conversations.value = []
    setCurrentConversationId('')
    clearPersistedConversations()
  }

  /** 将消息推入指定会话的排队队列 */
  const enqueueMessage = (
    conversationId: string,
    payload: Omit<QueuedMessage, 'id' | 'createdAt' | 'conversationId'>,
  ): QueuedMessage => {
    const target = conversations.value.find((c) => c.id === conversationId)
    if (!target) {
      throw new Error(`找不到会话 ${conversationId}`)
    }
    if (!target.queuedMessages) {
      target.queuedMessages = []
    }
    const queuedItem: QueuedMessage = {
      id: generateUUID(),
      conversationId,
      createdAt: Date.now(),
      ...payload,
    }
    target.queuedMessages.push(queuedItem)
    saveConversations({ immediate: true })
    return queuedItem
  }

  /** 弹出指定会话队首排队消息 */
  const dequeueMessage = (conversationId: string): QueuedMessage | undefined => {
    const target = conversations.value.find((c) => c.id === conversationId)
    if (!target || !target.queuedMessages || target.queuedMessages.length === 0) {
      return undefined
    }
    const item = target.queuedMessages.shift()
    saveConversations({ immediate: true })
    return item
  }

  /** 移除指定会话中的某条排队消息 */
  const removeQueuedMessage = (conversationId: string, messageId: string): boolean => {
    const target = conversations.value.find((c) => c.id === conversationId)
    if (!target || !target.queuedMessages) return false
    const idx = target.queuedMessages.findIndex((m) => m.id === messageId)
    if (idx !== -1) {
      target.queuedMessages.splice(idx, 1)
      saveConversations({ immediate: true })
      return true
    }
    return false
  }

  /** 清空指定会话的排队消息 */
  const clearQueuedMessages = (conversationId: string): void => {
    const target = conversations.value.find((c) => c.id === conversationId)
    if (target && target.queuedMessages) {
      target.queuedMessages = []
      saveConversations({ immediate: true })
    }
  }

  /** 获取指定会话的排队消息列表 */
  const getQueuedMessages = (conversationId: string): QueuedMessage[] => {
    const target = conversations.value.find((c) => c.id === conversationId)
    return target?.queuedMessages || []
  }

  return {
    addMessageToConversation,
    updateMessageContentById,
    patchMessageById,
    setMessageReasoningById,
    appendMessageReasoningById,
    clearMessageAttachmentBase64,
    deleteMessageById,
    resetLocalState,
    enqueueMessage,
    dequeueMessage,
    removeQueuedMessage,
    clearQueuedMessages,
    getQueuedMessages,
  }
}
