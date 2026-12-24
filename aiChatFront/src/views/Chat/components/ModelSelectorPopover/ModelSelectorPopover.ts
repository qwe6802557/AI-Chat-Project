import { computed, getCurrentInstance, ref, watch } from 'vue'

export interface ModelOptionItem {
  label: string
  value: string
  inputPrice?: number
  outputPrice?: number
  reserveCredits?: number
  billingMode?: string
  billingBadge?: string
  reasoningCapability?: string
  reasoningBadgeLabel?: string
  supportsVision?: boolean
}

export type ModelCapabilityFilter = 'all' | 'reasoning' | 'vision' | 'free'

export interface ModelSelectorPopoverProps {
  selectedModel: string
  modelOptions: ModelOptionItem[]
  disabled?: boolean
  loading?: boolean
}

const isGeminiModelId = (modelId: string): boolean => modelId.toLowerCase().startsWith('gemini-')

/**
 * 对话输入框模型选择 Popover 分类筛选、搜索与跳转逻辑
 */
export function useModelSelectorPopover(
  props: ModelSelectorPopoverProps,
  emitSelect: (modelId: string) => void,
  emitManage: () => void,
) {
  const instance = getCurrentInstance()
  const popoverOpen = ref(false)
  const searchQuery = ref('')
  const capabilityFilter = ref<ModelCapabilityFilter>('all')

  const geminiModelOptions = computed(() =>
    props.modelOptions.filter((m) => isGeminiModelId(m.value)),
  )
  const otherModelOptions = computed(() =>
    props.modelOptions.filter((m) => !isGeminiModelId(m.value)),
  )

  const hasGeminiModels = computed(() => geminiModelOptions.value.length > 0)
  const isGeminiModel = computed(() => isGeminiModelId(props.selectedModel))

  const activeCategory = ref<'gemini' | 'other'>(
    hasGeminiModels.value && isGeminiModel.value ? 'gemini' : 'other',
  )

  const resetFilters = () => {
    searchQuery.value = ''
    capabilityFilter.value = 'all'
  }

  watch([hasGeminiModels, isGeminiModel], ([hasGemini, isGemini]) => {
    activeCategory.value = hasGemini && isGemini ? 'gemini' : 'other'
  })

  watch(popoverOpen, (opened) => {
    if (opened) {
      resetFilters()
    }
  })

  const categoryBaseModels = computed<ModelOptionItem[]>(() => {
    if (hasGeminiModels.value && activeCategory.value === 'gemini') {
      return geminiModelOptions.value
    }
    return otherModelOptions.value
  })

  const capabilityTabs = computed(() => {
    const base = categoryBaseModels.value
    const reasoningCount = base.filter((m) => Boolean(m.reasoningBadgeLabel)).length
    const visionCount = base.filter((m) => Boolean(m.supportsVision)).length
    const freeCount = base.filter((m) => (m.reserveCredits ?? 10) === 0).length
    const tabs: Array<{ key: ModelCapabilityFilter; label: string; count: number }> = [
      { key: 'all', label: '全部', count: base.length },
    ]
    if (reasoningCount > 0) tabs.push({ key: 'reasoning', label: '深度思考', count: reasoningCount })
    if (visionCount > 0) tabs.push({ key: 'vision', label: '视觉理解', count: visionCount })
    if (freeCount > 0) tabs.push({ key: 'free', label: '0 积分', count: freeCount })
    return tabs
  })

  const filteredModels = computed<ModelOptionItem[]>(() => {
    const kw = searchQuery.value.trim().toLowerCase()
    return categoryBaseModels.value.filter((model) => {
      if (capabilityFilter.value === 'reasoning' && !model.reasoningBadgeLabel) return false
      if (capabilityFilter.value === 'vision' && !model.supportsVision) return false
      if (capabilityFilter.value === 'free' && (model.reserveCredits ?? 10) !== 0) return false
      if (!kw) return true
      return (
        model.label.toLowerCase().includes(kw) ||
        model.value.toLowerCase().includes(kw)
      )
    })
  })

  const selectedModelOption = computed(
    () => props.modelOptions.find((m) => m.value === props.selectedModel) || null,
  )

  const formatOptionCostTag = (model: ModelOptionItem): string => {
    const credits = model.reserveCredits ?? 10
    if (credits <= 0) return '0 积分'
    if (model.billingMode === 'token_usage_with_reserve' || model.billingBadge) {
      return `${credits} 积分起`
    }
    return `${credits} 积分`
  }

  const selectedCreditHint = computed(() => {
    const current = selectedModelOption.value
    if (!current) return ''
    if (current.billingBadge) return current.billingBadge
    const credits = current.reserveCredits ?? 10
    if (current.billingMode === 'token_usage_with_reserve') {
      return `${credits} 积分起`
    }
    return `${credits} 积分/次`
  })

  const currentDisplayLabel = computed(() => selectedModelOption.value?.label || props.selectedModel)

  const switchCategory = (category: 'gemini' | 'other') => {
    if (category === 'gemini' && !hasGeminiModels.value) return
    activeCategory.value = category
    resetFilters()
    if (category === 'gemini') {
      if (!isGeminiModelId(props.selectedModel)) {
        const preferred = geminiModelOptions.value[0]?.value
        if (preferred) emitSelect(preferred)
      }
    } else if (isGeminiModelId(props.selectedModel) && otherModelOptions.value[0]) {
      emitSelect(otherModelOptions.value[0].value)
    }
  }

  const selectModel = (modelId: string) => {
    emitSelect(modelId)
    popoverOpen.value = false
  }

  const goToModelPlaza = () => {
    popoverOpen.value = false
    emitManage()
    const routerInstance = instance?.appContext.config.globalProperties.$router as
      | { push?: (path: string) => unknown }
      | undefined
    if (typeof routerInstance?.push === 'function') {
      void routerInstance.push('/models')
    }
  }

  return {
    popoverOpen,
    searchQuery,
    capabilityFilter,
    geminiModelOptions,
    otherModelOptions,
    hasGeminiModels,
    activeCategory,
    categoryBaseModels,
    capabilityTabs,
    filteredModels,
    selectedModelOption,
    selectedCreditHint,
    currentDisplayLabel,
    formatOptionCostTag,
    resetFilters,
    switchCategory,
    selectModel,
    goToModelPlaza,
  }
}
