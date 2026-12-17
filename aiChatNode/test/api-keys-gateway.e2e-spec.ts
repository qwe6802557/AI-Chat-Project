import {
  ExecutionContext,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types';
import { TransformInterceptor } from '../src/common/interceptors/transform.interceptor';
import { RedisService } from '../src/common/redis/redis.service';
import { AiModelService } from '../src/modules/ai-provider/ai-model.service';
import { ApiKeysController } from '../src/modules/api-keys/api-keys.controller';
import { ApiKeysService } from '../src/modules/api-keys/api-keys.service';
import { UserApiKey } from '../src/modules/api-keys/entities/user-api-key.entity';
import { JwtAuthGuard } from '../src/modules/auth/guards/jwt-auth.guard';
import { AIClientService } from '../src/modules/chat/services/ai-client.service';
import type { CompletionChunk } from '../src/modules/chat/types/completion.types';
import { CreditsService } from '../src/modules/credits/credits.service';
import { TraceContextService } from '../src/modules/observability/services/trace-context.service';
import { TraceStorageService } from '../src/modules/observability/services/trace-storage.service';
import { OpenaiGatewayController } from '../src/modules/openai-gateway/openai-gateway.controller';
import { GatewayAuthGuard } from '../src/modules/openai-gateway/guards/gateway-auth.guard';
import { OpenaiGatewayService } from '../src/modules/openai-gateway/openai-gateway.service';
import { User } from '../src/modules/user/entities/user.entity';

interface WrappedApiResponse<T> {
  code: number;
  data: T;
  message: string;
}

describe('Multi-tenant API Keys & /v1 OpenAI Gateway HTTP (e2e)', () => {
  let app: INestApplication<App>;
  const keyStore = new Map<string, UserApiKey>();
  let remainingCredits = 1000;
  let consumedCredits = 0;

  beforeAll(async () => {
    const keyRepoMock = {
      count: jest.fn(({ where }: { where: { userId: string } }) =>
        Promise.resolve(
          Array.from(keyStore.values()).filter(
            (k) => k.userId === where.userId && k.revokedAt === null,
          ).length,
        ),
      ),
      create: jest.fn((partial: Partial<UserApiKey>) => ({
        id: randomUUID(),
        isActive: true,
        expiresAt: null,
        allowedModels: null,
        rpmLimit: 60,
        creditLimit: null,
        creditsUsed: 0,
        totalPromptTokens: 0,
        totalCompletionTokens: 0,
        requestCount: 0,
        lastUsedAt: null,
        lastUsedIp: null,
        revokedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        ...partial,
      })),
      save: jest.fn((entity: UserApiKey) => {
        const stored: UserApiKey = {
          ...entity,
          id: entity.id || randomUUID(),
          updatedAt: new Date(),
        };
        keyStore.set(stored.id, stored);
        return Promise.resolve(stored);
      }),
      find: jest.fn(({ where }: { where: { userId: string } }) =>
        Promise.resolve(
          Array.from(keyStore.values())
            .filter((k) => k.userId === where.userId)
            .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
        ),
      ),
      findOne: jest.fn(
        ({
          where,
        }: {
          where: { id?: string; userId?: string; keyHash?: string };
        }) => {
          const hit = Array.from(keyStore.values()).find((k) => {
            if (where.id && k.id !== where.id) return false;
            if (where.userId && k.userId !== where.userId) return false;
            if (where.keyHash && k.keyHash !== where.keyHash) return false;
            return true;
          });
          return Promise.resolve(hit || null);
        },
      ),
      remove: jest.fn((entity: UserApiKey) => {
        keyStore.delete(entity.id);
        return Promise.resolve(entity);
      }),
      createQueryBuilder: jest.fn(() => {
        let targetId = '';
        let incCredits = 0;
        let incPrompt = 0;
        let incCompletion = 0;
        let clientIp: string | null = null;
        interface QueryBuilderMock {
          update: jest.Mock<QueryBuilderMock, []>;
          set: jest.Mock<QueryBuilderMock, [Record<string, unknown>]>;
          where: jest.Mock<QueryBuilderMock, [string, { id: string }]>;
          execute: jest.Mock<Promise<{ affected: number }>, []>;
        }
        const qb: QueryBuilderMock = {
          update: jest.fn<QueryBuilderMock, []>().mockImplementation(() => qb),
          set: jest
            .fn<QueryBuilderMock, [Record<string, unknown>]>()
            .mockImplementation((setMap: Record<string, unknown>) => {
              const extractInc = (fn: unknown) => {
                if (typeof fn !== 'function') return 0;
                const expr = String((fn as () => string)());
                const m = /\+\s*(\d+)/.exec(expr);
                return m ? Number(m[1]) : 0;
              };
              incCredits = extractInc(setMap.creditsUsed);
              incPrompt = extractInc(setMap.totalPromptTokens);
              incCompletion = extractInc(setMap.totalCompletionTokens);
              if (typeof setMap.lastUsedIp === 'string') {
                clientIp = setMap.lastUsedIp;
              }
              return qb;
            }),
          where: jest
            .fn<QueryBuilderMock, [string, { id: string }]>()
            .mockImplementation((_sql: string, params: { id: string }) => {
              targetId = params.id;
              return qb;
            }),
          execute: jest.fn<Promise<{ affected: number }>, []>(() => {
            const target = keyStore.get(targetId);
            if (target) {
              target.creditsUsed += incCredits;
              target.totalPromptTokens += incPrompt;
              target.totalCompletionTokens += incCompletion;
              target.requestCount += 1;
              target.lastUsedAt = new Date();
              if (clientIp) target.lastUsedIp = clientIp;
            }
            return Promise.resolve({ affected: target ? 1 : 0 });
          }),
        };
        return qb;
      }),
    };

    const userRepoMock = {
      findOne: jest.fn(({ where }: { where: { id: string } }) =>
        Promise.resolve({
          id: where.id,
          username: 'alice',
          role: 'user',
          isActive: true,
        }),
      ),
    };

    const modelCatalog = [
      {
        id: 'm-1',
        modelName: 'GLM 4 Flash',
        modelId: 'glm-4-flash',
        billingMode: 'flat_per_request',
        creditCost: 5,
        inputPrice: 0.1,
        outputPrice: 0.2,
        contextLength: 128000,
        maxOutput: 4096,
        availability: 100,
        tps: 60,
        description: 'Fast chat',
        isActive: true,
        supportsVision: false,
        supportsReasoning: false,
      },
      {
        id: 'm-2',
        modelName: 'DeepSeek Reasoner',
        modelId: 'deepseek-reasoner',
        inputPrice: 0.5,
        outputPrice: 2.0,
        contextLength: 64000,
        maxOutput: 8192,
        availability: 100,
        tps: 35,
        description: 'Reasoning',
        isActive: true,
        supportsVision: false,
        supportsReasoning: true,
      },
    ];

    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [ApiKeysController, OpenaiGatewayController],
      providers: [
        ApiKeysService,
        OpenaiGatewayService,
        GatewayAuthGuard,
        {
          provide: getRepositoryToken(UserApiKey),
          useValue: keyRepoMock,
        },
        {
          provide: getRepositoryToken(User),
          useValue: userRepoMock,
        },
        {
          provide: TraceStorageService,
          useValue: {
            listTraces: jest.fn().mockResolvedValue({ items: [], total: 0 }),
          },
        },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string) => {
              if (key === 'GATEWAY_API_KEY') return 'sk-legacy-internal-only';
              return undefined;
            }),
          },
        },
        {
          provide: RedisService,
          useValue: {
            isReady: jest.fn(() => false),
            incrWithTtl: jest.fn(),
          },
        },
        {
          provide: AiModelService,
          useValue: {
            findActiveModels: jest.fn().mockResolvedValue(modelCatalog),
            findByModelIdOrNull: jest.fn((id: string) =>
              Promise.resolve(
                modelCatalog.find((m) => m.modelId === id) || null,
              ),
            ),
          },
        },
        {
          provide: AIClientService,
          useValue: {
            createChatCompletion: jest.fn().mockResolvedValue({
              id: 'up-resp-1',
              content: '你好，这是通过多租户个人 API Key 网关返回的真实应答。',
              finishReason: 'stop',
              usage: {
                promptTokens: 15,
                completionTokens: 25,
                totalTokens: 40,
              },
            }),
            createStreamChatCompletion: jest.fn(
              async function* (): AsyncGenerator<CompletionChunk> {
                await Promise.resolve();
                yield {
                  type: 'answer_delta',
                  delta: { content: '流式片段1-' },
                };
                yield {
                  type: 'answer_delta',
                  delta: { content: '流式片段2' },
                  finish_reason: 'stop',
                  usage: {
                    promptTokens: 10,
                    completionTokens: 12,
                    totalTokens: 22,
                  },
                };
              },
            ),
          },
        },
        {
          provide: CreditsService,
          useValue: {
            getSnapshotForUser: jest.fn(() =>
              Promise.resolve({
                total: 1000,
                consumed: consumedCredits,
                remaining: remainingCredits,
                reserved: 0,
              }),
            ),
            reserveChatCharge: jest.fn(
              ({ totalCredits }: { totalCredits: number }) => {
                remainingCredits -= totalCredits;
                return Promise.resolve({
                  charge: { id: 'chg-e2e-1', totalCredits },
                  creditsSnapshot: {
                    total: 1000,
                    consumed: consumedCredits,
                    remaining: remainingCredits,
                    reserved: totalCredits,
                  },
                });
              },
            ),
            captureChatCharge: jest.fn(
              ({ totalCredits }: { totalCredits: number }) => {
                // 简化模拟：退回预扣差额，按实际扣费落账
                const reserved = 2;
                remainingCredits = remainingCredits + reserved - totalCredits;
                consumedCredits += totalCredits;
                return Promise.resolve({
                  charge: { id: 'chg-e2e-1', totalCredits },
                  creditsSnapshot: {
                    total: 1000,
                    consumed: consumedCredits,
                    remaining: remainingCredits,
                    reserved: 0,
                  },
                });
              },
            ),
            releaseChatCharge: jest.fn().mockResolvedValue(undefined),
          },
        },
        {
          provide: TraceContextService,
          useValue: {
            runWithTrace: jest.fn((_ctx: unknown, fn: () => unknown) => fn()),
            withSpan: jest.fn((_meta: unknown, fn: () => unknown) => fn()),
            ensureMinimumTraceCredits: jest.fn(),
            markCurrentTraceOutcome: jest.fn(),
          },
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (context: ExecutionContext) => {
          const req = context.switchToHttp().getRequest<{
            user?: { id: string; username: string; role: string };
          }>();
          req.user = { id: 'user-e2e-1', username: 'alice', role: 'user' };
          return true;
        },
      })
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: false,
        transform: true,
        transformOptions: { enableImplicitConversion: true },
      }),
    );
    app.useGlobalInterceptors(new TransformInterceptor());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('completes full lifecycle: create sk-erj key -> /v1/models whitelist -> /v1/chat/completions (non-stream & SSE) -> /v1/usage -> revoke -> 401', async () => {
    // 1. 通过管理接口签发受模型白名单与额度限制的个人 Key
    const createRes = await request(app.getHttpServer())
      .post('/api-keys')
      .send({
        name: 'ERJ E2E Personal Key',
        allowedModels: ['glm-4-flash'],
        rpmLimit: 30,
        creditLimit: 500,
      })
      .expect(201);

    const createBody = createRes.body as WrappedApiResponse<{
      plainKey: string;
      key: { id: string; keyPrefix: string; allowedModels: string[] | null };
    }>;
    expect(createBody.code).toBe(0);
    expect(createBody.data.plainKey).toMatch(/^sk-erj-[A-Za-z0-9_-]{32,}$/);
    const plainKey = createBody.data.plainKey;
    const keyId = createBody.data.key.id;

    // 2. 列表接口绝不返回明文
    const listRes = await request(app.getHttpServer())
      .get('/api-keys')
      .expect(200);
    const listJson = JSON.stringify(listRes.body);
    expect(listJson).not.toContain(plainKey);

    // 3. 使用个人 Key 访问 /v1/models：保持 OpenAI 顶层原始格式（不被 TransformInterceptor 包装）且按白名单过滤
    const modelsRes = await request(app.getHttpServer())
      .get('/v1/models')
      .set('Authorization', `Bearer ${plainKey}`)
      .expect(200);
    const modelsBody = modelsRes.body as {
      object: string;
      data: Array<{ id: string }>;
    };
    expect(modelsBody.object).toBe('list');
    expect(modelsBody.data.map((m) => m.id)).toEqual(['glm-4-flash']);

    // 4. 请求白名单外模型触发 403
    await request(app.getHttpServer())
      .post('/v1/chat/completions')
      .set('x-api-key', plainKey)
      .send({
        model: 'deepseek-reasoner',
        messages: [{ role: 'user', content: 'hi' }],
      })
      .expect(403);

    // 5. 请求允许模型非流式补全并校验 OpenAI 响应与积分扣减
    const chatRes = await request(app.getHttpServer())
      .post('/v1/chat/completions')
      .set('Authorization', `Bearer ${plainKey}`)
      .send({
        model: 'glm-4-flash',
        messages: [{ role: 'user', content: '测试网关' }],
      })
      .expect(200);
    const chatBody = chatRes.body as {
      object: string;
      choices: Array<{ message: { content: string } }>;
      usage: { total_tokens: number };
    };
    expect(chatBody.object).toBe('chat.completion');
    expect(chatBody.choices[0]?.message.content).toContain(
      '多租户个人 API Key 网关',
    );
    expect(chatBody.usage.total_tokens).toBe(40);

    // 6. 请求 stream=true 且 stream_options.include_usage=true，验证真实 SSE 输出
    const streamRes = await request(app.getHttpServer())
      .post('/v1/chat/completions')
      .set('Authorization', `Bearer ${plainKey}`)
      .send({
        model: 'glm-4-flash',
        stream: true,
        stream_options: { include_usage: true },
        messages: [{ role: 'user', content: '流式测试' }],
      })
      .expect(200);
    expect(streamRes.text).toContain('流式片段1-');
    expect(streamRes.text).toContain('"total_tokens":22');
    expect(streamRes.text).toContain('data: [DONE]');

    // 7. 查询 /v1/usage 验证累计 Token、请求数与账户积分更新
    const usageRes = await request(app.getHttpServer())
      .get('/v1/usage')
      .set('Authorization', `Bearer ${plainKey}`)
      .expect(200);
    const usageBody = usageRes.body as {
      key: { requestCount: number; totalPromptTokens: number };
      credits: { remaining: number; consumed: number };
    };
    expect(usageBody.key.requestCount).toBe(2);
    expect(usageBody.key.totalPromptTokens).toBe(25);
    expect(usageBody.credits.consumed).toBeGreaterThan(0);

    // 8. 吊销密钥后立即拒绝调用（401）
    await request(app.getHttpServer())
      .post(`/api-keys/${keyId}/revoke`)
      .expect(201);

    await request(app.getHttpServer())
      .get('/v1/models')
      .set('Authorization', `Bearer ${plainKey}`)
      .expect(401);
  });
});
