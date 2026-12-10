<template>
  <div class="image-control-bar-container">
    <div class="control-bar-card">
      <div class="input-row">
        <textarea
          ref="textareaRef"
          v-model="promptText"
          class="prompt-textarea"
          placeholder="输入画面描述，描述构图、光影与材质细节..."
          :rows="2"
          :disabled="props.loading"
          @keydown.enter.prevent="handleKeydown"
        />
      </div>

      <div class="params-row">
        <div class="params-left">
          <!-- 模型选择 -->
          <div class="param-capsule model-select-wrapper">
            <Sparkles class="param-capsule-icon" :size="13" :stroke-width="1.65" />
            <a-select
              v-model:value="selectedModel"
              size="small"
              class="param-select model-select"
              :bordered="false"
              :dropdown-match-select-width="false"
              :dropdown-style="{ minWidth: '180px' }"
              :disabled="props.loading"
            >
              <a-select-option
                v-for="opt in modelOptions"
                :key="opt.value"
                :value="opt.value"
              >
                {{ opt.label }}
              </a-select-option>
            </a-select>
          </div>

          <span class="params-divider" aria-hidden="true" />

          <!-- 数量内联分段胶囊 -->
          <div class="count-segmented" role="group" aria-label="生图数量">
            <button
              v-for="countOpt in [1, 2, 3, 4]"
              :key="countOpt"
              type="button"
              class="count-pill-btn"
              :class="{ active: selectedCount === countOpt }"
              :disabled="props.loading"
              @click="selectedCount = countOpt"
            >
              {{ countOpt }}x
            </button>
          </div>

          <!-- 宽高比选择 -->
          <div class="param-capsule">
            <a-select
              v-model:value="selectedAspectRatio"
              size="small"
              class="param-select ratio-select"
              :bordered="false"
              :dropdown-match-select-width="false"
              :dropdown-style="{ minWidth: '80px' }"
              :disabled="props.loading"
            >
              <a-select-option value="1:1">1:1</a-select-option>
              <a-select-option value="16:9">16:9</a-select-option>
              <a-select-option value="9:16">9:16</a-select-option>
              <a-select-option value="2:3">2:3</a-select-option>
              <a-select-option value="3:2">3:2</a-select-option>
              <a-select-option value="4:3">4:3</a-select-option>
              <a-select-option value="3:4">3:4</a-select-option>
            </a-select>
          </div>

          <!-- 分辨率选择 -->
          <div class="param-capsule">
            <a-select
              v-model:value="selectedResolution"
              size="small"
              class="param-select resolution-select"
              :bordered="false"
              :dropdown-match-select-width="false"
              :dropdown-style="{ minWidth: '64px' }"
              :disabled="props.loading"
            >
              <a-select-option value="1k">1K</a-select-option>
              <a-select-option value="2k">2K</a-select-option>
            </a-select>
          </div>

          <!-- 质量选择 -->
          <div class="param-capsule">
            <a-select
              v-model:value="selectedQuality"
              size="small"
              class="param-select quality-select"
              :bordered="false"
              :dropdown-match-select-width="false"
              :dropdown-style="{ minWidth: '100px' }"
              :disabled="props.loading"
            >
              <a-select-option value="medium">画质 均衡</a-select-option>
              <a-select-option value="low">画质 快速</a-select-option>
            </a-select>
          </div>
        </div>

        <div class="params-right">
          <span v-if="isCostLoading" class="cost-skeleton-pill" aria-label="正在加载生图计费">
            加载计费中…
          </span>
          <span v-else class="cost-estimate">
            消耗 {{ estimatedCost }} 积分
          </span>
          <StudioSubmitButton
            shape="circle"
            :active="canSubmit"
            :loading="props.loading"
            :title="props.loading ? '停止生成' : (canSubmit ? '生成图片 (Enter)' : '请输入画面描述')"
            @click="handleButtonClick"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted, getCurrentInstance } from 'vue'
import { getActivePinia } from 'pinia'
import { Sparkles } from 'lucide-vue-next'
import StudioSubmitButton from '@/components/common/StudioSubmitButton.vue'
import { getActiveModels } from '@/api/model'
import { useModelPreferencesStore } from '@/stores'
import type { BackendAiModel } from '@/interface/model'
import type { CreateImageGenerationParams } from '@/interface/image'
import {
  DEFAULT_IMAGE_UNIT_CREDIT_COST,
  readCachedImageUnitCreditCost,
  writeCachedImageUnitCreditCost,
} from '../utils/imageCreditCost'

defineOptions({
  name: 'ImageControlBar',
})

interface ImageModelOption {
  label: string
  value: string
  isDefault?: boolean
  creditCost?: number
}

const props = defineProps<{
  loading?: boolean
  unitCreditCost?: number
}>()

const emit = defineEmits<{
  'submit': [params: CreateImageGenerationParams]
  'stop': []
  'cost-change': [unitCreditCost: number]
}>()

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
  } catch (error) {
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
  loadModelOptions()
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

const handleKeydown = (e: KeyboardEvent) => {
  if (e.shiftKey) {
    return
  }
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

/**
 * 允许外部组件回填提示词与参数
 */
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

defineExpose({
  setFormValues,
  clearPrompt,
})
</script>

<style scoped lang="scss">
.image-control-bar-container {
  width: 100%;
  max-width: 960px;
  margin: 0 auto;
  padding: 0 28px 22px;
}

.control-bar-card {
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  border-radius: 16px;
  box-shadow: var(--erj-shadow-floating), var(--erj-highlight-inset);
  padding: 15px 18px 13px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  transition: border-color 0.2s var(--erj-ease-spring), box-shadow 0.2s var(--erj-ease-spring);
}

.control-bar-card:focus-within {
  border-color: var(--erj-accent);
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.1), var(--erj-shadow-floating);
}

.input-row {
  display: flex;
  align-items: flex-end;
  gap: 12px;
}

.prompt-textarea {
  flex: 1;
  border: none;
  outline: none;
  resize: none;
  font-size: 14px;
  line-height: 1.5;
  color: var(--erj-ink-primary);
  font-family: inherit;
  background: transparent;
}

.prompt-textarea::placeholder {
  color: var(--erj-ink-subtle);
}

.cost-skeleton-pill {
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 10px;
  border-radius: var(--erj-radius-full, 999px);
  font-size: 11.5px;
  font-weight: 500;
  color: var(--erj-ink-muted, #64748b);
  background: linear-gradient(90deg, #f1f5f9 25%, #e2e8f0 50%, #f1f5f9 75%);
  background-size: 200% 100%;
  animation: cost-shimmer 1.4s ease infinite;
}

@keyframes cost-shimmer {
  0% {
    background-position: 200% 0;
  }
  100% {
    background-position: -200% 0;
  }
}

.params-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: 4px;
  gap: 10px;
  flex-wrap: wrap;
}

.params-left {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.params-divider {
  width: 1px;
  height: 18px;
  background: var(--erj-border);
  flex-shrink: 0;
}

.count-segmented {
  display: inline-flex;
  align-items: center;
  height: 32px;
  padding: 2px;
  background: var(--erj-surface-code);
  border: 1px solid var(--erj-border);
  border-radius: 8px;
  gap: 2px;
}

.count-pill-btn {
  height: 26px;
  padding: 0 10px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--erj-ink-secondary);
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.15s ease;

  &:hover:not(:disabled) {
    color: var(--erj-ink-primary);
  }

  &.active {
    background: var(--erj-accent-soft);
    color: var(--erj-accent);
    font-weight: 600;
    box-shadow: 0 1px 2px rgba(15, 23, 42, 0.06);
  }

  &:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
}

.param-capsule {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 32px;
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  border-radius: 8px;
  padding: 0 10px;
  transition: all 0.18s ease;

  &:hover {
    border-color: var(--erj-border-strong);
    background: var(--erj-surface-code);
  }
}

.param-capsule-icon {
  color: var(--erj-accent);
  font-size: 13px;
}

.param-select {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--erj-ink-primary);

  :deep(.ant-select-selector) {
    padding: 0 !important;
    background: transparent !important;
    border: none !important;
    box-shadow: none !important;
    font-size: 12.5px;
  }

  :deep(.ant-select-selection-item) {
    padding-inline-end: 20px !important;
  }

  :deep(.ant-select-arrow) {
    inset-inline-end: 0;
    color: var(--erj-ink-subtle);
  }
}

.model-select {
  min-width: 158px;
  max-width: 220px;
}

.ratio-select {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  min-width: 58px;
}

.resolution-select {
  font-family: var(--erj-font-mono);
  min-width: 48px;
}

.quality-select {
  min-width: 84px;
}

.params-right {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-shrink: 0;
  margin-left: auto;
}

.cost-estimate {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 12.5px;
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  font-weight: 500;
  white-space: nowrap;
}
</style>
