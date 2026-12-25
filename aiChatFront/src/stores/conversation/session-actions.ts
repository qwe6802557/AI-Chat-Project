import type { ComputedRef, Ref } from 'vue'
import { useChatStreamStore } from '../chatStream'
import logger from '@/utils/logger'
import {
  clearAllSessions,
  createSession,
  deleteSession,
  getSessionList,
  getSessionMessages,
  updateSessionTitle,
} from '@/api/chat'
import type { Conversation } from '@/interface/conversation'
import {
  hasPersistedAttachments,
  isTemporaryConversation,
  isValidServerUserId,
  transformBackendMessages,
  transformBackendSession,
  type SaveConversationsOptions,
  type SessionPaginationInfo,
} from './transformers'

export interface ConversationSessionActionsDeps {
  conversations: Ref<Conversation[]>
  currentConversationId: Ref<string>
  currentConversation: ComputedRef<Conversation | undefined>
  isLoading: Ref<boolean>
  isInitialLoading: Ref<boolean>
  isSessionLoading: Ref<boolean>
  setCurrentConversationId: (conversationId: string) => void
  saveConversations: (options?: SaveConversationsOptions) => void
}

/**
 * 会话生命周期、服务端同步、分页消息拉取与标题/知识库绑定操作
 */
export function createConversationSessionActions(deps: ConversationSessionActionsDeps) {
  const {
    conversations,
    currentConversationId,
    currentConversation,
    isLoading,
    isInitialLoading,
    isSessionLoading,
    setCurrentConversationId,
    saveConversations,
  } = deps

  const getConversationById = (conversationId: string): Conversation | undefined =>
    conversations.value.find((c) => c.id === conversationId)

  const normalizeCurrentConversationSelection = (): void => {
    if (conversations.value.length === 0) {
      setCurrentConversationId('')
      return
    }

    if (!currentConversationId.value || !getConversationById(currentConversationId.value)) {
      const firstConversation = conversations.value[0]
      setCurrentConversationId(firstConversation?.id || '')
    }
  }

  /** 清理空的临时对话 */
  const cleanupEmptyTemporaryConversations = (excludeId?: string): void => {
    const toRemove: number[] = []

    conversations.value.forEach((conv, index) => {
      if (excludeId && conv.id === excludeId) return
      if (isTemporaryConversation(conv) && conv.messages.length === 0) {
        toRemove.push(index)
      }
    })

    toRemove.reverse().forEach((index) => {
      conversations.value.splice(index, 1)
    })

    if (toRemove.length > 0) {
      saveConversations()
    }
  }

  /** 创建新对话（本地） */
  const createConversation = (): string => {
    if (currentConversationId.value) {
      const current = currentConversation.value
      if (current && current.messages.length === 0) {
        return current.id
      }
    }

    cleanupEmptyTemporaryConversations()

    const tempId = `temp-${Date.now()}`
    const newConversation: Conversation = {
      id: tempId,
      title: '新对话',
      messages: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
      sessionId: undefined,
    }

    conversations.value.unshift(newConversation)
    setCurrentConversationId(newConversation.id)
    saveConversations()

    return newConversation.id
  }

  /** 服务端创建会话 */
  const createConversationOnServer = async (
    userId: string,
    title?: string,
  ): Promise<string | null> => {
    if (!isValidServerUserId(userId)) return null

    try {
      const response = await createSession({ userId, title })
      if (response.code === 0 && response.data) {
        return response.data.id
      }
      return null
    } catch (error) {
      logger.error('创建会话出错:', error)
      return null
    }
  }

  /** 确保当前对话有 sessionId */
  const ensureServerSession = async (userId: string, title?: string): Promise<string | null> => {
    const conversation = currentConversation.value
    if (!conversation) return null

    if (conversation.sessionId && !conversation.id.startsWith('temp-')) {
      return conversation.sessionId
    }

    if (!isValidServerUserId(userId)) return null

    const sessionTitle = title
      ? title.slice(0, 30) + (title.length > 30 ? '...' : '')
      : '新对话'
    const serverSessionId = await createConversationOnServer(userId, sessionTitle)

    if (!serverSessionId) return null

    const oldId = conversation.id
    conversation.id = serverSessionId
    conversation.sessionId = serverSessionId
    conversation.title = sessionTitle

    if (currentConversationId.value === oldId) {
      setCurrentConversationId(serverSessionId)
    }

    saveConversations()
    return serverSessionId
  }

  /** 加载会话消息 */
  const loadMessagesForSession = async (
    sessionId: string,
    page = 1,
    pageSize = 5,
    order: 'asc' | 'desc' = 'desc',
  ): Promise<SessionPaginationInfo> => {
    try {
      const response = await getSessionMessages({ sessionId, page, pageSize, order })

      if (response.code === 0 && response.data) {
        const { messages: backendMessages, total, totalPages } = response.data
        const frontendMessages = transformBackendMessages(backendMessages)

        const conversation = conversations.value.find((c) => c.id === sessionId)
        if (conversation) {
          if (page === 1) {
            const chatStreamStore = useChatStreamStore()
            const activeRun = chatStreamStore.getActiveRunState(sessionId)
            // 若该会话存在未落库的活跃后台流，合并保留尾部进行中消息，防止覆盖抹除实时思考/正文
            const inFlightMessages = activeRun
              ? conversation.messages.filter(
                  (m) =>
                    m.streaming ||
                    (activeRun.runId && m.runId === activeRun.runId) ||
                    m.id === activeRun.userMessageId ||
                    m.id === activeRun.assistantMessageId,
                )
              : []
            conversation.messages =
              inFlightMessages.length > 0
                ? [...frontendMessages, ...inFlightMessages]
                : frontendMessages
          } else {
            conversation.messages = [...frontendMessages, ...conversation.messages]
          }
          saveConversations()
        }

        return { hasMore: page < totalPages, total, totalPages }
      }
      return { hasMore: false, total: 0, totalPages: 0 }
    } catch (error) {
      logger.error('加载会话消息出错:', error)
      return { hasMore: false, total: 0, totalPages: 0 }
    }
  }

  /** 选择对话 */
  const selectConversation = async (id: string): Promise<SessionPaginationInfo | null> => {
    if (currentConversationId.value === id) return null

    const currentConv = currentConversation.value
    if (currentConv && isTemporaryConversation(currentConv) && currentConv.messages.length === 0) {
      const currentIndex = conversations.value.findIndex((c) => c.id === currentConv.id)
      if (currentIndex !== -1) {
        conversations.value.splice(currentIndex, 1)
      }
    }

    setCurrentConversationId(id)

    const targetConversation = conversations.value.find((c) => c.id === id)
    const chatStreamStore = useChatStreamStore()
    const hasLiveLocalStream =
      chatStreamStore.hasActiveRun(id) &&
      Boolean(targetConversation && targetConversation.messages.length > 0)

    if (
      targetConversation &&
      targetConversation.sessionId &&
      !hasLiveLocalStream &&
      (targetConversation.messages.length === 0 || hasPersistedAttachments(targetConversation))
    ) {
      isSessionLoading.value = true
      try {
        const paginationInfo = await loadMessagesForSession(id)
        saveConversations()
        return paginationInfo
      } finally {
        isSessionLoading.value = false
      }
    }

    saveConversations()
    return null
  }

  /** 从服务器加载会话列表 */
  const loadFromServer = async (userId: string): Promise<SessionPaginationInfo | null> => {
    if (!userId) return null

    isLoading.value = true

    try {
      const response = await getSessionList({ userId })

      if (response.code === 0 && response.data) {
        // SWR 策略：建立已有本地会话字典，平滑保留已缓存的消息，避免瞬时清空引发欢迎页闪现
        const existingMap = new Map(conversations.value.map((c) => [c.id, c]))

        const mergedConversations: Conversation[] = response.data.map((session) => {
          const transformed = transformBackendSession(session)
          const existing = existingMap.get(session.id)
          if (existing && existing.messages && existing.messages.length > 0) {
            transformed.messages = existing.messages
          }
          return transformed
        })

        conversations.value = mergedConversations
        saveConversations()

        if (mergedConversations.length > 0 && mergedConversations[0]) {
          // 优先维持用户当前选中的会话；若不存在则选中首个会话
          const activeId =
            currentConversationId.value &&
            mergedConversations.some((c) => c.id === currentConversationId.value)
              ? currentConversationId.value
              : mergedConversations[0].id

          setCurrentConversationId(activeId)

          // 从服务端加载/校准第一页消息
          return await loadMessagesForSession(activeId)
        }

        setCurrentConversationId('')
        return null
      }
      return null
    } catch (error) {
      logger.error('加载会话列表出错:', error)
      return null
    } finally {
      isLoading.value = false
    }
  }

  /** 初始化 */
  const initializeFromServer = async (userId: string): Promise<SessionPaginationInfo | null> => {
    if (!isValidServerUserId(userId)) {
      isInitialLoading.value = false
      return null
    }

    isInitialLoading.value = true
    try {
      cleanupEmptyTemporaryConversations()
      const paginationInfo = await loadFromServer(userId)

      if (conversations.value.length === 0) {
        createConversation()
      } else {
        normalizeCurrentConversationSelection()
      }

      return paginationInfo
    } finally {
      isInitialLoading.value = false
    }
  }

  /** 清空所有对话 */
  const clearAllConversations = async (
    userId?: string,
  ): Promise<{ deletedCount: number } | null> => {
    let serverDeletedCount = 0

    if (isValidServerUserId(userId)) {
      try {
        const response = await clearAllSessions({ userId })
        if (response.code !== 0) return null
        serverDeletedCount = response.data.deletedCount
      } catch {
        return null
      }
    } else {
      serverDeletedCount = conversations.value.length
    }

    conversations.value = []
    setCurrentConversationId('')
    saveConversations()

    return { deletedCount: serverDeletedCount }
  }

  /** 删除对话 */
  const deleteConversation = async (id: string): Promise<void> => {
    const index = conversations.value.findIndex((c) => c.id === id)
    if (index !== -1) {
      conversations.value.splice(index, 1)

      if (currentConversationId.value === id) {
        setCurrentConversationId(conversations.value[0]?.id || '')
      }

      saveConversations()
      await deleteSession({ id })
    }
  }

  /** 更新对话标题 */
  const updateConversationTitle = async (id: string, title: string): Promise<boolean> => {
    const conversation = conversations.value.find((c) => c.id === id)
    if (!conversation) return false

    if (!conversation.sessionId || conversation.id.startsWith('temp-')) {
      conversation.title = title
      conversation.updatedAt = Date.now()
      saveConversations()
      return true
    }

    try {
      const response = await updateSessionTitle({ id, title })
      if (response.code === 0) {
        conversation.title = title
        conversation.updatedAt = Date.now()
        saveConversations()
        return true
      }
      return false
    } catch {
      return false
    }
  }

  /** 更新会话绑定的知识库 */
  const updateConversationKnowledgeBases = async (
    id: string,
    knowledgeBaseIds: string[],
  ): Promise<boolean> => {
    const conversation = conversations.value.find((c) => c.id === id)
    if (!conversation) return false

    conversation.knowledgeBaseIds = [...knowledgeBaseIds]
    conversation.updatedAt = Date.now()
    saveConversations()

    if (!conversation.sessionId || conversation.id.startsWith('temp-')) {
      return true
    }

    try {
      const response = await updateSessionTitle({ id, knowledgeBaseIds })
      return response.code === 0
    } catch {
      return false
    }
  }

  /** 更新会话是否实时挂载个人云笔记 */
  const updateConversationCloudNotesMount = async (
    id: string,
    useCloudNotes: boolean,
  ): Promise<boolean> => {
    const conversation = conversations.value.find((c) => c.id === id)
    if (!conversation) return false

    conversation.useCloudNotes = Boolean(useCloudNotes)
    conversation.updatedAt = Date.now()
    saveConversations()

    if (!conversation.sessionId || conversation.id.startsWith('temp-')) {
      return true
    }

    try {
      const response = await updateSessionTitle({ id, useCloudNotes: Boolean(useCloudNotes) })
      return response.code === 0
    } catch {
      return false
    }
  }

  return {
    getConversationById,
    cleanupEmptyTemporaryConversations,
    createConversation,
    ensureServerSession,
    selectConversation,
    loadMessagesForSession,
    loadFromServer,
    initializeFromServer,
    clearAllConversations,
    deleteConversation,
    updateConversationTitle,
    updateConversationKnowledgeBases,
    updateConversationCloudNotesMount,
  }
}
