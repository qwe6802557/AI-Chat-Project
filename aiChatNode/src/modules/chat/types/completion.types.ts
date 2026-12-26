/**
 * AI 对话相关的类型定义
 */
import type {
  AssistantReasoningMode,
  AssistantReasoningSource,
} from '../utils/assistant-content.util';

/**
 * 多模态内容部分 - 文本
 */
export interface TextContentPart {
  type: 'text';
  text: string;
}

/**
 * 多模态内容部分 - 图片 URL
 */
export interface ImageUrlContentPart {
  type: 'image_url';
  image_url: {
    url: string;
    detail?: 'auto' | 'low' | 'high';
  };
}

/**
 * 多模态内容（支持文本和图片）
 */
export type MultimodalContent = TextContentPart | ImageUrlContentPart;

/**
 * 聊天消息内容类型（支持纯文本或多模态数组）
 */
export type ChatMessageContent = string | MultimodalContent[];

/**
 * 工具调用事件元数据
 */
export interface StreamingToolCallEvent {
  id: string;
  name: string;
  title: string;
  icon: string;
  status:
    | 'calling'
    | 'executing'
    | 'success'
    | 'error'
    | 'pending_approval'
    | 'rejected';
  args?: Record<string, any>;
  durationMs?: number;
  output?: any;
  error?: string;
  approvalId?: string;
  riskLevel?: string;
  riskReason?: string;
}

/**
 * 聊天消息
 */
export interface ChatMessage {
  role: 'user' | 'assistant' | 'system' | 'tool';
  content: ChatMessageContent;
  name?: string;
  tool_call_id?: string;
  tool_calls?: any[];
}

/**
 * 补全选项
 */
export interface CompletionOptions {
  temperature?: number;
  maxTokens?: number;
  abortSignal?: AbortSignal;
  tools?: any[];
  toolChoice?: any;
  reasoningEffort?: 'auto' | 'low' | 'medium' | 'high' | 'max';
  promptCacheHint?: {
    enabled?: boolean;
    stablePrefixEndIndex?: number;
  };
}

/**
 * 用量统计
 */
export interface CompletionUsageStats {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  /** 上游返回的命中缓存输入 Token 数（用于阶梯按量计费的缓存折扣折算） */
  cachedPromptTokens?: number;
  estimatedInputCost?: number;
  estimatedOutputCost?: number;
  estimatedTotalCost?: number;
}

/**
 * 供应商熔断降级事件
 */
export interface FailoverEvent {
  primaryModelId: string;
  activeModelId: string;
  providerName: string;
  reason: string;
}

/**
 * 补全响应
 */
export interface CompletionResponse {
  content: string;
  model: string;
  usage: CompletionUsageStats;
  reasoning?: {
    mode: AssistantReasoningMode;
    source: AssistantReasoningSource;
    title?: string;
    content: string;
  } | null;
  toolCalls?: any[];
  failover?: FailoverEvent | null;
}

/**
 * 流式补全块
 */
export interface CompletionChunk {
  type?:
    | 'trace_started'
    | 'reasoning_start'
    | 'reasoning_delta'
    | 'reasoning_done'
    | 'answer_delta'
    | 'tool_call_start'
    | 'tool_call_result'
    | 'tool_approval_required'
    | 'agent_timeline_event'
    | 'steer_applied'
    | 'memory_recalled'
    | 'failover_notice'
    | 'done'
    | 'error';
  delta?: {
    content?: string;
    role?: string;
    tool_calls?: any[];
  };
  reasoning?: {
    mode?: AssistantReasoningMode;
    source?: AssistantReasoningSource;
    title?: string;
    content?: string;
  } | null;
  finish_reason?: string | null;
  usage?: CompletionUsageStats | null;
  error?: string;
  traceId?: string;
  toolCall?: StreamingToolCallEvent;
  failover?: FailoverEvent;
  timelineEvent?: any;
  steer?: {
    id: string;
    message: string;
    loopIndex: number;
    timestamp: number;
  };
  memoryRecall?: {
    recalledCount: number;
    hasCoreProfile: boolean;
    items: Array<{
      id: string;
      category: string;
      content: string;
      dateKey: string;
    }>;
  };
}

/**
 * 模型响应测速与健康指标
 */
export interface ModelLatencyResult {
  id: string;
  modelId: string;
  modelName: string;
  providerName: string;
  category: 'chat' | 'image' | 'video' | 'voice';
  status: 'healthy' | 'slow' | 'timeout' | 'error';
  connectTimeMs: number;
  firstTokenMs: number;
  totalTimeMs: number;
  httpStatus: number;
  sampleOutput?: string;
  errorMessage?: string;
  testedAt: string;
}
