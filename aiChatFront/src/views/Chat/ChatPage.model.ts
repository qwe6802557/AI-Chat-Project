import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { message } from 'ant-design-vue'
import { getActiveModels } from '@/api/model'
import { useLocalStorage } from '@/hooks/useLocalStorage'
import type { BackendAiModel } from '@/interface/model'
import { useModelPreferencesStore } from '@/stores'
import logger from '@/utils/logger'
import { isAuthFailureError } from '@/utils/request'
import { resolveDisplayShortName } from '@/views/Models/utils/modelPlazaFilter'

export interface ChatModelOption {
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

export const DEFAULT_CHAT_MODEL = 'deepseek/deepseek-v4.1-flash-1214'
const MODEL_VERSION_KEY = 'chat_model_default_version'
const CURRENT_MODEL_VERSION = '2026-12-22-default-deepseek-v4.1-flash-1214'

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

/**
 * 过滤仅归属对话分类的可用模型，剔除生图模型
 */
export const isChatModel = (
  model: { modelId?: string; category?: string } | null | undefined,
): boolean => {
  if (!model?.modelId) return false
  if (model.category && model.category !== 'chat') return false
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
  supportsVision: model.visionCapability !== 'unsupported' && Boolean(model.supportsVision),
})

/**
 * 对话工作台模型清单加载、默认版本迁移与模型广场偏好对齐逻辑
 */
export function useChatPageModels() {
  const route = useRoute()
  const router = useRouter()
  const modelPreferencesStore = useModelPreferencesStore()

  const { data: selectedModel, save: saveSelectedModel } = useLocalStorage<string>(
    'selectedChatModel',
    DEFAULT_CHAT_MODEL,
  )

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
  } else if (
    DEPRECATED_CHAT_MODELS.includes(selectedModel.value) ||
    !isChatModel({ modelId: selectedModel.value })
  ) {
    selectedModel.value = DEFAULT_CHAT_MODEL
    saveSelectedModel()
  }

  const rawActiveChatModels = ref<BackendAiModel[]>([])
  const modelOptions = ref<ChatModelOption[]>([])
  const modelsLoading = ref(false)

  const selectedModelOption = computed(
    () => modelOptions.value.find((model) => model.value === selectedModel.value) || modelOptions.value[0],
  )
  const selectedModelInputPrice = computed(() => Number(selectedModelOption.value?.inputPrice ?? 0))
  const selectedModelOutputPrice = computed(() => Number(selectedModelOption.value?.outputPrice ?? 0))
  const selectedModelReserveCredits = computed(() => Number(selectedModelOption.value?.reserveCredits ?? 10))
  const selectedModelReasoningCapability = computed(
    () => selectedModelOption.value?.reasoningCapability || 'none',
  )
  const selectedModelReasoningBadgeLabel = computed(
    () => selectedModelOption.value?.reasoningBadgeLabel || '',
  )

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
    if (nextOptions.length === 0) return
    if (applyRouteModelQueryIfPresent()) return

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
      if (isAuthFailureError(error)) return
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

  const handleModelChange = (modelId: string) => {
    if (!isChatModel({ modelId })) return
    selectedModel.value = modelId
    saveSelectedModel()
    sessionStorage.setItem('hasManuallySelectedChatModel', 'true')
  }

  return {
    rawActiveChatModels,
    selectedModel,
    modelOptions,
    modelsLoading,
    selectedModelInputPrice,
    selectedModelOutputPrice,
    selectedModelReserveCredits,
    selectedModelReasoningCapability,
    selectedModelReasoningBadgeLabel,
    syncModelOptionsFromPreferences,
    loadModelOptions,
    handleModelChange,
  }
}
