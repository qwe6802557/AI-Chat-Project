import type { Logger } from '@nestjs/common';
import type { Repository } from 'typeorm';
import type { AiModel } from '../entities/ai-model.entity';
import {
  QINIU_ACTIVE_CHAT_MODELS,
  QINIU_RETIRED_MODEL_IDS,
} from '../constants/qiniu-models';
import { DEFAULT_CHAT_BILLING_MODE } from '../../credits/types/credits.types';

/**
 * 幂等同步七牛云 OpenAI 兼容在役对话模型，并自动下架已退役旧模型
 * 保留管理员手动切换的 isActive 状态，仅同步元数据、能力标记、排序与计费规格
 */
export async function syncQiniuActiveModelsCatalog(params: {
  providerId: string;
  modelRepository: Repository<AiModel>;
  findByModelIdOrNull: (modelId: string) => Promise<AiModel | null>;
  logger: Logger;
}): Promise<{ created: number; updated: number; retired: number }> {
  const { providerId, modelRepository, findByModelIdOrNull, logger } = params;
  let created = 0;
  let updated = 0;
  let retired = 0;

  for (const retiredModelId of QINIU_RETIRED_MODEL_IDS) {
    const existing = await findByModelIdOrNull(retiredModelId);
    if (existing && existing.providerId === providerId && existing.isActive) {
      await modelRepository.update(existing.id, {
        isActive: false,
        isDefault: false,
      });
      retired += 1;
    }
  }

  for (const seed of QINIU_ACTIVE_CHAT_MODELS) {
    const seedBillingMode = seed.billingMode ?? DEFAULT_CHAT_BILLING_MODE;
    const seedInputPrice = Number(seed.inputPrice ?? 0);
    const seedOutputPrice = Number(seed.outputPrice ?? 0);
    const existing = await findByModelIdOrNull(seed.modelId);
    if (!existing) {
      const entity = modelRepository.create({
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
      await modelRepository.save(entity);
      created += 1;
      continue;
    }

    const mergedPlazaMeta = {
      ...seed.plazaMeta,
      ...(existing.plazaMeta || {}),
      shortName: existing.plazaMeta?.shortName || seed.plazaMeta.shortName,
      vendor: existing.plazaMeta?.vendor || seed.plazaMeta.vendor,
      tags: [...(seed.plazaMeta.tags || [])],
      badges: Array.isArray(existing.plazaMeta?.badges)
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
      await modelRepository.update(existing.id, {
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
    logger.log(
      `七牛云 ${QINIU_ACTIVE_CHAT_MODELS.length} 款在役模型同步完成: 新增=${created}, 更新=${updated}, 下架退役=${retired}`,
    );
  }

  return { created, updated, retired };
}
