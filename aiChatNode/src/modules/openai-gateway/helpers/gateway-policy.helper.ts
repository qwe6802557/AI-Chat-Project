import {
  BadRequestException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import type { AiModelService } from '../../ai-provider/ai-model.service';
import type { AiModel } from '../../ai-provider/entities/ai-model.entity';
import { sanitizeAssistantContent } from '../../chat/utils/assistant-content.util';
import type {
  ChatMessage,
  CompletionResponse,
  CompletionUsageStats,
} from '../../chat/types/completion.types';
import {
  calculateActualChargeCredits,
  calculateReserveCredits,
} from '../../chat/utils/chat-pricing.util';
import { GATEWAY_PAYLOAD_LIMITS } from '../../chat/utils/gateway-payload.util';
import { resolveModelReasoningProfile } from '../../chat/utils/reasoning-profile.util';
import { resolveEffectiveSupportsVision } from '../../chat/utils/vision-profile.util';
import {
  CreditBusinessType,
  DEFAULT_CHAT_MODEL_CREDIT_COST,
} from '../../credits/types/credits.types';
import type { OpenAiChatCompletionDto } from '../dto/openai-chat-completion.dto';
import type { GatewayClientPrincipal } from '../guards/gateway-auth.guard';

export const DEFAULT_GATEWAY_FALLBACK_MODEL = 'glm-4-flash';
export const DEFAULT_GATEWAY_OUTPUT_BUDGET = 2048;

export interface ResolvedGatewayModel {
  targetModelId: string;
  model: AiModel | null;
}

/**
 * 校验当前 API Key 主体是否允许访问候选模型列表中的任意模型
 */
export function isModelAllowedForPrincipal(
  principal: GatewayClientPrincipal | undefined,
  candidateIds: string[],
): boolean {
  const allowed = principal?.allowedModels;
  if (!allowed || allowed.length === 0) {
    return true;
  }
  const allowedSet = new Set(allowed.map((id) => id.trim()));
  return candidateIds.some((id) => allowedSet.has(id.trim()));
}

/**
 * 解析兼容 OpenAI 的模型名称（含内置别名映射）并校验白名单及启用状态
 */
export async function resolveGatewayModelDetails(
  aiModelService: AiModelService,
  logger: Logger,
  requestedModel?: string,
  principal?: GatewayClientPrincipal,
): Promise<ResolvedGatewayModel> {
  const trimmed =
    typeof requestedModel === 'string' ? requestedModel.trim() : '';
  if (!trimmed) {
    throw new BadRequestException('model 参数不能为空');
  }

  const lower = trimmed.toLowerCase();
  let mappedId = trimmed;

  if (
    lower.includes('deepseek-reasoner') ||
    lower.includes('deepseek-r1') ||
    lower === 'r1'
  ) {
    mappedId = 'deepseek-ai/DeepSeek-R1-Distill-Qwen-7B';
  } else if (
    lower.includes('qwen2.5-coder') ||
    lower.includes('qwen-coder') ||
    lower === 'coder'
  ) {
    mappedId = 'Qwen/Qwen2.5-Coder-7B-Instruct';
  } else if (
    lower === 'deepseek-chat' ||
    lower === 'gpt-3.5-turbo' ||
    lower === 'gpt-4o-mini' ||
    lower === 'default'
  ) {
    mappedId = DEFAULT_GATEWAY_FALLBACK_MODEL;
  }

  if (!isModelAllowedForPrincipal(principal, [trimmed, mappedId])) {
    throw new ForbiddenException({
      error: {
        message: `Current API key is not permitted to access model "${trimmed}".`,
        type: 'invalid_request_error',
        code: 'model_not_allowed',
      },
    });
  }

  const existing = await aiModelService.findByModelIdOrNull(mappedId, true);

  // 别名直连场景允许在测试 mock 未返回别名表记录时继续使用兼容行为，但禁止调用显式停用的模型
  if (mappedId !== trimmed) {
    if (
      existing &&
      (!existing.isActive ||
        (existing.provider && existing.provider.isActive === false))
    ) {
      throw new BadRequestException(
        `模型 "${trimmed}" 当前不可用，请刷新模型列表后重试`,
      );
    }
    return { targetModelId: mappedId, model: existing };
  }

  if (
    existing &&
    existing.isActive &&
    (existing.provider ? existing.provider.isActive !== false : true)
  ) {
    return { targetModelId: trimmed, model: existing };
  }

  logger.warn(`拒绝未知或未启用的网关模型请求: "${trimmed}"`);
  throw new BadRequestException(
    `模型 "${trimmed}" 不存在或已停用，请刷新模型列表后重试`,
  );
}

/**
 * 将 OpenAI 请求消息列表标准化为内部 ChatMessage 格式
 */
export function normalizeGatewayMessages(
  dto: OpenAiChatCompletionDto,
): ChatMessage[] {
  return dto.messages.map((m) => ({
    role: m.role as ChatMessage['role'],
    content: (m.content ?? '') as ChatMessage['content'],
    ...(m.name ? { name: m.name } : {}),
    ...(m.tool_call_id ? { tool_call_id: m.tool_call_id } : {}),
    ...(m.tool_calls ? { tool_calls: m.tool_calls } : {}),
  }));
}

/**
 * 当请求包含图像输入时，校验目标模型是否具备视觉理解能力
 */
export function ensureVisionSupportedIfImagesPresent(
  imageCount: number,
  model: AiModel | null,
  targetModelId: string,
): void {
  if (imageCount <= 0 || !model) return;
  const canSeeImages = resolveEffectiveSupportsVision({
    providerName: model.provider?.name,
    adapterType: model.provider?.adapterType,
    modelId: model.modelId,
    category: model.category,
    supportsVision: model.supportsVision,
  });
  if (!canSeeImages) {
    throw new BadRequestException(
      `模型 "${model.modelName || targetModelId}" 不支持图像输入，请切换视觉模型`,
    );
  }
}

/**
 * 估算网关请求的输入 Token 数（文本字符 + 图像定额）
 */
export function estimateGatewayPromptTokens(
  textChars: number,
  imageCount: number,
): number {
  return Math.max(
    1,
    Math.ceil(textChars / 3.5) +
      imageCount * GATEWAY_PAYLOAD_LIMITS.ESTIMATED_TOKENS_PER_IMAGE,
  );
}

/**
 * 计算网关请求的预占积分与计费模式
 */
export function computeGatewayReserveCredits(params: {
  model: AiModel | null;
  estimatedPromptTokens: number;
  outputTokenBudget: number;
}): { billingMode: string; reserveCredits: number } {
  const billingMode = params.model?.billingMode || 'flat_per_request';
  const pricingRule = params.model?.plazaMeta?.pricingRule || null;
  const reserveCredits = calculateReserveCredits({
    promptTokens: params.estimatedPromptTokens,
    outputTokenBudget: params.outputTokenBudget,
    billingMode,
    reserveCredits: Number(params.model?.creditCost ?? 0),
    defaultFlatCredits: DEFAULT_CHAT_MODEL_CREDIT_COST,
    inputPrice: Number(params.model?.inputPrice ?? 0),
    outputPrice: Number(params.model?.outputPrice ?? 0),
    pricingRule,
  });
  return { billingMode, reserveCredits };
}

/**
 * 基于实际用量计算网关请求的真实扣减积分
 */
export function computeGatewayActualCredits(params: {
  model: AiModel | null;
  billingMode: string;
  usage: CompletionUsageStats;
}): number {
  return (
    calculateActualChargeCredits({
      usage: params.usage,
      billingMode: params.billingMode,
      reserveCredits: Number(params.model?.creditCost ?? 0),
      defaultFlatCredits: DEFAULT_CHAT_MODEL_CREDIT_COST,
      inputPrice: Number(params.model?.inputPrice ?? 0),
      outputPrice: Number(params.model?.outputPrice ?? 0),
      pricingRule: params.model?.plazaMeta?.pricingRule || null,
    }) ?? 0
  );
}

/**
 * 组装兼容 OpenAI `/v1/models` 的模型及内置别名清单
 */
export function buildGatewayModelsList(
  activeModels: AiModel[],
  principal?: GatewayClientPrincipal,
) {
  const now = Math.floor(Date.now() / 1000);

  const modelEntries = activeModels
    .filter((m) => m.isActive !== false && m.provider?.isActive !== false)
    .filter((m) => isModelAllowedForPrincipal(principal, [m.modelId]))
    .map((m) => {
      const providerName = m.provider?.name || 'system';
      const adapterType = m.provider?.adapterType || 'builtin';
      const supportsVision = resolveEffectiveSupportsVision({
        providerName,
        adapterType,
        modelId: m.modelId,
        category: m.category,
        supportsVision: m.supportsVision,
      });
      const reasoningProfile = resolveModelReasoningProfile({
        providerName,
        adapterType,
        supportsReasoning: m.supportsReasoning,
        modelId: m.modelId,
      });

      return {
        id: m.modelId,
        object: 'model',
        created: now,
        owned_by: providerName,
        permission: [],
        root: m.modelId,
        parent: null,
        display_name: m.modelName || m.modelId,
        description: m.description || '',
        supports_vision: supportsVision,
        supports_reasoning: reasoningProfile.capability !== 'none',
        sort_order: Number.isFinite(Number(m.sortOrder))
          ? Number(m.sortOrder)
          : 100,
      };
    });

  const aliasMap: Array<{ id: string; target: string }> = [
    { id: 'deepseek-chat', target: DEFAULT_GATEWAY_FALLBACK_MODEL },
    {
      id: 'deepseek-reasoner',
      target: 'deepseek-ai/DeepSeek-R1-Distill-Qwen-7B',
    },
    { id: 'gpt-3.5-turbo', target: DEFAULT_GATEWAY_FALLBACK_MODEL },
  ];

  const aliasEntries = aliasMap
    .filter((a) => isModelAllowedForPrincipal(principal, [a.id]))
    .map((a) => ({
      id: a.id,
      object: 'model',
      created: now,
      owned_by: 'alias',
      permission: [],
      root: a.id,
      parent: null,
    }));

  return {
    object: 'list',
    data: [...modelEntries, ...aliasEntries],
  };
}

/**
 * 组装兼容 OpenAI 非流式 `/v1/chat/completions` 响应体
 */
export function buildNonStreamCompletionResponse(params: {
  id: string;
  targetModelId: string;
  completion: CompletionResponse;
  includeReasoning?: boolean;
}) {
  const { id, targetModelId, completion, includeReasoning } = params;
  const hasToolCalls =
    Array.isArray(completion.toolCalls) && completion.toolCalls.length > 0;

  return {
    id,
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model: targetModelId,
    choices: [
      {
        index: 0,
        message: {
          role: 'assistant',
          content: sanitizeAssistantContent(completion.content || ''),
          ...(hasToolCalls ? { tool_calls: completion.toolCalls } : {}),
          ...(includeReasoning && completion.reasoning?.content
            ? { reasoning_content: completion.reasoning.content }
            : {}),
        },
        finish_reason: hasToolCalls ? 'tool_calls' : 'stop',
      },
    ],
    usage: {
      prompt_tokens: completion.usage?.promptTokens || 0,
      completion_tokens: completion.usage?.completionTokens || 0,
      total_tokens: completion.usage?.totalTokens || 0,
    },
  };
}

/**
 * 组装 API 网关预占积分参数（统一非流式与流式扣费规则快照）
 */
export function buildGatewayReserveChargeInput(params: {
  userId: string;
  apiKeyId?: string | null;
  clientRequestId: string;
  targetModelId: string;
  billingMode: string;
  reserveCredits: number;
  model: AiModel | null;
}) {
  return {
    userId: params.userId,
    clientRequestId: params.clientRequestId,
    modelId: params.targetModelId,
    billingMode: params.billingMode,
    creditCost: params.reserveCredits,
    businessType: CreditBusinessType.API_GATEWAY,
    ruleSnapshot: {
      source: 'api_gateway',
      businessType: CreditBusinessType.API_GATEWAY,
      apiKeyId: params.apiKeyId,
      billingMode: params.billingMode,
      creditCost: Number(params.model?.creditCost ?? 0),
      inputPrice: Number(params.model?.inputPrice ?? 0),
      outputPrice: Number(params.model?.outputPrice ?? 0),
    },
  };
}
