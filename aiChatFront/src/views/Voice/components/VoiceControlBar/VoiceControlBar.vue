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
import {
  FileCheck2,
  Inbox,
  Info,
  Mic,
  RotateCw,
  Upload,
  Zap,
} from 'lucide-vue-next'
import StudioSubmitButton from '@/components/common/StudioSubmitButton.vue'
import type { CreateTtsParams } from '@/interface/voice'
import {
  formatRecordingTime,
  formatVoiceFileSize as formatFileSize,
  formatVoiceOptionLabel,
  type VoiceControlBarProps,
} from './VoiceControlBar.types'
import { useVoiceControlBar } from './VoiceControlBar'

defineOptions({
  name: 'VoiceControlBar',
})

const props = withDefaults(defineProps<VoiceControlBarProps>(), {
  loading: false,
  unitCost: 20,
  initialVoiceId: 'zh-CN-XiaoxiaoNeural',
})

const emit = defineEmits<{
  'submit-tts': [params: CreateTtsParams]
  'submit-stt': [payload: { file: File | Blob; language: string; model: string }]
  'model-change': [model: string]
  'stop': []
}>()

const {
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
} = useVoiceControlBar(props, {
  onSubmitTts: (params) => emit('submit-tts', params),
  onSubmitStt: (payload) => emit('submit-stt', payload),
  onModelChange: (model) => emit('model-change', model),
  onStop: () => emit('stop'),
})

defineExpose({
  setTtsParams,
  clearText,
})
</script>

<style scoped lang="scss" src="./VoiceControlBar.scss"></style>
