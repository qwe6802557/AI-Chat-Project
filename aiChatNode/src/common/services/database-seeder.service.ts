import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { UserService } from '../../modules/user/user.service';
import { AiProviderService } from '../../modules/ai-provider/ai-provider.service';
import { AiModelService } from '../../modules/ai-provider/ai-model.service';
import type { AiProvider } from '../../modules/ai-provider/entities/ai-provider.entity';
import {
  DEFAULT_MODEL_BILLING_MODE,
  DEFAULT_MODEL_CREDIT_COST,
  CreditBusinessType,
} from '../../modules/credits/types/credits.types';
import { QINIU_ACTIVE_CHAT_MODELS } from '../../modules/ai-provider/constants/qiniu-models';
import { CreditsService } from '../../modules/credits/credits.service';
import type {
  ModelSeedSpec,
  ProviderSeedSpec,
  SeedSummary,
} from './seeder/ai-seed.types';
import {
  BUILTIN_PROVIDER_SEED_GROUPS,
  DEPRECATED_MODEL_IDS,
  QINIU_DEPRECATED_IMAGE_MODELS,
  REMOVED_GEMINI_MODEL_IDS,
} from './seeder/provider-model-seeds';
import { syncChatBillingAndDefaultModels } from './seeder/default-model-sync.helper';

/**
 * 数据库初始化服务
 * 应用启动时自动执行超级管理员、测试积分、供应商与内置模型种子的幂等初始化
 */
@Injectable()
export class DatabaseSeederService implements OnModuleInit {
  private readonly logger = new Logger(DatabaseSeederService.name);
  private readonly shouldFailFast = process.env.NODE_ENV === 'production';

  constructor(
    private readonly userService: UserService,
    private readonly aiProviderService: AiProviderService,
    private readonly aiModelService: AiModelService,
    private readonly creditsService: CreditsService,
  ) {}

  /** 模块初始化入口，生产环境初始化异常直接阻断启动 */
  async onModuleInit() {
    this.logger.log('开始执行数据库初始化...');

    try {
      await this.userService.initSuperAdmin();
      this.logger.log('超级管理员初始化完成');

      await this.ensureSuperAdminCredits();

      const summary = await this.seedAiProviders();
      this.logger.log(
        `AI 种子校验完成: 新建供应商 ${summary.createdProviders} 个，跳过已存在供应商 ${summary.skippedProviders} 个，新建模型 ${summary.createdModels} 个，跳过已存在模型 ${summary.skippedModels} 个`,
      );

      this.logger.log('数据库初始化完成！');
    } catch (error) {
      this.logger.error('数据库初始化失败:', error);
      if (this.shouldFailFast) {
        throw error;
      }
      this.logger.warn(
        '当前处于非生产环境，应用将继续启动，但数据库初始化未完全成功',
      );
    }
  }

  /** 为超级管理员补足测试用无限积分 */
  private async ensureSuperAdminCredits(): Promise<void> {
    const admin = await this.userService.findByUsername('admin');
    if (!admin) return;

    const snapshot = await this.creditsService.getSnapshotForUser(admin.id);
    if (snapshot.remaining < 10000000) {
      await this.creditsService.grantCredits({
        userId: admin.id,
        amount: 999999999,
        businessType: CreditBusinessType.SYSTEM,
        remark: '管理员默认测试无限积分',
      });
      this.logger.log('已为超级管理员注入默认测试积分: 999999999');
    }
  }

  /** 幂等初始化 AI 供应商与内置模型目录，并下架/移除历史退役型号 */
  private async seedAiProviders(): Promise<SeedSummary> {
    this.logger.log('开始校验 AI 供应商和模型...');

    const summary: SeedSummary = {
      createdProviders: 0,
      skippedProviders: 0,
      createdModels: 0,
      skippedModels: 0,
    };

    await this.removeObsoleteModels();
    await this.deactivateDeprecatedModels();

    for (const group of BUILTIN_PROVIDER_SEED_GROUPS) {
      const providerResult = await this.ensureProvider(group.provider);
      summary[
        providerResult.created ? 'createdProviders' : 'skippedProviders'
      ] += 1;

      await this.seedModelsForProvider(
        providerResult.provider.id,
        group.models,
        summary,
      );
    }

    await this.syncExistingQiniuProvider(summary);
    await syncChatBillingAndDefaultModels(this.aiModelService, this.logger);

    return summary;
  }

  /** 物理移除官方已淘汰的 Gemini 历史记录 */
  private async removeObsoleteModels(): Promise<void> {
    for (const removedId of REMOVED_GEMINI_MODEL_IDS) {
      try {
        const existing =
          await this.aiModelService.findByModelIdOrNull(removedId);
        if (existing) {
          await this.aiModelService.remove(existing.id);
          this.logger.log(`已彻底下架并移除淘汰模型: ${removedId}`);
        }
      } catch (err) {
        this.logger.warn(`移除淘汰模型 ${removedId} 失败: ${err}`);
      }
    }
  }

  /** 软下架并取消不可用历史模型的默认标记 */
  private async deactivateDeprecatedModels(): Promise<void> {
    for (const deprecatedId of DEPRECATED_MODEL_IDS) {
      try {
        const existing =
          await this.aiModelService.findByModelIdOrNull(deprecatedId);
        if (existing && (existing.isActive || existing.isDefault)) {
          await this.aiModelService.update(existing.id, {
            isActive: false,
            isDefault: false,
          });
          this.logger.log(`已下架不可用模型: ${deprecatedId}`);
        }
      } catch (err) {
        this.logger.warn(`下架模型 ${deprecatedId} 失败: ${err}`);
      }
    }
  }

  /** 同步已有 Qiniu 供应商的停用图模与在役对话模型目录 */
  private async syncExistingQiniuProvider(summary: SeedSummary): Promise<void> {
    const qiniuProvider = await this.aiProviderService.findByName('Qiniu');
    if (!qiniuProvider) return;

    await this.seedModelsForProvider(
      qiniuProvider.id,
      QINIU_DEPRECATED_IMAGE_MODELS,
      summary,
    );

    const qiniuSync = await this.aiModelService.syncQiniuActiveModels(
      qiniuProvider.id,
    );
    summary.createdModels += qiniuSync.created;
    summary.skippedModels += Math.max(
      0,
      QINIU_ACTIVE_CHAT_MODELS.length - qiniuSync.created,
    );
  }

  private async seedModelsForProvider(
    providerId: string,
    models: ReadonlyArray<ModelSeedSpec>,
    summary: SeedSummary,
  ): Promise<void> {
    for (const model of models) {
      const result = await this.ensureModel(providerId, model);
      summary[result === 'created' ? 'createdModels' : 'skippedModels'] += 1;
    }
  }

  /** 幂等确保供应商存在 */
  private async ensureProvider(
    payload: ProviderSeedSpec,
  ): Promise<{ provider: AiProvider; created: boolean }> {
    const existingProvider = await this.aiProviderService.findByName(
      payload.name,
    );
    if (existingProvider) {
      this.logger.log(`供应商已存在，跳过覆盖: ${payload.name}`);
      return {
        provider: existingProvider,
        created: false,
      };
    }

    const provider = await this.aiProviderService.create({
      name: payload.name,
      description: payload.description,
      website: payload.website,
      isActive: true,
    });

    this.logger.log(`供应商创建成功: ${payload.name} (${provider.id})`);
    return { provider, created: true };
  }

  /** 幂等确保模型存在，保留管理员手动切换的 isActive 与 supportsVision 状态 */
  private async ensureModel(
    providerId: string,
    payload: ModelSeedSpec,
  ): Promise<'created' | 'skipped'> {
    const existingModel = await this.aiModelService.findByModelIdOrNull(
      payload.modelId,
    );

    if (existingModel) {
      const needsUpdate =
        (payload.sortOrder !== undefined &&
          existingModel.sortOrder !== payload.sortOrder) ||
        (payload.category !== undefined &&
          existingModel.category !== payload.category) ||
        (payload.billingMode !== undefined &&
          existingModel.billingMode !== payload.billingMode) ||
        (payload.creditCost !== undefined &&
          existingModel.creditCost !== payload.creditCost) ||
        (payload.modelName !== undefined &&
          existingModel.modelName !== payload.modelName) ||
        (payload.description !== undefined &&
          existingModel.description !== payload.description);

      if (needsUpdate) {
        await this.aiModelService.update(existingModel.id, {
          modelName: payload.modelName ?? existingModel.modelName,
          description: payload.description ?? existingModel.description,
          sortOrder: payload.sortOrder ?? existingModel.sortOrder,
          category: payload.category ?? existingModel.category,
          billingMode: payload.billingMode ?? existingModel.billingMode,
          creditCost: payload.creditCost ?? existingModel.creditCost,
        });
        this.logger.log(
          `模型已更新配置(名称/描述/排序/分类/计费): ${payload.modelId}`,
        );
      } else {
        this.logger.log(`模型已存在，跳过覆盖: ${payload.modelId}`);
      }
      return 'skipped';
    }

    await this.aiModelService.create({
      providerId,
      modelName: payload.modelName,
      modelId: payload.modelId,
      inputPrice: payload.inputPrice ?? 0,
      outputPrice: payload.outputPrice ?? 0,
      contextLength: payload.contextLength ?? 0,
      maxOutput: payload.maxOutput ?? 0,
      availability: payload.availability ?? 100,
      tps: payload.tps ?? 0,
      description: payload.description,
      isActive: payload.isActive ?? true,
      billingMode: payload.billingMode || DEFAULT_MODEL_BILLING_MODE,
      creditCost: payload.creditCost ?? DEFAULT_MODEL_CREDIT_COST,
      sortOrder: payload.sortOrder ?? 0,
      category: payload.category ?? 'chat',
      supportsVision: payload.supportsVision ?? false,
    });

    this.logger.log(`模型创建成功: ${payload.modelId}`);
    return 'created';
  }
}
