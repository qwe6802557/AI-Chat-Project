<template>
  <div class="chat-page-layout">
    <div class="chat-main-container">
      <Sidebar
        :conversations="conversations"
        :current-conversation-id="currentConversationId"
        :active-run-states="activeRunStates"
        :is-clearing="isClearing"
        :is-initial-loading="isInitialLoading"
        @new-chat="handleNewConversation"
        @select-conversation="handleSelectConversation"
        @rename-conversation="handleRenameConversation"
        @delete-conversation="handleDeleteConversation"
        @clear-conversations="handleClearConversations"
        @logout="handleLogout"
      />
      <div class="chat-workspace-container">
        <ChatArea
          :style="chatAreaStyle"
          :messages="currentMessages"
          :loading="loading"
          :initial-loading="effectiveInitialLoading"
          :session-loading="isSessionLoading"
          :selected-model="selectedModel"
          :model-options="modelOptions"
          :models-loading="modelsLoading"
          :current-session-id="currentConversationId"
          :has-more-messages="hasMoreMessages"
          :load-more-messages="handleLoadMoreMessages"
          :selected-model-input-price="selectedModelInputPrice"
          :selected-model-output-price="selectedModelOutputPrice"
          :selected-model-reserve-credits="selectedModelReserveCredits"
          :selected-model-reasoning-capability="selectedModelReasoningCapability"
          :selected-model-reasoning-badge-label="selectedModelReasoningBadgeLabel"
          :current-credits-remaining="currentCreditsRemaining"
          :has-credit-snapshot="hasCreditSnapshot"
          :is-queue-paused="isQueuePaused"
          @update:selected-model="handleModelChange"
          @send-message="handleSendMessage"
          @steer-message="handleSteerMessage"
          @stop-generation="handleStopGeneration"
          @retry-message="handleRetryMessage"
          @send-queued-now="handleSendQueuedNow"
          @resume-queue="resumeQueue"
        />
        <ArtifactWorkspace
          v-if="isWorkspaceOpen"
          :style="workspaceStyle"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch, onMounted, onActivated, onBeforeUnmount } from 'vue'
import { storeToRefs } from 'pinia'
import { useRoute, useRouter } from 'vue-router'
import { message } from 'ant-design-vue'
import Sidebar from './components/Sidebar.vue'
import ChatArea from './components/ChatArea.vue'
import ArtifactWorkspace from './components/Artifact/ArtifactWorkspace.vue'
import logger from '@/utils/logger'
import { useStreamChat } from './hooks/useStreamChat'
import { useAuthStore, useConversationStore, useModelPreferencesStore } from '@/stores'
import { useArtifactStore } from './stores/useArtifactStore'
import { useLocalStorage } from '@/hooks/useLocalStorage'
import { getActiveModels } from '@/api/model'
import { getCurrentUserAccount } from '@/api/user'
import { isAuthFailureError } from '@/utils/request'
import type { BackendAiModel } from '@/interface/model'
import type { ServerFileInfo } from '@/interface/upload'
import type { PptStylePreference } from '@/interface/presentation'
import { resolveDisplayShortName } from '@/views/Models/utils/modelPlazaFilter'

interface ChatModelOption {
  label: string
  value: string
  inputPrice: number
  outputPrice: number
  reserveCredits: number
  billingMode?: string
  billingBadge?: string
  reasoningCapability?: 'none' | 'summary' | 'raw'
  reasoningStrategy?: 'provider_preferred' | 'summary_preferred'
  reasoningBadgeLabel?: string
  supportsVision?: boolean
}

const PREFERRED_MODEL_ORDER: string[] = [
  'grok-chat-fast',
  'Console/grok-4.5',
  'Console/grok-4.3',
  'spark-x2.6',
  'glm-4-flash',
  'deepseek-ai/DeepSeek-R1-Distill-Qwen-7B',
  'Qwen/Qwen2.5-Coder-7B-Instruct',
  'spark-x2.6-4b',
]

const getModelOrderRank = (model: { modelId: string; sortOrder?: number }): number => {
  const preferredIndex = PREFERRED_MODEL_ORDER.indexOf(model.modelId)
  if (preferredIndex !== -1) {
    return preferredIndex
  }
  if (typeof model.sortOrder === 'number' && model.sortOrder > 0) {
    return PREFERRED_MODEL_ORDER.length + model.sortOrder
  }
  return 999
}

// 定义组件名称
defineOptions({
  name: 'ChatPage'
})

// 认证与路由状态
const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()
const modelPreferencesStore = useModelPreferencesStore()

// 对话管理
const conversationStore = useConversationStore()
const {
  conversations,
  currentConversation,
  currentConversationId,
  currentMessages,
  isInitialLoading,
  isSessionLoading,
} = storeToRefs(conversationStore)

// 首轮挂载同步期间：若当前选中项是已有服务端会话且消息尚未落位，维持骨架态避免闪出欢迎页
const isBootSyncing = ref(true)
const effectiveInitialLoading = computed(() => {
  if (isInitialLoading.value) return true
  if (!isBootSyncing.value) return false
  const conv = currentConversation.value
  return Boolean(conv?.sessionId && !conv.id.startsWith('temp-') && conv.messages.length === 0)
})

// Artifact 工作区状态
const artifactStore = useArtifactStore()
const { isWorkspaceOpen, isMaximized, splitRatio } = storeToRefs(artifactStore)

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

// 流式聊天（委托全局多会话流管理器，支持切会话/切页面/刷新 F5 无缝保活）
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

const isChatModel = (model: { modelId?: string; category?: string } | null | undefined): boolean => {
  if (!model?.modelId) {
    return false
  }
  if (model.category && model.category !== 'chat') {
    return false
  }
  const id = model.modelId.toLowerCase()
  if (
    id === 'grok-imagine-image-lite' ||
    id === 'grok-imagine-image-2.0' ||
    id.startsWith('cogview-') ||
    id.includes('kolors') ||
    id.includes('imagine-image') ||
    id.includes('image-lite') ||
    id.includes('image-2.0') ||
    id.endsWith('-image') ||
    id.includes('-image-')
  ) {
    return false
  }
  return true
}

// 模型选择
const DEFAULT_CHAT_MODEL = 'deepseek/deepseek-v4.1-flash-1214'
const MODEL_VERSION_KEY = 'chat_model_default_version'
const CURRENT_MODEL_VERSION = '2026-12-22-default-deepseek-v4.1-flash-1214'
const DEPRECATED_CHAT_MODELS = [
  'grok-4.3',
  'grok-build-0.1',
  'grok-4.5',
  'grok-4.6',
  'grok-4.7',
  'grok-composer-2.5-fast',
  'gemini-3.8-flash-low',
  'gemini-3.8-flash-medium',
  'gemini-3.8-flash-high',
  'gemini-4-argon-low',
  'gemini-4-argon-medium',
  'gemini-4-argon-high',
  'deepseek/deepseek-v4-pro',
  'deepseek/deepseek-v4-flash-vision-exp',
  'moonshotai/kimi-k3-free',
]

const { data: selectedModel, save: saveSelectedModel } = useLocalStorage<string>(
  'selectedChatModel',
  DEFAULT_CHAT_MODEL
)

// 默认模型版本更新时迁移至当前默认模型，同时尊重当前会话已手动选择的模型
const hasManuallySelectedInSession = sessionStorage.getItem('hasManuallySelectedChatModel') === 'true'
if (localStorage.getItem(MODEL_VERSION_KEY) !== CURRENT_MODEL_VERSION) {
  if (
    !hasManuallySelectedInSession ||
    DEPRECATED_CHAT_MODELS.includes(selectedModel.value) ||
    !isChatModel({ modelId: selectedModel.value })
  ) {
    selectedModel.value = DEFAULT_CHAT_MODEL
    saveSelectedModel()
  }
  localStorage.setItem(MODEL_VERSION_KEY, CURRENT_MODEL_VERSION)
} else if (DEPRECATED_CHAT_MODELS.includes(selectedModel.value) || !isChatModel({ modelId: selectedModel.value })) {
  selectedModel.value = DEFAULT_CHAT_MODEL
  saveSelectedModel()
}

// 初始保持为空，待服务端返回启用模型后再填充，避免禁用 Gemini 时先闪现分组 Tab
const rawActiveChatModels = ref<BackendAiModel[]>([])
const modelOptions = ref<ChatModelOption[]>([])
const modelsLoading = ref(false)
const hasCreditSnapshot = computed(() => !!authStore.userProfile?.credits)
const currentCreditsRemaining = computed(() => {
  return Number(authStore.userProfile?.credits?.remaining ?? 0)
})
const selectedModelOption = computed(() => {
  return modelOptions.value.find((model) => model.value === selectedModel.value) || modelOptions.value[0]
})
const selectedModelInputPrice = computed(() => {
  return Number(selectedModelOption.value?.inputPrice ?? 0)
})
const selectedModelOutputPrice = computed(() => {
  return Number(selectedModelOption.value?.outputPrice ?? 0)
})
const selectedModelReserveCredits = computed(() => {
  return Number(selectedModelOption.value?.reserveCredits ?? 10)
})
const selectedModelReasoningCapability = computed(() => {
  return selectedModelOption.value?.reasoningCapability || 'none'
})
const selectedModelReasoningBadgeLabel = computed(() => {
  return selectedModelOption.value?.reasoningBadgeLabel || ''
})

// 获取当前用户ID
const getUserId = (): string => {
  return authStore.getUserId()
}

// 分页状态
const hasMoreMessages = ref(true)
const isClearing = ref(false)

// 发送消息
const handleSendMessage = async (
  content: string,
  options?: {
    fileIds?: string[]
    serverFiles?: ServerFileInfo[]
    webSearch?: boolean
    knowledgeBaseIds?: string[]
    roleId?: string | null
    workflowId?: string | null
    pptStyle?: PptStylePreference
  }
) => {
  const userId = getUserId()
  if (!userId) {
    message.warning('未获取到用户信息，请重新登录')
    return
  }

  const isAdmin = authStore.userProfile?.role === 'admin'
  if (!isAdmin && hasCreditSnapshot.value && currentCreditsRemaining.value < selectedModelReserveCredits.value) {
    message.warning(
      `当前模型发送前至少需预留 ${selectedModelReserveCredits.value} 积分，剩余 ${currentCreditsRemaining.value} 积分`,
    )
    return
  }

  // 若没有当前对话-创建一个本地临时对话
  if (!currentConversationId.value) {
    conversationStore.createConversation()
  }

  // 流式聊天
  await sendMessage(userId, content, {
    ...options,
    model: selectedModel.value
  })
}

/**
 * 停止生成 (保护性暂停排队消息自动发出)
 */
const handleSteerMessage = (steerText: string) => {
  sendSteer(steerText)
}

const handleStopGeneration = () => {
  cancelCurrentStream(true)
}

/**
 * 立即插队发送指定的排队消息
 */
const handleSendQueuedNow = async (item: import('@/interface/conversation').QueuedMessage) => {
  if (currentConversationId.value) {
    conversationStore.removeQueuedMessage(currentConversationId.value, item.id)
  }
  await cancelCurrentStream(false)
  await handleSendMessage(item.prompt, {
    fileIds: item.fileIds,
    serverFiles: item.serverFiles,
    webSearch: item.webSearch,
    knowledgeBaseIds: item.knowledgeBaseIds,
  })
}

/**
 * 重试生成失败的消息
 */
const handleRetryMessage = async (
  messageId: string,
  options?: {
    knowledgeBaseIds?: string[]
    roleId?: string | null
    workflowId?: string | null
  },
) => {
  if (!currentConversationId.value) return
  await retryMessage(currentConversationId.value, messageId, {
    model: selectedModel.value,
    knowledgeBaseIds: options?.knowledgeBaseIds,
    roleId: options?.roleId,
    workflowId: options?.workflowId,
  })
}

// 加载更多消息
const handleLoadMoreMessages = async (sessionId: string, page: number) => {
  // desc倒序：page 获取的更早的消息-历史消息
  const paginationInfo = await conversationStore.loadMessagesForSession(sessionId, page, 5, 'desc')

  // 更新是否还有更多消息的状态
  hasMoreMessages.value = paginationInfo.hasMore
}

const toChatModelOption = (model: BackendAiModel): ChatModelOption & { isDefault: boolean } => ({
  label: resolveDisplayShortName(model),
  value: model.modelId,
  isDefault: !!model.isDefault,
  inputPrice: Number(model.inputPrice ?? 0),
  outputPrice: Number(model.outputPrice ?? 0),
  reserveCredits: Number(model.creditCost ?? 10),
  billingMode: model.billingMode,
  billingBadge: model.plazaMeta?.pricingRule?.billingBadge,
  reasoningCapability: model.reasoningCapability || 'none',
  reasoningStrategy: model.reasoningStrategy,
  reasoningBadgeLabel: model.reasoningBadgeLabel,
  supportsVision:
    model.visionCapability !== 'unsupported' &&
    Boolean(model.supportsVision),
})

/**
 * 消费来自模型广场跳转的 ?model= 参数，自动切换并清理 URL
 */
const applyRouteModelQueryIfPresent = () => {
  const queryModel = typeof route?.query?.model === 'string' ? route.query.model.trim() : ''
  if (!queryModel) return false
  if (modelOptions.value.some((opt) => opt.value === queryModel)) {
    selectedModel.value = queryModel
    saveSelectedModel()
    sessionStorage.setItem('hasManuallySelectedChatModel', 'true')
    if (typeof router?.replace === 'function') {
      void router.replace({ path: '/chat', query: {} })
    }
    return true
  }
  return false
}

/**
 * 基于超管上架列表与当前用户模型广场个性化启用顺序，实时合成对话选择器列表
 */
const syncModelOptionsFromPreferences = () => {
  const activeChatModels = rawActiveChatModels.value
  if (activeChatModels.length === 0) {
    modelOptions.value = []
    return
  }

  const byId = new Map(activeChatModels.map((model) => [model.modelId, model]))
  const preferredOrderIds = modelPreferencesStore.enabledChatModelIds
  const personalizedModels = preferredOrderIds
    .map((id) => byId.get(id))
    .filter((model): model is BackendAiModel => Boolean(model))

  // 用户已显式自定义偏好时严格遵从其勾选（允许为空态引导回广场）；
  // 未自定义且环境与默认 7 款无交集时（例如私有部署或精简测试数据），平滑回退到全部在架对话模型
  const resolvedModels =
    modelPreferencesStore.isCustomized || personalizedModels.length > 0
      ? personalizedModels
      : [...activeChatModels].sort((a, b) => {
          if (a.isDefault && !b.isDefault) return -1
          if (!a.isDefault && b.isDefault) return 1
          const rankA = getModelOrderRank(a)
          const rankB = getModelOrderRank(b)
          if (rankA !== rankB) return rankA - rankB
          return a.modelId.localeCompare(b.modelId, 'en')
        })

  const nextOptions = resolvedModels.map(toChatModelOption)
  modelOptions.value = nextOptions

  if (nextOptions.length === 0) {
    return
  }

  // 优先响应从模型广场跳转过来的目标模型
  if (applyRouteModelQueryIfPresent()) {
    return
  }

  const preferredFirst =
    modelPreferencesStore.isCustomized && personalizedModels.length > 0
      ? nextOptions[0]
      : nextOptions.find((m) => m.isDefault) || nextOptions[0]

  const hasManuallySelected = sessionStorage.getItem('hasManuallySelectedChatModel') === 'true'
  if (!hasManuallySelected || !nextOptions.some((model) => model.value === selectedModel.value)) {
    if (preferredFirst) {
      selectedModel.value = preferredFirst.value
      saveSelectedModel()
    }
  }
}

/**
 * 加载可用模型列表并与当前用户模型广场偏好对齐
 */
const loadModelOptions = async (forcePrefs = false) => {
  modelsLoading.value = true
  try {
    const [response] = await Promise.all([
      getActiveModels({ includeProvider: true }),
      modelPreferencesStore.loadPreferences(forcePrefs),
    ])
    rawActiveChatModels.value = (response.data || []).filter(isChatModel)
    syncModelOptionsFromPreferences()
  } catch (error) {
    logger.error('加载模型列表失败:', error)
    if (isAuthFailureError(error)) {
      return
    }
    message.warning(`模型列表加载失败，已使用默认模型 ${DEFAULT_CHAT_MODEL}`)
    selectedModel.value = DEFAULT_CHAT_MODEL
    saveSelectedModel()
  } finally {
    modelsLoading.value = false
  }
}

watch(
  () => [modelPreferencesStore.enabledChatModelIds, modelPreferencesStore.isCustomized] as const,
  () => {
    if (rawActiveChatModels.value.length > 0) {
      syncModelOptionsFromPreferences()
    }
  },
  { deep: true },
)

watch(
  () => route?.query?.model,
  () => {
    if (modelOptions.value.length > 0) {
      applyRouteModelQueryIfPresent()
    }
  },
)

/**
 * 切换模型
 */
const handleModelChange = (modelId: string) => {
  if (!isChatModel({ modelId })) {
    return
  }
  selectedModel.value = modelId
  saveSelectedModel()
  sessionStorage.setItem('hasManuallySelectedChatModel', 'true')
}

/**
 * 新建对话（不中断其他正在后台生成的会话）
 */
const handleNewConversation = () => {
  artifactStore.clearArtifacts()
  conversationStore.createConversation()
  hasMoreMessages.value = false
}

/**
 * 选择对话（保留原会话后台流式生成；若目标会话有服务端活跃任务且未挂接，自动重连续流）
 */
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

/**
 * 重命名对话
 */
const handleRenameConversation = async (conversationId: string, title: string) => {
  const success = await conversationStore.updateConversationTitle(conversationId, title)
  if (success) {
    message.success('重命名成功')
  } else {
    message.error('重命名失败')
  }
}

/**
 * 删除对话
 */
const handleDeleteConversation = async (conversationId: string) => {
  const deletingCurrentConversation = conversationId === currentConversationId.value

  // 仅中止被删除会话自身的后台流，不影响其他正在生成的会话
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

/**
 * 清空所有对话
 */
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

/**
 * 退出登录
 */
const handleLogout = async () => {
  cancelAllStreams()
  authStore.clearAuth()
  await router.push('/login')
  conversationStore.resetLocalState()
  modelPreferencesStore.resetLocalState()
  message.success('已成功退出登录')
}

const handleModelsUpdated = () => {
  void loadModelOptions()
}

let skipFirstActivated = true

onMounted(async () => {
  window.addEventListener('aichat:models-updated', handleModelsUpdated)
  // 加载会话列表
  const userId = getUserId()
  if (userId) {
    try {
      const [paginationInfo] = await Promise.all([
        conversationStore.initializeFromServer(userId),
        loadModelOptions(),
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

      // 初始化 hasMoreMessages 状态
      if (paginationInfo) {
        hasMoreMessages.value = paginationInfo.hasMore
      }

      // 同步服务端活跃后台任务，实现 F5 刷新后无缝自动续流与侧边栏状态恢复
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
  if (rawActiveChatModels.value.length > 0) {
    syncModelOptionsFromPreferences()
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
</script>

<style scoped lang="scss">
.chat-page-layout {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  background: #f4f6fa;
  overflow: hidden;
}

.chat-main-container {
  display: flex;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  background: #f4f6fa;
}

.chat-workspace-container {
  display: flex;
  flex: 1;
  min-width: 0;
  height: 100%;
  overflow: hidden;
  position: relative;
}
</style>
