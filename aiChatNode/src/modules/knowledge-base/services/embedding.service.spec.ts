import type { ConfigService } from '@nestjs/config';
import type { RedisService } from '../../../common/redis/redis.service';
import { EmbeddingService } from './embedding.service';

describe('EmbeddingService Query Cache & Dedup (P1-3)', () => {
  const originalFetch = global.fetch;

  const createMockVector = (seed: number): number[] => {
    const vec = new Array<number>(EmbeddingService.VECTOR_DIMENSION).fill(0);
    vec[0] = seed;
    vec[1] = 1;
    return vec;
  };

  const configService = {
    get: jest.fn((key: string) => {
      const map: Record<string, string> = {
        SILICONFLOW_API_KEY: 'sk-test-key',
        SILICONFLOW_BASE_URL: 'https://api.siliconflow.cn/v1',
      };
      return map[key];
    }),
  } as unknown as ConfigService;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.clearAllMocks();
  });

  it('命中 L1 LRU 缓存时跳过二次 HTTP 请求并返回防御性副本', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          data: [{ index: 0, embedding: createMockVector(3) }],
        }),
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    const service = new EmbeddingService(configService);
    const first = await service.embedQuery('  如何优化 NestJS TTFT 延迟？ ');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(first).toHaveLength(EmbeddingService.VECTOR_DIMENSION);

    // 外部调用方篡改返回数组不应污染缓存内向量
    const originalFirstVal = first[0];
    first[0] = 999999;

    const second = await service.embedQuery('如何优化 NestJS TTFT 延迟？');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(second[0]).toBe(originalFirstVal);
  });

  it('并发相同 Query（如记忆召回与知识库检索同轮并发）应合并为单次 API 调用', async () => {
    let resolveFetch!: (value: unknown) => void;
    const fetchMock = jest.fn().mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        }),
    );
    global.fetch = fetchMock as unknown as typeof fetch;

    const service = new EmbeddingService(configService);
    const p1 = service.embedQuery('并发向量检索测试');
    const p2 = service.embedQuery('  并发向量检索测试  ');

    expect(fetchMock).toHaveBeenCalledTimes(1);

    resolveFetch({
      ok: true,
      json: () =>
        Promise.resolve({
          data: [{ index: 0, embedding: createMockVector(4) }],
        }),
    });

    const [v1, v2] = await Promise.all([p1, p2]);
    expect(v1).toEqual(v2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('命中 L2 Redis 短效缓存时直接反序列化回填 L1，零外部 API 请求', async () => {
    const cachedVec = createMockVector(0.6);
    const redisMock: Partial<RedisService> = {
      isReady: jest.fn().mockReturnValue(true),
      get: jest.fn().mockResolvedValue(JSON.stringify(cachedVec)),
      set: jest.fn().mockResolvedValue('OK'),
    };
    const fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;

    const service = new EmbeddingService(
      configService,
      redisMock as RedisService,
    );

    const vec = await service.embedQuery('跨进程缓存命中查询');
    expect(vec).toEqual(cachedVec);
    expect(redisMock.get).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();

    // 第二次直接命中 L1，不再访问 Redis
    await service.embedQuery('跨进程缓存命中查询');
    expect(redisMock.get).toHaveBeenCalledTimes(1);
  });
});
