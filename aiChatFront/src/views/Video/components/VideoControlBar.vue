<template>
  <div class="video-control-bar-container">
    <div class="control-bar-card">
      <!-- 提示词输入与主要操作 -->
      <div class="input-row">
        <!-- 附带参考图预览胶囊 (如果用户上传或提供了参考图) -->
        <div v-if="referenceImageUrl" class="reference-image-chip">
          <img :src="resolveMediaUrl(referenceImageUrl)" alt="参考图" class="chip-thumb" />
          <span class="chip-label">参考图</span>
          <button
            type="button"
            class="chip-remove-btn"
            title="移除参考图"
            :disabled="props.loading"
            @click="handleRemoveImage"
          >
            <X :size="12" :stroke-width="1.9" />
          </button>
        </div>

        <textarea
          ref="textareaRef"
          v-model="promptText"
          class="prompt-textarea"
          placeholder="描述你想要生成的动态视频镜头..."
          :rows="2"
          :disabled="props.loading"
          @keydown.enter.exact.prevent="handleKeydown"
        />
      </div>

      <!-- 参数配置胶囊栏 -->
      <div class="params-row">
        <div class="params-left">
          <!-- 模型类型指示胶囊（自动根据是否有参考图切换 T2V / I2V） -->
          <div class="param-capsule model-capsule" :title="rawModelId">
            <Film class="param-capsule-icon" :size="13" :stroke-width="1.65" />
            <span class="model-name-text">{{ activeModelLabel }}</span>
            <span class="model-dot-sep" aria-hidden="true">·</span>
            <span class="model-badge-tag">{{ referenceImageUrl ? '图生视频' : '文生视频' }}</span>
          </div>

          <!-- 上传参考图按钮 -->
          <input
            ref="fileInputRef"
            type="file"
            accept="image/*"
            style="display: none;"
            @change="handleFileSelected"
          />

          <a-tooltip :title="referenceImageUrl ? '已设置参考图' : '上传参考图 (自动切换为图生视频)'">
            <button
              type="button"
              :class="['param-capsule', 'btn-capsule', { 'has-image': !!referenceImageUrl }]"
              :disabled="props.loading || uploadingImage"
              @click="triggerFileInput"
            >
              <Loader2 v-if="uploadingImage" class="param-capsule-icon is-spinning" :size="13" :stroke-width="1.8" />
              <ImagePlus v-else class="param-capsule-icon" :size="13" :stroke-width="1.65" />
              <span>{{ referenceImageUrl ? '更换参考图' : '添加参考图' }}</span>
            </button>
          </a-tooltip>

          <!-- 宽高比选择胶囊 -->
          <div class="param-capsule ratio-capsule">
            <a-select
              v-model:value="selectedAspectRatio"
              size="small"
              class="param-select ratio-select"
              :bordered="false"
              :dropdown-match-select-width="false"
              :dropdown-style="{ minWidth: '90px' }"
              :disabled="props.loading"
            >
              <a-select-option value="16:9">16:9 横屏</a-select-option>
              <a-select-option value="9:16">9:16 竖屏</a-select-option>
              <a-select-option value="1:1">1:1 方形</a-select-option>
            </a-select>
          </div>
        </div>

        <div class="params-right">
          <span class="credit-cost-text">单次 200 积分</span>
          <StudioSubmitButton
            shape="square"
            :active="canSubmit"
            :loading="props.loading"
            :supports-stop="false"
            :title="props.loading ? '视频生成中...' : (canSubmit ? '生成视频 (Enter)' : '请输入视频描述')"
            @click="handleSubmit"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue'
import { getActivePinia } from 'pinia'
import { getActiveModels } from '@/api/model'
import { useModelPreferencesStore } from '@/stores'
import type { BackendAiModel } from '@/interface/model'
import { message } from 'ant-design-vue'
import { Film, ImagePlus, Loader2, X } from 'lucide-vue-next'
import StudioSubmitButton from '@/components/common/StudioSubmitButton.vue'
import type { CreateVideoGenerationParams } from '@/interface/video'
import { uploadFiles } from '@/api/chat'
import { getApiBaseUrl } from '@/utils/common'

const props = defineProps<{
  loading?: boolean
}>()

const emit = defineEmits<{
  submit: [params: CreateVideoGenerationParams]
}>()

const promptText = ref('')
const referenceImageUrl = ref('')
const selectedAspectRatio = ref<'16:9' | '9:16' | '1:1'>('16:9')
const uploadingImage = ref(false)

const textareaRef = ref<HTMLTextAreaElement | null>(null)
const fileInputRef = ref<HTMLInputElement | null>(null)

const canSubmit = computed(() => {
  return promptText.value.trim().length > 0
})

const activeVideoModels = ref<BackendAiModel[]>([])
const activePinia = getActivePinia()
const modelPreferencesStore = activePinia ? useModelPreferencesStore(activePinia) : null

const loadActiveVideoModels = async () => {
  try {
    const [res] = await Promise.all([
      getActiveModels({ category: 'video' }),
      modelPreferencesStore ? modelPreferencesStore.loadPreferences() : Promise.resolve(),
    ])
    if (res && res.code === 0 && Array.isArray(res.data)) {
      activeVideoModels.value = res.data.filter(
        (m: BackendAiModel) =>
          m.isActive && (!modelPreferencesStore || modelPreferencesStore.isModelEnabled(m)),
      )
    }
  } catch (err) {
    // 静默降级保持默认
  }
}

if (modelPreferencesStore) {
  watch(
    () => modelPreferencesStore.disabledOtherModelIds,
    () => {
      if (!modelPreferencesStore.loaded) return
      void loadActiveVideoModels()
    },
    { deep: true },
  )
}

onMounted(() => {
  loadActiveVideoModels()
})

const rawModelId = computed(() => {
  const isImageMode = Boolean(referenceImageUrl.value)
  if (activeVideoModels.value.length > 0) {
    const matched = activeVideoModels.value.find(m =>
      isImageMode
        ? (m.modelId.includes('I2V') || m.modelName?.includes('图生'))
        : (m.modelId.includes('T2V') || m.modelName?.includes('文生'))
    )
    if (matched) {
      return matched.modelId.replace('Wan-AI/', '')
    }
  }
  return isImageMode ? 'Wan2.2-I2V-A14B' : 'Wan2.2-T2V-A14B'
})

const activeModelLabel = computed(() => {
  const raw = rawModelId.value
  if (/^Wan2\.2/i.test(raw)) return 'Wan 2.2'
  if (/^Wan2\.1/i.test(raw)) return 'Wan 2.1'
  return raw
})

const resolveMediaUrl = (url?: string | null): string => {
  if (!url) return ''
  if (url.startsWith('http://') || url.startsWith('https://')) {
    return url
  }
  const baseURL = getApiBaseUrl()
  if (!baseURL) {
    return url.startsWith('/') ? url : `/${url}`
  }
  return `${baseURL.replace(/\/+$/, '')}${url.startsWith('/') ? '' : '/'}${url}`
}

const triggerFileInput = () => {
  fileInputRef.value?.click()
}

const handleFileSelected = async (event: Event) => {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0]
  if (!file) return

  if (!file.type.startsWith('image/')) {
    message.warning('请选择图片格式文件')
    target.value = ''
    return
  }

  if (file.size > 10 * 1024 * 1024) {
    message.warning('参考图片大小不能超过 10MB')
    target.value = ''
    return
  }

  uploadingImage.value = true
  try {
    const res = await uploadFiles([file])
    if (res.data && res.data.length > 0 && res.data[0]?.url) {
      const uploadedUrl = res.data[0].url
      referenceImageUrl.value = uploadedUrl
      message.success('参考图上传成功，已切换至图生视频模式')
    } else {
      message.error('上传图片未返回有效地址')
    }
  } catch (error: any) {
    message.error(error.message || '上传参考图失败')
  } finally {
    uploadingImage.value = false
    target.value = ''
  }
}

const handleRemoveImage = () => {
  referenceImageUrl.value = ''
  message.info('已移除参考图，切换回文生视频模式')
}

const handleKeydown = () => {
  if (canSubmit.value && !props.loading) {
    handleSubmit()
  }
}

const handleSubmit = () => {
  const cleanPrompt = promptText.value.trim()
  if (!cleanPrompt || props.loading) return

  emit('submit', {
    prompt: cleanPrompt,
    image: referenceImageUrl.value || undefined,
    aspect_ratio: selectedAspectRatio.value,
  })
}

const clearPrompt = () => {
  promptText.value = ''
  referenceImageUrl.value = ''
}

const setFormValues = (values: Partial<CreateVideoGenerationParams>) => {
  if (values.prompt !== undefined) {
    promptText.value = values.prompt
  }
  if (values.image !== undefined) {
    referenceImageUrl.value = values.image
  }
  if (values.aspect_ratio && ['16:9', '9:16', '1:1'].includes(values.aspect_ratio)) {
    selectedAspectRatio.value = values.aspect_ratio as '16:9' | '9:16' | '1:1'
  }
}

defineExpose({
  clearPrompt,
  setFormValues,
  activeModelLabel,
})
</script>

<style scoped lang="scss">
.video-control-bar-container {
  width: 100%;
  max-width: 950px;
  margin: 0 auto;
  padding: 16px 28px 24px;
  box-sizing: border-box;
  font-family: var(--erj-font-body);
}

.control-bar-card {
  background: #ffffff;
  border: 1px solid #dbdfe4;
  border-radius: 16px;
  box-shadow: 0 8px 30px rgba(15, 23, 42, 0.06), 0 1px 2px rgba(15, 23, 42, 0.04);
  padding: 14px 16px 12px;
  min-height: 146px;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 12px;
  transition: border-color 0.2s ease, box-shadow 0.2s ease;

  &:focus-within {
    border-color: #cbd5e1;
  }
}

.input-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  position: relative;
  min-height: 68px;
  padding: 8px 12px;
  box-sizing: border-box;
  border: 1px solid #d5dae0;
  border-radius: 10px;
  background: #ffffff;
  transition: border-color 0.16s ease, box-shadow 0.16s ease;

  &:focus-within {
    border-color: #93c5fd;
    box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.09);
  }
}

.reference-image-chip {
  display: flex;
  align-items: center;
  gap: 6px;
  background: var(--erj-surface-subtle);
  border: 1px solid var(--erj-border);
  border-radius: var(--erj-radius-md);
  padding: 4px 8px 4px 4px;
  align-self: center;
  flex-shrink: 0;

  .chip-thumb {
    width: 32px;
    height: 32px;
    border-radius: 4px;
    object-fit: cover;
  }

  .chip-label {
    font-size: 12px;
    color: var(--erj-ink-secondary);
    font-weight: 500;
  }

  .chip-remove-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: transparent;
    border: none;
    color: var(--erj-ink-subtle);
    cursor: pointer;
    padding: 2px;
    border-radius: 4px;
    font-size: 11px;

    &:hover {
      color: var(--erj-coral);
      background: var(--erj-coral-soft);
    }
  }
}

.prompt-textarea {
  flex: 1;
  width: 100%;
  border: none;
  background: transparent;
  outline: none;
  resize: none;
  font-size: 14px;
  line-height: 1.5;
  color: var(--erj-ink-primary);
  padding: 4px 6px;
  font-family: inherit;

  &::placeholder {
    color: var(--erj-ink-subtle);
    font-size: 13.5px;
  }

  &:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
}

.params-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  padding-top: 2px;
}

.params-left {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}

.param-capsule {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  border-radius: 8px;
  padding: 0 11px;
  font-size: 12.5px;
  font-weight: 500;
  color: var(--erj-ink-primary);
  user-select: none;
  transition: all 0.15s ease;

  &.model-capsule {
    .model-name-text {
      font-family: var(--erj-font-body);
      font-size: 12.5px;
      font-weight: 600;
      color: var(--erj-ink-primary);
    }

    .model-dot-sep {
      color: var(--erj-ink-subtle);
    }

    .model-badge-tag {
      font-size: 12px;
      color: var(--erj-ink-secondary);
      font-weight: 500;
    }
  }

  &.btn-capsule {
    cursor: pointer;

    &:hover {
      background: var(--erj-surface-code);
      border-color: var(--erj-border-strong);
      color: var(--erj-ink-primary);
    }

    &.has-image {
      background: var(--erj-mint-soft);
      border-color: #a7f3d0;
      color: var(--erj-mint-ink);
    }
  }

  .param-capsule-icon {
    font-size: 13px;
    color: var(--erj-ink-secondary);
  }
}

.ratio-capsule {
  padding: 0 10px;
}

.param-select {
  &.ratio-select {
    min-width: 84px;
  }

  :deep(.ant-select-selector) {
    padding: 0 !important;
    font-size: 12.5px !important;
    font-weight: 500 !important;
    color: var(--erj-ink-primary) !important;
    border: none !important;
    box-shadow: none !important;
    background: transparent !important;
  }

  :deep(.ant-select-selection-item) {
    padding-inline-end: 18px !important;
  }

  :deep(.ant-select-arrow) {
    color: var(--erj-ink-subtle);
    inset-inline-end: 0;
  }
}

.params-right {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-left: auto;

  :deep(.submit-btn) {
    width: 40px;
    height: 32px;
    border-radius: 8px;
  }

  :deep(.submit-btn:not(.active):not(.loading)) {
    background: rgba(37, 99, 235, 0.64);
  }
}

.credit-cost-text {
  font-family: var(--erj-font-body);
  font-variant-numeric: tabular-nums;
  font-size: 12.5px;
  color: #64748b;
  font-weight: 500;
  white-space: nowrap;
}

.is-spinning {
  animation: video-lucide-spin 1s linear infinite;
}

@keyframes video-lucide-spin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}
</style>
