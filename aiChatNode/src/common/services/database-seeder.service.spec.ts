import { Logger } from '@nestjs/common';
import { DatabaseSeederService } from './database-seeder.service';
import { syncChatBillingAndDefaultModels } from './seeder/default-model-sync.helper';
import {
  BUILTIN_PROVIDER_SEED_GROUPS,
  DEPRECATED_MODEL_IDS,
  REMOVED_GEMINI_MODEL_IDS,
} from './seeder/provider-model-seeds';
import {
  DEFAULT_CHAT_BILLING_MODE,
  DEFAULT_CHAT_MODEL_CREDIT_COST,
} from '../../modules/credits/types/credits.types';
import type { UserService } from '../../modules/user/user.service';
import type { AiProviderService } from '../../modules/ai-provider/ai-provider.service';
import type { AiModelService } from '../../modules/ai-provider/ai-model.service';
import type { CreditsService } from '../../modules/credits/credits.service';
import type { AiModel } from '../../modules/ai-provider/entities/ai-model.entity';

describe('DatabaseSeederService', () => {
  it('按清单幂等初始化供应商与模型、清理淘汰/下架项并同步 Qiniu', async () => {
    const providers = new Map<string, { id: string; name: string }>([
      ['Qiniu', { id: 'prov-qiniu', name: 'Qiniu' }],
    ]);
    const models = new Map<string, Partial<AiModel>>([
      [
        'gemini-3.8-flash-low',
        { id: 'm-old-gem', modelId: 'gemini-3.8-flash-low', isActive: true },
      ],
      [
        'grok-4.3',
        {
          id: 'm-dep-grok',
          modelId: 'grok-4.3',
          isActive: true,
          isDefault: true,
        },
      ],
    ]);

    const initSuperAdminMock = jest.fn().mockResolvedValue(undefined);
    const userServiceMock = {
      initSuperAdmin: initSuperAdminMock,
      findByUsername: jest
        .fn()
        .mockResolvedValue({ id: 'admin-1', username: 'admin' }),
    } as unknown as UserService;

    const grantCreditsMock = jest.fn().mockResolvedValue(undefined);
    const creditsServiceMock = {
      getSnapshotForUser: jest.fn().mockResolvedValue({ remaining: 100 }),
      grantCredits: grantCreditsMock,
    } as unknown as CreditsService;

    const createProviderMock = jest.fn((payload: { name: string }) => {
      const created = { id: `prov-${payload.name}`, name: payload.name };
      providers.set(payload.name, created);
      return Promise.resolve(created);
    });
    const aiProviderServiceMock = {
      findByName: jest.fn((name: string) =>
        Promise.resolve(providers.get(name) ?? null),
      ),
      create: createProviderMock,
    } as unknown as AiProviderService;

    const removeMock = jest.fn((id: string) => {
      for (const [k, v] of models.entries()) {
        if (v.id === id) models.delete(k);
      }
      return Promise.resolve(undefined);
    });
    const updateMock = jest.fn((id: string, patch: Partial<AiModel>) => {
      for (const v of models.values()) {
        if (v.id === id) Object.assign(v, patch);
      }
      return Promise.resolve(undefined);
    });
    const createModelMock = jest.fn((payload: Partial<AiModel>) => {
      const created = { id: `m-${payload.modelId}`, ...payload };
      models.set(payload.modelId!, created);
      return Promise.resolve(created);
    });
    const syncQiniuMock = jest
      .fn()
      .mockResolvedValue({ created: 2, updated: 0, deactivated: 0 });
    const setDefaultMock = jest.fn().mockResolvedValue(undefined);

    const aiModelServiceMock = {
      findByModelIdOrNull: jest.fn((modelId: string) =>
        Promise.resolve(models.get(modelId) ?? null),
      ),
      remove: removeMock,
      update: updateMock,
      create: createModelMock,
      syncQiniuActiveModels: syncQiniuMock,
      findAll: jest.fn(() => Promise.resolve(Array.from(models.values()))),
      setDefaultModel: setDefaultMock,
    } as unknown as AiModelService;

    const seeder = new DatabaseSeederService(
      userServiceMock,
      aiProviderServiceMock,
      aiModelServiceMock,
      creditsServiceMock,
    );

    await seeder.onModuleInit();

    expect(initSuperAdminMock).toHaveBeenCalledTimes(1);
    expect(grantCreditsMock).toHaveBeenCalledTimes(1);
    expect(removeMock).toHaveBeenCalledWith('m-old-gem');
    expect(updateMock).toHaveBeenCalledWith('m-dep-grok', {
      isActive: false,
      isDefault: false,
    });
    expect(createProviderMock).toHaveBeenCalledTimes(
      BUILTIN_PROVIDER_SEED_GROUPS.length,
    );
    expect(syncQiniuMock).toHaveBeenCalledWith('prov-qiniu');
    expect(REMOVED_GEMINI_MODEL_IDS.length).toBe(6);
    expect(DEPRECATED_MODEL_IDS.length).toBe(12);
    expect(setDefaultMock).toHaveBeenCalledTimes(4);
  });

  it('syncChatBillingAndDefaultModels 同步普通聊天模型计费并跳过讯飞自定义积分', async () => {
    const updateMock = jest.fn().mockResolvedValue(undefined);
    const setDefaultMock = jest.fn().mockResolvedValue(undefined);
    const aiModelServiceMock = {
      findAll: jest.fn().mockResolvedValue([
        {
          id: 'm-chat-legacy',
          modelId: 'grok-chat-fast',
          modelName: 'Grok Chat Fast',
          category: 'chat',
          isActive: true,
          isDefault: false,
          billingMode: 'per_call',
          creditCost: 99,
        },
        {
          id: 'm-spark',
          modelId: 'spark-x2.6',
          modelName: 'Spark-X2.6',
          category: 'chat',
          isActive: true,
          isDefault: false,
          billingMode: 'per_call',
          creditCost: 1,
        },
      ]),
      update: updateMock,
      setDefaultModel: setDefaultMock,
    } as unknown as AiModelService;

    await syncChatBillingAndDefaultModels(
      aiModelServiceMock,
      new Logger('SeederTest'),
    );

    expect(updateMock).toHaveBeenCalledTimes(1);
    expect(updateMock).toHaveBeenCalledWith('m-chat-legacy', {
      creditCost: DEFAULT_CHAT_MODEL_CREDIT_COST,
      billingMode: DEFAULT_CHAT_BILLING_MODE,
    });
    expect(setDefaultMock).toHaveBeenCalledWith('m-chat-legacy');
  });
});
