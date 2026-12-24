<template>
  <div class="voice-audio-player">
    <audio
      ref="audioRef"
      :src="resolvedSrc"
      preload="metadata"
      @play="onPlay"
      @pause="onPause"
      @timeupdate="onTimeUpdate"
      @loadedmetadata="onLoadedMetadata"
      @ended="onEnded"
      @error="onError"
    />

    <!-- 播放/暂停按钮 -->
    <button
      type="button"
      class="play-toggle-btn"
      :class="{ playing: isPlaying, disabled: !props.src || hasError }"
      :disabled="!props.src || hasError"
      @click="togglePlay"
      :title="isPlaying ? '暂停' : '播放'"
    >
      <svg v-if="!isPlaying" class="play-svg" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
        <path d="M5 3.4v9.2c0 .5.5.8 1 .5l7.4-4.6c.4-.2.4-.8 0-1L6 2.9c-.5-.3-1 0-1 .5z" />
      </svg>
      <svg v-else class="pause-svg" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
        <rect x="4" y="3" width="3" height="10" rx="1" />
        <rect x="9" y="3" width="3" height="10" rx="1" />
      </svg>
    </button>

    <!-- 动态对称精密声波与时间刻尺 -->
    <div class="waveform-progress-area">
      <div class="waveform-column">
        <div class="track-wrapper" @click="handleSeek">
          <div class="waveform-bars">
            <div
              v-for="(bar, idx) in barHeights"
              :key="bar.id"
              class="wave-bar"
              :class="{ active: isPlaying, filled: isBarFilled(idx) }"
              :style="{ height: `${bar.height}px` }"
            ></div>
          </div>
          <span
            v-if="isActiveTimeline"
            class="scrubber-thumb"
            :style="{ left: `${progressPercent}%` }"
            aria-hidden="true"
          />
        </div>
        <div v-if="isActiveTimeline && rulerTicks.length > 0" class="waveform-ruler" aria-hidden="true">
          <span v-for="tick in rulerTicks" :key="tick" class="ruler-tick">{{ tick }}</span>
        </div>
      </div>

      <!-- 行内时间刻度（非紧凑模式显示） -->
      <div v-if="!props.compactActions" class="time-display">
        <span class="current-time">{{ formatDuration(currentTime) }}</span>
        <span class="divider">/</span>
        <span class="total-time">{{ formatDuration(totalDuration) }}</span>
      </div>
    </div>

    <!-- 静音与下载控制区（非紧凑模式显示，卡片流中由顶栏承载） -->
    <div v-if="!props.compactActions" class="actions-area">
      <button type="button" class="volume-btn" @click="toggleMute" :title="isMuted || volume === 0 ? '取消静音' : '静音'">
        <VolumeX v-if="isMuted || volume === 0" :size="15" :stroke-width="1.65" />
        <Volume1 v-else-if="volume < 0.5" :size="15" :stroke-width="1.65" />
        <Volume2 v-else :size="15" :stroke-width="1.65" />
      </button>

      <button
        v-if="props.src"
        type="button"
        class="download-btn"
        @click="handleDownload"
        title="下载音频文件"
      >
        <Download :size="15" :stroke-width="1.65" />
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Download, Volume1, Volume2, VolumeX } from 'lucide-vue-next'
import {
  useVoiceAudioPlayer,
  type VoiceAudioPlayerProps,
  type VoicePlaybackState,
} from './VoiceAudioPlayer'

defineOptions({
  name: 'VoiceAudioPlayer',
})

const props = withDefaults(defineProps<VoiceAudioPlayerProps>(), {
  compactActions: false,
})

const emit = defineEmits<{
  'playback-change': [state: VoicePlaybackState]
}>()

const {
  audioRef,
  isPlaying,
  currentTime,
  totalDuration,
  volume,
  isMuted,
  hasError,
  barHeights,
  isActiveTimeline,
  rulerTicks,
  resolvedSrc,
  progressPercent,
  isBarFilled,
  togglePlay,
  onPlay,
  onPause,
  onTimeUpdate,
  onLoadedMetadata,
  onEnded,
  onError,
  handleSeek,
  toggleMute,
  formatDuration,
  handleDownload,
} = useVoiceAudioPlayer(props, emit)
</script>

<style scoped lang="scss" src="./VoiceAudioPlayer.scss"></style>
