<template>
  <div class="voice-control-bar-container">
    <div class="control-bar-card">
      <!-- 顶部模式切换与积分状态行 -->
      <div class="mode-header-row">
        <div class="mode-capsules">
          <button
            type="button"
            class="mode-pill-btn capsule-btn"
            :class="{ active: currentMode === 'tts' }"
            @click="currentMode = 'tts'"
          >
            <span class="mode-dot" aria-hidden="true" />
            <span>合成语音 (TTS)</span>
          </button>
          <button
            type="button"
            class="mode-pill-btn capsule-btn"
            :class="{ active: currentMode === 'stt' }"
            @click="currentMode = 'stt'"
          >
            <span class="mode-dot" aria-hidden="true" />
            <span>识别语音 (STT)</span>
          </button>
        </div>

        <div class="header-right-hint">
          <span class="cost-estimate">
            每次消耗 {{ currentCost }} 积分（失败返还）
          </span>
        </div>
      </div>

      <!-- TTS 模式：输入行 + 极简无框参数行 -->
      <template v-if="currentMode === 'tts'">
        <div class="input-row">
          <textarea
            ref="textareaRef"
            v-model="ttsText"
            class="voice-textarea"
            placeholder="输入要合成语音的文本内容（支持中英文，最长 2000 字）..."
            :rows="2"
            :maxlength="2000"
            :disabled="props.loading"
            @keydown.enter.prevent="handleTtsEnter"
          />
          <StudioSubmitButton
            shape="circle"
            :active="canSubmitTts"
            :loading="props.loading"
            :title="props.loading ? '停止生成' : (canSubmitTts ? '合成语音 (Enter)' : '请输入文本内容')"
            @click="handleTtsButtonClick"
          />
        </div>

        <!-- 纯外语发音人输入中文时的友好提示 -->
        <div v-if="showVoiceTip" class="voice-foreign-tip-row">
          <Info class="tip-icon" :size="14" :stroke-width="1.7" />
          <span>提示：当前发音人属于纯外语模型，朗读中文将由系统自动调度晓晓（中文普通话）平滑发音</span>
        </div>

        <div class="params-row">
          <div class="params-left">
            <!-- 音色选择 -->
            <div class="param-inline voice-select-wrapper">
              <span class="param-label">声音:</span>
              <a-select
                v-model:value="ttsVoiceId"
                size="small"
                class="param-select voice-select"
                :bordered="false"
                :dropdown-match-select-width="260"
                :disabled="props.loading"
              >
                <template v-if="hasGroupedVoices">
                  <a-select-opt-group
                    v-for="(groupList, groupName) in groupedVoices"
                    :key="groupName"
                    :label="groupName"
                  >
                    <a-select-option
                      v-for="v in groupList"
                      :key="v.voice_id"
                      :value="v.voice_id"
                    >
                      {{ formatVoiceOptionLabel(v) }}
                    </a-select-option>
                  </a-select-opt-group>
                </template>
                <template v-else>
                  <a-select-option
                    v-for="v in effectiveVoices"
                    :key="v.voice_id"
                    :value="v.voice_id"
                  >
                    {{ formatVoiceOptionLabel(v) }}
                  </a-select-option>
                </template>
              </a-select>
            </div>

            <!-- 语速选择 -->
            <div class="param-inline">
              <span class="param-label">语速:</span>
              <a-select
                v-model:value="ttsSpeed"
                size="small"
                class="param-select speed-select"
                :bordered="false"
                :dropdown-match-select-width="false"
                :disabled="props.loading"
              >
                <a-select-option :value="0.75">0.75x</a-select-option>
                <a-select-option :value="1.0">1.0x</a-select-option>
                <a-select-option :value="1.25">1.25x</a-select-option>
                <a-select-option :value="1.5">1.5x</a-select-option>
              </a-select>
            </div>

            <!-- 语言选择 -->
            <div class="param-inline">
              <span class="param-label">语言:</span>
              <a-select
                v-model:value="ttsLanguage"
                size="small"
                class="param-select lang-select"
                :bordered="false"
                :dropdown-match-select-width="false"
                :disabled="props.loading"
              >
                <a-select-option value="zh">中文</a-select-option>
                <a-select-option value="en">English</a-select-option>
              </a-select>
            </div>

            <!-- 模型选择 -->
            <div class="param-inline model-select-wrapper">
              <span class="param-label">模型:</span>
              <a-select
                v-model:value="ttsModel"
                size="small"
                class="param-select model-select"
                :bordered="false"
                :dropdown-match-select-width="220"
                :disabled="props.loading"
              >
                <a-select-option
                  v-for="opt in voiceModelOptions"
                  :key="opt.value"
                  :value="opt.value"
                >
                  {{ opt.label }}
                </a-select-option>
              </a-select>
            </div>
          </div>

          <div class="params-right">
            <span class="char-count-text">{{ ttsText.length }} / 2000</span>
          </div>
        </div>
      </template>

      <!-- STT 模式：录音/上传展示区 + 参数行 -->
      <template v-else>
        <div class="stt-content-row stt-panel">
          <!-- 麦克风录音子区域 -->
          <div v-if="sttMethod === 'record'" class="record-area">
            <div v-if="!isRecording && !recordedBlob" class="record-idle">
              <button type="button" class="mic-round-btn mic-circle-btn" @click="startRecording" :disabled="props.loading">
                <Mic :size="16" :stroke-width="1.8" />
              </button>
              <span class="record-hint">点击麦克风开始录音</span>
            </div>

            <div v-else-if="isRecording" class="record-active">
              <span class="pulse-indicator"></span>
              <button type="button" class="mic-stop-btn" @click="stopRecording">
                <span class="stop-box"></span>
              </button>
              <div class="record-active-meta">
                <span class="live-timer">录音中 · {{ formatRecordingTime(recordingElapsed) }}</span>
                <span class="click-stop-hint">点击红色按钮完成录制</span>
              </div>
            </div>

            <div v-else-if="recordedBlob" class="record-preview">
              <audio :src="recordedBlobUrl" controls class="stt-preview-audio" />
              <button type="button" class="re-record-pill" @click="resetRecording" :disabled="props.loading">
                <RotateCw :size="12" :stroke-width="1.7" />
                <span>重录</span>
              </button>
            </div>
          </div>

          <!-- 本地文件上传子区域 -->
          <div v-else class="upload-area">
            <input
              ref="fileInputRef"
              type="file"
              accept="audio/mp3,audio/wav,audio/m4a,audio/webm,audio/ogg,.mp3,.wav,.m4a,.webm,.ogg"
              class="hidden-file-input"
              @change="onFileChange"
            />

            <div
              v-if="!selectedFile"
              class="file-drop-card"
              @click="triggerFileSelect"
              @dragover.prevent
              @drop.prevent="onFileDrop"
            >
              <Inbox class="upload-icon" :size="18" :stroke-width="1.6" />
              <span class="upload-main-text">点击或将音频文件拖拽至此处</span>
              <span class="upload-sub-text">支持 MP3、WAV、M4A、WEBM 等格式，单个文件不超过 50MB</span>
            </div>

            <div v-else class="file-chosen-pill">
              <FileCheck2 class="file-icon" :size="14" :stroke-width="1.7" />
              <span class="file-name">{{ selectedFile.name }}</span>
              <span class="file-size">({{ formatFileSize(selectedFile.size) }})</span>
              <button type="button" class="remove-file-btn" @click="selectedFile = null" :disabled="props.loading">
                ×
              </button>
            </div>
          </div>

          <!-- STT 发送按钮 -->
          <StudioSubmitButton
            shape="circle"
            :active="canSubmitStt"
            :loading="props.loading"
            :title="props.loading ? '停止转写' : (canSubmitStt ? '开始识别转写' : '请录音或上传音频')"
            @click="handleSttButtonClick"
          />
        </div>

        <div class="params-row">
          <div class="params-left">
            <!-- 录音 / 上传方式胶囊 -->
            <div class="param-capsule action-capsule">
              <button
                type="button"
                class="capsule-sub-btn"
                :class="{ selected: sttMethod === 'record' }"
                @click="sttMethod = 'record'"
              >
                <Mic :size="12" :stroke-width="1.7" />
                <span>录音</span>
              </button>
              <button
                type="button"
                class="capsule-sub-btn"
                :class="{ selected: sttMethod === 'upload' }"
                @click="sttMethod = 'upload'"
              >
                <Upload :size="12" :stroke-width="1.7" />
                <span>上传</span>
              </button>
            </div>

            <!-- 识别语言 -->
            <div class="param-capsule">
              <a-select
                v-model:value="sttLanguage"
                size="small"
                class="param-select lang-select"
                :bordered="false"
                :dropdown-match-select-width="false"
                :disabled="props.loading"
              >
                <a-select-option value="zh">中文</a-select-option>
                <a-select-option value="en">English</a-select-option>
              </a-select>
            </div>

            <!-- 识别模型 -->
            <div class="param-capsule model-select-wrapper">
              <Zap class="param-capsule-icon" :size="13" :stroke-width="1.7" />
              <a-select
                v-model:value="sttModel"
                size="small"
                class="param-select model-select"
                :bordered="false"
                :dropdown-match-select-width="false"
                :disabled="props.loading"
              >
                <a-select-option
                  v-for="opt in sttModelOptions"
                  :key="opt.value"
                  :value="opt.value"
                >
                  {{ opt.label }}
                </a-select-option>
              </a-select>
            </div>
          </div>

          <div class="params-right">
            <span class="stt-status-label">{{ sttMethod === 'record' ? '麦克风模式' : '文件模式' }}</span>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { getActiveModels } from '@/api/model'
import { getActivePinia } from 'pinia'
import { useModelPreferencesStore } from '@/stores'
import type { BackendAiModel } from '@/interface/model'
import {
  Mic,
  Zap,
  Upload,
  Inbox,
  FileCheck2,
  RotateCw,
  Info,
} from 'lucide-vue-next'
import { message } from 'ant-design-vue'
import StudioSubmitButton from '@/components/common/StudioSubmitButton.vue'
import type { VoiceInfo, CreateTtsParams } from '@/interface/voice'

defineOptions({
  name: 'VoiceControlBar',
})


const DEFAULT_FALLBACK_VOICES: VoiceInfo[] = [
  // 中文普通话 (精品)
  { voice_id: 'zh-CN-XiaoxiaoNeural', name: '晓晓 (女声·温柔亲切)', language: 'zh-CN', category: '中文普通话 (精品)' },
  { voice_id: 'zh-CN-YunxiNeural', name: '云希 (男声·阳光沉稳)', language: 'zh-CN', category: '中文普通话 (精品)' },
  { voice_id: 'zh-CN-YunjianNeural', name: '云健 (男声·深沉浑厚)', language: 'zh-CN', category: '中文普通话 (精品)' },
  { voice_id: 'zh-CN-XiaoyiNeural', name: '晓伊 (女声·活泼生活)', language: 'zh-CN', category: '中文普通话 (精品)' },
  { voice_id: 'zh-CN-YunyangNeural', name: '云扬 (男声·专业严肃)', language: 'zh-CN', category: '中文普通话 (精品)' },
  { voice_id: 'zh-CN-YunxiaNeural', name: '云夏 (男声·清澈少年)', language: 'zh-CN', category: '中文普通话 (精品)' },

  // 中文方言 / 地方语言
  { voice_id: 'zh-CN-liaoning-XiaobeiNeural', name: '晓北 (辽宁女声·幽默风趣)', language: 'zh-CN-liaoning', category: '中文方言 / 地方语言' },
  { voice_id: 'zh-CN-shaanxi-XiaoniNeural', name: '晓妮 (陕西女声·质朴地道)', language: 'zh-CN-shaanxi', category: '中文方言 / 地方语言' },
  { voice_id: 'zh-HK-HiuMaanNeural', name: '晓曼 (粤语女声·纯正自然)', language: 'zh-HK', category: '中文方言 / 地方语言' },
  { voice_id: 'zh-HK-HiuGaaiNeural', name: '晓佳 (粤语女声·亲和日常)', language: 'zh-HK', category: '中文方言 / 地方语言' },
  { voice_id: 'zh-HK-WanLungNeural', name: '云龙 (粤语男声·沉稳儒雅)', language: 'zh-HK', category: '中文方言 / 地方语言' },
  { voice_id: 'zh-TW-HsiaoChenNeural', name: '晓臻 (台湾国语·温柔清新)', language: 'zh-TW', category: '中文方言 / 地方语言' },
  { voice_id: 'zh-TW-HsiaoYuNeural', name: '晓雨 (台湾国语·知性亲切)', language: 'zh-TW', category: '中文方言 / 地方语言' },
  { voice_id: 'zh-TW-YunJheNeural', name: '云哲 (台湾男声·知性自然)', language: 'zh-TW', category: '中文方言 / 地方语言' },

  // 国际多语种 (支持中英文跨语言)
  { voice_id: 'en-US-AvaMultilingualNeural', name: 'Ava (美式女声·多语种支持)', language: 'en-US', category: '国际多语种 (支持中英文跨语言)' },
  { voice_id: 'en-US-AndrewMultilingualNeural', name: 'Andrew (美式男声·多语种支持)', language: 'en-US', category: '国际多语种 (支持中英文跨语言)' },
  { voice_id: 'en-US-EmmaMultilingualNeural', name: 'Emma (美式女声·自然亲和)', language: 'en-US', category: '国际多语种 (支持中英文跨语言)' },
  { voice_id: 'en-US-BrianMultilingualNeural', name: 'Brian (美式男声·随和自然)', language: 'en-US', category: '国际多语种 (支持中英文跨语言)' },
  { voice_id: 'de-DE-SeraphinaMultilingualNeural', name: 'Seraphina (德文女声·多语种支持)', language: 'de-DE', category: '国际多语种 (支持中英文跨语言)' },
  { voice_id: 'de-DE-FlorianMultilingualNeural', name: 'Florian (德文男声·多语种支持)', language: 'de-DE', category: '国际多语种 (支持中英文跨语言)' },
  { voice_id: 'fr-FR-VivienneMultilingualNeural', name: 'Vivienne (法文女声·多语种支持)', language: 'fr-FR', category: '国际多语种 (支持中英文跨语言)' },
  { voice_id: 'fr-FR-RemyMultilingualNeural', name: 'Remy (法文男声·多语种支持)', language: 'fr-FR', category: '国际多语种 (支持中英文跨语言)' },
  { voice_id: 'ko-KR-HyunsuMultilingualNeural', name: 'Hyunsu (韩文男声·多语种支持)', language: 'ko-KR', category: '国际多语种 (支持中英文跨语言)' },
  { voice_id: 'it-IT-GiuseppeMultilingualNeural', name: 'Giuseppe (意文男声·多语种支持)', language: 'it-IT', category: '国际多语种 (支持中英文跨语言)' },
  { voice_id: 'ja-JP-NanamiNeural', name: '七海 (日文女声·Nanami)', language: 'ja-JP', category: '国际多语种 (支持中英文跨语言)' },
  { voice_id: 'ja-JP-KeitaNeural', name: '圭太 (日文男声·Keita)', language: 'ja-JP', category: '国际多语种 (支持中英文跨语言)' },

  // 纯正外语 (建议输入对应语种)
  { voice_id: 'en-US-JennyNeural', name: 'Jenny (美式女声·纯正英文)', language: 'en-US', category: '纯正外语 (建议输入对应语种)' },
  { voice_id: 'en-US-GuyNeural', name: 'Guy (美式男声·纯正英文)', language: 'en-US', category: '纯正外语 (建议输入对应语种)' },
  { voice_id: 'en-GB-SoniaNeural', name: 'Sonia (英式女声·纯正英伦)', language: 'en-GB', category: '纯正外语 (建议输入对应语种)' },
  { voice_id: 'ko-KR-SunHiNeural', name: '善姬 (韩文女声·标准韩语)', language: 'ko-KR', category: '纯正外语 (建议输入对应语种)' },
  { voice_id: 'ru-RU-SvetlanaNeural', name: 'Svetlana (俄文女声·流畅纯正)', language: 'ru-RU', category: '纯正外语 (建议输入对应语种)' },
]

const DEFAULT_XFYUN_VOICES: VoiceInfo[] = [
  { voice_id: 'x4_xiaoyan', name: '小燕 (女声·标准普通话·亲切甜美)', language: 'zh-CN', gender: 'Female', category: '科大讯飞高保真' },
  { voice_id: 'x4_yezi', name: '小露 (女声·知性主播·温和自然)', language: 'zh-CN', gender: 'Female', category: '科大讯飞高保真' },
  { voice_id: 'aisjiuxu', name: '许久 (男声·磁性低沉·沉稳儒雅)', language: 'zh-CN', gender: 'Male', category: '科大讯飞高保真' },
  { voice_id: 'aisjinger', name: '小婧 (女声·亲和助理·灵动清脆)', language: 'zh-CN', gender: 'Female', category: '科大讯飞高保真' },
  { voice_id: 'aisbabyxu', name: '许小宝 (童声·天真活泼·可爱萌系)', language: 'zh-CN', gender: 'Child', category: '科大讯飞高保真' },
]

const props = withDefaults(
  defineProps<{
    loading?: boolean
    unitCost?: number
    voices: VoiceInfo[]
    initialVoiceId?: string
  }>(),
  {
    loading: false,
    unitCost: 20,
    initialVoiceId: 'zh-CN-XiaoxiaoNeural',
  },
)

const emit = defineEmits<{
  'submit-tts': [params: CreateTtsParams]
  'submit-stt': [payload: { file: File | Blob; language: string; model: string }]
  'model-change': [model: string]
  'stop': []
}>()

const RAW_VOICE_ZH_DESCRIPTORS: Record<string, string> = {
  eve: 'Eve · 自然女声',
  ara: 'Ara · 温暖女声',
  rex: 'Rex · 沉稳男声',
  sal: 'Sal · 磁性男声',
  leo: 'Leo · 清晰男声',
  una: 'Una · 温柔女声',
}

const formatVoiceOptionLabel = (voice: VoiceInfo): string => {
  if (/[\u4e00-\u9fa5]/.test(voice.name)) {
    return voice.name
  }
  const key = voice.voice_id.toLowerCase()
  return RAW_VOICE_ZH_DESCRIPTORS[key] || voice.name
}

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
    const cat = v.category || (v.voice_id.includes('Neural') ? 'Edge 神经语音' : v.voice_id.startsWith('x4_') || v.voice_id.startsWith('ais') ? '科大讯飞高保真' : '通用音色')
    if (!groups[cat]) {
      groups[cat] = []
    }
    groups[cat].push(v)
  })
  return groups
})

const hasGroupedVoices = computed(() => {
  return Object.keys(groupedVoices.value).length > 1
})

const currentMode = ref<'tts' | 'stt'>('tts')
const textareaRef = ref<HTMLTextAreaElement | null>(null)

// TTS 状态
const ttsText = ref('')
const ttsVoiceId = ref(props.initialVoiceId || 'zh-CN-XiaoxiaoNeural')
const ttsSpeed = ref(1.0)
const ttsLanguage = ref('zh')
const ttsModel = ref('edge-tts')

const currentCost = computed(() => {
  if (currentMode.value === 'stt') {
    return (sttModel.value === 'xfyun-iat' || sttModel.value.startsWith('xfyun')) ? 1 : 20
  }
  return (ttsModel.value === 'edge-tts' || ttsModel.value === 'xfyun-tts' || ttsModel.value.startsWith('xfyun')) ? 1 : (props.unitCost || 20)
})

const selectedVoiceInfo = computed(() => {
  return effectiveVoices.value.find((v) => v.voice_id === ttsVoiceId.value)
})

const isPureForeignVoice = computed(() => {
  return Boolean(selectedVoiceInfo.value?.category?.includes('纯正外语'))
})

const hasChineseInText = computed(() => {
  return /[\u4e00-\u9fa5]/.test(ttsText.value)
})

const showVoiceTip = computed(() => {
  return isPureForeignVoice.value && hasChineseInText.value
})

interface VoiceModelOption {
  label: string
  value: string
  isDefault?: boolean
}

const voiceModelOptions = ref<VoiceModelOption[]>([
  { label: '微软 Edge 神经语音 (Edge-TTS)', value: 'edge-tts', isDefault: true },
  { label: '科大讯飞高保真语音 (xfyun-tts)', value: 'xfyun-tts' },
  { label: 'grok-voice-think-fast-1.0', value: 'grok-voice-think-fast-1.0' },
  { label: 'grok-voice-think-fast-2.0', value: 'grok-voice-think-fast-2.0' },
  { label: 'grok-voice-latest', value: 'grok-voice-latest' },
])

interface SttModelOption {
  label: string
  value: string
  creditCost?: number
}

const sttModel = ref('xfyun-iat')
const sttModelOptions = ref<SttModelOption[]>([
  { label: '科大讯飞语音听写 (1 积分)', value: 'xfyun-iat', creditCost: 1 },
  { label: 'Grok 语音识别 (20 积分)', value: 'grok-stt', creditCost: 20 },
])

watch(ttsModel, (newModel) => {
  if (newModel === 'edge-tts') {
    if (!ttsVoiceId.value || !ttsVoiceId.value.includes('Neural')) {
      ttsVoiceId.value = 'zh-CN-XiaoxiaoNeural'
    }
  } else if (newModel === 'xfyun-tts' || newModel.startsWith('xfyun')) {
    if (!ttsVoiceId.value || !DEFAULT_XFYUN_VOICES.some(v => v.voice_id === ttsVoiceId.value)) {
      ttsVoiceId.value = 'x4_xiaoyan'
    }
  } else {
    if (ttsVoiceId.value && (ttsVoiceId.value.includes('Neural') || DEFAULT_XFYUN_VOICES.some(v => v.voice_id === ttsVoiceId.value))) {
      ttsVoiceId.value = 'eve'
    }
  }
  emit('model-change', newModel)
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
        if (!voiceModelOptions.value.some(opt => opt.value === ttsModel.value)) {
          const defaultOpt = voiceModelOptions.value.find(opt => opt.isDefault) || voiceModelOptions.value[0]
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
        if (firstStt && !sttModelOptions.value.some(opt => opt.value === sttModel.value)) {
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

onMounted(() => {
  loadActiveVoiceModels()
})

// STT 状态
const sttMethod = ref<'record' | 'upload'>('record')
const sttLanguage = ref('zh')
const selectedFile = ref<File | null>(null)
const fileInputRef = ref<HTMLInputElement | null>(null)

// 录音状态
const isRecording = ref(false)
const recordingElapsed = ref(0)
const recordedBlob = ref<Blob | null>(null)
const recordedBlobUrl = ref<string>('')
let mediaRecorder: MediaRecorder | null = null
let audioChunks: Blob[] = []
let recordTimer: ReturnType<typeof setInterval> | null = null

const canSubmitTts = computed(() => {
  return ttsText.value.trim().length > 0 && !!ttsVoiceId.value && !props.loading
})

const canSubmitStt = computed(() => {
  if (props.loading) return false
  if (sttMethod.value === 'record') {
    return !!recordedBlob.value
  }
  return !!selectedFile.value
})

const handleTtsEnter = () => {
  if (canSubmitTts.value) {
    handleTtsSubmit()
  }
}

const handleTtsButtonClick = () => {
  if (props.loading) {
    emit('stop')
  } else if (canSubmitTts.value) {
    handleTtsSubmit()
  }
}

const handleTtsSubmit = () => {
  const text = ttsText.value.trim()
  ttsText.value = ''
  emit('submit-tts', {
    text,
    voiceId: ttsVoiceId.value,
    speed: ttsSpeed.value,
    language: ttsLanguage.value,
    model: ttsModel.value,
  })
}

const handleSttButtonClick = () => {
  if (props.loading) {
    emit('stop')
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

  emit('submit-stt', {
    file: audioData,
    language: sttLanguage.value,
    model: sttModel.value,
  })
}

// 触发文件选择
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

const validateAndSetFile = (file: File) => {
  if (file.size > 50 * 1024 * 1024) {
    message.error('音频文件大小不能超过 50MB')
    return
  }
  selectedFile.value = file
}

// 麦克风录音逻辑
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

const resetRecording = () => {
  if (recordedBlobUrl.value) {
    URL.revokeObjectURL(recordedBlobUrl.value)
    recordedBlobUrl.value = ''
  }
  recordedBlob.value = null
  isRecording.value = false
  recordingElapsed.value = 0
}

const formatRecordingTime = (sec: number): string => {
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
}

const formatFileSize = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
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

defineExpose({
  setTtsParams,
  clearText,
})

watch(
  () => props.voices,
  (newVoices) => {
    if (newVoices && newVoices.length > 0 && !ttsVoiceId.value) {
      ttsVoiceId.value = newVoices[0]?.voice_id || 'eve'
    }
  },
  { immediate: true },
)

onUnmounted(() => {
  if (recordTimer) clearInterval(recordTimer)
  if (recordedBlobUrl.value) URL.revokeObjectURL(recordedBlobUrl.value)
})
</script>

<style scoped lang="scss">
.voice-control-bar-container {
  width: 100%;
  max-width: 868px;
  margin: 0 auto;
  padding: 16px 28px 24px;
  box-sizing: border-box;
}

.control-bar-card {
  background: #ffffff;
  border: 1px solid #dfe3e8;
  border-radius: 16px;
  padding: 12px 16px;
  box-shadow: 0 8px 30px rgba(15, 23, 42, 0.06), 0 1px 2px rgba(15, 23, 42, 0.04);
  transition: border-color 0.2s var(--erj-ease-spring), box-shadow 0.2s var(--erj-ease-spring);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.control-bar-card:focus-within {
  border-color: #cbd5e1;
}

.mode-header-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;

  .mode-capsules {
    display: inline-flex;
    gap: 2px;
    background: var(--erj-surface-subtle);
    border-radius: 8px;
    padding: 3px;

    .mode-pill-btn {
      border: none;
      background: transparent;
      border-radius: 6px;
      padding: 5px 12px;
      font-family: inherit;
      font-size: 12.5px;
      font-weight: 500;
      color: var(--erj-ink-secondary);
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      transition: all 0.18s ease;

      .mode-dot {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: #cbd5e1;
        transition: background-color 0.18s ease, box-shadow 0.18s ease;
      }

      .pill-icon {
        flex-shrink: 0;
      }

      &:hover {
        color: var(--erj-ink-primary);
      }

      &.active {
        background: var(--erj-surface);
        color: var(--erj-ink-primary);
        font-weight: 600;
        box-shadow: 0 1px 3px rgba(15, 23, 42, 0.08);

        .mode-dot {
          background: var(--erj-accent);
          box-shadow: 0 0 0 2.5px rgba(37, 99, 235, 0.18);
        }

        .pill-icon {
          color: var(--erj-accent);
        }
      }
    }
  }

  .header-right-hint {
    display: flex;
    align-items: center;

    .cost-estimate {
      font-family: var(--erj-font-body);
      font-variant-numeric: tabular-nums;
      font-size: 12px;
      color: #64748b;
      font-weight: 500;
    }
  }
}

.input-row {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 58px;
  padding: 8px 12px 8px 14px;
  box-sizing: border-box;
  border: 1px solid #d5dae0;
  border-radius: 10px;
  background: #ffffff;
  transition: border-color 0.16s ease, box-shadow 0.16s ease;

  &:focus-within {
    border-color: #93c5fd;
    box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.09);
  }

  :deep(.submit-btn:not(.active):not(.loading):not(.stop-mode)) {
    background: rgba(37, 99, 235, 0.64);
  }
}

.voice-textarea {
  flex: 1;
  border: none;
  outline: none;
  resize: none;
  font-size: 14px;
  line-height: 1.5;
  color: var(--erj-ink-primary);
  font-family: inherit;
  background: transparent;

  &::placeholder {
    color: var(--erj-ink-subtle);
  }
}

.params-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: 2px;
  gap: 10px;
}

.params-left {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: nowrap;
  min-width: 0;

  @media (max-width: 768px) {
    flex-wrap: wrap;
  }
}

.param-inline {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 30px;
  padding: 0 10px;
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  border-radius: 8px;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
  transition: border-color 0.16s ease, box-shadow 0.16s ease;

  &:hover {
    border-color: var(--erj-border-strong);
  }

  .param-label {
    font-size: 12px;
    color: var(--erj-ink-muted);
    white-space: nowrap;
  }
}

.param-capsule {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 28px;
  background: var(--erj-surface-subtle);
  border: 1px solid var(--erj-border);
  border-radius: var(--erj-radius-sm);
  padding: 0 8px;
  transition: all 0.2s ease;

  &:hover {
    border-color: var(--erj-border-strong);
    background: var(--erj-surface);
  }

  .param-capsule-icon {
    color: var(--erj-accent);
    font-size: 13px;
  }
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
    color: var(--erj-ink-primary);
  }

  :deep(.ant-select-selection-item) {
    padding-inline-end: 16px !important;
  }

  :deep(.ant-select-arrow) {
    inset-inline-end: 0;
    color: var(--erj-ink-subtle);
  }
}

.voice-select {
  min-width: 112px;
  max-width: 164px;
}

.speed-select {
  font-family: var(--erj-font-body);
  font-variant-numeric: tabular-nums;
  width: 48px;
}

.lang-select {
  width: 52px;
}

.model-select {
  min-width: 150px;
  max-width: 212px;
}

.stt-model-name {
  font-size: 12px;
  font-weight: 500;
  color: var(--erj-ink-secondary);
  font-family: inherit;
}

.params-right {
  display: flex;
  align-items: center;

  .char-count-text,
  .stt-status-label {
    font-family: var(--erj-font-body);
    font-variant-numeric: tabular-nums;
    font-size: 11.5px;
    color: var(--erj-ink-subtle);
    white-space: nowrap;
  }
}

.stt-content-row {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 58px;
  padding: 8px 12px 8px 14px;
  box-sizing: border-box;
  border: 1px solid #d5dae0;
  border-radius: 10px;
  background: #ffffff;

  :deep(.submit-btn:not(.active):not(.loading):not(.stop-mode)) {
    background: rgba(37, 99, 235, 0.64);
  }
}

.record-area {
  flex: 1;
  display: flex;
  align-items: center;

  .record-idle {
    display: flex;
    align-items: center;
    gap: 10px;

    .mic-round-btn {
      width: 38px;
      height: 38px;
      border-radius: 50%;
      background: var(--erj-accent);
      color: var(--erj-surface);
      border: none;
      font-size: 16px;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      box-shadow: 0 2px 8px rgba(37, 99, 235, 0.28);
      transition: all 0.2s var(--erj-ease-spring);

      &:hover {
        background: var(--erj-accent-hover);
        transform: scale(1.05);
      }
    }

    .record-hint {
      font-size: 13px;
      color: var(--erj-ink-muted);
    }
  }

  .record-active {
    display: flex;
    align-items: center;
    gap: 12px;

    .mic-stop-btn {
      width: 38px;
      height: 38px;
      border-radius: 50%;
      background: var(--erj-error);
      color: var(--erj-surface);
      border: none;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      box-shadow: 0 2px 8px rgba(239, 68, 68, 0.32);

      .stop-box {
        width: 12px;
        height: 12px;
        background: var(--erj-surface);
        border-radius: 2px;
      }
    }

    .record-active-meta {
      display: flex;
      flex-direction: column;

      .live-timer {
        font-family: var(--erj-font-mono);
        font-variant-numeric: tabular-nums;
        font-size: 13px;
        font-weight: 600;
        color: var(--erj-error);
      }

      .click-stop-hint {
        font-size: 11px;
        color: var(--erj-ink-subtle);
      }
    }
  }

  .record-preview {
    display: flex;
    align-items: center;
    gap: 10px;
    flex: 1;

    .stt-preview-audio {
      flex: 1;
      max-width: 360px;
      height: 34px;
    }

    .re-record-pill {
      border: 1px solid var(--erj-border);
      background: var(--erj-surface-subtle);
      border-radius: 6px;
      padding: 4px 10px;
      font-size: 12px;
      color: var(--erj-ink-secondary);
      cursor: pointer;
      display: flex;
      align-items: center;
      gap: 4px;

      &:hover {
        border-color: var(--erj-accent-border);
        color: var(--erj-accent);
        background: var(--erj-accent-soft);
      }
    }
  }
}

.upload-area {
  flex: 1;

  .hidden-file-input {
    display: none;
  }

  .file-drop-card {
    border: 1px dashed var(--erj-border-strong);
    border-radius: var(--erj-radius-sm);
    padding: 10px 14px;
    background: var(--erj-surface-subtle);
    display: flex;
    align-items: center;
    gap: 10px;
    cursor: pointer;
    transition: all 0.2s ease;

    &:hover {
      border-color: var(--erj-accent);
      background: var(--erj-accent-soft);
    }

    .upload-icon {
      font-size: 18px;
      color: var(--erj-accent);
    }

    .upload-main-text {
      font-size: 13px;
      font-weight: 500;
      color: var(--erj-ink-primary);
    }

    .upload-sub-text {
      font-size: 11px;
      color: var(--erj-ink-subtle);
    }
  }

  .file-chosen-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    background: var(--erj-accent-soft);
    border: 1px solid var(--erj-accent-border);
    border-radius: var(--erj-radius-sm);
    padding: 6px 12px;

    .file-icon {
      color: var(--erj-accent);
      font-size: 14px;
    }

    .file-name {
      font-size: 13px;
      font-weight: 500;
      color: #1d4ed8;
    }

    .file-size {
      font-family: var(--erj-font-mono);
      font-variant-numeric: tabular-nums;
      font-size: 11px;
      color: var(--erj-ink-muted);
    }

    .remove-file-btn {
      background: transparent;
      border: none;
      font-size: 16px;
      line-height: 1;
      color: var(--erj-ink-subtle);
      cursor: pointer;
      padding: 0 2px;

      &:hover {
        color: var(--erj-error);
      }
    }
  }
}

.action-capsule {
  padding: 2px 3px;
  gap: 2px;

  .capsule-sub-btn {
    border: none;
    background: transparent;
    border-radius: 6px;
    padding: 2px 8px;
    font-size: 11.5px;
    color: var(--erj-ink-muted);
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    transition: all 0.2s ease;

    &:hover {
      color: var(--erj-accent);
    }

    &.selected {
      background: var(--erj-surface);
      color: var(--erj-accent);
      font-weight: 600;
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.06);
    }
  }
}

.voice-foreign-tip-row {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 6px 0 2px;
  padding: 6px 12px;
  background: var(--erj-amber-soft);
  border: 1px solid #fde68a;
  border-radius: 6px;
  color: #92400e;
  font-size: 12px;
  animation: fadeIn 0.2s ease;

  .tip-icon {
    font-size: 14px;
    color: var(--erj-amber);
    flex-shrink: 0;
  }
}
</style>
