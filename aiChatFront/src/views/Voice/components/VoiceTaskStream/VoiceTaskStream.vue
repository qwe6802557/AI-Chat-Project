<template>
  <div class="voice-task-stream">
    <header class="stream-header">
      <div class="studio-title-group">
        <h1 class="studio-title">语音工坊</h1>
        <span class="studio-subtitle">神经语音合成 (TTS) · 高精度语音识别 (STT)</span>
      </div>

      <div class="filter-pills">
        <button
          type="button"
          class="filter-pill"
          :class="{ active: props.currentFilter === 'all' }"
          @click="emit('filter-change', 'all')"
        >
          全部 ({{ totalCount }})
        </button>
        <button
          type="button"
          class="filter-pill"
          :class="{ active: props.currentFilter === 'tts' }"
          @click="emit('filter-change', 'tts')"
        >
          TTS ({{ ttsCount }})
        </button>
        <button
          type="button"
          class="filter-pill"
          :class="{ active: props.currentFilter === 'stt' }"
          @click="emit('filter-change', 'stt')"
        >
          STT ({{ sttCount }})
        </button>
      </div>
    </header>

    <div v-if="props.isGenerating" class="generating-card">
      <div class="equalizer-animation">
        <span class="eq-bar bar-1"></span>
        <span class="eq-bar bar-2"></span>
        <span class="eq-bar bar-3"></span>
        <span class="eq-bar bar-4"></span>
        <span class="eq-bar bar-5"></span>
      </div>
      <div class="generating-info">
        <div class="generating-title">
          <Loader2 class="spinner is-spinning" :size="15" :stroke-width="1.8" />
          <span>{{ props.generatingType === 'tts' ? '正在合成高保真语音' : '正在解析音频转写文字' }} · 已耗时 {{ formatSeconds(props.generatingElapsedSeconds) }}</span>
        </div>
        <p v-if="props.generatingText" class="generating-preview">
          {{ props.generatingType === 'tts' ? `“${props.generatingText}”` : `待识别音频：${props.generatingText}` }}
        </p>
        <p class="generating-tip">神经语音模型实时渲染中，请稍候...</p>
      </div>
    </div>

    <div
      v-if="props.initialLoading && !props.isGenerating && filteredTasks.length === 0"
      class="tasks-container voice-skeleton-list"
      aria-busy="true"
    >
      <div v-for="idx in 3" :key="idx" class="task-card voice-skeleton-card">
        <div class="voice-sk-line short" />
        <div class="voice-sk-line long" />
        <div class="voice-sk-bar" />
      </div>
    </div>

    <div v-else-if="filteredTasks.length > 0" class="tasks-container">
      <div
        v-for="task in filteredTasks"
        :key="task.id"
        class="task-card"
        :class="[
          `type-${task.type}`,
          `status-${task.status}`,
          { 'is-active-playback': isTaskTimelineActive(task.id) },
        ]"
      >
        <div class="card-header">
          <div class="header-badges">
            <span v-if="task.type === 'tts'" class="type-tag tts-tag">
              {{ formatVoicePillLabel(task) }}
            </span>
            <span v-else class="type-tag stt-tag">
              <span class="status-dot is-emerald" aria-hidden="true" />
              <span>STT 识别完成</span>
            </span>

            <span v-if="task.model" class="ceramic-meta-pill">
              {{ formatEngineLabel(task.model) }}
            </span>

            <span v-if="task.type === 'tts' && task.status === 'success'" class="status-pill is-done">
              <span class="status-dot is-cobalt" aria-hidden="true" />
              <span>合成完成</span>
            </span>
          </div>

          <div class="header-inline-actions">
            <span v-if="getHeaderDurationText(task)" class="header-duration-text">
              {{ getHeaderDurationText(task) }}
            </span>
            <a-tooltip v-if="task.status === 'success' && task.audioUrl" title="下载音频">
              <button
                type="button"
                class="icon-action-btn"
                aria-label="下载音频"
                @click="handleDownloadAudio(task)"
              >
                <Download :size="14" :stroke-width="1.6" />
              </button>
            </a-tooltip>
            <a-tooltip v-if="task.status !== 'failed'" title="复制文本">
              <button
                type="button"
                class="icon-action-btn"
                aria-label="复制文本"
                @click="handleCopyText(task.text)"
              >
                <Copy :size="14" :stroke-width="1.6" />
              </button>
            </a-tooltip>
            <a-tooltip v-if="task.type === 'tts' && task.status !== 'failed'" title="复用参数">
              <button
                type="button"
                class="icon-action-btn"
                aria-label="复用参数"
                @click="emit('reuse', task)"
              >
                <RotateCcw :size="14" :stroke-width="1.6" />
              </button>
            </a-tooltip>
          </div>
        </div>

        <div v-if="task.type === 'tts' && task.status === 'success' && task.audioUrl" class="card-player-row">
          <div class="player-host">
            <VoiceAudioPlayer
              :src="task.audioUrl"
              :duration="task.duration"
              :title="task.text.slice(0, 20)"
              compact-actions
              @playback-change="(state) => handlePlaybackChange(task.id, state)"
            />
          </div>
        </div>

        <div class="card-content">
          <p class="content-text">
            {{ task.text || '(无文字内容)' }}
          </p>
        </div>

        <div v-if="task.status === 'failed'" class="card-error">
          <AlertCircle class="err-icon" :size="15" :stroke-width="1.75" />
          <span>任务处理失败：{{ task.errorMessage || '未知异常，已自动为您返还积分' }}</span>
        </div>
      </div>
    </div>

    <div v-else-if="!props.isGenerating" class="empty-state">
      <div class="empty-icon-circle">
        <AudioLines :size="28" :stroke-width="1.5" />
      </div>
      <h3 class="empty-title">开启您的 AI 语音创作</h3>
      <p class="empty-desc">
        输入文字即可一键合成自然流畅的多国语言音频，或录入语音进行精准转写
      </p>

      <div class="preset-suggestions">
        <span class="suggest-label">快速试听体验：</span>
        <div class="pills-grid">
          <button
            v-for="s in VOICE_SAMPLE_PROMPTS"
            :key="s"
            type="button"
            class="preset-pill"
            @click="emit('apply-prompt', s)"
          >
            {{ s }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { AlertCircle, AudioLines, Copy, Download, Loader2, RotateCcw } from 'lucide-vue-next'
import type { VoiceTask } from '@/interface/voice'
import VoiceAudioPlayer from '../VoiceAudioPlayer.vue'
import { useVoiceTaskStream, VOICE_SAMPLE_PROMPTS } from './VoiceTaskStream'

defineOptions({
  name: 'VoiceTaskStream',
})

const props = withDefaults(
  defineProps<{
    tasks: VoiceTask[]
    initialLoading?: boolean
    isGenerating?: boolean
    generatingType?: 'tts' | 'stt'
    generatingText?: string
    generatingElapsedSeconds?: number
    currentFilter?: 'all' | 'tts' | 'stt'
  }>(),
  {
    initialLoading: false,
    isGenerating: false,
    generatingType: 'tts',
    generatingText: '',
    generatingElapsedSeconds: 0,
    currentFilter: 'all',
  },
)

const emit = defineEmits<{
  'filter-change': [filter: 'all' | 'tts' | 'stt']
  reuse: [task: VoiceTask]
  'apply-prompt': [text: string]
}>()

const {
  totalCount,
  ttsCount,
  sttCount,
  filteredTasks,
  handlePlaybackChange,
  isTaskTimelineActive,
  formatSeconds,
  getHeaderDurationText,
  formatVoicePillLabel,
  formatEngineLabel,
  handleDownloadAudio,
  handleCopyText,
} = useVoiceTaskStream(props)
</script>

<style scoped lang="scss" src="./VoiceTaskStream.scss"></style>
