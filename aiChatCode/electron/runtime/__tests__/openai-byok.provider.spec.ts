import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearByokCompatibilityCache,
  OpenAiByokProvider,
} from '../llm/openai-byok.provider'

function makeSseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk))
      }
      controller.close()
    },
  })
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  })
}

describe('OpenAiByokProvider maxTokens 与 stream_options 兼容降级', () => {
  beforeEach(() => {
    clearByokCompatibilityCache()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('透传 max_tokens 并在 400 拒绝 stream_options 时自动去参重试并缓存端点', async () => {
    const capturedBodies: Array<Record<string, unknown>> = []
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>
      capturedBodies.push(body)
      if (capturedBodies.length === 1) {
        return new Response(
          JSON.stringify({
            error: { message: "Unknown parameter: 'stream_options'." },
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return makeSseResponse([
        'data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\n',
        'data: [DONE]\n\n',
      ])
    })

    const provider = new OpenAiByokProvider('http://127.0.0.1:9999/v1', 'sk-test')
    const first = await provider.streamCompletion(
      {
        model: 'gpt-4o-mini',
        clientRequestId: 'req_byok_1',
        maxTokens: 256,
        messages: [{ role: 'user', content: 'hi' }],
      },
      {},
      new AbortController().signal,
    )
    expect(first.answer).toBe('ok')
    expect(capturedBodies).toHaveLength(2)
    expect(capturedBodies[0].max_tokens).toBe(256)
    expect(capturedBodies[0].stream_options).toEqual({ include_usage: true })
    expect(capturedBodies[1].max_tokens).toBe(256)
    expect(capturedBodies[1].stream_options).toBeUndefined()

    const second = await provider.streamCompletion(
      {
        model: 'gpt-4o-mini',
        clientRequestId: 'req_byok_2',
        maxTokens: 128,
        messages: [{ role: 'user', content: 'again' }],
      },
      {},
      new AbortController().signal,
    )
    expect(second.answer).toBe('ok')
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(capturedBodies[2].max_tokens).toBe(128)
    expect(capturedBodies[2].stream_options).toBeUndefined()
  })
})
