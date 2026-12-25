import type { Message } from '@/interface/conversation'
import type { PptStylePreference } from '@/interface/presentation'
import type { ServerFileInfo } from '@/interface/upload'

/** ChatArea 模型下拉项定义 */
export interface ChatAreaModelOption {
  label: string
  value: string
  inputPrice?: number
  outputPrice?: number
  reserveCredits?: number
  reasoningCapability?: 'none' | 'summary' | 'raw'
  reasoningBadgeLabel?: string
  supportsVision?: boolean
}

/** ChatArea 组件 Props */
export interface ChatAreaProps {
  messages: Message[]
  loading: boolean
  selectedModel: string
  modelOptions: ChatAreaModelOption[]
  modelsLoading?: boolean
  currentSessionId?: string
  hasMoreMessages?: boolean
  loadMoreMessages?: (sessionId: string, page: number) => Promise<void>
  selectedModelInputPrice?: number
  selectedModelOutputPrice?: number
  selectedModelReserveCredits?: number
  selectedModelReasoningCapability?: 'none' | 'summary' | 'raw'
  selectedModelReasoningBadgeLabel?: string
  currentCreditsRemaining?: number
  hasCreditSnapshot?: boolean
  initialLoading?: boolean
  sessionLoading?: boolean
  isQueuePaused?: boolean
}

/** 发送消息附带选项 */
export interface ChatAreaSendOptions {
  fileIds?: string[]
  serverFiles?: ServerFileInfo[]
  webSearch?: boolean
  knowledgeBaseIds?: string[]
  useCloudNotes?: boolean
  roleId?: string | null
  workflowId?: string | null
  pptStyle?: PptStylePreference
}

/** 重试消息附带选项 */
export interface ChatAreaRetryOptions {
  knowledgeBaseIds?: string[]
  useCloudNotes?: boolean
  roleId?: string | null
  workflowId?: string | null
}

/** 判断文件名是否为电子表格 */
export const isSpreadsheetFilename = (name?: string): boolean =>
  /\.(xlsx|xls|csv)$/i.test(name || '')

/** 判断文本是否包含 PPT/汇报演示意图关键词 */
export const hasPptIntentKeyword = (text?: string): boolean =>
  /(ppt|pptx|幻灯片|演示文稿|汇报材料|汇报稿|复盘报告)/i.test(text || '')
