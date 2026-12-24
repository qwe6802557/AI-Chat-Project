import type { Response } from 'express';
import type {
  CompletionChunk,
  CompletionUsageStats,
} from '../../chat/types/completion.types';

export type GatewayStreamResponse = Response & {
  flushHeaders?: () => void;
  flush?: () => void;
};

export interface GatewayStreamMetrics {
  emittedAnswerChars: number;
  emittedReasoningChars: number;
  emittedToolCallChars: number;
  emittedToolCallCount: number;
  lastFinishReason: string | null;
  latestUsage: CompletionUsageStats | null;
}

/**
 * 绑定 SSE 响应连接断开事件并返回 AbortController 及解绑句柄
 */
export function bindGatewayStreamAbort(res: GatewayStreamResponse): {
  signal: AbortSignal;
  isClosed: () => boolean;
  cleanup: () => void;
} {
  const abortController = new AbortController();
  let closed = false;
  const onClose = () => {
    closed = true;
    abortController.abort();
  };
  res.on?.('close', onClose);
  res.on?.('error', onClose);
  return {
    signal: abortController.signal,
    isClosed: () => closed,
    cleanup: () => {
      res.off?.('close', onClose);
      res.off?.('error', onClose);
    },
  };
}

/**
 * 配置兼容 OpenAI SSE 流的标准响应头并立即刷新
 */
export function initGatewaySseHeaders(res: GatewayStreamResponse): void {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');

  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }
}

/**
 * 写入单条 OpenAI SSE 数据帧并在支持时主动 flush
 */
function writeSseChunk(res: GatewayStreamResponse, payload: unknown): void {
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
  if (typeof res.flush === 'function') {
    res.flush();
  }
}

/**
 * 消费上游流式增量块，转换为 OpenAI `chat.completion.chunk` 格式写出并统计产出指标
 */
export async function consumeGatewayCompletionStream(params: {
  stream: AsyncIterable<CompletionChunk>;
  res: GatewayStreamResponse;
  chunkId: string;
  created: number;
  targetModelId: string;
  includeReasoning?: boolean;
  isClientClosed: () => boolean;
}): Promise<GatewayStreamMetrics> {
  const metrics: GatewayStreamMetrics = {
    emittedAnswerChars: 0,
    emittedReasoningChars: 0,
    emittedToolCallChars: 0,
    emittedToolCallCount: 0,
    lastFinishReason: null,
    latestUsage: null,
  };

  for await (const chunk of params.stream) {
    if (params.isClientClosed() || params.res.writableEnded) {
      break;
    }
    if (chunk.finish_reason) {
      metrics.lastFinishReason = chunk.finish_reason;
    }
    if (chunk.usage) {
      metrics.latestUsage = chunk.usage;
    }

    if (params.includeReasoning && chunk.type === 'reasoning_delta') {
      const reasoningText =
        chunk.delta?.content || chunk.reasoning?.content || '';
      if (reasoningText) {
        metrics.emittedReasoningChars += reasoningText.length;
        writeSseChunk(params.res, {
          id: params.chunkId,
          object: 'chat.completion.chunk',
          created: params.created,
          model: params.targetModelId,
          choices: [
            {
              index: 0,
              delta: { reasoning_content: reasoningText },
              finish_reason: null,
            },
          ],
        });
      }
      continue;
    }

    const deltaPayload: Record<string, unknown> = {};
    if (
      Array.isArray(chunk.delta?.tool_calls) &&
      chunk.delta.tool_calls.length > 0
    ) {
      metrics.emittedToolCallCount += chunk.delta.tool_calls.length;
      metrics.emittedToolCallChars += JSON.stringify(
        chunk.delta.tool_calls,
      ).length;
      deltaPayload.tool_calls = chunk.delta.tool_calls;
    }
    if (
      (chunk.type === 'answer_delta' || !chunk.type) &&
      typeof chunk.delta?.content === 'string' &&
      chunk.delta.content.length > 0
    ) {
      metrics.emittedAnswerChars += chunk.delta.content.length;
      deltaPayload.content = chunk.delta.content;
    }

    if (Object.keys(deltaPayload).length > 0) {
      writeSseChunk(params.res, {
        id: params.chunkId,
        object: 'chat.completion.chunk',
        created: params.created,
        model: params.targetModelId,
        choices: [
          {
            index: 0,
            delta: deltaPayload,
            finish_reason: null,
          },
        ],
      });
    }
  }

  return metrics;
}

/**
 * 根据流式统计结果估算有效 Token 用量（上游未返回 usage 时按字符数兜底）
 */
export function resolveEffectiveStreamUsage(
  metrics: GatewayStreamMetrics,
  estimatedPromptTokens: number,
): CompletionUsageStats {
  if (metrics.latestUsage) {
    return metrics.latestUsage;
  }
  const estimatedCompletionTokens = Math.max(
    0,
    Math.ceil(
      (metrics.emittedAnswerChars +
        metrics.emittedReasoningChars +
        metrics.emittedToolCallChars) /
        3.5,
    ),
  );
  return {
    promptTokens: estimatedPromptTokens,
    completionTokens: estimatedCompletionTokens,
    totalTokens: estimatedPromptTokens + estimatedCompletionTokens,
  };
}

export function resolveGatewayStreamOutcome(metrics: GatewayStreamMetrics): {
  hasValidOutput: boolean;
  finishReason: string;
} {
  const hasValidOutput =
    metrics.emittedAnswerChars > 0 ||
    metrics.emittedToolCallCount > 0 ||
    metrics.emittedReasoningChars > 0;
  const finishReason =
    metrics.emittedToolCallCount > 0
      ? metrics.lastFinishReason || 'tool_calls'
      : metrics.lastFinishReason || 'stop';
  return { hasValidOutput, finishReason };
}

/**
 * 写入 SSE 结束帧、可选 usage 帧以及 `[DONE]` 终止标记
 */
export function writeGatewaySseCompletionTail(
  res: GatewayStreamResponse,
  params: {
    chunkId: string;
    created: number;
    targetModelId: string;
    finishReason: string;
    includeUsage?: boolean;
    usage: CompletionUsageStats;
  },
): void {
  const finalPayload = {
    id: params.chunkId,
    object: 'chat.completion.chunk',
    created: params.created,
    model: params.targetModelId,
    choices: [
      {
        index: 0,
        delta: {},
        finish_reason: params.finishReason,
      },
    ],
  };
  res.write(`data: ${JSON.stringify(finalPayload)}\n\n`);

  if (params.includeUsage) {
    const usageChunk = {
      id: params.chunkId,
      object: 'chat.completion.chunk',
      created: params.created,
      model: params.targetModelId,
      choices: [],
      usage: {
        prompt_tokens: params.usage.promptTokens,
        completion_tokens: params.usage.completionTokens,
        total_tokens: params.usage.totalTokens,
      },
    };
    res.write(`data: ${JSON.stringify(usageChunk)}\n\n`);
  }

  res.write('data: [DONE]\n\n');
  res.end();
}

/**
 * 流式调用失败时的错误输出兜底（未发响应头返回 500 JSON，已发则推送 SSE 错误帧）
 */
export function writeGatewaySseError(
  res: GatewayStreamResponse,
  errMsg: string,
): void {
  if (!res.headersSent) {
    res.status(500).json({
      error: {
        message: errMsg,
        type: 'api_error',
        code: 'internal_error',
      },
    });
  } else if (!res.writableEnded) {
    res.write(
      `data: ${JSON.stringify({
        error: { message: errMsg || 'Stream generation failed' },
      })}\n\n`,
    );
    res.write('data: [DONE]\n\n');
    res.end();
  }
}
