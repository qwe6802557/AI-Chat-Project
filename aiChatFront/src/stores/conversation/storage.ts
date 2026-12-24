import { ref } from 'vue'
import { useIndexedDbStorage } from '@/hooks/useIndexedDbStorage'
import type { Conversation } from '@/interface/conversation'
import {
  CURRENT_CONVERSATION_STORAGE_KEY,
  serializeConversationsForStorage,
  type SaveConversationsOptions,
} from './transformers'

/**
 * 创建会话列表 IndexedDB 持久化与当前会话 ID 本地存储句柄
 */
export function createConversationPersistence() {
  // 使用异步 IndexedDB 持久化会话消息大载荷（自动迁移遗留 localStorage 并解除 5MB 配额限制）
  const {
    data: conversations,
    save: saveNow,
    saveDebounced,
    clear: clearPersistedConversations,
  } = useIndexedDbStorage<Conversation[]>('chatConversations', [], {
    serialize: serializeConversationsForStorage,
    deserialize: (raw) => raw as Conversation[],
  })

  /** 当前选中的对话 ID */
  const currentConversationId = ref(localStorage.getItem(CURRENT_CONVERSATION_STORAGE_KEY) || '')

  const setCurrentConversationId = (conversationId: string): void => {
    currentConversationId.value = conversationId
    if (conversationId) {
      localStorage.setItem(CURRENT_CONVERSATION_STORAGE_KEY, conversationId)
    } else {
      localStorage.removeItem(CURRENT_CONVERSATION_STORAGE_KEY)
    }
  }

  /** 保存对话到异步本地存储 */
  const saveConversations = (options?: SaveConversationsOptions): void => {
    if (options?.immediate) {
      void saveNow()
      return
    }
    saveDebounced(options?.delayMs)
  }

  return {
    conversations,
    currentConversationId,
    setCurrentConversationId,
    saveConversations,
    clearPersistedConversations,
  }
}
