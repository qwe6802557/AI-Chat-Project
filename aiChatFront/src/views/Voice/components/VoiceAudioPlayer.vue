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

    <!-- 动态对称精密声波与时间刻尺（Dieter Rams 硬件风格，对齐 #08 2K 母版） -->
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
            class="scrubber-thumb"
            :style="{ left: `${progressPercent}%` }"
            aria-hidden="true"
          />
        </div>
        <div class="waveform-ruler" aria-hidden="true">
          <span>00:00</span>
          <span>{{ formatDuration(totalDuration / 3) }}</span>
          <span>{{ formatDuration((totalDuration * 2) / 3) }}</span>
          <span>{{ formatDuration(totalDuration) }}</span>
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
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
import { Download, Volume1, Volume2, VolumeX } from 'lucide-vue-next'
import { message } from 'ant-design-vue'
import { getApiBaseUrl } from '@/utils/common'

defineOptions({
  name: 'VoiceAudioPlayer',
})

const props = withDefaults(
  defineProps<{
    src: string
    duration?: number | null
    title?: string
    compactActions?: boolean
  }>(),
  {
    compactActions: false,
  },
)

const audioRef = ref<HTMLAudioElement | null>(null)
const isPlaying = ref(false)
const currentTime = ref(0)
const totalDuration = ref(props.duration || 0)
const volume = ref(0.85)
const isMuted = ref(false)
const hasError = ref(false)

// 104 根精密对称圆头声波柱，模拟高密度声学包络并随进度条渐变点亮
const barHeights = Array.from({ length: 104 }, (_, i) => {
  const envelope = Math.sin((i / 103) * Math.PI)
  const harmonic = Math.abs(Math.sin(i * 0.42) * 0.65 + Math.cos(i * 0.91) * 0.35)
  const height = Math.round(5 + envelope * (8 + harmonic * 18))
  return { id: i, height: Math.max(5, Math.min(30, height)) }
})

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
  background: transparent;
  border: none;
  padding: 2px 0;

  .play-toggle-btn {
    width: 42px;
    height: 42px;
    border-radius: 50%;
    background: var(--erj-surface);
    color: var(--erj-accent);
    border: 1px solid #e2e8f0;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    transition: all 0.18s var(--erj-ease-spring);
    box-shadow:
      0 3px 10px rgba(15, 23, 42, 0.08),
      inset 0 1px 0 rgba(255, 255, 255, 0.95);

    .play-svg,
    .pause-svg {
      width: 15px;
      height: 15px;
    }

    .play-svg {
      margin-left: 2px;
    }

    &:hover:not(:disabled) {
      border-color: var(--erj-accent-border);
      background: #f8fbff;
      transform: scale(1.04);
    }

    &:active:not(:disabled) {
      transform: scale(0.96);
    }

    &.playing {
      background: linear-gradient(180deg, #2563eb 0%, #1d4ed8 100%);
      border-color: transparent;
      color: var(--erj-surface);
      box-shadow:
        0 0 0 5px rgba(37, 99, 235, 0.18),
        0 4px 14px rgba(37, 99, 235, 0.28);
    }

    &.disabled {
      background: var(--erj-surface-subtle);
      border-color: var(--erj-border);
      color: var(--erj-ink-subtle);
      cursor: not-allowed;
      box-shadow: none;
    }
  }

  .waveform-progress-area {
    flex: 1;
    display: flex;
    align-items: center;
    gap: 14px;
    min-width: 0;

    .waveform-column {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    .track-wrapper {
      width: 100%;
      position: relative;
      height: 32px;
      cursor: pointer;
      display: flex;
      align-items: center;

      .waveform-bars {
        width: 100%;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 2px;
        pointer-events: none;

        .wave-bar {
          flex: 1;
          min-width: 1.5px;
          max-width: 2.2px;
          background: #cbd5e1;
          border-radius: 999px;
          transition: background-color 0.15s ease, transform 0.2s ease;

          &.filled {
            background: linear-gradient(180deg, #3b82f6 0%, #1d4ed8 100%);
          }

          &.active.filled {
            animation: pulseWave 0.75s ease-in-out infinite alternate;
          }
        }
      }

      .scrubber-thumb {
        position: absolute;
        top: 50%;
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: var(--erj-accent);
        transform: translate(-50%, -50%);
        pointer-events: none;
        box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.95);
      }
    }

    .waveform-ruler {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-family: var(--erj-font-mono);
      font-variant-numeric: tabular-nums;
      font-size: 10px;
      line-height: 1;
      color: var(--erj-ink-subtle);
      user-select: none;
    }

    .time-display {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: 12.5px;
      font-family: var(--erj-font-mono);
      font-variant-numeric: tabular-nums;
      color: var(--erj-ink-secondary);
      flex-shrink: 0;

      .divider {
        color: var(--erj-ink-subtle);
      }
    }
  }

  .actions-area {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;

    .volume-btn,
    .download-btn {
      background: transparent;
      border: none;
      border-radius: 7px;
      width: 28px;
      height: 28px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      color: var(--erj-ink-secondary);
      font-size: 15px;
      transition: color 0.16s ease, background-color 0.16s ease;

      .volume-svg {
        width: 15px;
        height: 15px;
      }

      &:hover {
        background: var(--erj-surface-subtle);
        color: var(--erj-ink-primary);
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
