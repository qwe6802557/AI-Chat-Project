import {
  BadRequestException,
  ExecutionContext,
  ForbiddenException,
  HttpException,
  HttpStatus,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import type { Response } from 'express';
import { RedisService } from '../../common/redis/redis.service';
import { AiModelService } from '../ai-provider/ai-model.service';
import { ApiKeysService } from '../api-keys/api-keys.service';
import { AIClientService } from '../chat/services/ai-client.service';
import type { CompletionChunk } from '../chat/types/completion.types';
import { CreditsService } from '../credits/credits.service';
import { CreditBusinessType } from '../credits/types/credits.types';
import { TraceContextService } from '../observability/services/trace-context.service';
import { OpenAiChatCompletionDto } from './dto/openai-chat-completion.dto';
import {
  GatewayAuthGuard,
  type GatewayClientPrincipal,
  type GatewayRequest,
} from './guards/gateway-auth.guard';
import { OpenaiGatewayController } from './openai-gateway.controller';
import { OpenaiGatewayService } from './openai-gateway.service';

interface CompletionChoiceBody {
  finish_reason: string;
  message: { content: string; tool_calls?: unknown[] };
}

interface NonStreamResponseBody {
  choices: CompletionChoiceBody[];
  usage: { total_tokens: number };
}

function buildExecContext(req: Partial<GatewayRequest>): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => req as GatewayRequest,
    }),
  } as unknown as ExecutionContext;
}

describe('OpenaiGatewayController & GatewayAuthGuard', () => {
  let controller: OpenaiGatewayController;
  let service: OpenaiGatewayService;
  let guard: GatewayAuthGuard;
  let aiClientService: {
    createChatCompletion: jest.Mock;
    createStreamChatCompletion: jest.Mock;
  };
  let aiModelService: {
    findActiveModels: jest.Mock;
    findByModelIdOrNull: jest.Mock;
  };
  let configService: { get: jest.Mock };
  let apiKeysService: {
    authenticateRawKey: jest.Mock;
    recordKeyUsage: jest.Mock;
    listKeys: jest.Mock;
  };
  let creditsService: {
    reserveChatCharge: jest.Mock;
    captureChatCharge: jest.Mock;
    releaseChatCharge: jest.Mock;
    getSnapshotForUser: jest.Mock;
  };
  let redisService: {
    isReady: jest.Mock;
    incrWithTtl: jest.Mock;
  };
  let traceContext: {
    runWithTrace: jest.Mock;
    withSpan: jest.Mock;
    ensureMinimumTraceCredits: jest.Mock;
    markCurrentTraceOutcome: jest.Mock;
  };

  beforeEach(async () => {
    configService = {
      get: jest.fn((key: string) => {
        if (key === 'GATEWAY_API_KEY') return 'sk-test-gateway-key';
        return undefined;
      }),
    };

    apiKeysService = {
      authenticateRawKey: jest.fn().mockResolvedValue(null),
      recordKeyUsage: jest.fn().mockResolvedValue(undefined),
      listKeys: jest.fn().mockResolvedValue([]),
    };

    creditsService = {
      reserveChatCharge: jest.fn().mockResolvedValue({
        charge: { id: 'chg-1', totalCredits: 10 },
        creditsSnapshot: {
          total: 2000,
          consumed: 0,
          remaining: 1990,
          reserved: 10,
        },
      }),
      captureChatCharge: jest.fn().mockResolvedValue({
        charge: { id: 'chg-1', totalCredits: 10 },
        creditsSnapshot: {
          total: 2000,
          consumed: 10,
          remaining: 1990,
          reserved: 0,
        },
      }),
      releaseChatCharge: jest.fn().mockResolvedValue({
        charge: { id: 'chg-1', totalCredits: 10 },
        creditsSnapshot: {
          total: 2000,
          consumed: 0,
          remaining: 2000,
          reserved: 0,
        },
      }),
      getSnapshotForUser: jest.fn().mockResolvedValue({
        total: 2000,
        consumed: 100,
        remaining: 1900,
        reserved: 0,
      }),
    };

    redisService = {
      isReady: jest.fn().mockReturnValue(false),
      incrWithTtl: jest.fn().mockResolvedValue(1),
    };

    traceContext = {
      runWithTrace: jest.fn(
        async (_opts, fn: (id: string) => Promise<unknown>) => fn('tr_test_1'),
      ),
      withSpan: jest.fn(
        async (
          _opts,
          fn: (recorder: Record<string, jest.Mock>) => Promise<unknown>,
        ) =>
          fn({
            setOutput: jest.fn(),
            setModelId: jest.fn(),
            setStatus: jest.fn(),
            setUsage: jest.fn(),
            mergeMetadata: jest.fn(),
          }),
      ),
      ensureMinimumTraceCredits: jest.fn(),
      markCurrentTraceOutcome: jest.fn(),
    };

    const makeDefaultStream =
      async function* (): AsyncGenerator<CompletionChunk> {
        await Promise.resolve();
        yield { type: 'answer_delta', delta: { content: '这是' } };
        yield { type: 'answer_delta', delta: { content: '流式' } };
        yield { type: 'answer_delta', delta: { content: '文本' } };
      };

    aiClientService = {
      createChatCompletion: jest.fn().mockResolvedValue({
        content: '这是测试生成的纯净正文',
        usage: { promptTokens: 10, completionTokens: 20, totalTokens: 30 },
      }),
      createStreamChatCompletion: jest.fn(() =>
        Promise.resolve(makeDefaultStream()),
      ),
    };

    aiModelService = {
      findActiveModels: jest.fn().mockResolvedValue([
        {
          modelId: 'glm-4-flash',
          modelName: '智谱 GLM-4-Flash',
          description: '轻量高速模型',
          category: 'chat',
          supportsVision: false,
          supportsReasoning: false,
          sortOrder: 30,
          isActive: true,
          provider: { name: 'zhipu', adapterType: 'builtin', isActive: true },
        },
        {
          modelId: 'deepseek-ai/DeepSeek-R1-Distill-Qwen-7B',
          modelName: 'DeepSeek R1 7B',
          description: '深度推理模型',
          category: 'chat',
          supportsVision: false,
          supportsReasoning: true,
          sortOrder: 60,
          isActive: true,
          provider: {
            name: 'siliconflow',
            adapterType: 'builtin',
            isActive: true,
          },
        },
        {
          modelId: 'z-ai/glm-5.4',
          modelName: 'GLM-5.4 (Qiniu)',
          description: '思考加视觉综合模型',
          category: 'chat',
          supportsVision: true,
          supportsReasoning: true,
          sortOrder: 18,
          isActive: true,
          provider: {
            name: 'Qiniu',
            adapterType: 'openai_compatible',
            isActive: true,
          },
        },
        {
          modelId: 'qiniu/disabled-provider-model',
          modelName: '已停用供应商模型',
          category: 'chat',
          isActive: true,
          provider: {
            name: 'DisabledVendor',
            adapterType: 'openai_compatible',
            isActive: false,
          },
        },
      ]),
      findByModelIdOrNull: jest.fn((id: string) => {
        if (id === 'glm-4-flash') {
          return Promise.resolve({
            modelId: 'glm-4-flash',
            isActive: true,
            billingMode: 'flat_per_request',
            creditCost: 10,
            provider: { name: 'zhipu', isActive: true },
          });
        }
        if (id === 'z-ai/glm-5.4') {
          return Promise.resolve({
            modelId: 'z-ai/glm-5.4',
            isActive: true,
            supportsVision: true,
            billingMode: 'token_usage_with_reserve',
            inputPrice: 2,
            outputPrice: 4,
            provider: { name: 'Qiniu', isActive: true },
          });
        }
        if (id === 'inactive-model') {
          return Promise.resolve({
            modelId: 'inactive-model',
            isActive: false,
            provider: { name: 'Qiniu', isActive: true },
          });
        }
        if (id === 'disabled-provider-model') {
          return Promise.resolve({
            modelId: 'disabled-provider-model',
            isActive: true,
            provider: { name: 'Qiniu', isActive: false },
          });
        }
        return Promise.resolve(null);
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [OpenaiGatewayController],
      providers: [
        OpenaiGatewayService,
        GatewayAuthGuard,
        { provide: ConfigService, useValue: configService },
        { provide: AIClientService, useValue: aiClientService },
        { provide: AiModelService, useValue: aiModelService },
        { provide: ApiKeysService, useValue: apiKeysService },
        { provide: CreditsService, useValue: creditsService },
        { provide: RedisService, useValue: redisService },
        { provide: TraceContextService, useValue: traceContext },
      ],
    }).compile();

    controller = module.get<OpenaiGatewayController>(OpenaiGatewayController);
    service = module.get<OpenaiGatewayService>(OpenaiGatewayService);
    guard = module.get<GatewayAuthGuard>(GatewayAuthGuard);
  });

  describe('GatewayAuthGuard 多租户与旧密钥兼容鉴权', () => {
    it('缺少 Authorization 与 x-api-key 头时应抛出 UnauthorizedException', async () => {
      await expect(
        guard.canActivate(buildExecContext({ headers: {} })),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('提供的旧系统 Key 不匹配时应抛出 UnauthorizedException', async () => {
      await expect(
        guard.canActivate(
          buildExecContext({
            headers: { authorization: 'Bearer wrong-key' },
          }),
        ),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('提供正确的旧系统 Key 时应以兼容通道放行', async () => {
      const req: Partial<GatewayRequest> = {
        headers: { authorization: 'Bearer sk-test-gateway-key' },
      };
      const result = await guard.canActivate(buildExecContext(req));
      expect(result).toBe(true);
      expect(req.user?.username).toBe('admin');
      expect(req.user?.isLegacyKey).toBe(true);
    });

    it('未配置 GATEWAY_API_KEY 时旧 Key 应直接返回 503，但个人 sk-erj-* Key 仍可正常认证', async () => {
      configService.get.mockReturnValue('');
      await expect(
        guard.canActivate(
          buildExecContext({
            headers: {
              authorization: 'Bearer sk-aichat-internal-gateway-2026',
            },
          }),
        ),
      ).rejects.toThrow(ServiceUnavailableException);

      apiKeysService.authenticateRawKey.mockResolvedValueOnce({
        key: {
          id: 'key-1',
          userId: 'user-9',
          keyPrefix: 'sk-erj-abcd****wxyz',
          isActive: true,
          expiresAt: null,
          allowedModels: ['z-ai/glm-5.4'],
          rpmLimit: 30,
          creditLimit: 500,
          creditsUsed: 100,
          revokedAt: null,
        },
        user: { id: 'user-9', username: 'alice', role: 'user', isActive: true },
      });
      const req: Partial<GatewayRequest> = {
        headers: { 'x-api-key': 'sk-erj-personal-token-xyz' },
      };
      const ok = await guard.canActivate(buildExecContext(req));
      expect(ok).toBe(true);
      expect(req.user?.id).toBe('user-9');
      expect(req.user?.isLegacyKey).toBe(false);
      expect(req.user?.allowedModels).toEqual(['z-ai/glm-5.4']);
    });

    it('单 Key 预算超限或 Redis RPM 超限时应分别拦截 403 / 429', async () => {
      apiKeysService.authenticateRawKey.mockResolvedValueOnce({
        key: {
          id: 'key-over-quota',
          userId: 'user-9',
          keyPrefix: 'sk-erj-q****1',
          isActive: true,
          expiresAt: null,
          allowedModels: null,
          rpmLimit: 60,
          creditLimit: 100,
          creditsUsed: 100,
          revokedAt: null,
        },
        user: { id: 'user-9', username: 'alice', role: 'user', isActive: true },
      });
      await expect(
        guard.canActivate(
          buildExecContext({
            headers: { authorization: 'Bearer sk-erj-quota-over' },
          }),
        ),
      ).rejects.toThrow(ForbiddenException);

      redisService.isReady.mockReturnValue(true);
      redisService.incrWithTtl.mockResolvedValueOnce(61);
      apiKeysService.authenticateRawKey.mockResolvedValueOnce({
        key: {
          id: 'key-rl',
          userId: 'user-9',
          keyPrefix: 'sk-erj-r****1',
          isActive: true,
          expiresAt: null,
          allowedModels: null,
          rpmLimit: 60,
          creditLimit: null,
          creditsUsed: 0,
          revokedAt: null,
        },
        user: { id: 'user-9', username: 'alice', role: 'user', isActive: true },
      });

      try {
        await guard.canActivate(
          buildExecContext({
            headers: { authorization: 'Bearer sk-erj-rate-limit' },
          }),
        );
        fail('Expected 429 TooManyRequests');
      } catch (err) {
        expect(err).toBeInstanceOf(HttpException);
        expect((err as HttpException).getStatus()).toBe(
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    });
  });

  describe('OpenaiGatewayController.getModels & getUsage', () => {
    it('未设白名单时返回全量激活模型元数据并过滤停用供应商', async () => {
      const result = await controller.getModels();
      expect(result.object).toBe('list');
      expect(result.data.some((m) => m.id === 'glm-4-flash')).toBe(true);
      expect(
        result.data.some((m) => m.id === 'qiniu/disabled-provider-model'),
      ).toBe(false);
    });

    it('绑定 allowedModels 白名单的 Key 应仅可见授权模型且 /v1/usage 返回账户与 Key 统计', async () => {
      const principal: GatewayClientPrincipal = {
        id: 'user-9',
        username: 'alice',
        role: 'user',
        isGatewayClient: true,
        isLegacyKey: false,
        apiKeyId: 'key-1',
        keyPrefix: 'sk-erj-a****z',
        allowedModels: ['z-ai/glm-5.4'],
        rpmLimit: 60,
        creditLimit: 500,
        creditsUsed: 40,
        clientIp: '127.0.0.1',
      };
      apiKeysService.listKeys.mockResolvedValueOnce([
        { id: 'key-1', name: 'IDE', creditsUsed: 40, creditLimit: 500 },
      ]);

      const models = await controller.getModels({
        user: principal,
      } as GatewayRequest);
      expect(models.data.map((m) => m.id)).toEqual(['z-ai/glm-5.4']);

      const usage = await controller.getUsage({
        user: principal,
      } as GatewayRequest);
      expect(usage.credits.remaining).toBe(1900);
      expect((usage.key as { id: string } | null)?.id).toBe('key-1');
    });
  });

  describe('OpenaiGatewayService 校验、多租户预占结算与 Trace 归因', () => {
    it('模型不在个人 Key 白名单时应拒绝并返回 403', async () => {
      const principal: GatewayClientPrincipal = {
        id: 'user-9',
        username: 'alice',
        role: 'user',
        isGatewayClient: true,
        isLegacyKey: false,
        apiKeyId: 'key-1',
        keyPrefix: 'sk-erj-a****z',
        allowedModels: ['z-ai/glm-5.4'],
        rpmLimit: 60,
        creditLimit: null,
        creditsUsed: 0,
        clientIp: '127.0.0.1',
      };

      await expect(
        service.resolveModelId('glm-4-flash', principal),
      ).rejects.toThrow(ForbiddenException);
      await expect(service.resolveModelId('')).rejects.toThrow(
        BadRequestException,
      );
      await expect(service.resolveModelId('inactive-model')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('个人 Key 非流式调用应完成 CreditsService 预占实扣、Trace 写入与 tool_calls 透传', async () => {
      aiClientService.createChatCompletion.mockResolvedValueOnce({
        content: '',
        toolCalls: [
          {
            id: 'call_1',
            type: 'function',
            function: { name: 'get_weather', arguments: '{"city":"HZ"}' },
          },
        ],
        usage: { promptTokens: 20, completionTokens: 15, totalTokens: 35 },
      });

      const jsonMock = jest.fn((data: NonStreamResponseBody) => data);
      const mockRes = { json: jsonMock } as unknown as Response;
      const principal: GatewayClientPrincipal = {
        id: 'user-9',
        username: 'alice',
        role: 'user',
        isGatewayClient: true,
        isLegacyKey: false,
        apiKeyId: 'key-1',
        keyPrefix: 'sk-erj-a****z',
        allowedModels: null,
        rpmLimit: 60,
        creditLimit: 500,
        creditsUsed: 0,
        clientIp: '10.0.0.2',
      };

      const dto: OpenAiChatCompletionDto = {
        model: 'glm-4-flash',
        messages: [{ role: 'user', content: '查天气' }],
        tools: [{ type: 'function', function: { name: 'get_weather' } }],
        stream: false,
      };

      await controller.createChatCompletion(dto, mockRes, {
        user: principal,
      } as GatewayRequest);

      expect(creditsService.reserveChatCharge).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'user-9',
          modelId: 'glm-4-flash',
          businessType: CreditBusinessType.API_GATEWAY,
        }),
      );
      expect(creditsService.captureChatCharge).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'user-9',
          totalCredits: 10,
          businessType: CreditBusinessType.API_GATEWAY,
        }),
      );
      expect(apiKeysService.recordKeyUsage).toHaveBeenCalledWith('key-1', {
        creditsDelta: 10,
        promptTokens: 20,
        completionTokens: 15,
        clientIp: '10.0.0.2',
      });
      expect(traceContext.runWithTrace).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'user-9',
          source: 'api_gateway',
          apiKeyId: 'key-1',
        }),
        expect.any(Function),
      );
      const body = (jsonMock.mock.calls[0] as [NonStreamResponseBody])[0];
      expect(body.choices[0].finish_reason).toBe('tool_calls');
      expect(body.choices[0].message.tool_calls).toHaveLength(1);
    });

    it('流式请求支持 stream_options.include_usage 并在客户端断连时全额释放预占积分', async () => {
      const writtenChunks: string[] = [];
      const mockRes = {
        setHeader: jest.fn(),
        write: jest.fn((c: string) => {
          writtenChunks.push(c);
          return true;
        }),
        end: jest.fn(),
      } as unknown as Response;
      const principal: GatewayClientPrincipal = {
        id: 'user-9',
        username: 'alice',
        role: 'user',
        isGatewayClient: true,
        isLegacyKey: false,
        apiKeyId: 'key-1',
        keyPrefix: 'sk-erj-a****z',
        allowedModels: null,
        rpmLimit: 60,
        creditLimit: null,
        creditsUsed: 0,
        clientIp: '127.0.0.1',
      };

      await controller.createChatCompletion(
        {
          model: 'glm-4-flash',
          messages: [{ role: 'user', content: '流式' }],
          stream: true,
          stream_options: { include_usage: true },
        },
        mockRes,
        { user: principal } as GatewayRequest,
      );

      expect(writtenChunks.some((c) => c.includes('"usage"'))).toBe(true);
      expect(writtenChunks.some((c) => c.includes('[DONE]'))).toBe(true);
      expect(creditsService.captureChatCharge).toHaveBeenCalled();

      const closeHandlers: Array<() => void> = [];
      let capturedSignal: AbortSignal | undefined;
      aiClientService.createStreamChatCompletion.mockImplementationOnce(
        (_m: string, _msgs: unknown, opts?: { abortSignal?: AbortSignal }) => {
          capturedSignal = opts?.abortSignal;
          const gen = async function* (): AsyncGenerator<CompletionChunk> {
            await Promise.resolve();
            yield { type: 'answer_delta', delta: { content: '首帧' } };
            yield { type: 'answer_delta', delta: { content: '后续帧' } };
          };
          return Promise.resolve(gen());
        },
      );

      const abortRes = {
        setHeader: jest.fn(),
        on: jest.fn((evt: string, cb: () => void) => {
          if (evt === 'close') closeHandlers.push(cb);
        }),
        off: jest.fn(),
        write: jest.fn(() => {
          closeHandlers.forEach((fn) => fn());
          return true;
        }),
        end: jest.fn(),
      } as unknown as Response;

      await controller.createChatCompletion(
        {
          model: 'glm-4-flash',
          messages: [{ role: 'user', content: '中断测试' }],
          stream: true,
        },
        abortRes,
        { user: principal } as GatewayRequest,
      );

      expect(capturedSignal?.aborted).toBe(true);
      expect(creditsService.releaseChatCharge).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'user-9',
          businessType: CreditBusinessType.API_GATEWAY,
        }),
      );
    });
  });
});
