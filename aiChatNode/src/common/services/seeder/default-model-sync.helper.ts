import type { Logger } from '@nestjs/common';
import type { AiModelService } from '../../../modules/ai-provider/ai-model.service';
import type { AiModel } from '../../../modules/ai-provider/entities/ai-model.entity';
import { QINIU_ACTIVE_CHAT_MODELS } from '../../../modules/ai-provider/constants/qiniu-models';
import {
  DEFAULT_CHAT_BILLING_MODE,
  DEFAULT_CHAT_MODEL_CREDIT_COST,
} from '../../../modules/credits/types/credits.types';

const DEFAULT_CHAT_CANDIDATE_IDS: readonly string[] = [
  'deepseek/deepseek-v4.1-flash-1214',
  'qiniu/conatus-free',
  'spark-x2.6-4b',
  'grok-chat-fast',
];

const DEFAULT_IMAGE_CANDIDATE_IDS: readonly string[] = [
  'cogview-3-flash',
  'Kwai-Kolors/Kolors',
];

function findFirstPreferredModel(
  models: AiModel[],
  category: 'chat' | 'image' | 'video' | 'voice',
  preferredIds: readonly string[],
  requireActive: boolean,
): AiModel | undefined {
  for (const modelId of preferredIds) {
    const matched = models.find(
      (m) => m.modelId === modelId && (!requireActive || m.isActive),
    );
    if (matched) return matched;
  }
  return models.find((m) => m.category === category && m.isActive);
}

/**
 * 同步历史聊天模型计费模式（保留七牛云阶梯/固定档与讯飞自定义积分）并初始化四类默认模型
 */
export async function syncChatBillingAndDefaultModels(
  aiModelService: AiModelService,
  logger: Logger,
): Promise<void> {
  try {
    const qiniuSeedMap = new Map(
      QINIU_ACTIVE_CHAT_MODELS.map((item) => [item.modelId, item]),
    );
    const allModels = await aiModelService.findAll();

    for (const model of allModels) {
      const isLegacyChatModel =
        (model.category === 'chat' ||
          (!model.category &&
            model.modelId !== 'grok-imagine-image-lite' &&
            model.modelId !== 'grok-imagine-image-2.0')) &&
        !model.modelId.startsWith('spark-') &&
        !model.modelId.startsWith('xfyun-');

      if (!isLegacyChatModel) continue;

      const qiniuSeed = qiniuSeedMap.get(model.modelId);
      if (qiniuSeed) {
        const expectedBillingMode =
          qiniuSeed.billingMode ?? DEFAULT_CHAT_BILLING_MODE;
        if (model.billingMode !== expectedBillingMode) {
          await aiModelService.update(model.id, {
            billingMode: expectedBillingMode,
          });
        }
        continue;
      }

      if (
        model.creditCost !== DEFAULT_CHAT_MODEL_CREDIT_COST ||
        model.billingMode !== DEFAULT_CHAT_BILLING_MODE
      ) {
        await aiModelService.update(model.id, {
          creditCost: DEFAULT_CHAT_MODEL_CREDIT_COST,
          billingMode: DEFAULT_CHAT_BILLING_MODE,
        });
        logger.log(
          `已同步聊天模型 ${model.modelId} 为固定 ${DEFAULT_CHAT_MODEL_CREDIT_COST} 积分 ${DEFAULT_CHAT_BILLING_MODE}`,
        );
      }
    }

    if (
      !allModels.some((m) => m.category === 'chat' && m.isDefault && m.isActive)
    ) {
      const candidate = findFirstPreferredModel(
        allModels,
        'chat',
        DEFAULT_CHAT_CANDIDATE_IDS,
        true,
      );
      if (candidate) {
        await aiModelService.setDefaultModel(candidate.id);
        logger.log(`初始化系统默认聊天模型为: ${candidate.modelName}`);
      }
    }

    if (
      !allModels.some(
        (m) => m.category === 'image' && m.isDefault && m.isActive,
      )
    ) {
      const candidate = findFirstPreferredModel(
        allModels,
        'image',
        DEFAULT_IMAGE_CANDIDATE_IDS,
        true,
      );
      if (candidate) {
        await aiModelService.setDefaultModel(candidate.id);
        logger.log(`初始化系统默认生图模型为: ${candidate.modelName}`);
      }
    }

    if (!allModels.some((m) => m.category === 'video' && m.isDefault)) {
      const candidate = findFirstPreferredModel(
        allModels,
        'video',
        ['Wan-AI/Wan2.2-T2V-A14B'],
        false,
      );
      if (candidate) {
        await aiModelService.setDefaultModel(candidate.id);
        logger.log(`初始化系统默认视频模型为: ${candidate.modelName}`);
      }
    }

    if (!allModels.some((m) => m.category === 'voice' && m.isDefault)) {
      const candidate = findFirstPreferredModel(
        allModels,
        'voice',
        ['grok-voice-think-fast-1.0'],
        false,
      );
      if (candidate) {
        await aiModelService.setDefaultModel(candidate.id);
        logger.log(`初始化系统默认语音模型为: ${candidate.modelName}`);
      }
    }
  } catch (err) {
    logger.warn(`同步已有聊天模型积分配置失败: ${err}`);
  }
}
