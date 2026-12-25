import { computed, onActivated, onBeforeUnmount, onMounted, ref } from 'vue'
import { storeToRefs } from 'pinia'
import { useRouter } from 'vue-router'
import { message } from 'ant-design-vue'
import { getCurrentUserAccount } from '@/api/user'
import type { QueuedMessage } from '@/interface/conversation'
import type { PptStylePreference } from '@/interface/presentation'
import type { ServerFileInfo } from '@/interface/upload'
import { useAuthStore, useConversationStore, useModelPreferencesStore } from '@/stores'
import logger from '@/utils/logger'
import { useChatPageModels } from './ChatPage.model'
import { useStreamChat } from './hooks/useStreamChat'
import { useArtifactStore } from './stores/useArtifactStore'

/**
 * 聊天工作台主页面编排：整合会话管理、流式对话、Artifact 分栏与生命周期同步
 */
export function useChatPage() {
  const router = useRouter()
  const authStore = useAuthStore()
  const modelPreferencesStore = useModelPreferencesStore()
  const conversationStore = useConversationStore()
  const artifactStore = useArtifactStore()

  const {
    conversations,
    currentConversation,
    currentConversationId,
    currentMessages,
    isInitialLoading,
    isSessionLoading,
  } = storeToRefs(conversationStore)

  const { isWorkspaceOpen, isMaximized, splitRatio } = storeToRefs(artifactStore)

  const isBootSyncing = ref(true)
  const effectiveInitialLoading = computed(() => {
    if (isInitialLoading.value) return true
    if (!isBootSyncing.value) return false
    const conv = currentConversation.value
    return Boolean(conv?.sessionId && !conv.id.startsWith('temp-') && conv.messages.length === 0)
  })

  const chatAreaStyle = computed(() => {
    if (!isWorkspaceOpen.value || isMaximized.value) {
      return { flex: '1 1 auto', width: '100%', minWidth: 0 }
    }
    return {
      width: `${splitRatio.value * 100}%`,
      flex: 'none',
      minWidth: '320px',
    }
  })

  const workspaceStyle = computed(() => {
    if (isMaximized.value) return {}
    return {
      width: `${(1 - splitRatio.value) * 100}%`,
      flex: 'none',
    }
  })

  const {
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
  } = useStreamChat()

  const modelState = useChatPageModels()
  const hasCreditSnapshot = computed(() => !!authStore.userProfile?.credits)
  const currentCreditsRemaining = computed(() => Number(authStore.userProfile?.credits?.remaining ?? 0))

  const hasMoreMessages = ref(true)
  const isClearing = ref(false)
  const getUserId = (): string => authStore.getUserId()

  const handleSendMessage = async (
    content: string,
    options?: {
      fileIds?: string[]
      serverFiles?: ServerFileInfo[]
      webSearch?: boolean
      knowledgeBaseIds?: string[]
      useCloudNotes?: boolean
      roleId?: string | null
      workflowId?: string | null
      pptStyle?: PptStylePreference
    },
  ) => {
    const userId = getUserId()
    if (!userId) {
      message.warning('未获取到用户信息，请重新登录')
      return
    }

    const isAdmin = authStore.userProfile?.role === 'admin'
    if (
      !isAdmin &&
      hasCreditSnapshot.value &&
      currentCreditsRemaining.value < modelState.selectedModelReserveCredits.value
    ) {
      message.warning(
        `当前模型发送前至少需预留 ${modelState.selectedModelReserveCredits.value} 积分，剩余 ${currentCreditsRemaining.value} 积分`,
      )
      return
    }

    if (!currentConversationId.value) {
      conversationStore.createConversation()
    }

    await sendMessage(userId, content, {
      ...options,
      model: modelState.selectedModel.value,
    })
  }

  const handleSteerMessage = (steerText: string) => {
    sendSteer(steerText)
  }

  const handleStopGeneration = () => {
    cancelCurrentStream(true)
  }

  const handleSendQueuedNow = async (item: QueuedMessage) => {
    if (currentConversationId.value) {
      conversationStore.removeQueuedMessage(currentConversationId.value, item.id)
    }
    await cancelCurrentStream(false)
    await handleSendMessage(item.prompt, {
      fileIds: item.fileIds,
      serverFiles: item.serverFiles,
      webSearch: item.webSearch,
      knowledgeBaseIds: item.knowledgeBaseIds,
      useCloudNotes: item.useCloudNotes,
    })
  }

  const handleRetryMessage = async (
    messageId: string,
    options?: {
      knowledgeBaseIds?: string[]
      useCloudNotes?: boolean
      roleId?: string | null
      workflowId?: string | null
    },
  ) => {
    if (!currentConversationId.value) return
    await retryMessage(currentConversationId.value, messageId, {
      model: modelState.selectedModel.value,
      knowledgeBaseIds: options?.knowledgeBaseIds,
      useCloudNotes: options?.useCloudNotes,
      roleId: options?.roleId,
      workflowId: options?.workflowId,
    })
  }

  const handleLoadMoreMessages = async (sessionId: string, page: number) => {
    const paginationInfo = await conversationStore.loadMessagesForSession(sessionId, page, 5, 'desc')
    hasMoreMessages.value = paginationInfo.hasMore
  }

  const handleNewConversation = () => {
    artifactStore.clearArtifacts()
    conversationStore.createConversation()
    hasMoreMessages.value = false
  }

  const handleSelectConversation = async (conversationId: string) => {
    if (conversationId === currentConversationId.value) return

    artifactStore.clearArtifacts()
    const paginationInfo = await conversationStore.selectConversation(conversationId)

    const remoteRun = activeRunStates.value[conversationId]
    if (remoteRun && !remoteRun.attached) {
      attachSessionRun(conversationId, remoteRun.runId)
    }

    if (paginationInfo) {
      hasMoreMessages.value = paginationInfo.hasMore
      return
    }

    const targetConversation = conversationStore.getConversationById(conversationId)
    if (!targetConversation?.sessionId) {
      hasMoreMessages.value = false
    }
  }

  const handleRenameConversation = async (conversationId: string, title: string) => {
    const success = await conversationStore.updateConversationTitle(conversationId, title)
    if (success) {
      message.success('重命名成功')
    } else {
      message.error('重命名失败')
    }
  }

  const handleDeleteConversation = async (conversationId: string) => {
    const deletingCurrentConversation = conversationId === currentConversationId.value
    if (activeRunStates.value[conversationId]) {
      cancelSessionStream(conversationId)
    }

    await conversationStore.deleteConversation(conversationId)

    if (deletingCurrentConversation) {
      const nextConversationId = conversationStore.currentConversationId
      if (!nextConversationId) {
        hasMoreMessages.value = false
      } else {
        const nextConversation = conversationStore.getConversationById(nextConversationId)
        if (!nextConversation?.sessionId) {
          hasMoreMessages.value = false
        }
      }
    }

    message.success('对话已删除')
  }

  const handleClearConversations = async () => {
    const userId = getUserId()
    isClearing.value = true

    try {
      cancelAllStreams()
      const result = await conversationStore.clearAllConversations(userId || undefined)
      if (result) {
        conversationStore.createConversation()
        hasMoreMessages.value = false
        message.success(`已清空 ${result.deletedCount} 个对话`)
      } else {
        message.error('清空对话失败')
      }
    } finally {
      isClearing.value = false
    }
  }

  const handleLogout = async () => {
    cancelAllStreams()
    authStore.clearAuth()
    await router.push('/login')
    conversationStore.resetLocalState()
    modelPreferencesStore.resetLocalState()
    message.success('已成功退出登录')
  }

  const handleModelsUpdated = () => {
    void modelState.loadModelOptions()
  }

  let skipFirstActivated = true

  onMounted(async () => {
    window.addEventListener('aichat:models-updated', handleModelsUpdated)
    const userId = getUserId()
    if (userId) {
      try {
        const [paginationInfo] = await Promise.all([
          conversationStore.initializeFromServer(userId),
          modelState.loadModelOptions(),
          getCurrentUserAccount()
            .then((res) => {
              if (res?.data?.user?.credits) {
                authStore.setUserCredits(res.data.user.credits)
              }
            })
            .catch((error) => {
              logger.warn('获取最新用户积分失败:', error)
            }),
        ])

        if (paginationInfo) {
          hasMoreMessages.value = paginationInfo.hasMore
        }
        await syncActiveRuns()
      } finally {
        isBootSyncing.value = false
      }
    } else {
      isBootSyncing.value = false
      message.warning('未获取到用户信息，请重新登录')
    }
  })

  onBeforeUnmount(() => {
    window.removeEventListener('aichat:models-updated', handleModelsUpdated)
  })

  onActivated(async () => {
    if (skipFirstActivated) {
      skipFirstActivated = false
      return
    }
    if (modelState.rawActiveChatModels.value.length > 0) {
      modelState.syncModelOptionsFromPreferences()
    }
    void syncActiveRuns()
    try {
      const res = await getCurrentUserAccount()
      if (res?.data?.user?.credits) {
        authStore.setUserCredits(res.data.user.credits)
      }
    } catch (error) {
      logger.warn('ChatPage onActivated 静默同步积分失败:', error)
    }
  })

  return {
    conversations,
    currentConversationId,
    currentMessages,
    isInitialLoading,
    isSessionLoading,
    effectiveInitialLoading,
    isWorkspaceOpen,
    chatAreaStyle,
    workspaceStyle,
    loading,
    activeRunStates,
    isQueuePaused,
    resumeQueue,
    hasCreditSnapshot,
    currentCreditsRemaining,
    hasMoreMessages,
    isClearing,
    selectedModel: modelState.selectedModel,
    modelOptions: modelState.modelOptions,
    modelsLoading: modelState.modelsLoading,
    selectedModelInputPrice: modelState.selectedModelInputPrice,
    selectedModelOutputPrice: modelState.selectedModelOutputPrice,
    selectedModelReserveCredits: modelState.selectedModelReserveCredits,
    selectedModelReasoningCapability: modelState.selectedModelReasoningCapability,
    selectedModelReasoningBadgeLabel: modelState.selectedModelReasoningBadgeLabel,
    handleModelChange: modelState.handleModelChange,
    handleSendMessage,
    handleSteerMessage,
    handleStopGeneration,
    handleSendQueuedNow,
    handleRetryMessage,
    handleLoadMoreMessages,
    handleNewConversation,
    handleSelectConversation,
    handleRenameConversation,
    handleDeleteConversation,
    handleClearConversations,
    handleLogout,
  }
}
