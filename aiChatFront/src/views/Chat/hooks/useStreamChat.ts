import { computed } from 'vue'
import { storeToRefs } from 'pinia'
import { useChatStreamStore } from '@/stores/chatStream'
import { useConversationStore } from '@/stores/conversation'
import type { ServerFileInfo } from '@/interface/upload'
import type { PptStylePreference } from '@/interface/presentation'

/**
 * 流式聊天组合式门面（委托全局 Pinia useChatStreamStore 实现多会话并发保活与 F5 重连恢复）
 * - 切换会话或离开聊天路由时不再中断后台流
 * - 仅响应显式停止、删除活跃会话、清空与登出操作
 */
export function useStreamChat() {
  const conversationStore = useConversationStore()
  const chatStreamStore = useChatStreamStore()
  const { activeRunStates } = storeToRefs(chatStreamStore)

  const loading = computed(() =>
    chatStreamStore.hasActiveRun(conversationStore.currentConversationId),
  )

  const isQueuePaused = computed(() =>
    chatStreamStore.isQueuePausedForSession(conversationStore.currentConversationId),
  )

  /**
   * 仅显式停止当前所在会话的后台生成（调用后端 cancel 接口并退还预占积分）
   */
  const cancelCurrentStream = (pauseQueue = false): Promise<void> => {
    const currentId = conversationStore.currentConversationId
    if (!currentId) return Promise.resolve()
    return chatStreamStore.stopSession(currentId, pauseQueue)
  }

  /**
   * 显式停止指定会话的后台生成
   */
  const cancelSessionStream = (sessionId: string, pauseQueue = false): Promise<void> => {
    return chatStreamStore.stopSession(sessionId, pauseQueue)
  }

  /**
   * 显式停止全部后台会话（清空全部对话或登出时使用）
   */
  const cancelAllStreams = () => {
    chatStreamStore.stopAllSessions()
  }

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
      useCloudNotes?: boolean
      roleId?: string | null
      workflowId?: string | null
      pptStyle?: PptStylePreference
    },
  ) => {
    await chatStreamStore.sendMessage(userId, content, options)
  }

  const retryMessage = async (
    sessionId: string,
    failedMessageId: string,
    overrideOptions?: {
      model?: string
      knowledgeBaseIds?: string[]
      useCloudNotes?: boolean
      roleId?: string | null
      workflowId?: string | null
    },
  ) => {
    await chatStreamStore.retryMessage(sessionId, failedMessageId, overrideOptions)
  }

  const sendSteer = async (steerText: string): Promise<boolean> => {
    const sessionId = conversationStore.currentConversationId
    if (!sessionId) return false
    return chatStreamStore.sendSteer(sessionId, steerText)
  }

  const resumeQueue = () => {
    const sessionId = conversationStore.currentConversationId
    if (!sessionId) return
    chatStreamStore.resumeQueue(sessionId)
  }

  const syncActiveRuns = async () => {
    await chatStreamStore.syncActiveRuns()
  }

  const attachSessionRun = (sessionId: string, runId?: string) => {
    chatStreamStore.attachSessionRun(sessionId, runId)
  }

  return {
    loading,
    activeRunStates,
    sendSteer,
    isQueuePaused,
    resumeQueue,
    sendMessage,
    cancelCurrentStream,
    cancelSessionStream,
    cancelAllStreams,
    retryMessage,
    syncActiveRuns,
    attachSessionRun,
  }
}
