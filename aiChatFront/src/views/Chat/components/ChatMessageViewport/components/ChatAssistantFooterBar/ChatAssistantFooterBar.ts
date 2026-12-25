import type { Message } from '@/interface/conversation'
import {
  formatDuration,
  formatModelDisplayName,
  formatUsageTooltip,
  hasVisibleContent,
} from '../../ChatMessageViewport.types'

/** ChatAssistantFooterBar 组件属性 */
export interface ChatAssistantFooterBarProps {
  message: Message
  loading: boolean
  inCard?: boolean
  playingMessageId: string | null
  audioLoadingMessageId: string | null
  copiedMessageId: string | null
  savingCloudNoteMessageId?: string | null
  savedCloudNoteMessageIds?: Record<string, true>
}

/** 封装助手消息底栏操作文案与元数据格式化逻辑 */
export function useChatAssistantFooterBar(props: ChatAssistantFooterBarProps) {
  const getReadAloudTitle = (msgId: string): string => {
    if (props.audioLoadingMessageId === msgId) return '正在生成语音...'
    if (props.playingMessageId === msgId) return '点击停止播报'
    return '语音播报 (微软 Edge-TTS 零成本)'
  }

  const getReadAloudLabel = (msgId: string): string => {
    if (props.audioLoadingMessageId === msgId) return '生成中...'
    if (props.playingMessageId === msgId) return '播报中'
    return '朗读'
  }

  return {
    hasVisibleContent,
    getReadAloudTitle,
    getReadAloudLabel,
    formatModelDisplayName,
    formatUsageTooltip,
    formatDuration,
  }
}
