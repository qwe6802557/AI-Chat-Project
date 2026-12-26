import type { ChatMessage, CompletionOptions } from '../types/completion.types';

export type ReasoningEffortLevel = 'auto' | 'low' | 'medium' | 'high' | 'max';

export interface PromptCacheHintOptions {
  enabled?: boolean;
  stablePrefixEndIndex?: number;
}

const EPHEMERAL_CACHE_CONTROL = { type: 'ephemeral' } as const;

/**
 * 判断模型是否支持 Anthropic / OpenRouter 风格的显式 cache_control 断点标记
 */
export function supportsExplicitCacheControl(model: string): boolean {
  const normalized = model.trim().toLowerCase();
  return (
    normalized.startsWith('anthropic/claude') ||
    normalized.startsWith('claude-') ||
    normalized.includes('/claude-')
  );
}

/**
 * 将客户端请求的思考力度档位映射为上游 OpenAI 兼容协议的 reasoning_effort 参数
 * - auto 或未传时返回 undefined，完全沿用上游默认行为
 */
export function resolveReasoningEffortParam(
  model: string,
  effort?: ReasoningEffortLevel,
): 'low' | 'medium' | 'high' | undefined {
  if (!effort || effort === 'auto') {
    return undefined;
  }
  const normalized = model.trim().toLowerCase();
  const supportsEffort =
    /(?:^|\/)(?:o1|o3|o4|gpt-5|claude|deepseek|glm-5|qwen|kimi|gemini-2\.5|gemini-3|step-)/i.test(
      normalized,
    );
  if (!supportsEffort) {
    return undefined;
  }
  if (effort === 'max') {
    return 'high';
  }
  return effort;
}

/**
 * 为单条消息最后一个文本块附加显式 ephemeral cache_control（不修改原对象）
 */
function attachCacheControlToMessage(
  msg: Record<string, unknown>,
): Record<string, unknown> {
  const content = msg.content;
  if (typeof content === 'string') {
    if (!content.trim()) return msg;
    return {
      ...msg,
      content: [
        {
          type: 'text',
          text: content,
          cache_control: EPHEMERAL_CACHE_CONTROL,
        },
      ],
    };
  }
  if (Array.isArray(content) && content.length > 0) {
    const clonedParts = content.map((part) =>
      part && typeof part === 'object'
        ? { ...(part as Record<string, unknown>) }
        : part,
    );
    for (let i = clonedParts.length - 1; i >= 0; i -= 1) {
      const part = clonedParts[i];
      if (part && typeof part === 'object') {
        (part as Record<string, unknown>).cache_control =
          EPHEMERAL_CACHE_CONTROL;
        return { ...msg, content: clonedParts };
      }
    }
  }
  return msg;
}

/**
 * 为支持显式 Prompt Cache 的模型注入最多 3 个 ephemeral 缓存断点：
 * - System 提示词尾
 * - 工具定义列表末尾项
 * - 滞回冻结稳定前缀末尾消息（或倒数第二条非末尾历史消息）
 */
export function applyExplicitPromptCacheBreakpoints(params: {
  model: string;
  messages: ChatMessage[];
  tools?: unknown[];
  promptCacheHint?: PromptCacheHintOptions;
}): {
  messages: unknown[];
  tools?: unknown[];
  breakpointsApplied: number;
} {
  const { model, messages, tools, promptCacheHint } = params;
  if (
    promptCacheHint?.enabled === false ||
    !supportsExplicitCacheControl(model)
  ) {
    return { messages, tools, breakpointsApplied: 0 };
  }

  let breakpointsApplied = 0;
  const nextMessages: Array<Record<string, unknown>> = messages.map((m) => ({
    ...(m as unknown as Record<string, unknown>),
  }));

  // 断点 1：静态 System 提示词
  if (nextMessages.length > 0 && nextMessages[0]?.role === 'system') {
    const tagged = attachCacheControlToMessage(nextMessages[0]);
    if (tagged !== nextMessages[0]) {
      nextMessages[0] = tagged;
      breakpointsApplied += 1;
    }
  }

  // 断点 2：工具定义列表最后一项（保护工具 Schema 前缀缓存）
  let nextTools = tools;
  if (Array.isArray(tools) && tools.length > 0) {
    const clonedTools = tools.map((t) =>
      t && typeof t === 'object' ? { ...(t as Record<string, unknown>) } : t,
    );
    const lastIdx = clonedTools.length - 1;
    const lastTool = clonedTools[lastIdx];
    if (lastTool && typeof lastTool === 'object') {
      (lastTool as Record<string, unknown>).cache_control =
        EPHEMERAL_CACHE_CONTROL;
      nextTools = clonedTools;
      breakpointsApplied += 1;
    }
  }

  // 断点 3：滞回压缩冻结前缀末尾（或倒数第二条历史消息）
  const lastMsgIdx = nextMessages.length - 1;
  const requestedPrefixIdx = promptCacheHint?.stablePrefixEndIndex;
  const candidateIdx =
    typeof requestedPrefixIdx === 'number' &&
    requestedPrefixIdx >= 1 &&
    requestedPrefixIdx < lastMsgIdx
      ? Math.trunc(requestedPrefixIdx)
      : lastMsgIdx >= 2
        ? lastMsgIdx - 1
        : -1;

  if (candidateIdx >= 1 && breakpointsApplied < 3) {
    const targetMsg = nextMessages[candidateIdx];
    if (targetMsg && targetMsg.role !== 'system') {
      const tagged = attachCacheControlToMessage(targetMsg);
      if (tagged !== targetMsg) {
        nextMessages[candidateIdx] = tagged;
        breakpointsApplied += 1;
      }
    }
  }

  return {
    messages: nextMessages,
    tools: nextTools,
    breakpointsApplied,
  };
}

/**
 * 综合构造带显式缓存断点与思考力度参数的请求扩展片段
 */
export function buildPromptCacheAndEffortEnhancement(params: {
  model: string;
  messages: ChatMessage[];
  options?: CompletionOptions;
  skipEnhancements?: boolean;
}): {
  messages: unknown[];
  tools?: unknown[];
  reasoningEffort?: 'low' | 'medium' | 'high';
  hasEnhancements: boolean;
} {
  const { model, messages, options, skipEnhancements } = params;
  if (skipEnhancements) {
    return {
      messages,
      tools: options?.tools,
      hasEnhancements: false,
    };
  }

  const cached = applyExplicitPromptCacheBreakpoints({
    model,
    messages,
    tools: options?.tools,
    promptCacheHint: options?.promptCacheHint,
  });
  const reasoningEffort = resolveReasoningEffortParam(
    model,
    options?.reasoningEffort,
  );

  return {
    messages: cached.messages,
    tools: cached.tools,
    reasoningEffort,
    hasEnhancements: cached.breakpointsApplied > 0 || Boolean(reasoningEffort),
  };
}

/**
 * 识别上游非标准代理因不支持 cache_control / reasoning_effort 返回的 400/422 报错
 */
export function isPromptCacheOrEffortRejectedError(
  status: number | undefined,
  message: string,
): boolean {
  if (status !== 400 && status !== 422) return false;
  return /cache_control|reasoning_effort|thinking|unknown parameter|extra_forbidden|unrecognized request argument|invalid_request_error.*content/i.test(
    message,
  );
}
