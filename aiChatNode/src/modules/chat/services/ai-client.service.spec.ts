import { BadRequestException } from '@nestjs/common';
import type { AiModelService } from '../../ai-provider/ai-model.service';
import type { AiProviderService } from '../../ai-provider/ai-provider.service';
import type { AiModel } from '../../ai-provider/entities/ai-model.entity';
import type { AiProvider } from '../../ai-provider/entities/ai-provider.entity';
import type { RedisService } from '../../../common/redis/redis.service';
import type { ConfigService } from '@nestjs/config';
import type { ClaudeAdapter } from '../adapters/claude.adapter';
import type { ZaiwenAdapter } from '../adapters/zaiwen.adapter';
import type { Grok2APIAdapter } from '../adapters/grok2api.adapter';
import type { ZhipuAdapter } from '../adapters/zhipu.adapter';
import type { SiliconFlowAdapter } from '../adapters/siliconflow.adapter';
import type { OFMAdapter } from '../adapters/ofm.adapter';
import type { XfyunMaaSAdapter } from '../adapters/xfyun-maas.adapter';
import type { GeminiAdapter } from '../adapters/gemini.adapter';
import { DynamicOpenAIAdapterRegistry } from '../adapters/openai-compatible.adapter';
import type { CompletionChunk } from '../types/completion.types';
import { AIClientService } from './ai-client.service';
import { AiAdapterRouterService } from './ai-adapter-router.service';
import { ProviderCircuitHealthService } from './provider-circuit-health.service';
import { ModelFailoverResolverService } from './model-failover-resolver.service';
import { ReasoningStreamNormalizerService } from './reasoning-stream-normalizer.service';
import { ProviderProbeService } from './provider-probe.service';

async function* createAsyncChunks(
  chunks: CompletionChunk[],
): AsyncIterable<CompletionChunk> {
  for (const chunk of chunks) {
    await Promise.resolve();
    yield chunk;
  }
}

/** 将精简的供应商夹具断言为 AiProvider，仅用于测试，不改变运行时数据 */
const asProvider = (fixture: Record<string, unknown>): AiProvider =>
  fixture as unknown as AiProvider;

/** 将精简的模型夹具断言为 AiModel，仅用于测试，不改变运行时数据 */
const asModel = (fixture: Record<string, unknown>): AiModel =>
  fixture as unknown as AiModel;

describe('AIClientService', () => {
  const claudeCreateChatCompletionMock = jest.fn<
    ReturnType<ClaudeAdapter['createChatCompletion']>,
    Parameters<ClaudeAdapter['createChatCompletion']>
  >();
  const claudeCreateStreamChatCompletionMock = jest.fn<
    ReturnType<ClaudeAdapter['createStreamChatCompletion']>,
    Parameters<ClaudeAdapter['createStreamChatCompletion']>
  >();
  const claudeHealthCheckMock = jest.fn<
    ReturnType<ClaudeAdapter['healthCheck']>,
    Parameters<ClaudeAdapter['healthCheck']>
  >();
  const claudeAdapter: Pick<
    ClaudeAdapter,
    | 'providerName'
    | 'isConfigured'
    | 'createChatCompletion'
    | 'createStreamChatCompletion'
    | 'healthCheck'
  > = {
    providerName: 'Claude',
    isConfigured: true,
    createChatCompletion: claudeCreateChatCompletionMock,
    createStreamChatCompletion: claudeCreateStreamChatCompletionMock,
    healthCheck: claudeHealthCheckMock,
  };
  const zaiwenCreateChatCompletionMock = jest.fn<
    ReturnType<ZaiwenAdapter['createChatCompletion']>,
    Parameters<ZaiwenAdapter['createChatCompletion']>
  >();
  const zaiwenCreateStreamChatCompletionMock = jest.fn<
    ReturnType<ZaiwenAdapter['createStreamChatCompletion']>,
    Parameters<ZaiwenAdapter['createStreamChatCompletion']>
  >();
  const zaiwenHealthCheckMock = jest.fn<
    ReturnType<ZaiwenAdapter['healthCheck']>,
    Parameters<ZaiwenAdapter['healthCheck']>
  >();
  const zaiwenAdapter: Pick<
    ZaiwenAdapter,
    | 'providerName'
    | 'isConfigured'
    | 'createChatCompletion'
    | 'createStreamChatCompletion'
    | 'healthCheck'
  > = {
    providerName: 'Zaiwen',
    isConfigured: true,
    createChatCompletion: zaiwenCreateChatCompletionMock,
    createStreamChatCompletion: zaiwenCreateStreamChatCompletionMock,
    healthCheck: zaiwenHealthCheckMock,
  };
  const grok2apiCreateChatCompletionMock = jest.fn<
    ReturnType<Grok2APIAdapter['createChatCompletion']>,
    Parameters<Grok2APIAdapter['createChatCompletion']>
  >();
  const grok2apiCreateStreamChatCompletionMock = jest.fn<
    ReturnType<Grok2APIAdapter['createStreamChatCompletion']>,
    Parameters<Grok2APIAdapter['createStreamChatCompletion']>
  >();
  const grok2apiHealthCheckMock = jest.fn<
    ReturnType<Grok2APIAdapter['healthCheck']>,
    Parameters<Grok2APIAdapter['healthCheck']>
  >();
  const grok2apiAdapter: Pick<
    Grok2APIAdapter,
    | 'providerName'
    | 'isConfigured'
    | 'createChatCompletion'
    | 'createStreamChatCompletion'
    | 'healthCheck'
  > = {
    providerName: 'Grok2API',
    isConfigured: true,
    createChatCompletion: grok2apiCreateChatCompletionMock,
    createStreamChatCompletion: grok2apiCreateStreamChatCompletionMock,
    healthCheck: grok2apiHealthCheckMock,
  };
  const zhipuAdapter: Pick<
    ZhipuAdapter,
    | 'providerName'
    | 'isConfigured'
    | 'createChatCompletion'
    | 'createStreamChatCompletion'
    | 'healthCheck'
  > = {
    providerName: 'Zhipu',
    isConfigured: true,
    createChatCompletion: jest.fn(),
    createStreamChatCompletion: jest.fn(),
    healthCheck: jest.fn(),
  };
  const siliconFlowAdapter: Pick<
    SiliconFlowAdapter,
    | 'providerName'
    | 'isConfigured'
    | 'createChatCompletion'
    | 'createStreamChatCompletion'
    | 'healthCheck'
  > = {
    providerName: 'SiliconFlow',
    isConfigured: true,
    createChatCompletion: jest.fn(),
    createStreamChatCompletion: jest.fn(),
    healthCheck: jest.fn(),
  };
  const ofmAdapter: Pick<
    OFMAdapter,
    | 'providerName'
    | 'isConfigured'
    | 'createChatCompletion'
    | 'createStreamChatCompletion'
    | 'healthCheck'
  > = {
    providerName: 'OurFreeModel',
    isConfigured: true,
    createChatCompletion: jest.fn(),
    createStreamChatCompletion: jest.fn(),
    healthCheck: jest.fn(),
  };
  const xfyunCreateChatCompletionMock = jest.fn<
    ReturnType<XfyunMaaSAdapter['createChatCompletion']>,
    Parameters<XfyunMaaSAdapter['createChatCompletion']>
  >();
  const xfyunCreateStreamChatCompletionMock = jest.fn<
    ReturnType<XfyunMaaSAdapter['createStreamChatCompletion']>,
    Parameters<XfyunMaaSAdapter['createStreamChatCompletion']>
  >();
  const xfyunMaaSAdapter: Pick<
    XfyunMaaSAdapter,
    | 'providerName'
    | 'isConfigured'
    | 'createChatCompletion'
    | 'createStreamChatCompletion'
    | 'healthCheck'
  > = {
    providerName: 'iFLYTEK',
    isConfigured: true,
    createChatCompletion: xfyunCreateChatCompletionMock,
    createStreamChatCompletion: xfyunCreateStreamChatCompletionMock,
    healthCheck: jest.fn(),
  };
  const geminiAdapter: Pick<
    GeminiAdapter,
    | 'providerName'
    | 'isConfigured'
    | 'createChatCompletion'
    | 'createStreamChatCompletion'
    | 'healthCheck'
  > = {
    providerName: 'Gemini',
    isConfigured: false,
    createChatCompletion: jest.fn(),
    createStreamChatCompletion: jest.fn(),
    healthCheck: jest.fn(),
  };
  const findByModelIdMock = jest.fn<
    ReturnType<AiModelService['findByModelId']>,
    Parameters<AiModelService['findByModelId']>
  >();
  const findActiveModelsMock = jest.fn<
    ReturnType<AiModelService['findActiveModels']>,
    Parameters<AiModelService['findActiveModels']>
  >();
  const findExistingModelIdsMock = jest.fn<
    ReturnType<AiModelService['findExistingModelIds']>,
    Parameters<AiModelService['findExistingModelIds']>
  >();
  const aiModelService: Pick<
    AiModelService,
    'findByModelId' | 'findActiveModels' | 'findExistingModelIds'
  > = {
    findByModelId: findByModelIdMock,
    findActiveModels: findActiveModelsMock,
    findExistingModelIds: findExistingModelIdsMock,
  };
  const incrementAccessCountMock = jest.fn<
    ReturnType<AiProviderService['incrementAccessCount']>,
    Parameters<AiProviderService['incrementAccessCount']>
  >();
  const findAllProvidersMock = jest.fn<
    ReturnType<AiProviderService['findAll']>,
    Parameters<AiProviderService['findAll']>
  >();
  const findOneWithSecretMock = jest.fn<
    ReturnType<AiProviderService['findOneWithSecret']>,
    Parameters<AiProviderService['findOneWithSecret']>
  >();
  const aiProviderService: Pick<
    AiProviderService,
    | 'incrementAccessCount'
    | 'findAll'
    | 'findAllWithSecrets'
    | 'findOneWithSecret'
  > = {
    incrementAccessCount: incrementAccessCountMock,
    findAll: findAllProvidersMock,
    findAllWithSecrets: findAllProvidersMock,
    findOneWithSecret: findOneWithSecretMock,
  };
  const redisGetMock = jest.fn<
    ReturnType<RedisService['get']>,
    Parameters<RedisService['get']>
  >();
  const redisSetMock = jest.fn<
    ReturnType<RedisService['set']>,
    Parameters<RedisService['set']>
  >();
  const redisDelMock = jest.fn<
    ReturnType<RedisService['del']>,
    Parameters<RedisService['del']>
  >();
  const redisService: Pick<RedisService, 'get' | 'set' | 'del'> = {
    get: redisGetMock,
    set: redisSetMock,
    del: redisDelMock,
  };
  const configGetMock = jest.fn<unknown, [string]>();
  const configService: Pick<ConfigService, 'get'> = {
    get: configGetMock as unknown as ConfigService['get'],
  };
  const dynamicRegistry = new DynamicOpenAIAdapterRegistry();

  let service: AIClientService;

  beforeEach(() => {
    jest.clearAllMocks();
    configGetMock.mockReturnValue(undefined);
    redisDelMock.mockResolvedValue(1);
    const adapterRouter = new AiAdapterRouterService(
      claudeAdapter as ClaudeAdapter,
      zaiwenAdapter as ZaiwenAdapter,
      grok2apiAdapter as Grok2APIAdapter,
      zhipuAdapter as ZhipuAdapter,
      siliconFlowAdapter as SiliconFlowAdapter,
      ofmAdapter as OFMAdapter,
      xfyunMaaSAdapter as XfyunMaaSAdapter,
      geminiAdapter as GeminiAdapter,
      dynamicRegistry,
    );
    const circuitHealth = new ProviderCircuitHealthService(
      aiProviderService as AiProviderService,
      redisService as RedisService,
      adapterRouter,
    );
    const reasoningNormalizer = new ReasoningStreamNormalizerService(
      configService as ConfigService,
    );
    const failoverResolver = new ModelFailoverResolverService(
      aiModelService as AiModelService,
      aiProviderService as AiProviderService,
      adapterRouter,
      circuitHealth,
      reasoningNormalizer,
    );
    const providerProbe = new ProviderProbeService(
      aiModelService as AiModelService,
      aiProviderService as AiProviderService,
      adapterRouter,
    );
    service = new AIClientService(
      aiModelService as AiModelService,
      aiProviderService as AiProviderService,
      adapterRouter,
      circuitHealth,
      failoverResolver,
      reasoningNormalizer,
      providerProbe,
    );
  });

  it('decorates non-stream usage with estimated cost', async () => {
    findByModelIdMock.mockResolvedValue(
      asModel({
        isActive: true,
        inputPrice: 0.5,
        outputPrice: 2,
        provider: asProvider({
          id: 'provider-1',
          name: 'Zaiwen',
          isActive: true,
        }),
        modelName: 'GLM-5',
      }),
    );
    zaiwenCreateChatCompletionMock.mockResolvedValue({
      content: 'ok',
      model: 'GLM-5',
      usage: {
        promptTokens: 100,
        completionTokens: 50,
        totalTokens: 150,
      },
    });

    const result = await service.createChatCompletion('GLM-5', []);

    expect(result.usage).toEqual({
      promptTokens: 100,
      completionTokens: 50,
      totalTokens: 150,
      estimatedInputCost: 0.05,
      estimatedOutputCost: 0.1,
      estimatedTotalCost: 0.15000000000000002,
    });
  });

  it('strips leading think block from non-stream content', async () => {
    findByModelIdMock.mockResolvedValue(
      asModel({
        isActive: true,
        inputPrice: 0.5,
        outputPrice: 2,
        provider: asProvider({
          id: 'provider-1',
          name: 'Zaiwen',
          isActive: true,
        }),
        modelName: 'GLM-5',
      }),
    );
    zaiwenCreateChatCompletionMock.mockResolvedValue({
      content: '<think>\n内部推理\n</think>\n最终答案',
      model: 'GLM-5',
      usage: {
        promptTokens: 10,
        completionTokens: 10,
        totalTokens: 20,
      },
    });

    const result = await service.createChatCompletion('GLM-5', []);

    expect(result.content).toBe('最终答案');
  });

  it('prints reasoning debug snippet when enabled and think tag is detected', async () => {
    configGetMock.mockImplementation((key: string) => {
      if (key === 'REASONING_DEBUG_ENABLED') return 'true';
      if (key === 'REASONING_DEBUG_SNIPPET_LENGTH') return '20';
      return undefined;
    });
    const logSpy = jest
      .spyOn(
        (service as unknown as { logger: { log: jest.Mock } }).logger,
        'log',
      )
      .mockImplementation(jest.fn());
    findByModelIdMock.mockResolvedValue(
      asModel({
        isActive: true,
        inputPrice: 0.5,
        outputPrice: 2,
        provider: asProvider({
          id: 'provider-1',
          name: 'Zaiwen',
          isActive: true,
        }),
        modelName: 'GLM-5',
      }),
    );
    zaiwenCreateChatCompletionMock.mockResolvedValue({
      content: '<think>\n内部推理\n</think>\n最终答案',
      model: 'GLM-5',
      usage: {
        promptTokens: 10,
        completionTokens: 10,
        totalTokens: 20,
      },
    });

    await service.createChatCompletion('GLM-5', []);

    expect(logSpy).toHaveBeenCalledWith(
      expect.stringContaining('[reasoning-debug][non-stream]'),
    );
  });

  it('decorates stream usage with estimated cost', async () => {
    findByModelIdMock.mockResolvedValue(
      asModel({
        isActive: true,
        inputPrice: 0.5,
        outputPrice: 2,
        provider: asProvider({
          id: 'provider-1',
          name: 'Zaiwen',
          isActive: true,
        }),
        modelName: 'GLM-5',
      }),
    );
    zaiwenCreateStreamChatCompletionMock.mockResolvedValue(
      createAsyncChunks([
        {
          delta: { content: 'hi' },
          finish_reason: null,
        },
        {
          delta: { content: '' },
          finish_reason: null,
          usage: {
            promptTokens: 100,
            completionTokens: 50,
            totalTokens: 150,
          },
        },
      ]),
    );

    const chunks: CompletionChunk[] = [];
    for await (const chunk of await service.createStreamChatCompletion(
      'GLM-5',
      [],
    )) {
      chunks.push(chunk);
    }

    expect(chunks[1]?.usage).toEqual({
      promptTokens: 100,
      completionTokens: 50,
      totalTokens: 150,
      estimatedInputCost: 0.05,
      estimatedOutputCost: 0.1,
      estimatedTotalCost: 0.15000000000000002,
    });
  });

  it('filters leading think content from stream chunks', async () => {
    findByModelIdMock.mockResolvedValue(
      asModel({
        isActive: true,
        inputPrice: 0.5,
        outputPrice: 2,
        provider: asProvider({
          id: 'provider-1',
          name: 'Zaiwen',
          isActive: true,
        }),
        modelName: 'GLM-5',
      }),
    );
    zaiwenCreateStreamChatCompletionMock.mockResolvedValue(
      createAsyncChunks([
        {
          delta: { content: '<think>\n内部' },
          finish_reason: null,
        },
        {
          delta: { content: '推理\n</think>\n最' },
          finish_reason: null,
        },
        {
          delta: { content: '终答案' },
          finish_reason: 'stop',
        },
      ]),
    );

    const chunks: CompletionChunk[] = [];
    for await (const chunk of await service.createStreamChatCompletion(
      'GLM-5',
      [],
    )) {
      chunks.push(chunk);
    }

    expect(chunks.map((chunk) => chunk.type)).toEqual([
      'reasoning_start',
      'reasoning_delta',
      'reasoning_delta',
      'reasoning_done',
      'answer_delta',
      'answer_delta',
    ]);
    expect(
      chunks
        .filter((chunk) => chunk.type === 'answer_delta')
        .map((chunk) => chunk.delta?.content || '')
        .join(''),
    ).toBe('最终答案');
  });

  it('throws when provider is disabled', async () => {
    findByModelIdMock.mockResolvedValue(
      asModel({
        isActive: true,
        provider: asProvider({
          id: 'provider-1',
          name: 'Zaiwen',
          isActive: false,
        }),
        modelName: 'GLM-5',
      }),
    );

    await expect(
      service.createStreamChatCompletion('GLM-5', []),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('checks provider health when requested', async () => {
    findAllProvidersMock.mockResolvedValue([
      asProvider({ id: 'provider-1', name: 'Zaiwen', isActive: true }),
      asProvider({ id: 'provider-2', name: 'Claude', isActive: true }),
    ]);
    redisGetMock.mockResolvedValue(null);
    redisSetMock.mockResolvedValue('OK');

    zaiwenHealthCheckMock.mockResolvedValue({
      status: 'up',
      responseTimeMs: 120,
      modelCount: 3,
      sampleModelId: 'GLM-5',
    });
    claudeHealthCheckMock.mockRejectedValue(new Error('provider timeout'));

    const result = await service.checkProvidersHealth({ timeoutMs: 5000 });

    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({
      providerId: 'provider-1',
      name: 'Zaiwen',
      isActive: true,
      isConfigured: true,
      status: 'up',
      cached: false,
      responseTimeMs: 120,
      modelCount: 3,
      sampleModelId: 'GLM-5',
    });
    expect(typeof result[0]?.checkedAt).toBe('string');
    expect(result[1]).toMatchObject({
      providerId: 'provider-2',
      name: 'Claude',
      isActive: true,
      isConfigured: true,
      status: 'down',
      cached: false,
      message: 'provider timeout',
    });
    expect(typeof result[1]?.checkedAt).toBe('string');
  });

  it('returns cached provider health when cache hit exists', async () => {
    findAllProvidersMock.mockResolvedValue([
      asProvider({ id: 'provider-1', name: 'Zaiwen', isActive: true }),
    ]);
    redisGetMock.mockResolvedValue(
      JSON.stringify({
        providerId: 'provider-1',
        name: 'Zaiwen',
        isActive: true,
        isConfigured: true,
        status: 'up',
        cached: false,
        checkedAt: '2026-03-27T15:00:00.000Z',
        responseTimeMs: 80,
        modelCount: 3,
      }),
    );

    await expect(service.checkProvidersHealth()).resolves.toEqual([
      {
        providerId: 'provider-1',
        name: 'Zaiwen',
        isActive: true,
        isConfigured: true,
        status: 'up',
        cached: true,
        checkedAt: '2026-03-27T15:00:00.000Z',
        responseTimeMs: 80,
        modelCount: 3,
      },
    ]);

    expect(zaiwenHealthCheckMock).not.toHaveBeenCalled();
  });

  it('maps provider health 404 to down status without bubbling adapter noise', async () => {
    findAllProvidersMock.mockResolvedValue([
      asProvider({ id: 'provider-1', name: 'Zaiwen', isActive: true }),
    ]);
    redisGetMock.mockResolvedValue(null);
    redisSetMock.mockResolvedValue('OK');

    zaiwenHealthCheckMock.mockRejectedValue(
      new Error(
        'Zaiwen 健康检查接口不可用：当前 BASE_URL 不支持 /models，请检查兼容路径配置',
      ),
    );

    const result = await service.checkProvidersHealth({ timeoutMs: 3000 });

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      providerId: 'provider-1',
      name: 'Zaiwen',
      status: 'down',
      cached: false,
      message:
        'Zaiwen 健康检查接口不可用：当前 BASE_URL 不支持 /models，请检查兼容路径配置',
    });
  });

  describe('供应商智能熔断与无感热降级', () => {
    it('连续 3 次暂时性故障触发供应商熔断', () => {
      expect(service.isProviderCircuitOpen('Zaiwen')).toBe(false);

      service.recordProviderFailure('Zaiwen');
      service.recordProviderFailure('Zaiwen');
      expect(service.isProviderCircuitOpen('Zaiwen')).toBe(false);

      service.recordProviderFailure('Zaiwen');
      expect(service.isProviderCircuitOpen('Zaiwen')).toBe(true);

      // 调用成功后重置
      service.recordProviderSuccess('Zaiwen');
      expect(service.isProviderCircuitOpen('Zaiwen')).toBe(false);
    });

    it('主模型发生 429 限流时自动无感降级至同级备用模型并返回 failover 标识', async () => {
      findByModelIdMock.mockResolvedValue(
        asModel({
          isActive: true,
          inputPrice: 0.5,
          outputPrice: 2,
          provider: asProvider({
            id: 'provider-1',
            name: 'Zaiwen',
            isActive: true,
          }),
          modelName: 'GLM-5',
          modelId: 'GLM-5',
        }),
      );

      // 主通道抛出 429 限流异常
      zaiwenCreateChatCompletionMock.mockRejectedValueOnce(
        new Error('429 Too Many Requests: Rate limit exceeded'),
      );

      // 备用模型池
      findActiveModelsMock.mockResolvedValueOnce([
        {
          id: 'model-claude',
          modelId: 'claude-3-5-sonnet',
          modelName: 'Claude 3.5 Sonnet',
          isActive: true,
          inputPrice: 1,
          outputPrice: 3,
          provider: asProvider({
            id: 'provider-claude',
            name: 'Claude',
            isActive: true,
          }),
        } as any,
      ]);

      // 备用通道成功返回
      claudeCreateChatCompletionMock.mockResolvedValueOnce({
        content: 'Fallback response from Claude',
        model: 'claude-3-5-sonnet',
        usage: {
          promptTokens: 50,
          completionTokens: 20,
          totalTokens: 70,
        },
      });

      const result = await service.createChatCompletion('GLM-5', [
        { role: 'user', content: 'hello' },
      ]);

      expect(result.content).toBe('Fallback response from Claude');
      expect(result.model).toBe('claude-3-5-sonnet');
      expect(result.failover).toEqual(
        expect.objectContaining({
          primaryModelId: 'GLM-5',
          activeModelId: 'claude-3-5-sonnet',
          providerName: 'Claude',
        }),
      );
    });

    it('流式模式下主模型故障时通过 failover_notice 无感热切换至备用通道', async () => {
      findByModelIdMock.mockResolvedValue(
        asModel({
          isActive: true,
          inputPrice: 0.5,
          outputPrice: 2,
          provider: asProvider({
            id: 'provider-1',
            name: 'Zaiwen',
            isActive: true,
          }),
          modelName: 'GLM-5',
          modelId: 'GLM-5',
        }),
      );

      // 主通道抛出 502 Bad Gateway 异常
      zaiwenCreateStreamChatCompletionMock.mockRejectedValueOnce(
        new Error('502 Bad Gateway'),
      );

      // 备用模型池
      findActiveModelsMock.mockResolvedValueOnce([
        {
          id: 'model-claude',
          modelId: 'claude-3-5-sonnet',
          modelName: 'Claude 3.5 Sonnet',
          isActive: true,
          inputPrice: 1,
          outputPrice: 3,
          provider: asProvider({
            id: 'provider-claude',
            name: 'Claude',
            isActive: true,
          }),
        } as any,
      ]);

      // 备用流式通道
      claudeCreateStreamChatCompletionMock.mockResolvedValueOnce(
        createAsyncChunks([
          { type: 'answer_delta', delta: { content: 'Fallback ' } },
          { type: 'answer_delta', delta: { content: 'stream' } },
        ]),
      );

      const stream = await service.createStreamChatCompletion('GLM-5', [
        { role: 'user', content: 'hello' },
      ]);

      const chunks: CompletionChunk[] = [];
      for await (const chunk of stream) {
        chunks.push(chunk);
      }

      // 首个 chunk 为 failover_notice
      expect(chunks[0].type).toBe('failover_notice');
      expect(chunks[0].failover).toMatchObject({
        primaryModelId: 'GLM-5',
        activeModelId: 'claude-3-5-sonnet',
        providerName: 'Claude',
      });

      // 后续 chunk 为备用模型实际流式内容
      expect(chunks[1].delta?.content).toBe('Fallback ');
      expect(chunks[2].delta?.content).toBe('stream');
    });

    it('正确路由 OurFreeModel 适配器并正常调用非流式请求', async () => {
      findByModelIdMock.mockResolvedValue(
        asModel({
          isActive: true,
          inputPrice: 0,
          outputPrice: 0,
          provider: asProvider({
            id: 'provider-ofm',
            name: 'OurFreeModel',
            isActive: true,
          }),
          modelName: 'DeepSeek-V4.1-Flash',
        } as any),
      );

      (ofmAdapter.createChatCompletion as jest.Mock).mockResolvedValueOnce({
        content: 'Hello from OFM',
        model: 'DeepSeek-V4.1-Flash',
        usage: { promptTokens: 10, completionTokens: 20, totalTokens: 30 },
      });

      const response = await service.createChatCompletion(
        'DeepSeek-V4.1-Flash',
        [{ role: 'user', content: 'hi' }],
      );

      expect(response.content).toBe('Hello from OFM');
      expect(ofmAdapter.createChatCompletion).toHaveBeenCalled();
    });

    it('识别 403 授权/额度异常并在流式调用时自动跳过未配置通道降级至健康备用模型', async () => {
      const error403En = Object.assign(
        new Error(
          '403 no valid authorization: the account lacks an active order, has insufficient quota, or the order is invalid',
        ),
        { status: 403 },
      );
      const error403Zh = Object.assign(
        new Error(
          '科大讯飞星辰 MaaS 授权失败（403）：当前 API Key 缺少有效模型订单、免费额度已过期或未授权该模型',
        ),
        { status: 403 },
      );

      expect(service.isTransientProviderError(error403En)).toBe(true);
      expect(service.isTransientProviderError(error403Zh)).toBe(true);

      findByModelIdMock.mockResolvedValue(
        asModel({
          isActive: true,
          inputPrice: 0,
          outputPrice: 0,
          provider: asProvider({
            id: 'provider-iflytek',
            name: 'iFLYTEK',
            isActive: true,
          }),
          modelName: 'Spark-X2.6',
          modelId: 'spark-x2.6',
        }),
      );

      xfyunCreateStreamChatCompletionMock.mockRejectedValueOnce(error403Zh);

      findActiveModelsMock.mockResolvedValueOnce([
        {
          id: 'model-gemini-unconfigured',
          modelId: 'gemini-2.5-flash',
          modelName: 'Gemini Flash',
          isActive: true,
          inputPrice: 0,
          outputPrice: 0,
          provider: asProvider({
            id: 'provider-gemini',
            name: 'Gemini',
            isActive: true,
          }),
        } as any,
        {
          id: 'model-claude',
          modelId: 'claude-3-5-sonnet',
          modelName: 'Claude 3.5 Sonnet',
          isActive: true,
          inputPrice: 1,
          outputPrice: 3,
          provider: asProvider({
            id: 'provider-claude',
            name: 'Claude',
            isActive: true,
          }),
        } as any,
      ]);

      claudeCreateStreamChatCompletionMock.mockResolvedValueOnce(
        createAsyncChunks([
          { type: 'answer_delta', delta: { content: 'Recovered' } },
        ]),
      );

      const stream = await service.createStreamChatCompletion('spark-x2.6', [
        { role: 'user', content: 'hi' },
      ]);
      const chunks: CompletionChunk[] = [];
      for await (const chunk of stream) {
        chunks.push(chunk);
      }

      expect(chunks[0]?.type).toBe('failover_notice');
      expect(chunks[0]?.failover?.activeModelId).toBe('claude-3-5-sonnet');
      expect(chunks[1]?.delta?.content).toBe('Recovered');
    });

    it('携带 image_url 的多模态请求在查找备用模型时仅筛选 supportsVision=true 模型', async () => {
      findActiveModelsMock.mockResolvedValueOnce([
        {
          id: 'model-text-only',
          modelId: 'spark-x2.6-4b',
          modelName: 'Spark Text',
          isActive: true,
          supportsVision: false,
          provider: asProvider({
            id: 'p-iflytek',
            name: 'iFLYTEK',
            isActive: true,
          }),
        } as any,
        {
          id: 'model-vision',
          modelId: 'glm-4v-flash',
          modelName: 'GLM-4V-Flash',
          isActive: true,
          supportsVision: true,
          provider: asProvider({
            id: 'p-zhipu',
            name: 'Zhipu',
            isActive: true,
          }),
        } as any,
      ]);

      const visionFallback = await service.findFallbackModel(
        'gemini-2.5-flash',
        'Gemini',
        { requireVision: true },
      );
      expect(visionFallback?.modelId).toBe('glm-4v-flash');

      findActiveModelsMock.mockResolvedValueOnce([
        {
          id: 'model-text-only',
          modelId: 'spark-x2.6-4b',
          modelName: 'Spark Text',
          isActive: true,
          supportsVision: false,
          provider: asProvider({
            id: 'p-iflytek',
            name: 'iFLYTEK',
            isActive: true,
          }),
        } as any,
      ]);

      const noVisionFallback = await service.findFallbackModel(
        'gemini-2.5-flash',
        'Gemini',
        { requireVision: true },
      );
      expect(noVisionFallback).toBeNull();
    });

    it('动态 OpenAI 兼容供应商支持 upstreamModelId 映射与 supportsReasoning 门控', async () => {
      const dynamicCompletionMock = jest.fn().mockResolvedValue({
        content: '最终答复',
        model: 'GLM-5.4',
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        reasoning: {
          mode: 'raw',
          source: 'provider_block',
          content: '思考推理',
        },
      });
      const getOrCreateSpy = jest
        .spyOn(dynamicRegistry, 'getOrCreate')
        .mockReturnValue({
          providerName: 'Qiniu',
          isConfigured: true,
          createChatCompletion: dynamicCompletionMock,
          createStreamChatCompletion: jest.fn(),
          healthCheck: jest.fn(),
        } as never);

      findByModelIdMock.mockResolvedValue(
        asModel({
          id: 'm-qiniu-glm54',
          modelId: 'qiniu/glm-5.4',
          upstreamModelId: 'GLM-5.4',
          modelName: 'GLM-5.4',
          isActive: true,
          supportsReasoning: true,
          inputPrice: 0.008,
          outputPrice: 0.028,
          provider: asProvider({
            id: 'p-qiniu',
            name: 'Qiniu',
            adapterType: 'openai_compatible',
            baseUrl: 'https://api.qnaigc.com/v1',
            apiKey: 'sk-qiniu-secret',
            isActive: true,
          }),
        }),
      );

      const response = await service.createChatCompletion('qiniu/glm-5.4', [
        { role: 'user', content: 'hi' },
      ]);

      expect(getOrCreateSpy).toHaveBeenCalled();
      expect(dynamicCompletionMock).toHaveBeenCalledWith(
        [{ role: 'user', content: 'hi' }],
        'GLM-5.4',
        undefined,
      );
      expect(response.model).toBe('qiniu/glm-5.4');
      expect(response.reasoning?.content).toBe('思考推理');
      expect(response.reasoning?.title).toBe('思考过程');

      getOrCreateSpy.mockRestore();
    });

    it('流式调用在 supportsReasoning=false 时过滤思考链事件', async () => {
      jest.spyOn(dynamicRegistry, 'getOrCreate').mockReturnValue({
        providerName: 'Qiniu',
        isConfigured: true,
        createChatCompletion: jest.fn(),
        createStreamChatCompletion: jest.fn().mockResolvedValue(
          createAsyncChunks([
            {
              type: 'reasoning_start',
              reasoning: { mode: 'raw', source: 'provider_block', content: '' },
            },
            {
              type: 'reasoning_delta',
              delta: { content: '隐藏思考' },
            },
            {
              type: 'reasoning_done',
              reasoning: { mode: 'raw', source: 'provider_block', content: '' },
            },
            {
              type: 'answer_delta',
              delta: { content: '可见正文' },
              finish_reason: 'stop',
            },
          ]),
        ),
        healthCheck: jest.fn(),
      } as never);

      findByModelIdMock.mockResolvedValue(
        asModel({
          id: 'm-qiniu-conatus',
          modelId: 'qiniu/conatus-free',
          modelName: 'Conatus Free',
          isActive: true,
          supportsReasoning: false,
          inputPrice: 0,
          outputPrice: 0,
          provider: asProvider({
            id: 'p-qiniu',
            name: 'Qiniu',
            adapterType: 'openai_compatible',
            baseUrl: 'https://api.qnaigc.com/v1',
            apiKey: 'sk-qiniu-secret',
            isActive: true,
          }),
        }),
      );

      const stream = await service.createStreamChatCompletion(
        'qiniu/conatus-free',
        [{ role: 'user', content: 'hello' }],
      );
      const chunks: CompletionChunk[] = [];
      for await (const chunk of stream) {
        chunks.push(chunk);
      }

      expect(chunks.map((item) => item.type)).toEqual(['answer_delta']);
      expect(chunks[0]?.delta?.content).toBe('可见正文');
    });

    it('流式调用遇到 429 限流时应短退避原模型重试成功且不盲目降级', async () => {
      const delaySpy = jest
        .spyOn(
          service as unknown as {
            delayWithAbort: (ms: number) => Promise<void>;
          },
          'delayWithAbort',
        )
        .mockResolvedValue(undefined);
      const qiniuStreamMock = jest
        .fn()
        .mockRejectedValueOnce(new Error('429 rate limit reached for RPM'))
        .mockResolvedValueOnce(
          createAsyncChunks([
            {
              delta: { content: '重试后成功' },
              finish_reason: 'stop',
            },
          ]),
        );

      jest.spyOn(dynamicRegistry, 'getOrCreate').mockReturnValue({
        providerName: 'Qiniu',
        isConfigured: true,
        createChatCompletion: jest.fn(),
        createStreamChatCompletion: qiniuStreamMock,
        healthCheck: jest.fn(),
      } as never);

      findByModelIdMock.mockResolvedValue({
        id: 'm-qiniu-glm',
        modelId: 'z-ai/glm-5.4',
        modelName: 'GLM-5.4 (Qiniu)',
        isActive: true,
        supportsReasoning: false,
        inputPrice: 0,
        outputPrice: 0,
        provider: {
          id: 'p-qiniu',
          name: 'Qiniu',
          adapterType: 'openai_compatible',
          baseUrl: 'https://api.qnaigc.com/v1',
          apiKey: 'sk-qiniu-secret',
          isActive: true,
        },
      });

      const stream = await service.createStreamChatCompletion('z-ai/glm-5.4', [
        { role: 'user', content: '生成PPT' },
      ]);
      const chunks: CompletionChunk[] = [];
      for await (const chunk of stream) {
        chunks.push(chunk);
      }

      expect(delaySpy).toHaveBeenCalledTimes(1);
      expect(qiniuStreamMock).toHaveBeenCalledTimes(2);
      expect(findActiveModelsMock).not.toHaveBeenCalled();
      expect(chunks.map((c) => c.delta?.content || '').join('')).toBe(
        '重试后成功',
      );
    });

    it('流式降级遇到失效候选通道时应自动跳过并切换至下一个可用通道', async () => {
      jest
        .spyOn(
          service as unknown as {
            delayWithAbort: (ms: number) => Promise<void>;
          },
          'delayWithAbort',
        )
        .mockResolvedValue(undefined);

      const qiniuStreamMock = jest
        .fn()
        .mockRejectedValue(new Error('503 Service Unavailable'));
      jest.spyOn(dynamicRegistry, 'getOrCreate').mockReturnValue({
        providerName: 'Qiniu',
        isConfigured: true,
        createChatCompletion: jest.fn(),
        createStreamChatCompletion: qiniuStreamMock,
        healthCheck: jest.fn(),
      } as never);

      findByModelIdMock.mockResolvedValue({
        id: 'm-qiniu-conatus',
        modelId: 'qiniu/conatus-free',
        modelName: 'Qiniu Conatus Free',
        isActive: true,
        supportsReasoning: false,
        inputPrice: 0,
        outputPrice: 0,
        provider: {
          id: 'p-qiniu',
          name: 'Qiniu',
          adapterType: 'openai_compatible',
          baseUrl: 'https://api.qnaigc.com/v1',
          apiKey: 'sk-qiniu-secret',
          isActive: true,
        },
      });

      findActiveModelsMock.mockResolvedValue([
        {
          id: 'm-grok',
          modelId: 'grok-chat-fast',
          modelName: 'Grok Fast',
          isActive: true,
          sortOrder: 1,
          inputPrice: 0,
          outputPrice: 0,
          provider: { id: 'p-grok', name: 'Grok2API', isActive: true },
        },
        {
          id: 'm-zhipu',
          modelId: 'glm-4-flash',
          modelName: 'GLM-4-Flash',
          isActive: true,
          sortOrder: 2,
          inputPrice: 0,
          outputPrice: 0,
          provider: { id: 'p-zhipu', name: 'Zhipu', isActive: true },
        },
      ] as any);

      grok2apiCreateStreamChatCompletionMock.mockRejectedValueOnce(
        new Error('502 Bad Gateway'),
      );
      (
        zhipuAdapter.createStreamChatCompletion as jest.Mock
      ).mockResolvedValueOnce(
        createAsyncChunks([
          {
            delta: { content: '第二备用通道成功' },
            finish_reason: 'stop',
          },
        ]),
      );

      const stream = await service.createStreamChatCompletion(
        'qiniu/conatus-free',
        [{ role: 'user', content: '测试降级' }],
      );
      const chunks: CompletionChunk[] = [];
      for await (const chunk of stream) {
        chunks.push(chunk);
      }

      expect(grok2apiCreateStreamChatCompletionMock).toHaveBeenCalledTimes(1);
      expect(zhipuAdapter.createStreamChatCompletion).toHaveBeenCalledTimes(1);
      expect(chunks[0]?.type).toBe('failover_notice');
      expect(chunks[0]?.failover?.activeModelId).toBe('glm-4-flash');
      expect(
        chunks
          .filter((c) => c.type !== 'failover_notice')
          .map((c) => c.delta?.content || '')
          .join(''),
      ).toBe('第二备用通道成功');
    });
  });
});
