import { Injectable, Logger } from '@nestjs/common';
import { AiModel } from '../../ai-provider/entities/ai-model.entity';
import { AiModelService } from '../../ai-provider/ai-model.service';
import { AiProviderService } from '../../ai-provider/ai-provider.service';
import {
  ChatMessage,
  CompletionChunk,
  CompletionOptions,
  CompletionResponse,
} from '../types/completion.types';
import { resolveModelReasoningProfile } from '../utils/reasoning-profile.util';
import { resolveEffectiveSupportsVision } from '../utils/vision-profile.util';
import { AiAdapterRouterService } from './ai-adapter-router.service';
import {
  formatUnknownError,
  ProviderCircuitHealthService,
} from './provider-circuit-health.service';
import { ReasoningStreamNormalizerService } from './reasoning-stream-normalizer.service';

export interface FailoverContextMeta {
  primaryModelId: string;
  primaryProviderName: string;
  reason: string;
}

/**
 * 异源备用模型故障转移候选筛选与降级执行服务
 */
@Injectable()
export class ModelFailoverResolverService {
  private readonly logger = new Logger(ModelFailoverResolverService.name);

  constructor(
    private readonly aiModelService: AiModelService,
    private readonly aiProviderService: AiProviderService,
    private readonly adapterRouter: AiAdapterRouterService,
    private readonly circuitHealth: ProviderCircuitHealthService,
    private readonly reasoningNormalizer: ReasoningStreamNormalizerService,
  ) {}

  /**
   * 查找所有健康的异源备用模型候选列表（携带图片时仅限支持视觉能力的模型）
   */
  async findFallbackCandidates(
    primaryModelId: string,
    primaryProviderName: string,
    options?: { requireVision?: boolean },
  ): Promise<AiModel[]> {
    try {
      const activeModels = await this.aiModelService.findActiveModels(
        true,
        'chat',
        true,
      );
      return activeModels.filter(
        (m) =>
          m.modelId !== primaryModelId &&
          m.provider &&
          m.provider.isActive &&
          m.provider.name.toLowerCase() !== primaryProviderName.toLowerCase() &&
          (!options?.requireVision ||
            resolveEffectiveSupportsVision({
              providerName: m.provider.name,
              adapterType: m.provider.adapterType,
              modelId: m.modelId,
              category: m.category,
              supportsVision: m.supportsVision,
            })) &&
          this.adapterRouter.isProviderConfigured(m.provider) &&
          !this.circuitHealth.isProviderCircuitOpen(m.provider.name),
      );
    } catch (err: unknown) {
      this.logger.warn(`寻找备用模型失败: ${formatUnknownError(err)}`);
      return [];
    }
  }

  /**
   * 查找首个已配置且健康的异源备用模型
   */
  async findFallbackModel(
    primaryModelId: string,
    primaryProviderName: string,
    options?: { requireVision?: boolean },
  ): Promise<AiModel | null> {
    const candidates = await this.findFallbackCandidates(
      primaryModelId,
      primaryProviderName,
      options,
    );
    return candidates.length > 0 ? candidates[0] : null;
  }

  /**
   * 使用备用模型执行非流式降级调用并附加 failover 溯源元数据
   */
  async executeChatCompletionWithFailover(
    fallbackModel: AiModel,
    messages: ChatMessage[],
    options?: CompletionOptions,
    failoverMeta?: FailoverContextMeta,
    debugLogger?: Logger,
  ): Promise<CompletionResponse> {
    const adapter = this.adapterRouter.resolveAdapter(fallbackModel.provider);
    const reasoningProfile = resolveModelReasoningProfile({
      providerName: fallbackModel.provider.name,
      adapterType: fallbackModel.provider.adapterType,
      supportsReasoning: fallbackModel.supportsReasoning,
      modelId: fallbackModel.modelId,
    });
    const upstreamModelId = this.adapterRouter.resolveUpstreamModelId(
      fallbackModel,
      fallbackModel.modelId,
    );

    const completion = await adapter.createChatCompletion(
      messages,
      upstreamModelId,
      options,
    );
    this.circuitHealth.recordProviderSuccess(fallbackModel.provider.name);
    await this.aiProviderService.incrementAccessCount(
      fallbackModel.provider.id,
    );

    const normalized = this.reasoningNormalizer.normalizeCompletionResponse(
      completion,
      reasoningProfile,
      debugLogger,
    );
    return {
      ...normalized,
      model: fallbackModel.modelId,
      usage: this.reasoningNormalizer.buildUsageWithEstimatedCost(
        completion.usage,
        {
          inputPrice: Number(fallbackModel.inputPrice || 0),
          outputPrice: Number(fallbackModel.outputPrice || 0),
          pricingRule: fallbackModel.plazaMeta?.pricingRule,
        },
      ),
      failover: failoverMeta
        ? {
            primaryModelId: failoverMeta.primaryModelId,
            activeModelId: fallbackModel.modelId,
            providerName: fallbackModel.provider.name,
            reason: failoverMeta.reason,
          }
        : null,
    };
  }

  /**
   * 依次尝试多个异源备用流式通道，首帧发出 failover_notice 事件
   */
  async *executeStreamFailoverCandidates(
    candidates: AiModel[],
    messages: ChatMessage[],
    options: CompletionOptions | undefined,
    failoverMeta: FailoverContextMeta,
    debugLogger?: Logger,
  ): AsyncIterable<CompletionChunk> {
    let lastFallbackError: unknown;
    const triedProviders = new Set<string>();

    for (const fallbackModel of candidates) {
      const providerKey = fallbackModel.provider.name.toLowerCase();
      if (triedProviders.has(providerKey)) continue;
      triedProviders.add(providerKey);

      try {
        const adapter = this.adapterRouter.resolveAdapter(
          fallbackModel.provider,
        );
        const reasoningProfile = resolveModelReasoningProfile({
          providerName: fallbackModel.provider.name,
          adapterType: fallbackModel.provider.adapterType,
          supportsReasoning: fallbackModel.supportsReasoning,
          modelId: fallbackModel.modelId,
        });
        const upstreamModelId = this.adapterRouter.resolveUpstreamModelId(
          fallbackModel,
          fallbackModel.modelId,
        );
        this.logger.warn(
          `主模型 ${failoverMeta.primaryModelId} (${failoverMeta.primaryProviderName}) 流式调用异常: ${failoverMeta.reason}，启动热切换降级至 ${fallbackModel.modelName} (${fallbackModel.modelId})`,
        );
        await this.aiProviderService.incrementAccessCount(
          fallbackModel.provider.id,
        );
        const stream = await adapter.createStreamChatCompletion(
          messages,
          upstreamModelId,
          options,
        );
        this.circuitHealth.recordProviderSuccess(fallbackModel.provider.name);

        yield {
          type: 'failover_notice',
          failover: {
            primaryModelId: failoverMeta.primaryModelId,
            activeModelId: fallbackModel.modelId,
            providerName: fallbackModel.provider.name,
            reason: failoverMeta.reason,
          },
        };

        const decorated =
          this.reasoningNormalizer.decorateStreamWithEstimatedCost(
            this.reasoningNormalizer.normalizeStreamWithReasoning(
              stream,
              reasoningProfile,
              debugLogger,
            ),
            {
              inputPrice: Number(fallbackModel.inputPrice || 0),
              outputPrice: Number(fallbackModel.outputPrice || 0),
              pricingRule: fallbackModel.plazaMeta?.pricingRule,
            },
          );
        for await (const chunk of decorated) {
          yield chunk;
        }
        return;
      } catch (err: unknown) {
        lastFallbackError = err;
        if (this.circuitHealth.isTransientProviderError(err)) {
          this.circuitHealth.recordProviderFailure(fallbackModel.provider.name);
          this.logger.warn(
            `备用通道 ${fallbackModel.modelName} (${fallbackModel.modelId}) 也发生瞬时异常: ${formatUnknownError(err)}，尝试下一个备用通道`,
          );
          continue;
        }
        throw err;
      }
    }

    throw lastFallbackError;
  }
}
