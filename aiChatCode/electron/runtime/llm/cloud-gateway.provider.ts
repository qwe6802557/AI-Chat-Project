import {
  createSseParser,
  type ChatCreditChargeSummary,
  type CodeCompletionRequest,
  type CodeCompletionStreamEvent,
  type CodeCompletionUsage,
  type UserCreditsSnapshot,
} from '@erj/shared'
import type {
  AssembledToolCall,
  ILlmProvider,
  LlmStreamCallbacks,
  LlmStreamResult,
} from './provider.interface'

/**
 * ERJ 云端编码推理网关客户端（对接 aiChatNode POST /code-gateway/completions）
 */
export class ErjCloudGatewayProvider implements ILlmProvider {
  readonly name = 'erj-cloud-gateway'

  constructor(
    private readonly apiBaseUrl: string,
    private readonly jwtToken: string,
  ) {}

  async streamCompletion(
    request: CodeCompletionRequest,
    callbacks: LlmStreamCallbacks,
    abortSignal: AbortSignal,
  ): Promise<LlmStreamResult> {
    const endpoint = `${this.apiBaseUrl.replace(/\/+$/, '')}/code-gateway/completions`
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        Authorization: `Bearer ${this.jwtToken}`,
      },
      body: JSON.stringify(request),
      signal: abortSignal,
    })

    if (!response.ok) {
      let errMsg = `云端推理网关请求失败 (HTTP ${response.status})`
      try {
        const text = await response.text()
        const parsed = JSON.parse(text) as { message?: string; error?: { message?: string } }
        errMsg = parsed.message || parsed.error?.message || errMsg
      } catch {
        // 保留默认状态码错误
      }
      throw new Error(errMsg)
    }

    if (!response.body) {
      throw new Error('云端推理网关未返回可读流响应体')
    }

    let answer = ''
    let reasoning = ''
    let finishReason: string | null = null
    let usage: CodeCompletionUsage | null = null
    let charge: ChatCreditChargeSummary | null = null
    let creditsSnapshot: UserCreditsSnapshot | null = null
    let streamError: string | null = null
    const toolCallMap = new Map<number, AssembledToolCall>()

    const parser = createSseParser((rawPayload) => {
      let evt: CodeCompletionStreamEvent
      try {
        evt = JSON.parse(rawPayload) as CodeCompletionStreamEvent
      } catch {
        return
      }

      if (evt.type === 'reasoning_delta' && evt.content) {
        reasoning += evt.content
        callbacks.onReasoningDelta?.(evt.content)
        return
      }

      if (evt.type === 'reasoning_done') {
        callbacks.onReasoningDone?.()
        return
      }

      if (evt.type === 'failover_notice' && evt.failover) {
        callbacks.onFailover?.(evt.failover)
        return
      }

      if (evt.type === 'answer_delta' && evt.content) {
        answer += evt.content
        callbacks.onAnswerDelta?.(evt.content)
        return
      }

      if (evt.type === 'tool_call_delta' && Array.isArray(evt.toolCalls)) {
        if (evt.toolCalls.length > 0) {
          callbacks.onToolCallDelta?.()
        }
        for (const fragment of evt.toolCalls) {
          const index = fragment.index ?? 0
          const existing = toolCallMap.get(index)
          if (!existing) {
            toolCallMap.set(index, {
              id: fragment.id || `call_${Date.now()}_${index}`,
              name: fragment.function?.name || '',
              arguments: fragment.function?.arguments || '',
            })
          } else {
            if (fragment.id && !existing.id) existing.id = fragment.id
            if (fragment.function?.name) existing.name += fragment.function.name
            if (fragment.function?.arguments) {
              existing.arguments += fragment.function.arguments
            }
          }
        }
        return
      }

      if (evt.type === 'done') {
        finishReason = evt.finishReason ?? 'stop'
        usage = evt.usage ?? null
        charge = evt.charge ?? null
        creditsSnapshot = evt.creditsSnapshot ?? null
        if (creditsSnapshot) {
          callbacks.onCreditsUpdated?.(creditsSnapshot, charge)
        }
        return
      }

      if (evt.type === 'error') {
        streamError = evt.error || '云端推理流返回错误'
        if (evt.creditsSnapshot) {
          creditsSnapshot = evt.creditsSnapshot
          callbacks.onCreditsUpdated?.(evt.creditsSnapshot, null)
        }
      }
    })

    const reader = response.body.getReader()
    const decoder = new TextDecoder('utf-8')
    try {
      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        if (value) {
          parser.push(decoder.decode(value, { stream: true }))
        }
      }
      parser.push(decoder.decode())
      parser.flush()
    } finally {
      reader.releaseLock()
    }

    if (streamError) {
      throw new Error(streamError)
    }

    const toolCalls = Array.from(toolCallMap.values()).filter((tc) => tc.name)
    return {
      answer,
      reasoning,
      toolCalls,
      finishReason,
      usage,
      charge,
      creditsSnapshot,
    }
  }
}
