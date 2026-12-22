import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { AiModel } from './entities/ai-model.entity';
import { CreateModelDto } from './dto/create-model.dto';
import { UpdateModelDto } from './dto/update-model.dto';
import { BatchCreateModelsDto } from './dto/batch-create-models.dto';
import { AiProviderService } from './ai-provider.service';
import { resolveModelVisionProfile } from '../chat/utils/vision-profile.util';
import {
  QINIU_ACTIVE_CHAT_MODELS,
  QINIU_RETIRED_MODEL_IDS,
} from './constants/qiniu-models';
import { DEFAULT_CHAT_BILLING_MODE } from '../credits/types/credits.types';

@Injectable()
export class AiModelService {
  private readonly logger = new Logger(AiModelService.name);

  constructor(
    @InjectRepository(AiModel)
    private modelRepository: Repository<AiModel>,
    private providerService: AiProviderService,
  ) {}

  private normalizeUpstreamModelId(rawId?: string | null): string | null {
    if (typeof rawId !== 'string') {
      return null;
    }
    const trimmed = rawId.trim();
    return trimmed ? trimmed : null;
  }

  /**
   * 校验模型视觉能力配置，禁止对不支持视觉的纯文本或非对话模型开启视觉开关
   */
  private assertVisionSettingAllowed(params: {
    providerName?: string | null;
    adapterType?: string | null;
    modelId: string;
    category?: string | null;
    requestedSupportsVision?: boolean;
  }) {
    const visionProfile = resolveModelVisionProfile({
      providerName: params.providerName,
      adapterType: params.adapterType,
      modelId: params.modelId,
      category: params.category,
    });

    if (
      params.requestedSupportsVision === true &&
      visionProfile.capability === 'unsupported'
    ) {
      throw new BadRequestException(
        visionProfile.reason || '当前模型不支持视觉图像输入，无法开启视觉开关',
      );
    }

    return visionProfile;
  }

  /**
   * 创建模型
   */
  async create(createModelDto: CreateModelDto): Promise<AiModel> {
    const provider = await this.providerService.findOne(createModelDto.providerId);

    this.assertVisionSettingAllowed({
      providerName: provider.name,
      adapterType: provider.adapterType,
      modelId: createModelDto.modelId,
      category: createModelDto.category ?? 'chat',
      requestedSupportsVision: createModelDto.supportsVision,
    });

    const normalizedModelId = createModelDto.modelId.trim();
    const existingModel = await this.modelRepository.findOne({
      where: { modelId: normalizedModelId },
    });

    if (existingModel) {
      throw new ConflictException('模型ID已存在');
    }

    if (
      createModelDto.availability !== undefined &&
      (createModelDto.availability < 0 || createModelDto.availability > 100)
    ) {
      throw new BadRequestException('可用性必须在0-100之间');
    }

    const model = this.modelRepository.create({
      ...createModelDto,
      modelName: createModelDto.modelName.trim(),
      modelId: normalizedModelId,
      upstreamModelId: this.normalizeUpstreamModelId(
        createModelDto.upstreamModelId,
      ),
      supportsVision: Boolean(createModelDto.supportsVision),
      supportsReasoning: Boolean(createModelDto.supportsReasoning),
    });
    const savedModel = await this.modelRepository.save(model);
    savedModel.provider = provider;

    this.logger.log(`模型创建成功: ${savedModel.modelName} (${savedModel.id})`);

    return savedModel;
  }

  /**
   * 批量导入动态供应商上游模型（单事务写入并检查站内 modelId 冲突）
   */
  async batchCreate(dto: BatchCreateModelsDto): Promise<AiModel[]> {
    const provider = await this.providerService.findOne(dto.providerId);

    const seenIds = new Set<string>();
    const preparedItems = dto.models.map((item) => {
      const modelId = item.modelId.trim();
      if (!modelId) {
        throw new BadRequestException('模型ID不能为空');
      }
      if (seenIds.has(modelId)) {
        throw new BadRequestException(`导入列表存在重复模型ID: ${modelId}`);
      }
      seenIds.add(modelId);

      const category = item.category ?? 'chat';
      this.assertVisionSettingAllowed({
        providerName: provider.name,
        adapterType: provider.adapterType,
        modelId,
        category,
        requestedSupportsVision: item.supportsVision,
      });

      const upstreamModelId = this.normalizeUpstreamModelId(
        item.upstreamModelId,
      );

      return {
        modelName: item.modelName.trim() || modelId,
        modelId,
        upstreamModelId:
          upstreamModelId && upstreamModelId !== modelId
            ? upstreamModelId
            : null,
        category,
        supportsVision: Boolean(item.supportsVision),
        supportsReasoning: Boolean(item.supportsReasoning),
        creditCost: item.creditCost ?? 100,
        inputPrice: item.inputPrice ?? 0,
        outputPrice: item.outputPrice ?? 0,
        contextLength: item.contextLength ?? 0,
        maxOutput: item.maxOutput ?? 0,
        sortOrder: item.sortOrder ?? 0,
        description: item.description?.trim() || undefined,
        plazaMeta: item.plazaMeta ?? null,
        providerId: provider.id,
        isActive: true,
      };
    });

    const existingModels = await this.modelRepository.find({
      where: { modelId: In(Array.from(seenIds)) },
      select: ['modelId'],
    });
    if (existingModels.length > 0) {
      const conflicts = existingModels.map((item) => item.modelId).join(', ');
      throw new ConflictException(`以下站内模型ID已存在，请先修改别名: ${conflicts}`);
    }

    const saved = await this.modelRepository.manager.transaction(
      async (manager) => {
        const repo = manager.getRepository(AiModel);
        const entities = preparedItems.map((item) => repo.create(item));
        return repo.save(entities);
      },
    );

    return saved.map((entity) => {
      entity.provider = provider;
      return entity;
    });
  }

  /**
   * 批量查询给定标识集合中已入库的模型 ID（供同步上游模型去重标示）
   */
  async findExistingModelIds(candidateIds: string[]): Promise<Set<string>> {
    const cleaned = candidateIds
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
    if (cleaned.length === 0) {
      return new Set();
    }

    const rows = await this.modelRepository.find({
      where: [
        { modelId: In(cleaned) },
        { upstreamModelId: In(cleaned) },
      ],
      select: ['modelId', 'upstreamModelId'],
    });

    const result = new Set<string>();
    for (const row of rows) {
      if (row.modelId) result.add(row.modelId);
      if (row.upstreamModelId) result.add(row.upstreamModelId);
    }
    return result;
  }

  /**
   * 获取所有模型
   */
  async findAll(
    includeProvider = false,
    includeInactiveProviders = false,
  ): Promise<AiModel[]> {
    const query = this.modelRepository.createQueryBuilder('model');

    if (includeProvider) {
      query.leftJoinAndSelect('model.provider', 'provider');
      if (!includeInactiveProviders) {
        query.andWhere('(provider.id IS NULL OR provider.isActive = :providerActive)', {
          providerActive: true,
        });
      }
    }

    query
      .orderBy('model.isDefault', 'DESC')
      .addOrderBy('model.sortOrder', 'ASC')
      .addOrderBy('model.createdAt', 'ASC');

    return query.getMany();
  }

  /**
   * 根据供应商ID获取模型列表
   */
  async findByProviderId(providerId: string): Promise<AiModel[]> {
    return this.modelRepository.find({
      where: { providerId },
      relations: ['provider'],
    });
  }

  /**
   * 根据ID获取模型
   */
  async findOne(
    id: string,
    includeProvider = false,
    includeProviderSecret = false,
  ): Promise<AiModel> {
    const query = this.modelRepository.createQueryBuilder('model');

    query.where('model.id = :id', { id });

    if (includeProvider) {
      query.leftJoinAndSelect('model.provider', 'provider');
      if (includeProviderSecret) {
        query.addSelect('provider.apiKey');
      }
    }

    const model = await query.getOne();

    if (!model) {
      throw new NotFoundException('模型不存在');
    }

    return model;
  }

  /**
   * 根据模型ID获取模型
   */
  async findByModelId(
    modelId: string,
    includeProvider = false,
    includeProviderSecret = false,
  ): Promise<AiModel> {
    const query = this.modelRepository.createQueryBuilder('model');

    query.where('model.modelId = :modelId', { modelId });

    if (includeProvider) {
      query.leftJoinAndSelect('model.provider', 'provider');
      if (includeProviderSecret) {
        query.addSelect('provider.apiKey');
      }
    }

    const model = await query.getOne();

    if (!model) {
      throw new NotFoundException('模型不存在');
    }

    return model;
  }

  /**
   * 根据模型ID获取模型-不存在时返回 null
   */
  async findByModelIdOrNull(
    modelId: string,
    includeProvider = false,
    includeProviderSecret = false,
  ): Promise<AiModel | null> {
    const query = this.modelRepository.createQueryBuilder('model');

    query.where('model.modelId = :modelId', { modelId });

    if (includeProvider) {
      query.leftJoinAndSelect('model.provider', 'provider');
      if (includeProviderSecret) {
        query.addSelect('provider.apiKey');
      }
    }

    return query.getOne();
  }

  /**
   * 更新模型
   */
  async update(id: string, updateModelDto: UpdateModelDto): Promise<AiModel> {
    const model = await this.findOne(id, true);

    let targetProviderName = model.provider?.name;
    let targetAdapterType = model.provider?.adapterType;
    if (updateModelDto.providerId) {
      const targetProvider = await this.providerService.findOne(
        updateModelDto.providerId,
      );
      targetProviderName = targetProvider.name;
      targetAdapterType = targetProvider.adapterType;
    }

    const visionProfile = this.assertVisionSettingAllowed({
      providerName: targetProviderName,
      adapterType: targetAdapterType,
      modelId: updateModelDto.modelId ?? model.modelId,
      category: updateModelDto.category ?? model.category,
      requestedSupportsVision: updateModelDto.supportsVision,
    });

    if (updateModelDto.modelId && updateModelDto.modelId !== model.modelId) {
      const existingModel = await this.modelRepository.findOne({
        where: { modelId: updateModelDto.modelId },
      });

      if (existingModel) {
        throw new ConflictException('模型ID已存在');
      }
    }

    if (
      updateModelDto.availability !== undefined &&
      (updateModelDto.availability < 0 || updateModelDto.availability > 100)
    ) {
      throw new BadRequestException('可用性必须在0-100之间');
    }

    const normalizedPayload: UpdateModelDto = {
      ...updateModelDto,
      ...(updateModelDto.upstreamModelId !== undefined
        ? {
            upstreamModelId: this.normalizeUpstreamModelId(
              updateModelDto.upstreamModelId,
            ),
          }
        : {}),
      ...(visionProfile.capability === 'unsupported' && model.supportsVision
        ? { supportsVision: false }
        : {}),
    };

    await this.modelRepository.update(id, normalizedPayload);

    this.logger.log(`模型更新成功: ${id}`);

    return this.findOne(id, true);
  }

  /**
   * 删除模型
   */
  async remove(id: string): Promise<void> {
    await this.findOne(id);
    await this.modelRepository.delete(id);
    this.logger.log(`模型删除成功: ${id}`);
  }

  /**
   * 批量删除供应商下的所有模型
   */
  async removeByProviderId(providerId: string): Promise<void> {
    await this.modelRepository.delete({ providerId });
    this.logger.log(`供应商 ${providerId} 的所有模型已删除`);
  }

  /**
   * 获取启用的模型列表
   */
  async findActiveModels(
    includeProvider = false,
    category?: 'chat' | 'image' | 'video' | 'voice',
    includeProviderSecret = false,
  ): Promise<AiModel[]> {
    const query = this.modelRepository.createQueryBuilder('model');

    query
      .where('model.isActive = :isActive', { isActive: true })
      .orderBy('model.isDefault', 'DESC')
      .addOrderBy('model.sortOrder', 'ASC')
      .addOrderBy('model.createdAt', 'ASC');

    if (category) {
      query.andWhere('model.category = :category', { category });
    }

    if (includeProvider) {
      query.leftJoinAndSelect('model.provider', 'provider');
      query.andWhere('provider.isActive = :providerIsActive', {
        providerIsActive: true,
      });
      if (includeProviderSecret) {
        query.addSelect('provider.apiKey');
      }
    }

    return query.getMany();
  }

  /**
   * 将指定模型设为系统默认模型（超管）
   */
  async setDefaultModel(id: string): Promise<AiModel> {
    let targetModel: AiModel | null = null;
    try {
      targetModel = await this.findOne(id);
    } catch {
      targetModel = await this.findByModelId(id);
    }

    if (!targetModel) {
      throw new NotFoundException(`模型 ${id} 不存在`);
    }

    await this.modelRepository.update(
      { category: targetModel.category },
      { isDefault: false },
    );

    await this.modelRepository.update(targetModel.id, {
      isDefault: true,
      isActive: true,
      sortOrder: 0,
    });

    this.logger.log(
      `已将模型 ${targetModel.modelName} (${targetModel.modelId}) 设为系统默认模型`,
    );

    return this.findOne(targetModel.id, true);
  }

  /**
   * 幂等同步七牛云 OpenAI 兼容在役对话模型，并自动下架已退役旧模型
   * 对已有在役模型保留管理员手动切换的 isActive 状态，仅同步元数据、能力标记、排序与计费配置
   */
  async syncQiniuActiveModels(providerId: string): Promise<{
    created: number;
    updated: number;
    retired: number;
  }> {
    let created = 0;
    let updated = 0;
    let retired = 0;

    // 下架七牛云侧已退役的旧模型
    for (const retiredModelId of QINIU_RETIRED_MODEL_IDS) {
      const existing = await this.findByModelIdOrNull(retiredModelId);
      if (existing && existing.providerId === providerId && existing.isActive) {
        await this.modelRepository.update(existing.id, {
          isActive: false,
          isDefault: false,
        });
        retired += 1;
      }
    }

    // 幂等创建或回填在役模型（含海外阶梯按量模型与预注册模型）
    for (const seed of QINIU_ACTIVE_CHAT_MODELS) {
      const seedBillingMode = seed.billingMode ?? DEFAULT_CHAT_BILLING_MODE;
      const seedInputPrice = Number(seed.inputPrice ?? 0);
      const seedOutputPrice = Number(seed.outputPrice ?? 0);
      const existing = await this.findByModelIdOrNull(seed.modelId);
      if (!existing) {
        const entity = this.modelRepository.create({
          providerId,
          modelId: seed.modelId,
          modelName: seed.modelName,
          upstreamModelId: null,
          category: 'chat',
          contextLength: seed.contextLength,
          maxOutput: seed.maxOutput,
          inputPrice: seedInputPrice,
          outputPrice: seedOutputPrice,
          availability: 100,
          tps: 0,
          billingMode: seedBillingMode,
          creditCost: seed.creditCost,
          sortOrder: seed.sortOrder,
          supportsVision: seed.supportsVision,
          supportsReasoning: seed.supportsReasoning,
          description: seed.description,
          plazaMeta: seed.plazaMeta,
          isActive: seed.defaultActive ?? true,
        });
        await this.modelRepository.save(entity);
        created += 1;
        continue;
      }

      // 已有模型保留管理员手动调整的 isActive 状态；能力开关、输入模态与计费规格与官方种子保持对齐
      const mergedPlazaMeta = {
        ...seed.plazaMeta,
        ...(existing.plazaMeta || {}),
        shortName: existing.plazaMeta?.shortName || seed.plazaMeta.shortName,
        vendor: existing.plazaMeta?.vendor || seed.plazaMeta.vendor,
        tags: [...(seed.plazaMeta.tags || [])],
        badges:
          Array.isArray(existing.plazaMeta?.badges)
            ? existing.plazaMeta.badges
            : seed.plazaMeta.badges,
        supportsToolCalling: seed.plazaMeta.supportsToolCalling,
        inputModalities: [...(seed.plazaMeta.inputModalities || ['text'])],
        recommendedFor:
          existing.plazaMeta?.recommendedFor || seed.plazaMeta.recommendedFor,
        ...(seed.plazaMeta.pricingRule
          ? { pricingRule: seed.plazaMeta.pricingRule }
          : {}),
      };

      const pricingRuleChanged =
        JSON.stringify(existing.plazaMeta?.pricingRule || null) !==
        JSON.stringify(seed.plazaMeta.pricingRule || null);
      const modalitiesChanged =
        JSON.stringify(existing.plazaMeta?.inputModalities || []) !==
        JSON.stringify(mergedPlazaMeta.inputModalities);
      const tagsChanged =
        JSON.stringify(existing.plazaMeta?.tags || []) !==
        JSON.stringify(mergedPlazaMeta.tags);
      const toolCallingChanged =
        Boolean(existing.plazaMeta?.supportsToolCalling) !==
        Boolean(mergedPlazaMeta.supportsToolCalling);

      const needsPatch =
        !existing.plazaMeta ||
        existing.contextLength !== seed.contextLength ||
        existing.maxOutput !== seed.maxOutput ||
        existing.creditCost !== seed.creditCost ||
        existing.billingMode !== seedBillingMode ||
        Number(existing.inputPrice || 0) !== seedInputPrice ||
        Number(existing.outputPrice || 0) !== seedOutputPrice ||
        pricingRuleChanged ||
        modalitiesChanged ||
        tagsChanged ||
        toolCallingChanged ||
        existing.sortOrder !== seed.sortOrder ||
        existing.supportsReasoning !== seed.supportsReasoning ||
        existing.supportsVision !== seed.supportsVision;

      if (needsPatch) {
        await this.modelRepository.update(existing.id, {
          modelName: seed.modelName,
          contextLength: seed.contextLength,
          maxOutput: seed.maxOutput,
          creditCost: seed.creditCost,
          billingMode: seedBillingMode,
          inputPrice: seedInputPrice,
          outputPrice: seedOutputPrice,
          sortOrder: seed.sortOrder,
          supportsReasoning: seed.supportsReasoning,
          supportsVision: seed.supportsVision,
          description: seed.description,
          plazaMeta: mergedPlazaMeta,
        });
        updated += 1;
      }
    }

    if (created > 0 || updated > 0 || retired > 0) {
      this.logger.log(
        `七牛云 ${QINIU_ACTIVE_CHAT_MODELS.length} 款在役模型同步完成: 新增=${created}, 更新=${updated}, 下架退役=${retired}`,
      );
    }

    return { created, updated, retired };
  }
}
