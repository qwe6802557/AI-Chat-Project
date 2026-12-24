import { onBeforeUnmount, ref } from 'vue'
import { message } from 'ant-design-vue'
import { generateTtsApi } from '@/api/voice'
import type { Message } from '@/interface/conversation'

/** 提取并清理 Markdown 消息用于语音合成的纯文本 */
export const extractCleanTextForTts = (markdown: string): string => {
  if (!markdown) return ''
  return markdown
    .replace(/```[\s\S]*?```/g, '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[.*?\]\(.*?\)/g, '')
    .replace(/\[([^\]]+)\]\(.*?\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(\*|_)(.*?)\1/g, '$2')
    .replace(/^\s*>\s*/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** 管理消息语音朗读状态、缓存与音频实例生命周期 */
export function useMessageReadAloud() {
  const playingMessageId = ref<string | null>(null)
  const audioLoadingMessageId = ref<string | null>(null)
  const messageAudioMap = ref<Record<string, string>>({})
  let currentAudioInstance: HTMLAudioElement | null = null

  const stopCurrentAudio = () => {
    if (currentAudioInstance) {
      currentAudioInstance.pause()
      currentAudioInstance.currentTime = 0
      currentAudioInstance = null
    }
    playingMessageId.value = null
  }

  const getReadAloudTitle = (msgId: string): string => {
    if (audioLoadingMessageId.value === msgId) return '正在生成语音...'
    if (playingMessageId.value === msgId) return '点击停止播报'
    return '语音播报 (微软 Edge-TTS 零成本)'
  }

  const getReadAloudLabel = (msgId: string): string => {
    if (audioLoadingMessageId.value === msgId) return '生成中...'
    if (playingMessageId.value === msgId) return '播报中'
    return '朗读'
  }

  const handleToggleReadAloud = async (msg: Message) => {
    if (playingMessageId.value === msg.id) {
      stopCurrentAudio()
      return
    }

    stopCurrentAudio()

    let audioUrl = messageAudioMap.value[msg.id]
    if (!audioUrl) {
      const cleanText = extractCleanTextForTts(msg.content)
      if (!cleanText) {
        message.warning('无可朗读的纯文本内容')
        return
      }

      audioLoadingMessageId.value = msg.id
      try {
        const res = await generateTtsApi({
          text: cleanText.slice(0, 2000),
          voiceId: 'zh-CN-XiaoxiaoNeural',
          model: 'edge-tts',
          language: 'zh',
          speed: 1.0,
        })

        if (res.data?.audioUrl) {
          audioUrl = res.data.audioUrl
          messageAudioMap.value[msg.id] = audioUrl
        } else {
          throw new Error(res.data?.errorMessage || '未能获取音频文件')
        }
      } catch (err: unknown) {
        console.error('语音朗读失败:', err)
        const errMsg = err instanceof Error ? err.message : '语音合成失败，请稍后重试'
        message.error(errMsg)
        audioLoadingMessageId.value = null
        return
      } finally {
        audioLoadingMessageId.value = null
      }
    }

    try {
      const audio = new Audio(audioUrl)
      currentAudioInstance = audio
      playingMessageId.value = msg.id

      audio.onended = () => {
        if (playingMessageId.value === msg.id) {
          playingMessageId.value = null
        }
        currentAudioInstance = null
      }

      audio.onerror = (e) => {
        console.error('音频播放错误', e)
        message.error('音频播放异常')
        if (playingMessageId.value === msg.id) {
          playingMessageId.value = null
        }
        currentAudioInstance = null
      }

      await audio.play()
    } catch (playErr) {
      console.error('Audio play failed:', playErr)
      playingMessageId.value = null
      currentAudioInstance = null
      message.error('无法自动播放音频，请确保浏览器允许媒体播放')
    }
  }

  onBeforeUnmount(() => {
    stopCurrentAudio()
  })

  return {
    playingMessageId,
    audioLoadingMessageId,
    stopCurrentAudio,
    getReadAloudTitle,
    getReadAloudLabel,
    handleToggleReadAloud,
  }
}
