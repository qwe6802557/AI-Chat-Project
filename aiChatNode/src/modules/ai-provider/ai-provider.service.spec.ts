import { BadRequestException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import type { AiProvider } from './entities/ai-provider.entity';
import { AiProviderService } from './ai-provider.service';

describe('AiProviderService', () => {
  let service: AiProviderService;
  let mockRepo: {
    findOne: jest.Mock;
    create: jest.Mock;
    save: jest.Mock;
    delete: jest.Mock;
    createQueryBuilder: jest.Mock;
  };

  const mockQb = (result: unknown) => ({
    addSelect: jest.fn().mockReturnThis(),
    leftJoinAndSelect: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    getOne: jest.fn().mockResolvedValue(result),
    getMany: jest.fn().mockResolvedValue(result),
  });

  beforeEach(() => {
    mockRepo = {
      findOne: jest.fn(),
      create: jest.fn((payload: Record<string, unknown>) => ({
        id: 'prov-new',
        accessCount: 0,
        createdAt: new Date(),
        updatedAt: new Date(),
        ...payload,
      })),
      save: jest.fn((entity: Record<string, unknown>) =>
        Promise.resolve(entity),
      ),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
      createQueryBuilder: jest.fn(),
    };
    service = new AiProviderService(
      mockRepo as unknown as Repository<AiProvider>,
    );
  });

  it('创建动态 OpenAI 兼容供应商时规范化 Base URL 并严格检验必填密钥', async () => {
    mockRepo.findOne.mockResolvedValue(null);
    mockRepo.createQueryBuilder.mockReturnValue(
      mockQb({
        id: 'prov-new',
        name: 'Qiniu',
        adapterType: 'openai_compatible',
        baseUrl: 'https://api.qnaigc.com/v1',
        apiKey: 'sk-dc1234567890a33db',
        isActive: true,
        accessCount: 0,
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
    );

    const created = await service.create({
      name: 'Qiniu',
      adapterType: 'openai_compatible',
      baseUrl: 'https://api.qnaigc.com/v1/',
      apiKey: '  sk-dc1234567890a33db  ',
    });

    expect(mockRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        adapterType: 'openai_compatible',
        baseUrl: 'https://api.qnaigc.com/v1',
        apiKey: 'sk-dc1234567890a33db',
      }),
    );
    expect(created.baseUrl).toBe('https://api.qnaigc.com/v1');

    await expect(
      service.create({
        name: 'MissingKey',
        adapterType: 'openai_compatible',
        baseUrl: 'https://api.qnaigc.com/v1',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('禁止内置供应商在数据库配置 Base URL 或 API Key', async () => {
    mockRepo.findOne.mockResolvedValue(null);

    await expect(
      service.create({
        name: 'Zhipu',
        adapterType: 'builtin',
        baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('更新动态供应商时留空 apiKey 保持原有密钥不变', async () => {
    const storedProvider: Partial<AiProvider> = {
      id: 'prov-qiniu',
      name: 'Qiniu',
      adapterType: 'openai_compatible',
      baseUrl: 'https://api.qnaigc.com/v1',
      apiKey: 'sk-original-secret-key',
      isActive: true,
      models: [],
    };
    mockRepo.createQueryBuilder.mockReturnValue(mockQb(storedProvider));

    await service.update('prov-qiniu', {
      baseUrl: 'https://api.qnaigc.com/v1/',
      apiKey: '   ',
    });

    expect(mockRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        baseUrl: 'https://api.qnaigc.com/v1',
        apiKey: 'sk-original-secret-key',
      }),
    );
  });

  it('公开序列化绝对剔除 apiKey 与 baseUrl，超管序列化仅返回脱敏掩码', () => {
    const entity = {
      id: 'prov-1',
      name: 'Qiniu',
      accessCount: 3,
      description: '七牛云',
      website: 'https://www.qiniu.com',
      isActive: true,
      adapterType: 'openai_compatible',
      baseUrl: 'https://api.qnaigc.com/v1',
      apiKey: 'sk-dc1234567890a33db',
      createdAt: new Date(),
      updatedAt: new Date(),
    } as AiProvider;

    const publicPayload = service.serializePublicProvider(entity) as unknown as Record<string, unknown>;
    expect(publicPayload.apiKey).toBeUndefined();
    expect(publicPayload.baseUrl).toBeUndefined();
    expect(publicPayload.apiKeyMasked).toBeUndefined();

    const adminPayload = service.serializeAdminProvider(entity, {
      isConfigured: true,
      modelCount: 2,
    }) as unknown as Record<string, unknown>;
    expect(adminPayload.apiKey).toBeUndefined();
    expect(adminPayload.hasApiKey).toBe(true);
    expect(adminPayload.apiKeyMasked).toBe('sk-dc****a33db');
    expect(adminPayload.baseUrl).toBe('https://api.qnaigc.com/v1');
  });
});
