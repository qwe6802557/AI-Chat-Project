import type {
  ChatCreditChargeSummary,
  CodeCompletionRequest,
  CodeCompletionUsage,
  UserCreditsSnapshot,
} from '@erj/shared'

/**
 * 聚合完成的工具调用指令
 */
export interface AssembledToolCall {
  id: string
  name: string
  arguments: string
}

/**
 * 单轮流式推理结果
 */
export interface LlmStreamResult {
  answer: string
  reasoning: string
  toolCalls: AssembledToolCall[]
  finishReason: string | null
  usage: CodeCompletionUsage | null
  charge: ChatCreditChargeSummary | null
  creditsSnapshot: UserCreditsSnapshot | null
}

/**
 * 流式增量回调
 */
export interface LlmStreamCallbacks {
  onReasoningDelta?: (delta: string) => void
  onReasoningDone?: () => void
  onAnswerDelta?: (delta: string) => void
  onToolCallDelta?: () => void
  onCreditsUpdated?: (
    snapshot: UserCreditsSnapshot,
    charge?: ChatCreditChargeSummary | null,
  ) => void
  onFailover?: (failover: {
    primaryModelId: string
    activeModelId: string
    providerName: string
    reason: string
  }) => void
}

/**
 * 统一大模型推理供应者抽象（一期走 ERJ 云端积分代理，二期零改造扩展 BYOK 直连）
 */
export interface ILlmProvider {
  readonly name: string
  streamCompletion: (
    request: CodeCompletionRequest,
    callbacks: LlmStreamCallbacks,
    abortSignal: AbortSignal,
  ) => Promise<LlmStreamResult>
}
