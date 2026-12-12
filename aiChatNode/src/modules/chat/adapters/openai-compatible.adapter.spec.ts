import { BadRequestException } from '@nestjs/common';
import OpenAI from 'openai';
import type { AiProvider } from '../../ai-provider/entities/ai-provider.entity';
import type { CompletionChunk } from '../types/completion.types';
import {
  DynamicOpenAIAdapterRegistry,
  OpenAICompatibleAdapter,
} from './openai-compatible.adapter';

describe('OpenAICompatibleAdapter & DynamicOpenAIAdapterRegistry', () => {
  it('流式透传 reasoning_content 思考链、tool_calls 与 usage', async () => {
    async function* mockChunks() {
      yield {
        choices: [{ delta: { reasoning_content: '分析步骤' }, finish_reason: null }],
      };
      yield {
        choices: [{ delta: { content: '最终回答' }, finish_reason: 'stop' }],
      };
      yield {
        choices: [],
        usage: { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 },
      };
    }

    const createMock = jest.fn().mockResolvedValue(mockChunks());
    const fakeClient = {
      chat: { completions: { create: createMock } },
      models: { list: jest.fn() },
    } as unknown as OpenAI;

    const adapter = new OpenAICompatibleAdapter({
      providerName: 'Qiniu',
      baseUrl: 'https://api.qnaigc.com/v1',
      apiKey: 'sk-test-key',
      client: fakeClient,
    });

    const stream = await adapter.createStreamChatCompletion(
      [{ role: 'user', content: 'hi' }],
      'GLM-5.4',
    );
    const events: CompletionChunk[] = [];
    for await (const chunk of stream) {
      events.push(chunk);
    }

    expect(events.map((item) => item.type)).toEqual([
      'reasoning_start',
      'reasoning_delta',
      'reasoning_done',
      'answer_delta',
      'done',
    ]);
    expect(events[1]?.reasoning?.content).toBe('分析步骤');
    expect(events[3]?.delta?.content).toBe('最终回答');
    expect(events[4]?.usage?.totalTokens).toBe(20);
  });

  it('非流式与健康检查支持 reasoning_content 提取及 /models 列表拉取', async () => {
    const createMock = jest.fn().mockResolvedValue({
      model: 'GLM-5.4',
      choices: [
        {
          message: {
            content: '结论',
            reasoning_content: '推导',
          },
        },
      ],
      usage: { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 },
    });
    const listMock = jest.fn().mockResolvedValue({
      data: [
        { id: 'qiniu/conatus-free', owned_by: 'qiniu' },
        { id: 'deepseek-flash', owned_by: 'deepseek' },
      ],
    });
    const fakeClient = {
      chat: { completions: { create: createMock } },
      models: { list: listMock },
    } as unknown as OpenAI;

    const adapter = new OpenAICompatibleAdapter({
      providerName: 'Qiniu',
      baseUrl: 'https://api.qnaigc.com/v1',
      apiKey: 'sk-test-key',
      client: fakeClient,
    });

    const completion = await adapter.createChatCompletion(
      [{ role: 'user', content: 'hello' }],
      'GLM-5.4',
    );
    expect(completion.reasoning?.content).toBe('推导');
    expect(completion.content).toBe('结论');

    const health = await adapter.healthCheck();
    expect(health.status).toBe('up');
    expect(health.modelCount).toBe(2);
    expect(health.sampleModelId).toBe('deepseek-flash');
  });

  it('DynamicOpenAIAdapterRegistry 按指纹缓存、变更重构并拒绝缺密钥配置', () => {
    const registry = new DynamicOpenAIAdapterRegistry();
    const providerA = {
      id: 'prov-1',
      name: 'Qiniu',
      adapterType: 'openai_compatible',
      baseUrl: 'https://api.qnaigc.com/v1',
      apiKey: 'sk-key-1',
    } as AiProvider;

    const first = registry.getOrCreate(providerA);
    const second = registry.getOrCreate({ ...providerA });
    expect(first).toBe(second);

    const rotated = registry.getOrCreate({ ...providerA, apiKey: 'sk-key-2' });
    expect(rotated).not.toBe(first);

    registry.invalidate('prov-1');
    const afterInvalidate = registry.getOrCreate({
      ...providerA,
      apiKey: 'sk-key-2',
    });
    expect(afterInvalidate).not.toBe(rotated);

    expect(() =>
      registry.getOrCreate({
        id: 'prov-missing',
        name: 'Broken',
        adapterType: 'openai_compatible',
        baseUrl: 'https://api.qnaigc.com/v1',
        apiKey: '',
      } as AiProvider),
    ).toThrow(BadRequestException);
  });

  it('针对 Anthropic Claude 5.x 自动省略 temperature 并透传 cached_tokens 缓存命中量', async () => {
    const createMock = jest.fn().mockResolvedValue({
      model: 'anthropic/claude-haiku-5.5',
      choices: [{ message: { content: 'OK' } }],
      usage: {
        prompt_tokens: 120000,
        completion_tokens: 500,
        total_tokens: 120500,
        prompt_tokens_details: { cached_tokens: 60000 },
      },
    });
    const fakeClient = {
      chat: { completions: { create: createMock } },
      models: { list: jest.fn() },
    } as unknown as OpenAI;

    const adapter = new OpenAICompatibleAdapter({
      providerName: 'Qiniu',
      baseUrl: 'https://api.qnaigc.com/v1',
      apiKey: 'sk-test-key',
      client: fakeClient,
    });

    const completion = await adapter.createChatCompletion(
      [{ role: 'user', content: 'hi' }],
      'anthropic/claude-haiku-5.5',
      { temperature: 0.7 },
    );

    const requestPayload = createMock.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(requestPayload).not.toHaveProperty('temperature');
    expect(completion.usage.cachedPromptTokens).toBe(60000);
  });
});
