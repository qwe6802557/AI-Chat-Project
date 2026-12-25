import type { SearchSource, ToolCallItem } from './chat'

export type AttachmentType = 'image' | 'pdf' | 'document'

export interface MessageUsageStats {
  promptTokens: number
  completionTokens: number
  totalTokens: number
  estimatedInputCost?: number
  estimatedOutputCost?: number
  estimatedTotalCost?: number
}

export interface MessageChargeSummary {
  id: string
  clientRequestId: string
  modelId: string
  billingMode: string
  credits: number
  status: string
}

export interface MessageReasoning {
  mode: 'summary' | 'raw' | 'omitted'
  source: 'provider_summary' | 'provider_block' | 'extracted_tag' | 'none'
  title?: string
  content: string
  status?: 'streaming' | 'done' | 'stopped'
}

export interface ConversationUsageSummary {
  lastModel?: string | null
  totalPromptTokens: number
  totalCompletionTokens: number
  totalTokens: number
  totalEstimatedCost: number
  totalChargedCredits: number
}

export type ConversationSortMode = 'recent' | 'tokens_desc' | 'cost_desc'

export type ConversationFilterMode = 'all' | 'with_tokens' | 'with_cost'

export interface ConversationStatsSummary {
  totalSessions: number
  visibleSessions: number
  billableSessions: number
  totalTokens: number
  totalEstimatedCost: number
  topModel?: string | null
}

/**
 * 消息附件接口
 */
export interface MessageAttachment {
  id?: string
  type: AttachmentType
  name: string
  preview: string
  base64?: string
  url?: string
  mimeType?: string
  sizeBytes?: number
  charCount?: number | null
  extractedText?: string | null
}

export interface FailoverInfo {
  primaryModelId: string
  activeModelId: string
  providerName: string
  reason?: string
}

/**
 * 消息接口
 */
export interface Message {
  id: string
  role: 'user' | 'assistant'
  content: string
  timestamp: number
  /** 关联的后台运行 ID（clientRequestId），用于 F5 刷新后快照与消息精准去重 */
  runId?: string
  streaming?: boolean
  model?: string
  failover?: FailoverInfo | null
  usage?: MessageUsageStats
  charge?: MessageChargeSummary
  reasoning?: MessageReasoning
  durationMs?: number | null
  sources?: SearchSource[]
  searchStatus?: 'searching' | 'done'
  searchQuery?: string
  toolCalls?: ToolCallItem[]
  traceId?: string | null
  agentTimeline?: import('@/interface/chat').SwarmTimelineEvent[]
  steers?: Array<{ id: string; message: string; loopIndex: number; timestamp: number }>
  memoryRecall?: {
    profileRecalled: boolean
    recalledCount: number
    coreSummary?: string
    items: Array<{
      id: string
      category: string
      summary: string
      similarity?: number
    }>
  }
  attachments?: MessageAttachment[]
  artifacts?: import('@/views/Chat/utils/assistantContent').ExtractedArtifactTag[]
  stopped?: boolean
  error?: string
}

/**
 * 排队消息接口
 */
export interface QueuedMessage {
  id: string
  conversationId: string
  prompt: string
  createdAt: number
  model?: string
  webSearch?: boolean
  knowledgeBaseIds?: string[]
  useCloudNotes?: boolean
  fileIds?: string[]
  serverFiles?: import('@/interface/upload').ServerFileInfo[]
}

/**
 * 对话接口
 */
export interface Conversation {
  id: string
  title: string
  messages: Message[]
  usageSummary?: ConversationUsageSummary
  createdAt: number
  updatedAt: number
  sessionId?: string
  knowledgeBaseIds?: string[]
  useCloudNotes?: boolean
  queuedMessages?: QueuedMessage[]
}
