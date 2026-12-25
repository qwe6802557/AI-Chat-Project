/**
 * 对话管理 Store
 *
 * 统一管理对话列表、当前对话、消息与排队队列状态
 */
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { createConversationPersistence } from './storage'
import { createConversationSessionActions } from './session-actions'
import { createConversationMessageActions } from './message-actions'

export const useConversationStore = defineStore('conversation', () => {
  const {
    conversations,
    currentConversationId,
    setCurrentConversationId,
    saveConversations,
    clearPersistedConversations,
  } = createConversationPersistence()

  /** 加载状态 */
  const isLoading = ref(false)

  /** 是否处于首屏初始化加载中（拉取会话列表与首个会话消息） */
  const isInitialLoading = ref(true)

  /** 是否处于切换会话加载消息中 */
  const isSessionLoading = ref(false)

  /** 当前对话 */
  const currentConversation = computed(() =>
    conversations.value.find((c) => c.id === currentConversationId.value),
  )

  /** 当前消息列表 */
  const currentMessages = computed(() => currentConversation.value?.messages || [])

  /** 对话数量 */
  const conversationCount = computed(() => conversations.value.length)

  const sessionActions = createConversationSessionActions({
    conversations,
    currentConversationId,
    currentConversation,
    isLoading,
    isInitialLoading,
    isSessionLoading,
    setCurrentConversationId,
    saveConversations,
  })

  const messageActions = createConversationMessageActions({
    conversations,
    getConversationById: sessionActions.getConversationById,
    setCurrentConversationId,
    saveConversations,
    clearPersistedConversations,
  })

  return {
    // State
    conversations,
    currentConversationId,
    isLoading,
    isInitialLoading,
    isSessionLoading,

    // Getters
    currentConversation,
    currentMessages,
    conversationCount,

    // Actions - 对话管理
    createConversation: sessionActions.createConversation,
    selectConversation: sessionActions.selectConversation,
    deleteConversation: sessionActions.deleteConversation,
    clearAllConversations: sessionActions.clearAllConversations,
    updateConversationTitle: sessionActions.updateConversationTitle,
    updateConversationKnowledgeBases: sessionActions.updateConversationKnowledgeBases,
    updateConversationCloudNotesMount: sessionActions.updateConversationCloudNotesMount,
    ensureServerSession: sessionActions.ensureServerSession,
    cleanupEmptyTemporaryConversations: sessionActions.cleanupEmptyTemporaryConversations,
    getConversationById: sessionActions.getConversationById,

    // Actions - 消息管理
    addMessageToConversation: messageActions.addMessageToConversation,
    updateMessageContentById: messageActions.updateMessageContentById,
    patchMessageById: messageActions.patchMessageById,
    setMessageReasoningById: messageActions.setMessageReasoningById,
    appendMessageReasoningById: messageActions.appendMessageReasoningById,
    clearMessageAttachmentBase64: messageActions.clearMessageAttachmentBase64,
    deleteMessageById: messageActions.deleteMessageById,
    resetLocalState: messageActions.resetLocalState,

    // Actions - 排队队列管理
    enqueueMessage: messageActions.enqueueMessage,
    dequeueMessage: messageActions.dequeueMessage,
    removeQueuedMessage: messageActions.removeQueuedMessage,
    clearQueuedMessages: messageActions.clearQueuedMessages,
    getQueuedMessages: messageActions.getQueuedMessages,

    // Actions - 持久化和初始化
    saveConversations,
    loadFromServer: sessionActions.loadFromServer,
    loadMessagesForSession: sessionActions.loadMessagesForSession,
    initializeFromServer: sessionActions.initializeFromServer,
  }
})
