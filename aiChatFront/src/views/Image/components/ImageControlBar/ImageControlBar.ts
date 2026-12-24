import { computed, getCurrentInstance, onMounted, ref, watch } from 'vue'
import { getActivePinia } from 'pinia'
import { getActiveModels } from '@/api/model'
import type { CreateImageGenerationParams } from '@/interface/image'
import type { BackendAiModel } from '@/interface/model'
import { useModelPreferencesStore } from '@/stores'
import {
  DEFAULT_IMAGE_UNIT_CREDIT_COST,
  readCachedImageUnitCreditCost,
  writeCachedImageUnitCreditCost,
} from '../../utils/imageCreditCost'

/** 图像生成模型选项 */
export interface ImageModelOption {
  label: string
  value: string
  isDefault?: boolean
  creditCost?: number
}

/** 图像生成控制栏 Props */
export interface ImageControlBarProps {
  loading?: boolean
  unitCreditCost?: number
}

/** 图像生成控制栏事件发射器 */
export interface ImageControlBarEmit {
  (e: 'submit', params: CreateImageGenerationParams): void
  (e: 'stop'): void
  (e: 'cost-change', unitCreditCost: number): void
}

/** 图像生成控制栏模型加载、计费估算与参数表单逻辑 */
export function useImageControlBar(
  props: ImageControlBarProps,
  emit: ImageControlBarEmit,
) {
  const textareaRef = ref<HTMLTextAreaElement | null>(null)
  const promptText = ref('')
  const selectedModel = ref('cogview-3-flash')
  const selectedCount = ref(1)
  const selectedAspectRatio = ref('1:1')
  const selectedResolution = ref('1k')
  const selectedQuality = ref('medium')

  const loadingModels = ref(true)
  const cachedUnitCost = ref<number | null>(readCachedImageUnitCreditCost())

  const modelOptions = ref<ImageModelOption[]>([
    {
      label: 'CogView-3 Flash (智谱)',
      value: 'cogview-3-flash',
      isDefault: true,
    },
  ])

  const instance = getCurrentInstance()
  const activePinia = getActivePinia()
  const modelPreferencesStore = activePinia ? useModelPreferencesStore(activePinia) : null

  const loadModelOptions = async () => {
    loadingModels.value = true
    try {
      const [res] = await Promise.all([
        getActiveModels({ category: 'image' }),
        modelPreferencesStore ? modelPreferencesStore.loadPreferences() : Promise.resolve(),
      ])
      const activeImageModels = (res.data || []).filter(
        (m: BackendAiModel) =>
          m.isActive &&
          (m.category === 'image' || m.modelId.includes('image')) &&
          (!modelPreferencesStore || modelPreferencesStore.isModelEnabled(m)),
      )
      if (activeImageModels.length > 0) {
        activeImageModels.sort((a, b) => {
          if (a.isDefault && !b.isDefault) return -1
          if (!a.isDefault && b.isDefault) return 1
          return (a.sortOrder ?? 99) - (b.sortOrder ?? 99)
        })

        modelOptions.value = activeImageModels.map((m) => ({
          label: m.shortName || m.modelName || m.modelId,
          value: m.modelId,
          isDefault: !!m.isDefault,
          creditCost: m.creditCost ?? DEFAULT_IMAGE_UNIT_CREDIT_COST,
        }))

        // 优先响应从模型广场跳转过来的 ?model= 参数
        const routeQueryModel = (
          instance?.appContext.config.globalProperties.$route as
            | { query?: Record<string, unknown> }
            | undefined
        )?.query?.model
        if (
          typeof routeQueryModel === 'string' &&
          modelOptions.value.some((opt) => opt.value === routeQueryModel)
        ) {
          selectedModel.value = routeQueryModel
        } else if (!modelOptions.value.some((opt) => opt.value === selectedModel.value)) {
          const defaultOrFirst =
            modelOptions.value.find((opt) => opt.isDefault) || modelOptions.value[0]
          if (defaultOrFirst) {
            selectedModel.value = defaultOrFirst.value
          }
        }

        const activeOpt = modelOptions.value.find((opt) => opt.value === selectedModel.value)
        if (activeOpt?.creditCost !== undefined) {
          cachedUnitCost.value = activeOpt.creditCost
          writeCachedImageUnitCreditCost(activeOpt.creditCost)
        }
      }
    } catch {
      // 加载异常时维持默认静态选项与 100 积分兜底
    } finally {
      loadingModels.value = false
    }
  }

  if (modelPreferencesStore) {
    watch(
      () => modelPreferencesStore.disabledOtherModelIds,
      () => {
        if (!modelPreferencesStore.loaded) return
        void loadModelOptions()
      },
      { deep: true },
    )
  }

  onMounted(() => {
    void loadModelOptions()
  })

  const canSubmit = computed(() => {
    return promptText.value.trim().length > 0 && !props.loading
  })

  const isCostLoading = computed(() => {
    const currentOpt = modelOptions.value.find((opt) => opt.value === selectedModel.value)
    const hasKnownCost =
      currentOpt?.creditCost !== undefined ||
      props.unitCreditCost !== undefined ||
      cachedUnitCost.value !== null
    return loadingModels.value && !hasKnownCost
  })

  const selectedUnitCost = computed(() => {
    const currentOpt = modelOptions.value.find((opt) => opt.value === selectedModel.value)
    return (
      currentOpt?.creditCost ??
      props.unitCreditCost ??
      cachedUnitCost.value ??
      DEFAULT_IMAGE_UNIT_CREDIT_COST
    )
  })

  watch(
    selectedUnitCost,
    (unitCost) => {
      emit('cost-change', unitCost)
    },
    { immediate: true },
  )

  const estimatedCost = computed(() => {
    return selectedUnitCost.value * selectedCount.value
  })

  const handleSubmit = () => {
    if (!canSubmit.value) return
    const prompt = promptText.value.trim()
    promptText.value = ''
    emit('submit', {
      prompt,
      model: selectedModel.value,
      n: selectedCount.value,
      aspect_ratio: selectedAspectRatio.value,
      resolution: selectedResolution.value,
      quality: selectedQuality.value,
    })
  }

  const handleKeydown = (e: KeyboardEvent) => {
    if (e.shiftKey) return
    if (canSubmit.value) {
      handleSubmit()
    }
  }

  const handleButtonClick = () => {
    if (props.loading) {
      emit('stop')
    } else if (canSubmit.value) {
      handleSubmit()
    }
  }

  /** 允许外部组件回填提示词与参数 */
  const setFormValues = (params: Partial<CreateImageGenerationParams>) => {
    if (params.prompt !== undefined) promptText.value = params.prompt
    if (
      params.model !== undefined &&
      modelOptions.value.some((opt) => opt.value === params.model)
    ) {
      selectedModel.value = params.model
    }
    if (params.n !== undefined) selectedCount.value = params.n
    if (params.aspect_ratio !== undefined) selectedAspectRatio.value = params.aspect_ratio
    if (params.resolution !== undefined) selectedResolution.value = params.resolution
    if (params.quality !== undefined) selectedQuality.value = params.quality
  }

  const clearPrompt = () => {
    promptText.value = ''
  }

  return {
    textareaRef,
    promptText,
    selectedModel,
    selectedCount,
    selectedAspectRatio,
    selectedResolution,
    selectedQuality,
    modelOptions,
    canSubmit,
    isCostLoading,
    estimatedCost,
    handleKeydown,
    handleButtonClick,
    setFormValues,
    clearPrompt,
  }
}
