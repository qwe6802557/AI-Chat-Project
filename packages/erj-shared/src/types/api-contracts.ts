/**
 * ERJ 跨端共享 API 与推理流契约类型
 */

export interface ResponseData<T = unknown> {
  code: number
  data: T
  message: string
}

export interface UserCreditsSnapshot {
  total: number
  consumed: number
  remaining: number
  reserved: number
}

export interface ChatCreditChargeSummary {
  id: string
  clientRequestId: string
  modelId: string
  billingMode: string
  credits: number
  status: 'reserved' | 'captured' | 'released' | 'refunded' | string
}

export interface SharedUserProfile {
  id: string
  username: string
  email?: string | null
  phone?: string | null
  role?: 'admin' | 'user' | string
  avatar?: string | null
  credits?: UserCreditsSnapshot
}

export interface SharedAiModel {
  id: string
  modelId: string
  modelName: string
  category?: 'chat' | 'image' | 'video' | 'voice' | string
  contextLength?: number
  maxOutput?: number
  creditCost?: number
  billingMode?: string
  isActive?: boolean
  supportsVision?: boolean
  supportsReasoning?: boolean
  description?: string | null
  plazaMeta?: {
    shortName?: string
    vendor?: string
    tags?: string[]
    badges?: string[]
    supportsToolCalling?: boolean
    pricingRule?: {
      billingBadge?: string
      minCredits?: number
    }
  } | null
}

export interface CodeToolCallFragment {
  index?: number
  id?: string
  type?: 'function' | string
  function?: {
    name?: string
    arguments?: string
  }
}

export interface CodeTextContentPart {
  type: 'text'
  text: string
}

export interface CodeImageUrlContentPart {
  type: 'image_url'
  image_url: {
    url: string
    detail?: 'auto' | 'low' | 'high'
  }
}

export type CodeMessageContentPart =
  | CodeTextContentPart
  | CodeImageUrlContentPart
  | Record<string, unknown>

export interface CodeCompletionMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content?: string | CodeMessageContentPart[] | null
  name?: string
  tool_call_id?: string
  tool_calls?: Array<{
    id: string
    type: 'function'
    function: {
      name: string
      arguments: string
    }
  }>
}

export interface CodeToolDefinition {
  type: 'function'
  function: {
    name: string
    description: string
    parameters: Record<string, unknown>
  }
}

export interface CodeCompletionRequest {
  model: string
  clientRequestId: string
  sessionId?: string
  messages: CodeCompletionMessage[]
  tools?: CodeToolDefinition[]
  toolChoice?: 'auto' | 'none' | 'required' | Record<string, unknown>
  temperature?: number
  maxTokens?: number
}

export interface CodeCompletionUsage {
  promptTokens: number
  completionTokens: number
  totalTokens: number
  cachedPromptTokens?: number
  estimatedTotalCost?: number
}

export type CodeCompletionStreamEvent =
  | {
      type: 'reasoning_start'
      reasoning?: { mode?: string; source?: string; title?: string }
    }
  | {
      type: 'reasoning_delta'
      content: string
      reasoning?: { mode?: string; source?: string; title?: string }
    }
  | {
      type: 'reasoning_done'
      reasoning?: { mode?: string; source?: string; title?: string; content?: string } | null
    }
  | {
      type: 'answer_delta'
      content: string
    }
  | {
      type: 'tool_call_delta'
      toolCalls: CodeToolCallFragment[]
    }
  | {
      type: 'failover_notice'
      failover: {
        primaryModelId: string
        activeModelId: string
        providerName: string
        reason: string
      }
    }
  | {
      type: 'done'
      finishReason?: string | null
      usage?: CodeCompletionUsage | null
      charge?: ChatCreditChargeSummary | null
      creditsSnapshot?: UserCreditsSnapshot | null
    }
  | {
      type: 'error'
      error: string
      creditsSnapshot?: UserCreditsSnapshot | null
    }
