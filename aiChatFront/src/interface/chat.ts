export interface SwarmTimelineEvent {
  id: string
  type: 'handoff' | 'subagent_execution' | 'conclude' | 'dag_node'
  timestamp: number
  fromAgent: string
  toAgent: string
  nodeId?: string
  modelId?: string
  task?: string
  outputSnippet?: string
  durationMs?: number
  status: 'running' | 'completed' | 'failed' | 'skipped'
}

import type { UserCredits } from '@/types/user'
import type { PptStylePreference } from '@/interface/presentation'

/**
 * 返回的附件信息
 */
export interface BackendAttachment {
  id: string
  url: string
  name: string
  type: string
  category?: 'image' | 'pdf' | 'document'
  sizeBytes: number
  width?: number | null
  height?: number | null
  charCount?: number | null
  extractedText?: string | null
}

/**
 * 用量统计
 */
export interface UsageStats {
  promptTokens: number
  completionTokens: number
  totalTokens: number
  estimatedInputCost?: number
  estimatedOutputCost?: number
  estimatedTotalCost?: number
}

export interface ChatChargeSummary {
  id: string
  clientRequestId: string
  modelId: string
  billingMode: string
  credits: number
  status: string
}

export interface BackendReasoning {
  mode: 'summary' | 'raw' | 'omitted'
  source: 'provider_summary' | 'provider_block' | 'extracted_tag' | 'none'
  title?: string
  content: string
}

/**
 * 联网检索与知识库来源
 */
export interface SearchSource {
  id: number
  title: string
  url: string
  snippet: string
  icon?: string
  sitename?: string
  isKnowledgeBase?: boolean
  score?: number
  knowledgeBaseId?: string
  documentId?: string
  chunkId?: string
  chunkIndex?: number
  hitSource?: 'hybrid' | 'dense' | 'sparse'
  denseScore?: number
  rerankScore?: number
  matchedTerms?: string[]
  highlights?: Array<{ start: number; end: number; term: string }>
  chunkType?: 'text' | 'visual'
  assetId?: string
  assetType?: string
  visualType?: string
  pageNumber?: number
  visualAssetUrl?: string
  visualInjected?: boolean
}

/**
 * 聊天消息
 */
export interface BackendChatMessage {
  id: string
  userId: string
  sessionId: string
  userMessage: string
  aiMessage: string
  reasoning?: BackendReasoning | null
  model: string
  usage?: UsageStats | null
  charge?: ChatChargeSummary | null
  attachments?: BackendAttachment[]
  durationMs?: number | null
  sources?: SearchSource[] | null
  toolCalls?: ToolCallItem[] | null
  traceId?: string | null
  agentTimeline?: SwarmTimelineEvent[] | null
  createdAt: string
  updatedAt: string
}

/**
 * 后端会话数据
 */
export interface BackendChatSession {
  id: string
  userId: string
  title: string
  isArchived: boolean
  isDeleted: boolean
  lastMessagePreview: string | null
  lastActiveAt: string | null
  messageCount: number
  usageSummary?: {
    lastModel?: string | null
    totalPromptTokens: number
    totalCompletionTokens: number
    totalTokens: number
    totalEstimatedCost: number
    totalChargedCredits: number
  }
  createdAt: string
  updatedAt: string
  chatMessages?: BackendChatMessage[]
  knowledgeBaseIds?: string[]
}

/**
 * 发送聊天消息请求参数
 */
export interface SendMessageParams {
  userId: string
  sessionId?: string
  clientRequestId?: string
  message: string
  model?: string
  temperature?: number
  maxTokens?: number
  fileIds?: string[]
  webSearch?: boolean
  enabledTools?: string[]
  knowledgeBaseIds?: string[]
  roleId?: string | null
  workflowId?: string | null
  pptStyle?: PptStylePreference
}

/**
 * 工具调用状态与数据项
 */
export interface ToolCallItem {
  id: string
  name: string
  title?: string
  arguments?: any
  args?: any
  output?: any
  error?: string
  result?: any
  status:
    | 'calling'
    | 'executing'
    | 'completed'
    | 'failed'
    | 'success'
    | 'error'
    | 'pending_approval'
    | 'rejected'
  durationMs?: number
  approvalId?: string
  riskLevel?: 'low' | 'medium' | 'high'
  riskReason?: string
}

/**
 * 聊天消息响应
 */
export interface ChatMessageResponse {
  id: string
  sessionId: string
  message: string
  reasoning?: BackendReasoning | null
  model: string
  usage?: UsageStats | null
  durationMs?: number | null
  sources?: SearchSource[] | null
  toolCalls?: ToolCallItem[] | null
  charge?: ChatChargeSummary
  creditsSnapshot?: UserCredits
  createdAt: string
}

/**
 * 流式聊天数据块
 */
export interface StreamChunk {
  type?:
    | 'trace_started'
    | 'search_start'
    | 'search_sources'
    | 'tool_call_start'
    | 'tool_call_result'
    | 'tool_approval_required'
    | 'agent_timeline_event'
    | 'tool_start'
    | 'tool_result'
    | 'reasoning_start'
    | 'reasoning_delta'
    | 'reasoning_done'
    | 'answer_delta'
    | 'steer_applied'
    | 'memory_recalled'
    | 'failover_notice'
    | 'done'
    | 'error'
  traceId?: string | null
  timelineEvent?: SwarmTimelineEvent
  agentTimeline?: SwarmTimelineEvent[] | null
  delta?: string
  finish_reason: string | null
  sessionId?: string
  message?: string
  reasoning?: BackendReasoning | null
  model?: string
  failover?: {
    primaryModelId: string
    activeModelId: string
    providerName: string
    reason?: string
  } | null
  usage?: UsageStats
  durationMs?: number | null
  query?: string
  sources?: SearchSource[]
  tool?: any
  toolCall?: ToolCallItem
  toolCalls?: ToolCallItem[]
  charge?: ChatChargeSummary
  creditsSnapshot?: UserCredits
  error?: string
  steer?: {
    id: string
    message: string
    loopIndex: number
    timestamp: number
  }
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
}

/**
 * 流式聊天控制器
 */
export interface StreamRequestController {
  close: () => void
}

/**
 * 获取聊天历史参数
 */
export interface GetHistoryParams {
  sessionId?: string
  userId?: string
  limit?: number
}

/**
 * 获取会话列表参数
 */
export interface GetSessionListParams {
  userId: string
  includeArchived?: boolean
}

/**
 * 创建新会话参数
 */
export interface CreateSessionParams {
  userId: string
  title?: string
}

/**
 * 删除会话参数
 */
export interface DeleteSessionParams {
  id: string
}

/**
 * 清空所有会话参数
 */
export interface ClearAllSessionsParams {
  userId: string
}

/**
 * 清空所有会话响应
 */
export interface ClearAllSessionsResponse {
  message: string
  deletedCount: number
}

/**
 * 获取会话消息参数
 */
export interface GetSessionMessagesParams {
  sessionId: string
  page?: number
  pageSize?: number
  order?: 'asc' | 'desc'
}

/**
 * 会话消息响应
 */
export interface SessionMessagesResponse {
  messages: BackendChatMessage[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}

/**
 * 更新会话标题参数
 */
export interface UpdateSessionTitleParams {
  id: string
  title?: string
  isArchived?: boolean
  knowledgeBaseIds?: string[]
}

/**
 * 上传文件响应
 */
export interface UploadedFileResponse {
  id: string
  url: string
  name: string
  mime: string
  category?: 'image' | 'pdf' | 'document'
  sizeBytes: number
  width?: number | null
  height?: number | null
  charCount?: number | null
  extractedText?: string | null
  truncated?: boolean
}
