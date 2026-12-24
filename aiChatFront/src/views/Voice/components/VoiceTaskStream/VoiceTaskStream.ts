import { computed, reactive } from 'vue'
import { message } from 'ant-design-vue'
import type { VoiceTask } from '@/interface/voice'
import { getApiBaseUrl } from '@/utils/common'

export interface VoiceTaskStreamProps {
  tasks: VoiceTask[]
  initialLoading?: boolean
  isGenerating?: boolean
  generatingType?: 'tts' | 'stt'
  generatingText?: string
  generatingElapsedSeconds?: number
  currentFilter?: 'all' | 'tts' | 'stt'
}

export interface TaskPlaybackState {
  isPlaying: boolean
  currentTime: number
  duration: number
}

export const VOICE_SAMPLE_PROMPTS = [
  '你好！欢迎使用 ERJ Chat，体验前沿神经语音生成技术。',
  '人工智能正在重塑人机交互，让声音更有温度、更懂人心。',
  '夜色温柔，微风轻拂，此刻正是开启灵感创作的最佳时机。',
  '明月出天山，苍茫云海间。长风几万里，吹度玉门关。',
]

const VOICE_DISPLAY_LABELS: Record<string, string> = {
  'zh-CN-XiaoxiaoNeural': '晓晓 · 中文普通话',
  'zh-CN-YunxiNeural': '云希 · 中文普通话',
  'zh-CN-YunjianNeural': '云健 · 浑厚男声',
  'zh-CN-XiaoyiNeural': '晓伊 · 活泼女声',
  'zh-CN-YunyangNeural': '云扬 · 专业播报',
  'zh-CN-YunxiaNeural': '云夏 · 清澈少年',
  'zh-CN-liaoning-XiaobeiNeural': '晓北 · 辽宁女声',
  'zh-CN-shaanxi-XiaoniNeural': '晓妮 · 陕西女声',
  'zh-HK-HiuMaanNeural': '晓曼 · 粤语女声',
  'zh-HK-HiuGaaiNeural': '晓佳 · 粤语女声',
  'zh-HK-WanLungNeural': '云龙 · 粤语男声',
  'zh-TW-HsiaoChenNeural': '晓臻 · 台湾国语',
  'zh-TW-HsiaoYuNeural': '晓雨 · 台湾国语',
  'zh-TW-YunJheNeural': '云哲 · 台湾男声',
  'en-US-AvaMultilingualNeural': 'Ava · 多语种女声',
  'en-US-AndrewMultilingualNeural': 'Andrew · 多语种男声',
  x4_xiaoyan: '小燕 · 讯飞女声',
  x4_yezi: '小露 · 讯飞主播',
  aisjiuxu: '许久 · 讯飞男声',
  aisjinger: '小婧 · 讯飞女声',
  aisbabyxu: '许小宝 · 讯飞童声',
  eve: 'Eve · 自然女声',
  ara: 'Ara · 温暖女声',
}

/**
 * 语音工坊任务瀑布流筛选、播放进度同步、音频下载与文本复制逻辑
 */
export function useVoiceTaskStream(props: VoiceTaskStreamProps) {
  const totalCount = computed(() => props.tasks.length)
  const ttsCount = computed(() => props.tasks.filter((t) => t.type === 'tts').length)
  const sttCount = computed(() => props.tasks.filter((t) => t.type === 'stt').length)

  const filteredTasks = computed(() => {
    if (props.currentFilter === 'tts') {
      return props.tasks.filter((t) => t.type === 'tts')
    }
    if (props.currentFilter === 'stt') {
      return props.tasks.filter((t) => t.type === 'stt')
    }
    return props.tasks
  })

  const playbackMap = reactive<Record<string, TaskPlaybackState>>({})

  const handlePlaybackChange = (taskId: string, state: TaskPlaybackState) => {
    playbackMap[taskId] = state
  }

  const isTaskTimelineActive = (taskId: string): boolean => {
    const state = playbackMap[taskId]
    return Boolean(state && (state.isPlaying || state.currentTime > 0))
  }

  const formatSeconds = (sec: number = 0): string => {
    const m = Math.floor(sec / 60)
    const s = sec % 60
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
  }

  const getHeaderDurationText = (task: VoiceTask): string => {
    const state = playbackMap[task.id]
    const total = state?.duration || task.duration || 0
    if (total <= 0) return ''
    const totalText = formatSeconds(Math.max(1, Math.round(total)))
    if (state && (state.isPlaying || state.currentTime > 0)) {
      return `${formatSeconds(Math.floor(state.currentTime))} / ${totalText}`
    }
    return totalText
  }

  const formatVoicePillLabel = (task: VoiceTask): string => {
    if (task.voiceId) {
      return VOICE_DISPLAY_LABELS[task.voiceId] || task.voiceId
    }
    return 'TTS 合成'
  }

  const formatEngineLabel = (model: string): string => {
    if (model === 'edge-tts') return 'Edge TTS'
    if (model === 'xfyun-tts') return '讯飞语音'
    if (model === 'xfyun-iat') return '讯飞听写'
    return model
  }

  const resolveAudioUrl = (url: string): string => {
    if (url.startsWith('http://') || url.startsWith('https://')) return url
    const baseURL = getApiBaseUrl()
    if (!baseURL) return url.startsWith('/') ? url : `/${url}`
    return `${baseURL.replace(/\/+$/, '')}${url.startsWith('/') ? '' : '/'}${url}`
  }

  const handleDownloadAudio = async (task: VoiceTask) => {
    if (!task.audioUrl) return
    const directUrl = resolveAudioUrl(task.audioUrl)
    try {
      const res = await fetch(directUrl)
      const blob = await res.blob()
      const blobUrl = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = blobUrl
      a.download = `${task.text.slice(0, 16).trim() || 'audio'}.mp3`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(blobUrl)
      message.success('音频已开始下载')
    } catch {
      window.open(directUrl, '_blank')
    }
  }

  const handleCopyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      message.success('文本已复制到剪贴板')
    } catch {
      message.warning('无法复制到剪贴板，请手动选中文本')
    }
  }

  return {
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
  }
}
