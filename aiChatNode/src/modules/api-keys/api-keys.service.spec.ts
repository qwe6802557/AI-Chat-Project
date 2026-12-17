import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import type { TraceStorageService } from '../observability/services/trace-storage.service';
import type { User } from '../user/entities/user.entity';
import { ApiKeysService } from './api-keys.service';
import type { UserApiKey } from './entities/user-api-key.entity';

describe('ApiKeysService', () => {
  let service: ApiKeysService;
  let keyRepo: {
    count: jest.Mock;
    create: jest.Mock;
    save: jest.Mock<Promise<UserApiKey>, [UserApiKey]>;
    find: jest.Mock;
    findOne: jest.Mock;
    remove: jest.Mock;
    createQueryBuilder: jest.Mock;
  };
  let userRepo: { findOne: jest.Mock };
  let traceStorage: { listTraces: jest.Mock };

  beforeEach(() => {
    keyRepo = {
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn((data: Partial<UserApiKey>) => ({
        ...data,
        id: 'key-uuid-1',
        createdAt: new Date('2026-12-17T12:00:00Z'),
        updatedAt: new Date('2026-12-17T12:00:00Z'),
      })),
      save: jest.fn((entity: UserApiKey) => Promise.resolve(entity)),
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn().mockResolvedValue(null),
      remove: jest.fn().mockResolvedValue(undefined),
      createQueryBuilder: jest.fn().mockReturnValue({
        update: jest.fn().mockReturnThis(),
        set: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        execute: jest.fn().mockResolvedValue({ affected: 1 }),
      }),
    };
    userRepo = {
      findOne: jest.fn().mockResolvedValue({
        id: 'user-1',
        username: 'luoyang',
        role: 'user',
        isActive: true,
      }),
    };
    traceStorage = {
      listTraces: jest.fn().mockResolvedValue({ items: [], total: 0 }),
    };
    service = new ApiKeysService(
      keyRepo as unknown as Repository<UserApiKey>,
      userRepo as unknown as Repository<User>,
      traceStorage as unknown as TraceStorageService,
    );
  });

  it('创建个人 API Key 时仅保存 SHA-256 哈希与脱敏前缀，并仅本次返回明文', async () => {
    const res = await service.createKey('user-1', {
      name: 'Cursor IDE',
      allowedModels: ['glm-4-flash', 'z-ai/glm-5.4'],
      rpmLimit: 90,
      creditLimit: 500,
    });

    expect(res.plainKey.startsWith('sk-erj-')).toBe(true);
    expect(res.key.keyPrefix).toContain('sk-erj-');
    expect(res.key.keyPrefix).toContain('****');
    expect(
      (res.key as unknown as Record<string, unknown>).keyHash,
    ).toBeUndefined();
    expect(res.key.allowedModels).toEqual(['glm-4-flash', 'z-ai/glm-5.4']);
    expect(res.key.rpmLimit).toBe(90);
    expect(res.key.creditLimit).toBe(500);

    const savedArg = keyRepo.save.mock.calls[0][0];
    expect(savedArg.keyHash).toBe(ApiKeysService.hashRawKey(res.plainKey));
    expect(savedArg.keyHash).not.toBe(res.plainKey);
  });

  it('超过单账号活跃密钥数量上限或非法过期时间时应拒绝创建', async () => {
    keyRepo.count.mockResolvedValueOnce(
      ApiKeysService.MAX_ACTIVE_KEYS_PER_USER,
    );
    await expect(
      service.createKey('user-1', { name: 'OverLimit' }),
    ).rejects.toThrow(BadRequestException);

    keyRepo.count.mockResolvedValueOnce(0);
    await expect(
      service.createKey('user-1', {
        name: 'Expired',
        expiresAt: '2020-01-01T00:00:00Z',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('支持吊销密钥与校验原始 sk-erj-* 凭证', async () => {
    const entity = {
      id: 'key-uuid-1',
      userId: 'user-1',
      name: 'CLI',
      keyHash: ApiKeysService.hashRawKey('sk-erj-demo-secret-token'),
      keyPrefix: 'sk-erj-demo****oken',
      isActive: true,
      expiresAt: null,
      allowedModels: null,
      rpmLimit: 60,
      creditLimit: null,
      creditsUsed: 12,
      totalPromptTokens: 100,
      totalCompletionTokens: 200,
      requestCount: 3,
      lastUsedAt: null,
      lastUsedIp: null,
      revokedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as UserApiKey;

    keyRepo.findOne.mockResolvedValue(entity);
    const auth = await service.authenticateRawKey('sk-erj-demo-secret-token');
    expect(auth?.user.id).toBe('user-1');
    expect(auth?.key.id).toBe('key-uuid-1');

    const revoked = await service.revokeKey('user-1', 'key-uuid-1');
    expect(revoked.isActive).toBe(false);
    expect(revoked.revokedAt).not.toBeNull();

    await expect(
      service.updateKey('user-1', 'key-uuid-1', { name: 'CannotEdit' }),
    ).rejects.toThrow(BadRequestException);

    keyRepo.findOne.mockResolvedValueOnce(null);
    await expect(service.deleteKey('user-1', 'missing-id')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('getKeyStats 应按 apiKeyId 查询 api_gateway 链路', async () => {
    keyRepo.findOne.mockResolvedValue({
      id: 'key-uuid-1',
      userId: 'user-1',
      name: 'Cursor',
      keyPrefix: 'sk-erj-a****b',
      isActive: true,
      expiresAt: null,
      allowedModels: null,
      rpmLimit: 60,
      creditLimit: null,
      creditsUsed: 5,
      totalPromptTokens: 10,
      totalCompletionTokens: 20,
      requestCount: 1,
      lastUsedAt: null,
      lastUsedIp: null,
      revokedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await service.getKeyStats('user-1', 'key-uuid-1', 14);
    expect(traceStorage.listTraces).toHaveBeenCalledWith('user-1', {
      source: 'api_gateway',
      apiKeyId: 'key-uuid-1',
      days: 14,
      page: 1,
      pageSize: 20,
    });
  });
});
