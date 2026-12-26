import {
  createSseParser,
  type CodeCompletionRequest,
  type CodeCompletionUsage,
} from '@erj/shared'
import type {
  AssembledToolCall,
  ILlmProvider,
  LlmStreamCallbacks,
  LlmStreamResult,
} from './provider.interface'

interface OpenAiStreamChunk {
  choices?: Array<{
    delta?: {
      content?: string | null
      reasoning_content?: string | null
      tool_calls?: Array<{
        index?: number
        id?: string
        function?: {
          name?: string
          arguments?: string
        }
      }>
    }
    finish_reason?: string | null
  }>
  usage?: {
    prompt_tokens?: number
    completion_tokens?: number
    total_tokens?: number
    prompt_tokens_details?: {
      cached_tokens?: number
    }
    cache_read_input_tokens?: number
  }
}

const unsupportedStreamOptionsEndpoints = new Set<string>()
const unsupportedReasoningEffortEndpoints = new Set<string>()

export function clearByokCompatibilityCache(): void {
  unsupportedStreamOptionsEndpoints.clear()
  unsupportedReasoningEffortEndpoints.clear()
}

function isStreamOptionsRejectedError(status: number, errMsg: string): boolean {
  if (status !== 400 && status !== 422) return false
  return /stream_options|include_usage|unknown parameter|extra_forbidden|unrecognized request argument/i.test(
    errMsg,
  )
}

function isReasoningEffortRejectedError(status: number, errMsg: string): boolean {
  if (status !== 400 && status !== 422) return false
  return /reasoning_effort|thinking|unknown parameter|extra_forbidden|unrecognized request argument/i.test(
    errMsg,
  )
}

function mapByokReasoningEffort(
  effort?: CodeCompletionRequest['reasoningEffort'],
): 'low' | 'medium' | 'high' | undefined {
  if (!effort || effort === 'auto') return undefined
  return effort === 'max' ? 'high' : effort
}

/**
 * 用户自有 OpenAI 兼容 API Key (BYOK) 直连推理提供器
 * 不经由云端积分扣费，直连用户配置的兼容端点进行流式补全与工具调用
 */
export class OpenAiByokProvider implements ILlmProvider {
  readonly name = 'openai-byok'

  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
  ) {}

  private buildEndpoint(): string {
    const clean = this.baseUrl.trim().replace(/\/+$/, '')
    if (/\/chat\/completions$/i.test(clean)) return clean
    if (/\/v\d+$/i.test(clean)) return `${clean}/chat/completions`
    return `${clean}/v1/chat/completions`
  }

  async streamCompletion(
    request: CodeCompletionRequest,
    callbacks: LlmStreamCallbacks,
    abortSignal: AbortSignal,
  ): Promise<LlmStreamResult> {
    if (!this.baseUrl.trim() || !this.apiKey.trim()) {
      throw new Error('BYOK 配置不完整：请先填写服务地址 (Base URL) 与 API Key')
    }

    const endpoint = this.buildEndpoint()
    const mappedEffort = mapByokReasoningEffort(request.reasoningEffort)
    const buildPayload = (
      includeStreamOptions: boolean,
      includeReasoningEffort: boolean,
    ): Record<string, unknown> => {
      const body: Record<string, unknown> = {
        model: request.model,
        messages: request.messages,
        stream: true,
      }
      if (includeStreamOptions) {
        body.stream_options = { include_usage: true }
      }
      if (includeReasoningEffort && mappedEffort) {
        body.reasoning_effort = mappedEffort
      }
      if (
        typeof request.maxTokens === 'number' &&
        Number.isFinite(request.maxTokens) &&
        request.maxTokens > 0
      ) {
        body.max_tokens = Math.floor(request.maxTokens)
      }
      if (request.tools && request.tools.length > 0) {
        body.tools = request.tools
        body.tool_choice = request.toolChoice ?? 'auto'
      }
      return body
    }

    const sendRequest = async (
      includeStreamOptions: boolean,
      includeReasoningEffort: boolean,
    ): Promise<Response> =>
      fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
          Authorization: `Bearer ${this.apiKey.trim()}`,
        },
        body: JSON.stringify(buildPayload(includeStreamOptions, includeReasoningEffort)),
        signal: abortSignal,
      })

    const parseErrorMessage = async (res: Response): Promise<string> => {
      let errMsg = `BYOK 上游接口请求失败 (HTTP ${res.status})`
      try {
        const text = await res.text()
        const parsed = JSON.parse(text) as { message?: string; error?: { message?: string } }
        errMsg = parsed.error?.message || parsed.message || errMsg
      } catch {
        // 保留默认状态码错误信息
      }
      return errMsg
    }

    let sentStreamOptions = !unsupportedStreamOptionsEndpoints.has(endpoint)
    let sentReasoningEffort =
      Boolean(mappedEffort) && !unsupportedReasoningEffortEndpoints.has(endpoint)
    let response = await sendRequest(sentStreamOptions, sentReasoningEffort)

    if (!response.ok) {
      const firstErrMsg = await parseErrorMessage(response)
      if (
        sentReasoningEffort &&
        isReasoningEffortRejectedError(response.status, firstErrMsg)
      ) {
        unsupportedReasoningEffortEndpoints.add(endpoint)
        sentReasoningEffort = false
        response = await sendRequest(sentStreamOptions, false)
        if (!response.ok) {
          const secondErrMsg = await parseErrorMessage(response)
          if (sentStreamOptions && isStreamOptionsRejectedError(response.status, secondErrMsg)) {
            unsupportedStreamOptionsEndpoints.add(endpoint)
            sentStreamOptions = false
            response = await sendRequest(false, false)
            if (!response.ok) {
              throw new Error(await parseErrorMessage(response))
            }
          } else {
            throw new Error(secondErrMsg)
          }
        }
      } else if (sentStreamOptions && isStreamOptionsRejectedError(response.status, firstErrMsg)) {
        unsupportedStreamOptionsEndpoints.add(endpoint)
        sentStreamOptions = false
        response = await sendRequest(false, sentReasoningEffort)
        if (!response.ok) {
          throw new Error(await parseErrorMessage(response))
        }
      } else {
        throw new Error(firstErrMsg)
      }
    }

    if (!response.body) {
      throw new Error('BYOK 接口未返回可读流响应体')
    }

    let answer = ''
    let reasoning = ''
    let reasoningEnded = false
    let finishReason: string | null = null
    let usage: CodeCompletionUsage | null = null
    const toolCallMap = new Map<number, AssembledToolCall>()

    const parser = createSseParser((rawPayload) => {
      if (rawPayload === '[DONE]') return
      let chunk: OpenAiStreamChunk
      try {
        chunk = JSON.parse(rawPayload) as OpenAiStreamChunk
      } catch {
        return
      }

      if (chunk.usage) {
        const promptTokens = chunk.usage.prompt_tokens ?? 0
        const completionTokens = chunk.usage.completion_tokens ?? 0
        const cachedPromptTokens =
          typeof chunk.usage.prompt_tokens_details?.cached_tokens === 'number'
            ? chunk.usage.prompt_tokens_details.cached_tokens
            : typeof chunk.usage.cache_read_input_tokens === 'number'
              ? chunk.usage.cache_read_input_tokens
              : undefined
        usage = {
          promptTokens,
          completionTokens,
          totalTokens: chunk.usage.total_tokens ?? promptTokens + completionTokens,
          ...(cachedPromptTokens !== undefined ? { cachedPromptTokens } : {}),
        }
      }

      const choice = chunk.choices?.[0]
      if (!choice) return
      if (choice.finish_reason) {
        finishReason = choice.finish_reason
      }

      const delta = choice.delta
      if (!delta) return

      if (delta.reasoning_content) {
        reasoning += delta.reasoning_content
        callbacks.onReasoningDelta?.(delta.reasoning_content)
      }

      if (delta.content) {
        if (reasoning && !reasoningEnded) {
          reasoningEnded = true
          callbacks.onReasoningDone?.()
        }
        answer += delta.content
        callbacks.onAnswerDelta?.(delta.content)
      }

      if (Array.isArray(delta.tool_calls)) {
        if (delta.tool_calls.length > 0) {
          callbacks.onToolCallDelta?.()
        }
        if (reasoning && !reasoningEnded) {
          reasoningEnded = true
          callbacks.onReasoningDone?.()
        }
        for (const fragment of delta.tool_calls) {
          const index = fragment.index ?? 0
          const existing = toolCallMap.get(index)
          if (!existing) {
            toolCallMap.set(index, {
              id: fragment.id || `byok_call_${Date.now()}_${index}`,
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

    if (reasoning && !reasoningEnded) {
      callbacks.onReasoningDone?.()
    }

    return {
      answer,
      reasoning,
      toolCalls: Array.from(toolCallMap.values()).filter((tc) => tc.name),
      finishReason,
      usage,
      charge: null,
      creditsSnapshot: null,
    }
  }
}
