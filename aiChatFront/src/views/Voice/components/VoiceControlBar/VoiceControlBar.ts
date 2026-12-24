import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { getActivePinia } from 'pinia'
import { message } from 'ant-design-vue'
import { getActiveModels } from '@/api/model'
import { useModelPreferencesStore } from '@/stores'
import type { BackendAiModel } from '@/interface/model'
import type { CreateTtsParams, VoiceInfo } from '@/interface/voice'
import {
  DEFAULT_FALLBACK_VOICES,
  DEFAULT_STT_MODEL_OPTIONS,
  DEFAULT_VOICE_MODEL_OPTIONS,
  DEFAULT_XFYUN_VOICES,
  type SttInputMethod,
  type SttModelOption,
  type VoiceControlBarCallbacks,
  type VoiceControlBarProps,
  type VoiceControlMode,
  type VoiceModelOption,
} from './VoiceControlBar.types'

/**
 * 语音工作台底部控制栏状态、模型联动、麦克风录音与文件上传逻辑
 */
export function useVoiceControlBar(
  props: VoiceControlBarProps,
  callbacks: VoiceControlBarCallbacks,
) {
  const currentMode = ref<VoiceControlMode>('tts')
  const textareaRef = ref<HTMLTextAreaElement | null>(null)

  // TTS 状态
  const ttsText = ref('')
  const ttsVoiceId = ref(props.initialVoiceId || 'zh-CN-XiaoxiaoNeural')
  const ttsSpeed = ref(1.0)
  const ttsLanguage = ref('zh')
  const ttsModel = ref('edge-tts')

  const voiceModelOptions = ref<VoiceModelOption[]>([...DEFAULT_VOICE_MODEL_OPTIONS])
  const sttModel = ref('xfyun-iat')
  const sttModelOptions = ref<SttModelOption[]>([...DEFAULT_STT_MODEL_OPTIONS])

  // STT 状态
  const sttMethod = ref<SttInputMethod>('record')
  const sttLanguage = ref('zh')
  const selectedFile = ref<File | null>(null)
  const fileInputRef = ref<HTMLInputElement | null>(null)

  // 录音状态
  const isRecording = ref(false)
  const recordingElapsed = ref(0)
  const recordedBlob = ref<Blob | null>(null)
  const recordedBlobUrl = ref('')
  let mediaRecorder: MediaRecorder | null = null
  let audioChunks: Blob[] = []
  let recordTimer: ReturnType<typeof setInterval> | null = null

  const effectiveVoices = computed<VoiceInfo[]>(() => {
    if (props.voices && props.voices.length > 0) {
      return props.voices
    }
    if (ttsModel.value === 'xfyun-tts' || ttsModel.value.startsWith('xfyun')) {
      return DEFAULT_XFYUN_VOICES
    }
    return DEFAULT_FALLBACK_VOICES
  })

  const groupedVoices = computed(() => {
    const groups: Record<string, VoiceInfo[]> = {}
    effectiveVoices.value.forEach((v) => {
      const cat =
        v.category ||
        (v.voice_id.includes('Neural')
          ? 'Edge 神经语音'
          : v.voice_id.startsWith('x4_') || v.voice_id.startsWith('ais')
            ? '科大讯飞高保真'
            : '通用音色')
      if (!groups[cat]) {
        groups[cat] = []
      }
      groups[cat].push(v)
    })
    return groups
  })

  const hasGroupedVoices = computed(() => Object.keys(groupedVoices.value).length > 1)

  const currentCost = computed(() => {
    if (currentMode.value === 'stt') {
      return sttModel.value === 'xfyun-iat' || sttModel.value.startsWith('xfyun') ? 1 : 20
    }
    return ttsModel.value === 'edge-tts' ||
      ttsModel.value === 'xfyun-tts' ||
      ttsModel.value.startsWith('xfyun')
      ? 1
      : props.unitCost || 20
  })

  const selectedVoiceInfo = computed(() =>
    effectiveVoices.value.find((v) => v.voice_id === ttsVoiceId.value),
  )

  const showVoiceTip = computed(
    () =>
      Boolean(selectedVoiceInfo.value?.category?.includes('纯正外语')) &&
      /[\u4e00-\u9fa5]/.test(ttsText.value),
  )

  const canSubmitTts = computed(
    () => ttsText.value.trim().length > 0 && Boolean(ttsVoiceId.value) && !props.loading,
  )

  const canSubmitStt = computed(() => {
    if (props.loading) return false
    return sttMethod.value === 'record' ? Boolean(recordedBlob.value) : Boolean(selectedFile.value)
  })

  watch(ttsModel, (newModel) => {
    if (newModel === 'edge-tts') {
      if (!ttsVoiceId.value || !ttsVoiceId.value.includes('Neural')) {
        ttsVoiceId.value = 'zh-CN-XiaoxiaoNeural'
      }
    } else if (newModel === 'xfyun-tts' || newModel.startsWith('xfyun')) {
      if (!ttsVoiceId.value || !DEFAULT_XFYUN_VOICES.some((v) => v.voice_id === ttsVoiceId.value)) {
        ttsVoiceId.value = 'x4_xiaoyan'
      }
    } else if (
      ttsVoiceId.value &&
      (ttsVoiceId.value.includes('Neural') ||
        DEFAULT_XFYUN_VOICES.some((v) => v.voice_id === ttsVoiceId.value))
    ) {
      ttsVoiceId.value = 'eve'
    }
    callbacks.onModelChange(newModel)
  })

  const activePinia = getActivePinia()
  const modelPreferencesStore = activePinia ? useModelPreferencesStore(activePinia) : null

  const loadActiveVoiceModels = async () => {
    try {
      const [res] = await Promise.all([
        getActiveModels({ category: 'voice' }),
        modelPreferencesStore ? modelPreferencesStore.loadPreferences() : Promise.resolve(),
      ])
      if (res && res.code === 0 && Array.isArray(res.data)) {
        const enabledByUser = (m: BackendAiModel) =>
          !modelPreferencesStore || modelPreferencesStore.isModelEnabled(m)

        const activeTts = res.data.filter(
          (m: BackendAiModel) =>
            m.isActive &&
            enabledByUser(m) &&
            m.modelId !== 'grok-stt' &&
            m.modelId !== 'xfyun-iat' &&
            !m.modelId.includes('stt') &&
            !m.modelId.includes('iat'),
        )
        if (activeTts.length > 0) {
          voiceModelOptions.value = activeTts.map((m: BackendAiModel) => ({
            label: m.shortName || m.modelName || m.modelId,
            value: m.modelId,
            isDefault: m.isDefault,
          }))
          if (!voiceModelOptions.value.some((opt) => opt.value === ttsModel.value)) {
            const defaultOpt =
              voiceModelOptions.value.find((opt) => opt.isDefault) || voiceModelOptions.value[0]
            if (defaultOpt) {
              ttsModel.value = defaultOpt.value
            }
          }
        }

        const activeStt = res.data.filter(
          (m: BackendAiModel) =>
            m.isActive &&
            enabledByUser(m) &&
            (m.modelId === 'grok-stt' ||
              m.modelId === 'xfyun-iat' ||
              m.modelId.includes('stt') ||
              m.modelId.includes('iat')),
        )
        if (activeStt.length > 0) {
          sttModelOptions.value = activeStt.map((m: BackendAiModel) => ({
            label: `${m.shortName || m.modelName || m.modelId} (${m.creditCost ?? (m.modelId === 'xfyun-iat' ? 1 : 20)} 积分)`,
            value: m.modelId,
            creditCost: m.creditCost,
          }))
          const firstStt = sttModelOptions.value[0]
          if (firstStt && !sttModelOptions.value.some((opt) => opt.value === sttModel.value)) {
            sttModel.value = firstStt.value
          }
        }
      }
    } catch {
      // 保持默认列表平稳运行
    }
  }

  if (modelPreferencesStore) {
    watch(
      () => modelPreferencesStore.disabledOtherModelIds,
      () => {
        if (!modelPreferencesStore.loaded) return
        void loadActiveVoiceModels()
      },
      { deep: true },
    )
  }

  const handleTtsSubmit = () => {
    const text = ttsText.value.trim()
    ttsText.value = ''
    callbacks.onSubmitTts({
      text,
      voiceId: ttsVoiceId.value,
      speed: ttsSpeed.value,
      language: ttsLanguage.value,
      model: ttsModel.value,
    })
  }

  const handleTtsEnter = () => {
    if (canSubmitTts.value) {
      handleTtsSubmit()
    }
  }

  const handleTtsButtonClick = () => {
    if (props.loading) {
      callbacks.onStop()
    } else if (canSubmitTts.value) {
      handleTtsSubmit()
    }
  }

  const resetRecording = () => {
    if (recordedBlobUrl.value) {
      URL.revokeObjectURL(recordedBlobUrl.value)
      recordedBlobUrl.value = ''
    }
    recordedBlob.value = null
    isRecording.value = false
    recordingElapsed.value = 0
  }

  const handleSttButtonClick = () => {
    if (props.loading) {
      callbacks.onStop()
      return
    }
    if (!canSubmitStt.value) return

    let audioData: File | Blob | null = null
    if (sttMethod.value === 'record' && recordedBlob.value) {
      audioData = new File([recordedBlob.value], `record_${Date.now()}.webm`, {
        type: 'audio/webm',
      })
      resetRecording()
    } else if (sttMethod.value === 'upload' && selectedFile.value) {
      audioData = selectedFile.value
      selectedFile.value = null
    }

    if (!audioData) return

    callbacks.onSubmitStt({
      file: audioData,
      language: sttLanguage.value,
      model: sttModel.value,
    })
  }

  const validateAndSetFile = (file: File) => {
    if (file.size > 50 * 1024 * 1024) {
      message.error('音频文件大小不能超过 50MB')
      return
    }
    selectedFile.value = file
  }

  const triggerFileSelect = () => {
    fileInputRef.value?.click()
  }

  const onFileChange = (e: Event) => {
    const target = e.target as HTMLInputElement
    if (target.files && target.files[0]) {
      validateAndSetFile(target.files[0])
    }
  }

  const onFileDrop = (e: DragEvent) => {
    if (e.dataTransfer?.files && e.dataTransfer.files[0]) {
      validateAndSetFile(e.dataTransfer.files[0])
    }
  }

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      audioChunks = []
      mediaRecorder = new MediaRecorder(stream)

      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          audioChunks.push(event.data)
        }
      }

      mediaRecorder.onstop = () => {
        const blob = new Blob(audioChunks, { type: 'audio/webm' })
        recordedBlob.value = blob
        if (recordedBlobUrl.value) {
          URL.revokeObjectURL(recordedBlobUrl.value)
        }
        recordedBlobUrl.value = URL.createObjectURL(blob)
        stream.getTracks().forEach((track) => track.stop())
      }

      mediaRecorder.start(200)
      isRecording.value = true
      recordingElapsed.value = 0
      recordTimer = setInterval(() => {
        recordingElapsed.value++
      }, 1000)
    } catch (err) {
      message.error('无法启用麦克风，请检查浏览器录音权限设置')
      console.error(err)
    }
  }

  const stopRecording = () => {
    if (mediaRecorder && isRecording.value) {
      mediaRecorder.stop()
      isRecording.value = false
      if (recordTimer) {
        clearInterval(recordTimer)
        recordTimer = null
      }
    }
  }

  const setTtsParams = (params: Partial<CreateTtsParams>) => {
    currentMode.value = 'tts'
    if (params.text) ttsText.value = params.text
    if (params.voiceId) ttsVoiceId.value = params.voiceId
    if (params.speed) ttsSpeed.value = params.speed
    if (params.language) ttsLanguage.value = params.language
    if (params.model) ttsModel.value = params.model
  }

  const clearText = () => {
    ttsText.value = ''
  }

  watch(
    () => props.voices,
    (newVoices) => {
      if (newVoices && newVoices.length > 0 && !ttsVoiceId.value) {
        ttsVoiceId.value = newVoices[0]?.voice_id || 'eve'
      }
    },
    { immediate: true },
  )

  onMounted(() => {
    void loadActiveVoiceModels()
  })

  onUnmounted(() => {
    if (recordTimer) clearInterval(recordTimer)
    if (recordedBlobUrl.value) URL.revokeObjectURL(recordedBlobUrl.value)
  })

  return {
    currentMode,
    textareaRef,
    ttsText,
    ttsVoiceId,
    ttsSpeed,
    ttsLanguage,
    ttsModel,
    voiceModelOptions,
    sttModel,
    sttModelOptions,
    sttMethod,
    sttLanguage,
    selectedFile,
    fileInputRef,
    isRecording,
    recordingElapsed,
    recordedBlob,
    recordedBlobUrl,
    effectiveVoices,
    groupedVoices,
    hasGroupedVoices,
    currentCost,
    showVoiceTip,
    canSubmitTts,
    canSubmitStt,
    handleTtsEnter,
    handleTtsButtonClick,
    handleSttButtonClick,
    triggerFileSelect,
    onFileChange,
    onFileDrop,
    startRecording,
    stopRecording,
    resetRecording,
    setTtsParams,
    clearText,
  }
}
