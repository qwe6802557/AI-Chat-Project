import { computed, onMounted, ref, watch } from 'vue'
import { getActivePinia } from 'pinia'
import { message } from 'ant-design-vue'
import { uploadFiles } from '@/api/chat'
import { getActiveModels } from '@/api/model'
import type { BackendAiModel } from '@/interface/model'
import type { CreateVideoGenerationParams } from '@/interface/video'
import { useModelPreferencesStore } from '@/stores'
import { getApiBaseUrl } from '@/utils/common'

/** 视频生成控制栏 Props */
export interface VideoControlBarProps {
  loading?: boolean
}

/** 视频生成控制栏事件发射器 */
export interface VideoControlBarEmit {
  (e: 'submit', params: CreateVideoGenerationParams): void
}

/** 视频生成控制栏模型匹配、参考图上传与参数表单逻辑 */
export function useVideoControlBar(
  props: VideoControlBarProps,
  emit: VideoControlBarEmit,
) {
  const promptText = ref('')
  const referenceImageUrl = ref('')
  const selectedAspectRatio = ref<'16:9' | '9:16' | '1:1'>('16:9')
  const uploadingImage = ref(false)

  const textareaRef = ref<HTMLTextAreaElement | null>(null)
  const fileInputRef = ref<HTMLInputElement | null>(null)

  const canSubmit = computed(() => promptText.value.trim().length > 0)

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
    } catch {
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
    void loadActiveVideoModels()
  })

  const rawModelId = computed(() => {
    const isImageMode = Boolean(referenceImageUrl.value)
    if (activeVideoModels.value.length > 0) {
      const matched = activeVideoModels.value.find((m) =>
        isImageMode
          ? m.modelId.includes('I2V') || m.modelName?.includes('图生')
          : m.modelId.includes('T2V') || m.modelName?.includes('文生'),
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
        referenceImageUrl.value = res.data[0].url
        message.success('参考图上传成功，已切换至图生视频模式')
      } else {
        message.error('上传图片未返回有效地址')
      }
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.message : '上传参考图失败'
      message.error(detail)
    } finally {
      uploadingImage.value = false
      target.value = ''
    }
  }

  const handleRemoveImage = () => {
    referenceImageUrl.value = ''
    message.info('已移除参考图，切换回文生视频模式')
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

  const handleKeydown = () => {
    if (canSubmit.value && !props.loading) {
      handleSubmit()
    }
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

  return {
    promptText,
    referenceImageUrl,
    selectedAspectRatio,
    uploadingImage,
    textareaRef,
    fileInputRef,
    canSubmit,
    rawModelId,
    activeModelLabel,
    resolveMediaUrl,
    triggerFileInput,
    handleFileSelected,
    handleRemoveImage,
    handleKeydown,
    handleSubmit,
    clearPrompt,
    setFormValues,
  }
}
