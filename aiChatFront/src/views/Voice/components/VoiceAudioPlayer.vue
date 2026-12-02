<template>
  <div class="voice-audio-player">
    <audio
      ref="audioRef"
      :src="resolvedSrc"
      preload="metadata"
      @play="isPlaying = true"
      @pause="isPlaying = false"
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

    <!-- 动态波形 / 进度控制条 -->
    <div class="waveform-progress-area">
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
      </div>

      <!-- 时间刻度 -->
      <div class="time-display">
        <span class="current-time">{{ formatDuration(currentTime) }}</span>
        <span class="divider">/</span>
        <span class="total-time">{{ formatDuration(totalDuration) }}</span>
      </div>
    </div>

    <!-- 音量与下载控制区 -->
    <div class="actions-area">
      <!-- 静音/音量滑块 -->
      <div class="volume-control">
        <button type="button" class="volume-btn" @click="toggleMute" :title="isMuted || volume === 0 ? '取消静音' : '静音'">
          <svg v-if="isMuted || volume === 0" class="volume-svg" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M9 5.5 5.5 8.5H3v3h2.5L9 14.5v-9z" />
            <path d="M13 8l4 4m0-4-4 4" />
          </svg>
          <svg v-else-if="volume < 0.5" class="volume-svg" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M9 5.5 5.5 8.5H3v3h2.5L9 14.5v-9z" />
            <path d="M12.5 8a3 3 0 0 1 0 4" />
          </svg>
          <svg v-else class="volume-svg" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M9 5.5 5.5 8.5H3v3h2.5L9 14.5v-9z" />
            <path d="M12.5 8a3 3 0 0 1 0 4" />
            <path d="M14.8 5.8a6 6 0 0 1 0 8.4" />
          </svg>
        </button>
        <input
          type="range"
          min="0"
          max="1"
          step="0.05"
          v-model.number="volume"
          @input="onVolumeChange"
          class="volume-slider"
          title="调节音量"
        />
      </div>

      <!-- 下载按钮 -->
      <button
        v-if="props.src"
        type="button"
        class="download-btn"
        @click="handleDownload"
        title="下载音频文件"
      >
        <DownloadOutlined />
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
import { DownloadOutlined } from '@ant-design/icons-vue'
import { message } from 'ant-design-vue'
import { getApiBaseUrl } from '@/utils/common'

defineOptions({
  name: 'VoiceAudioPlayer',
})

const props = defineProps<{
  src: string
  duration?: number | null
  title?: string
}>()

const audioRef = ref<HTMLAudioElement | null>(null)
const isPlaying = ref(false)
const currentTime = ref(0)
const totalDuration = ref(props.duration || 0)
const volume = ref(0.85)
const isMuted = ref(false)
const hasError = ref(false)

// 28 根伪波形柱数据，配合播放进度按比例着色点亮
const barHeights = Array.from({ length: 28 }, (_, i) => ({
  id: i,
  height: Math.max(6, Math.min(22, Math.floor(Math.sin(i * 0.55) * 9 + 13 + ((i % 3) * 2)))),
}))

// 完整音频地址
const resolvedSrc = computed(() => {
  if (!props.src) return ''
  if (props.src.startsWith('http://') || props.src.startsWith('https://')) {
    return props.src
  }
  const baseURL = getApiBaseUrl()
  if (!baseURL) {
    return props.src.startsWith('/') ? props.src : `/${props.src}`
  }
  return `${baseURL.replace(/\/+$/, '')}${props.src.startsWith('/') ? '' : '/'}${props.src}`
})

const progressPercent = computed(() => {
  if (totalDuration.value <= 0) return 0
  return Math.min(100, Math.max(0, (currentTime.value / totalDuration.value) * 100))
})

const isBarFilled = (index: number): boolean => {
  return progressPercent.value > 0 && (index / barHeights.length) * 100 < progressPercent.value
}

const togglePlay = () => {
  if (!audioRef.value) return
  if (isPlaying.value) {
    audioRef.value.pause()
  } else {
    audioRef.value.play().catch((err) => {
      message.warning('音频播放失败，请检查浏览器权限')
      console.warn(err)
    })
  }
}

const onTimeUpdate = () => {
  if (audioRef.value) {
    currentTime.value = audioRef.value.currentTime
  }
}

const onLoadedMetadata = () => {
  if (audioRef.value && audioRef.value.duration && !Number.isNaN(audioRef.value.duration)) {
    totalDuration.value = audioRef.value.duration
  }
}

const onEnded = () => {
  isPlaying.value = false
  currentTime.value = 0
}

const onError = () => {
  hasError.value = true
  isPlaying.value = false
}

const handleSeek = (event: MouseEvent) => {
  const target = event.currentTarget as HTMLElement
  if (!target || !audioRef.value || totalDuration.value <= 0) return
  const rect = target.getBoundingClientRect()
  const clickX = event.clientX - rect.left
  const ratio = Math.max(0, Math.min(1, clickX / rect.width))
  const newTime = ratio * totalDuration.value
  audioRef.value.currentTime = newTime
  currentTime.value = newTime
}

const toggleMute = () => {
  if (!audioRef.value) return
  isMuted.value = !isMuted.value
  audioRef.value.muted = isMuted.value
}

const onVolumeChange = () => {
  if (!audioRef.value) return
  audioRef.value.volume = volume.value
  if (volume.value > 0 && isMuted.value) {
    isMuted.value = false
    audioRef.value.muted = false
  }
}

const formatDuration = (seconds: number = 0): string => {
  if (!seconds || Number.isNaN(seconds)) return '00:00'
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds % 60)
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
}

const handleDownload = async () => {
  if (!resolvedSrc.value) return
  try {
    const res = await fetch(resolvedSrc.value)
    const blob = await res.blob()
    const blobUrl = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = blobUrl
    a.download = props.title ? `${props.title}.mp3` : `audio_${Date.now()}.mp3`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(blobUrl)
    message.success('音频已开始下载')
  } catch {
    window.open(resolvedSrc.value, '_blank')
  }
}

watch(
  () => props.src,
  () => {
    currentTime.value = 0
    isPlaying.value = false
    hasError.value = false
  },
)

onMounted(() => {
  if (audioRef.value) {
    audioRef.value.volume = volume.value
  }
})

onUnmounted(() => {
  if (audioRef.value) {
    audioRef.value.pause()
  }
})
</script>

<style scoped lang="scss">
.voice-audio-player {
  display: flex;
  align-items: center;
  gap: 14px;
  background: var(--erj-surface-subtle);
  border: 1px solid var(--erj-border);
  border-radius: var(--erj-radius-md);
  padding: 10px 14px;
  transition: all 0.2s var(--erj-ease-spring);

  &:hover {
    border-color: var(--erj-border-strong);
    background: var(--erj-surface);
    box-shadow: 0 2px 8px rgba(15, 23, 42, 0.04);
  }

  .play-toggle-btn {
    width: 36px;
    height: 36px;
    border-radius: 50%;
    background: var(--erj-accent);
    color: var(--erj-surface);
    border: none;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    transition: all 0.2s var(--erj-ease-spring);
    box-shadow: 0 2px 6px rgba(37, 99, 235, 0.25);

    .play-svg,
    .pause-svg {
      width: 14px;
      height: 14px;
    }

    &:hover:not(:disabled) {
      background: var(--erj-accent-hover);
      transform: scale(1.05);
    }

    &:active:not(:disabled) {
      transform: scale(0.96);
    }

    &.playing {
      background: var(--erj-accent-hover);
      box-shadow: 0 0 0 3px var(--erj-accent-soft);
    }

    &.disabled {
      background: var(--erj-border-strong);
      color: var(--erj-ink-subtle);
      cursor: not-allowed;
      box-shadow: none;
    }
  }

  .waveform-progress-area {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 5px;
    min-width: 0;

    .track-wrapper {
      position: relative;
      height: 26px;
      cursor: pointer;
      display: flex;
      align-items: center;

      .waveform-bars {
        width: 100%;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 3px;
        pointer-events: none;

        .wave-bar {
          flex: 1;
          max-width: 4px;
          background: var(--erj-border-strong);
          border-radius: 2px;
          transition: background-color 0.15s ease, transform 0.2s ease;

          &.filled {
            background: var(--erj-accent);
          }

          &.active.filled {
            animation: pulseWave 0.75s ease-in-out infinite alternate;
          }
        }
      }
    }

    .time-display {
      display: flex;
      gap: 4px;
      font-size: 11px;
      font-family: var(--erj-font-mono);
      font-variant-numeric: tabular-nums;
      color: var(--erj-ink-muted);

      .divider {
        color: var(--erj-ink-subtle);
      }
    }
  }

  .actions-area {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;

    .volume-control {
      display: flex;
      align-items: center;
      gap: 4px;

      .volume-btn {
        background: transparent;
        border: none;
        cursor: pointer;
        color: var(--erj-ink-muted);
        width: 24px;
        height: 24px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        border-radius: 4px;
        transition: color 0.15s ease, background-color 0.15s ease;

        .volume-svg {
          width: 15px;
          height: 15px;
        }

        &:hover {
          color: var(--erj-ink-primary);
          background: var(--erj-border);
        }
      }

      .volume-slider {
        width: 56px;
        height: 4px;
        accent-color: var(--erj-accent);
        cursor: pointer;
      }
    }

    .download-btn {
      background: var(--erj-surface);
      border: 1px solid var(--erj-border);
      border-radius: 6px;
      width: 30px;
      height: 30px;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      color: var(--erj-ink-secondary);
      transition: all 0.2s ease;

      &:hover {
        background: var(--erj-accent-soft);
        color: var(--erj-accent);
        border-color: var(--erj-accent-border);
      }
    }
  }
}

@keyframes pulseWave {
  0% {
    transform: scaleY(0.86);
  }
  100% {
    transform: scaleY(1.14);
  }
}
</style>
