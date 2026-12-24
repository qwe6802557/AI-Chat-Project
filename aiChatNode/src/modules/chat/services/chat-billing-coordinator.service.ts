import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AiModelService } from '../../ai-provider/ai-model.service';
import { CreditsService } from '../../credits/credits.service';
import {
  DEFAULT_CHAT_BILLING_MODE,
  DEFAULT_CHAT_MODEL_CREDIT_COST,
  type ChatCreditChargeSummary,
  type UserCreditsSnapshot,
} from '../../credits/types/credits.types';
import { TraceContextService } from '../../observability/services/trace-context.service';
import type { ResolvedChatModelConfig } from '../types/chat-service.types';
import type {
  ChatMessage,
  CompletionUsageStats,
} from '../types/completion.types';
import {
  calculateActualChargeCredits,
  calculateReserveCredits,
  resolveActivePricingTier,
} from '../utils/chat-pricing.util';
import { resolveEffectiveSupportsVision } from '../utils/vision-profile.util';

/**
 * 聊天模型计费协调服务
 * 负责默认模型解析、Token 预算估算、阶梯计费预占/实扣核算及异常安全退费
 */
@Injectable()
export class ChatBillingCoordinatorService {
  private readonly logger = new Logger(ChatBillingCoordinatorService.name);
  private readonly IMAGE_INPUT_TOKEN_BUDGET = 1500;
  private readonly DEFAULT_OUTPUT_TOKEN_BUDGET = 4096;

  constructor(
    private readonly configService: ConfigService,
    private readonly aiModelService: AiModelService,
    private readonly creditsService: CreditsService,
    @Optional()
    private readonly traceContext?: TraceContextService,
  ) {}

  /** 获取默认聊天模型 ID */
  getDefaultChatModel(): string {
    return (
      this.configService.get<string>('DEFAULT_CHAT_MODEL') ||
      this.configService.get<string>('ZAIWEN_MODEL') ||
      this.configService.get<string>('CLAUDE_MODEL') ||
      'deepseek/deepseek-v4.1-flash-1214'
    );
  }

  /** 解析指定模型的计费配置与有效视觉能力 */
  async resolveChatModelConfig(
    requestedModel?: string,
  ): Promise<ResolvedChatModelConfig> {
    const modelId = requestedModel || this.getDefaultChatModel();
    const model = await this.aiModelService.findByModelId(modelId, true);

    return {
      modelId: model.modelId,
      billingMode: model.billingMode || DEFAULT_CHAT_BILLING_MODE,
      reserveCredits: model.creditCost ?? DEFAULT_CHAT_MODEL_CREDIT_COST,
      inputPrice: Number(model.inputPrice || 0),
      outputPrice: Number(model.outputPrice || 0),
      maxOutput: Number(model.maxOutput || 0),
      providerName: model.provider?.name || null,
      supportsVision: resolveEffectiveSupportsVision({
        providerName: model.provider?.name,
        adapterType: model.provider?.adapterType,
        modelId: model.modelId,
        category: model.category,
        supportsVision: model.supportsVision,
      }),
      pricingRule: model.plazaMeta?.pricingRule || null,
    };
  }

  private estimateTextTokens(text: string): number {
    const normalizedText = text.trim();
    if (!normalizedText) {
      return 0;
    }

    let asciiChars = 0;
    let nonAsciiChars = 0;
    for (const char of normalizedText) {
      if ((char.codePointAt(0) || 0) <= 0x7f) {
        asciiChars += 1;
      } else {
        nonAsciiChars += 1;
      }
    }

    return Math.max(1, Math.ceil(asciiChars / 4) + nonAsciiChars);
  }

  private estimateContentTokens(content: ChatMessage['content']): number {
    if (typeof content === 'string') {
      return this.estimateTextTokens(content);
    }

    return content.reduce((sum, part) => {
      if (part.type === 'text') {
        return sum + this.estimateTextTokens(part.text);
      }
      if (part.type === 'image_url') {
        return sum + this.IMAGE_INPUT_TOKEN_BUDGET;
      }
      return sum;
    }, 0);
  }

  private estimatePromptTokens(messages: ChatMessage[]): number {
    const contentTokens = messages.reduce((sum, message) => {
      return sum + this.estimateContentTokens(message.content);
    }, 0);

    return contentTokens + Math.max(8, messages.length * 6);
  }

  /** 估算发起请求前需预占的最大积分 */
  estimateReserveCredits(params: {
    messages: ChatMessage[];
    model: ResolvedChatModelConfig;
    maxTokens?: number;
  }): number {
    const promptTokens = this.estimatePromptTokens(params.messages);
    const outputTokenBudget =
      params.maxTokens ||
      params.model.maxOutput ||
      this.DEFAULT_OUTPUT_TOKEN_BUDGET;

    return calculateReserveCredits({
      promptTokens,
      outputTokenBudget,
      billingMode: params.model.billingMode,
      reserveCredits: params.model.reserveCredits,
      defaultFlatCredits: DEFAULT_CHAT_MODEL_CREDIT_COST,
      inputPrice: Number(params.model.inputPrice || 0),
      outputPrice: Number(params.model.outputPrice || 0),
      pricingRule: params.model.pricingRule,
    });
  }

  /** 根据真实 Token 用量计算应实扣积分 */
  estimateActualChargeCredits(
    usage: CompletionUsageStats | null | undefined,
    model: Pick<
      ResolvedChatModelConfig,
      | 'inputPrice'
      | 'outputPrice'
      | 'billingMode'
      | 'reserveCredits'
      | 'pricingRule'
    >,
  ): number | undefined {
    return calculateActualChargeCredits({
      usage,
      billingMode: model.billingMode,
      reserveCredits: model.reserveCredits,
      defaultFlatCredits: DEFAULT_CHAT_MODEL_CREDIT_COST,
      inputPrice: Number(model.inputPrice || 0),
      outputPrice: Number(model.outputPrice || 0),
      pricingRule: model.pricingRule,
    });
  }

  /** 在多智能体/工作流编排模式下优先按全链路 Trace 汇总积分 */
  resolveTraceOrModelCredits(params: {
    usage?: CompletionUsageStats | null;
    chargeModel: Pick<
      ResolvedChatModelConfig,
      | 'inputPrice'
      | 'outputPrice'
      | 'billingMode'
      | 'reserveCredits'
      | 'pricingRule'
    >;
    isOrchestrated: boolean;
  }): number | undefined {
    if (params.isOrchestrated && this.traceContext) {
      const traceUsage = this.traceContext.getCurrentUsageSummary();
      if (traceUsage.estimatedCredits > 0) {
        const tier = resolveActivePricingTier({
          promptTokens: traceUsage.promptTokens,
          inputPrice: Number(params.chargeModel.inputPrice || 0),
          outputPrice: Number(params.chargeModel.outputPrice || 0),
          pricingRule: params.chargeModel.pricingRule,
        });
        const floor = tier.minCredits > 0 ? tier.minCredits : 1;
        return Math.max(floor, Math.ceil(traceUsage.estimatedCredits));
      }
    }
    return this.estimateActualChargeCredits(params.usage, params.chargeModel);
  }

  /** 预占本次对话积分 */
  async reserveChatCharge(params: {
    userId: string;
    clientRequestId: string;
    sessionId?: string;
    model: ResolvedChatModelConfig;
    reserveCredits: number;
  }): Promise<{
    charge: ChatCreditChargeSummary;
    creditsSnapshot: UserCreditsSnapshot;
  }> {
    return this.creditsService.reserveChatCharge({
      userId: params.userId,
      clientRequestId: params.clientRequestId,
      sessionId: params.sessionId,
      modelId: params.model.modelId,
      billingMode: params.model.billingMode,
      creditCost: params.reserveCredits,
      ruleSnapshot: {
        modelId: params.model.modelId,
        billingMode: params.model.billingMode,
        reserveCredits: params.reserveCredits,
        inputPrice: params.model.inputPrice,
        outputPrice: params.model.outputPrice,
        providerName: params.model.providerName || null,
      },
    });
  }

  /** 释放预占积分 */
  async releaseReservedChatCharge(params: {
    userId: string;
    clientRequestId: string;
    sessionId?: string;
    failureReason?: string;
  }) {
    return this.creditsService.releaseChatCharge({
      userId: params.userId,
      clientRequestId: params.clientRequestId,
      sessionId: params.sessionId,
      failureReason: params.failureReason,
    });
  }

  /** 异常路径安全释放预占积分（仅记录错误，不覆盖主异常） */
  async releaseReservedChatChargeSafely(params: {
    userId: string;
    clientRequestId: string;
    sessionId?: string;
    failureReason?: string;
  }): Promise<void> {
    try {
      await this.releaseReservedChatCharge(params);
    } catch (releaseError) {
      this.logger.error('释放预占积分失败:', releaseError);
    }
  }
}
