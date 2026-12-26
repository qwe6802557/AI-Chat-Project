import OpenAI from 'openai';
import { OpenAICompatibleAdapter } from '../adapters/openai-compatible.adapter';
import type { ChatMessage } from '../types/completion.types';
import {
  applyExplicitPromptCacheBreakpoints,
  buildPromptCacheAndEffortEnhancement,
  resolveReasoningEffortParam,
  supportsExplicitCacheControl,
} from './prompt-cache-and-effort.util';

describe('prompt-cache-and-effort.util', () => {
  it('仅为 Anthropic Claude 模型注入最多 3 个 ephemeral cache_control 断点且不修改原数组', () => {
    const messages: ChatMessage[] = [
      { role: 'system', content: 'STATIC_SYSTEM_PROMPT' },
      { role: 'user', content: '第一轮需求' },
      { role: 'assistant', content: '第一轮答复' },
      { role: 'user', content: '第二轮追问' },
    ];
    const tools = [
      { type: 'function', function: { name: 'read_file' } },
      { type: 'function', function: { name: 'edit_file' } },
    ];

    expect(supportsExplicitCacheControl('anthropic/claude-sonnet-4.5')).toBe(
      true,
    );
    expect(supportsExplicitCacheControl('deepseek/deepseek-chat')).toBe(false);

    const claudeRes = applyExplicitPromptCacheBreakpoints({
      model: 'anthropic/claude-sonnet-4.5',
      messages,
      tools,
      promptCacheHint: { enabled: true, stablePrefixEndIndex: 2 },
    });

    expect(claudeRes.breakpointsApplied).toBe(3);
    // 原始 messages 与 tools 未被原地污染
    expect(typeof messages[0].content).toBe('string');
    expect((tools[1] as Record<string, unknown>).cache_control).toBeUndefined();

    const sysMsg = claudeRes.messages[0] as {
      content: Array<{ cache_control?: { type: string } }>;
    };
    const stableMsg = claudeRes.messages[2] as {
      content: Array<{ cache_control?: { type: string } }>;
    };
    const lastTool = claudeRes.tools?.[1] as {
      cache_control?: { type: string };
    };
    expect(sysMsg.content[0]?.cache_control).toEqual({ type: 'ephemeral' });
    expect(stableMsg.content[0]?.cache_control).toEqual({ type: 'ephemeral' });
    expect(lastTool?.cache_control).toEqual({ type: 'ephemeral' });

    // 非 Claude 模型零注入
    const nonClaudeRes = applyExplicitPromptCacheBreakpoints({
      model: 'deepseek/deepseek-v4.1-flash',
      messages,
      tools,
      promptCacheHint: { enabled: true, stablePrefixEndIndex: 2 },
    });
    expect(nonClaudeRes.breakpointsApplied).toBe(0);
    expect(nonClaudeRes.messages).toBe(messages);
  });

  it('按模型家族准确映射 reasoningEffort（auto 省略，max 收敛为 high）', () => {
    expect(
      resolveReasoningEffortParam('anthropic/claude-sonnet-5', 'auto'),
    ).toBeUndefined();
    expect(resolveReasoningEffortParam('openai/o3-mini', 'low')).toBe('low');
    expect(resolveReasoningEffortParam('z-ai/glm-5.4', 'medium')).toBe(
      'medium',
    );
    expect(resolveReasoningEffortParam('deepseek/deepseek-r1', 'max')).toBe(
      'high',
    );
    expect(
      resolveReasoningEffortParam('legacy-custom-text-only', 'high'),
    ).toBeUndefined();

    const built = buildPromptCacheAndEffortEnhancement({
      model: 'anthropic/claude-sonnet-5',
      messages: [{ role: 'system', content: 'SYS' }],
      options: { reasoningEffort: 'high' },
    });
    expect(built.hasEnhancements).toBe(true);
    expect(built.reasoningEffort).toBe('high');
  });

  it('OpenAICompatibleAdapter 遇到上游 400 拒绝 cache_control/reasoning_effort 时自动剥离重试并记忆降级', async () => {
    const createMock = jest
      .fn()
      .mockRejectedValueOnce(
        new OpenAI.APIError(
          400,
          { error: { message: 'Unknown parameter: reasoning_effort' } },
          'Unknown parameter: reasoning_effort',
          new Headers(),
        ),
      )
      .mockResolvedValueOnce({
        async *[Symbol.asyncIterator]() {
          yield {
            choices: [{ delta: { content: '降级重试成功' }, finish_reason: 'stop' }],
            usage: { prompt_tokens: 100, completion_tokens: 12, total_tokens: 112 },
          };
        },
      })
      .mockResolvedValueOnce({
        async *[Symbol.asyncIterator]() {
          yield {
            choices: [{ delta: { content: '二次直通无试错' }, finish_reason: 'stop' }],
            usage: { prompt_tokens: 90, completion_tokens: 10, total_tokens: 100 },
          };
        },
      });

    const adapter = new OpenAICompatibleAdapter({
      providerName: 'TestProxy',
      baseUrl: 'https://proxy.example.com/v1',
      apiKey: 'sk-test',
      client: {
        chat: { completions: { create: createMock } },
      } as unknown as OpenAI,
    });

    const messages: ChatMessage[] = [
      { role: 'system', content: 'SYS' },
      { role: 'user', content: 'hi' },
    ];

    const stream1 = await adapter.createStreamChatCompletion(
      messages,
      'anthropic/claude-sonnet-5',
      {
        reasoningEffort: 'high',
        promptCacheHint: { enabled: true },
      },
    );
    const chunks1: string[] = [];
    for await (const c of stream1) {
      if (c.delta?.content) chunks1.push(c.delta.content);
    }
    expect(chunks1.join('')).toBe('降级重试成功');
    expect(createMock).toHaveBeenCalledTimes(2);
    expect(createMock.mock.calls[0][0].reasoning_effort).toBe('high');
    expect(createMock.mock.calls[1][0].reasoning_effort).toBeUndefined();

    // 第二次同模型请求应直接跳过不兼容增强参数，仅发起 1 次上游调用
    const stream2 = await adapter.createStreamChatCompletion(
      messages,
      'anthropic/claude-sonnet-5',
      {
        reasoningEffort: 'high',
        promptCacheHint: { enabled: true },
      },
    );
    for await (const _chunk of stream2) {
      // 消费完流
    }
    expect(createMock).toHaveBeenCalledTimes(3);
    expect(createMock.mock.calls[2][0].reasoning_effort).toBeUndefined();
  });
});
