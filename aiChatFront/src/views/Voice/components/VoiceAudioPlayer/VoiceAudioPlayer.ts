import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { getApiBaseUrl } from '@/utils/common'

/** 音频播放器播放状态快照 */
export interface VoicePlaybackState {
  isPlaying: boolean
  currentTime: number
  duration: number
}

/** 语音声波播放器 Props */
export interface VoiceAudioPlayerProps {
  src: string
  duration?: number | null
  title?: string
  compactActions?: boolean
}

/** 语音声波播放器事件发射器 */
export interface VoiceAudioPlayerEmit {
  (e: 'playback-change', state: VoicePlaybackState): void
}

// 148 根对称高动态圆头声波柱，匹配宽轨卡片下的声学刻度密度
const WAVE_BAR_COUNT = 148
const WAVE_BAR_HEIGHTS = Array.from({ length: WAVE_BAR_COUNT }, (_, i) => {
  const envelope = Math.sin((i / (WAVE_BAR_COUNT - 1)) * Math.PI)
  const harmonic = Math.abs(Math.sin(i * 0.41) * 0.62 + Math.cos(i * 0.89) * 0.38)
  const height = Math.round(4 + Math.pow(envelope, 0.72) * (6 + harmonic * 28))
  return { id: i, height: Math.max(4, Math.min(38, height)) }
})

/** 将秒数格式化为 mm:ss 时间刻度 */
export function formatAudioDuration(seconds: number = 0): string {
  if (!seconds || Number.isNaN(seconds)) return '00:00'
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds % 60)
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
}

/** 语音声波播放器播放控制、进度拖动与下载逻辑 */
export function useVoiceAudioPlayer(
  props: VoiceAudioPlayerProps,
  emit: VoiceAudioPlayerEmit,
) {
  const audioRef = ref<HTMLAudioElement | null>(null)
  const isPlaying = ref(false)
  const currentTime = ref(0)
  const totalDuration = ref(props.duration || 0)
  const volume = ref(0.85)
  const isMuted = ref(false)
  const hasError = ref(false)

  const emitPlaybackState = () => {
    emit('playback-change', {
      isPlaying: isPlaying.value,
      currentTime: currentTime.value,
      duration: totalDuration.value,
    })
  }

  const isActiveTimeline = computed(() => isPlaying.value || currentTime.value > 0)

  // 仅在播放或已定位进度时按时长区间生成去重刻度，避免短音频重复输出 00:00
  const rulerTicks = computed<string[]>(() => {
    const total = totalDuration.value
    if (total <= 0) return []
    const rawPoints =
      total < 3
        ? [0, Math.max(1, Math.ceil(total))]
        : total <= 15
          ? [0, total / 2, total]
          : [0, total / 3, (total * 2) / 3, total]
    const unique: string[] = []
    for (const pt of rawPoints) {
      const label = formatAudioDuration(pt)
      if (unique[unique.length - 1] !== label) {
        unique.push(label)
      }
    }
    return unique
  })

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
    return progressPercent.value > 0 && (index / WAVE_BAR_HEIGHTS.length) * 100 < progressPercent.value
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

  const onPlay = () => {
    isPlaying.value = true
    emitPlaybackState()
  }

  const onPause = () => {
    isPlaying.value = false
    emitPlaybackState()
  }

  const onTimeUpdate = () => {
    if (audioRef.value) {
      currentTime.value = audioRef.value.currentTime
      emitPlaybackState()
    }
  }

  const onLoadedMetadata = () => {
    if (audioRef.value && audioRef.value.duration && !Number.isNaN(audioRef.value.duration)) {
      totalDuration.value = audioRef.value.duration
      emitPlaybackState()
    }
  }

  const onEnded = () => {
    isPlaying.value = false
    currentTime.value = 0
    emitPlaybackState()
  }

  const onError = () => {
    hasError.value = true
    isPlaying.value = false
    emitPlaybackState()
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
    emitPlaybackState()
  }

  const toggleMute = () => {
    if (!audioRef.value) return
    isMuted.value = !isMuted.value
    audioRef.value.muted = isMuted.value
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
    () => props.duration,
    (val) => {
      if (typeof val === 'number' && val > 0 && totalDuration.value !== val) {
        totalDuration.value = val
        emitPlaybackState()
      }
    },
  )

  watch(
    () => props.src,
    () => {
      currentTime.value = 0
      isPlaying.value = false
      hasError.value = false
      emitPlaybackState()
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

  return {
    audioRef,
    isPlaying,
    currentTime,
    totalDuration,
    volume,
    isMuted,
    hasError,
    barHeights: WAVE_BAR_HEIGHTS,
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
    formatDuration: formatAudioDuration,
    handleDownload,
  }
}
