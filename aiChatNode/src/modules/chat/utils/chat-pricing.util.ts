import type { AiModelTieredPricingRule } from '../../ai-provider/types/model-plaza.types';
import type { CompletionUsageStats } from '../types/completion.types';

/** 按量预占时用于估算输出成本的最大输出 Token 上限（避免 64K maxOutput 导致普通短聊虚高预占） */
export const RESERVE_OUTPUT_TOKEN_CAP = 4096;

export interface ResolvedPricingTier {
  inputPrice: number;
  outputPrice: number;
  minCredits: number;
  cachedInputRatio: number;
  isLongContext: boolean;
}

export interface UsageCostBreakdown {
  estimatedInputCost: number;
  estimatedOutputCost: number;
  estimatedTotalCost: number;
  tier: ResolvedPricingTier;
}

/**
 * 根据输入 Token 规模解析生效计费档位（常规区 / 长上下文跳档区）
 */
export function resolveActivePricingTier(params: {
  promptTokens: number;
  inputPrice: number;
  outputPrice: number;
  pricingRule?: AiModelTieredPricingRule | null;
}): ResolvedPricingTier {
  const promptTokens = Math.max(0, Number(params.promptTokens || 0));
  const baseInputPrice = Math.max(0, Number(params.inputPrice || 0));
  const baseOutputPrice = Math.max(0, Number(params.outputPrice || 0));
  const rule = params.pricingRule || undefined;

  const threshold = Number(rule?.longContextThreshold || 0);
  const isLongContext = threshold > 0 && promptTokens > threshold;

  const inputPrice =
    isLongContext && rule?.longContextInputPrice !== undefined
      ? Math.max(0, Number(rule.longContextInputPrice))
      : baseInputPrice;
  const outputPrice =
    isLongContext && rule?.longContextOutputPrice !== undefined
      ? Math.max(0, Number(rule.longContextOutputPrice))
      : baseOutputPrice;
  const minCredits =
    isLongContext && rule?.longContextMinCredits !== undefined
      ? Math.max(0, Math.trunc(Number(rule.longContextMinCredits)))
      : Math.max(0, Math.trunc(Number(rule?.minCredits || 0)));

  const rawCacheRatio = rule?.cachedInputRatio;
  const cachedInputRatio =
    rawCacheRatio !== undefined && Number.isFinite(Number(rawCacheRatio))
      ? Math.min(1, Math.max(0, Number(rawCacheRatio)))
      : 1;

  return {
    inputPrice,
    outputPrice,
    minCredits,
    cachedInputRatio,
    isLongContext,
  };
}

/**
 * 计算单次调用的输入/输出/总积分成本明细（支持阶梯跳档与缓存命中折算）
 */
export function calculateUsageCostBreakdown(params: {
  promptTokens: number;
  completionTokens: number;
  cachedPromptTokens?: number;
  inputPrice: number;
  outputPrice: number;
  pricingRule?: AiModelTieredPricingRule | null;
}): UsageCostBreakdown {
  const promptTokens = Math.max(0, Number(params.promptTokens || 0));
  const completionTokens = Math.max(0, Number(params.completionTokens || 0));
  const cachedPromptTokens = Math.min(
    promptTokens,
    Math.max(0, Number(params.cachedPromptTokens || 0)),
  );
  const uncachedPromptTokens = Math.max(0, promptTokens - cachedPromptTokens);

  const tier = resolveActivePricingTier({
    promptTokens,
    inputPrice: params.inputPrice,
    outputPrice: params.outputPrice,
    pricingRule: params.pricingRule,
  });

  const estimatedInputCost =
    (uncachedPromptTokens / 1000) * tier.inputPrice +
    (cachedPromptTokens / 1000) * tier.inputPrice * tier.cachedInputRatio;
  const estimatedOutputCost = (completionTokens / 1000) * tier.outputPrice;

  return {
    estimatedInputCost,
    estimatedOutputCost,
    estimatedTotalCost: estimatedInputCost + estimatedOutputCost,
    tier,
  };
}

/**
 * 计算请求发起前的预占积分（固定档直接返回 reserveCredits；按量档带输出封顶与长上下文提前预判）
 */
export function calculateReserveCredits(params: {
  promptTokens: number;
  outputTokenBudget: number;
  billingMode: string;
  reserveCredits: number;
  defaultFlatCredits: number;
  inputPrice: number;
  outputPrice: number;
  pricingRule?: AiModelTieredPricingRule | null;
}): number {
  if (params.billingMode === 'flat_per_request') {
    return params.reserveCredits || params.defaultFlatCredits;
  }

  const tier = resolveActivePricingTier({
    promptTokens: params.promptTokens,
    inputPrice: params.inputPrice,
    outputPrice: params.outputPrice,
    pricingRule: params.pricingRule,
  });

  const effectiveOutputBudget = Math.min(
    Math.max(0, Number(params.outputTokenBudget || 0)),
    RESERVE_OUTPUT_TOKEN_CAP,
  );
  const estimatedPromptCost =
    (Math.max(0, params.promptTokens) / 1000) * tier.inputPrice;
  const estimatedOutputCost = (effectiveOutputBudget / 1000) * tier.outputPrice;
  const estimatedCredits = Math.ceil(estimatedPromptCost + estimatedOutputCost);
  const floorCredits = Math.max(params.reserveCredits, tier.minCredits);

  return Math.max(floorCredits, estimatedCredits);
}

/**
 * 计算请求完成后的实际结算积分（支持保底起步价与长上下文阶梯保底）
 */
export function calculateActualChargeCredits(params: {
  usage: CompletionUsageStats | null | undefined;
  billingMode: string;
  reserveCredits: number;
  defaultFlatCredits: number;
  inputPrice: number;
  outputPrice: number;
  pricingRule?: AiModelTieredPricingRule | null;
}): number | undefined {
  if (params.billingMode === 'flat_per_request') {
    return params.reserveCredits ?? params.defaultFlatCredits;
  }

  if (!params.usage) {
    return undefined;
  }

  const promptTokens = Math.max(0, Number(params.usage.promptTokens || 0));
  const completionTokens = Math.max(
    0,
    Number(params.usage.completionTokens || 0),
  );
  if (promptTokens <= 0 && completionTokens <= 0) {
    return 0;
  }

  const breakdown = calculateUsageCostBreakdown({
    promptTokens,
    completionTokens,
    cachedPromptTokens: params.usage.cachedPromptTokens,
    inputPrice: params.inputPrice,
    outputPrice: params.outputPrice,
    pricingRule: params.pricingRule,
  });

  const estimatedTotalCost =
    params.usage.estimatedTotalCost !== undefined
      ? Number(params.usage.estimatedTotalCost)
      : breakdown.estimatedTotalCost;

  const minFloor =
    breakdown.tier.minCredits > 0 ? breakdown.tier.minCredits : 1;
  if (estimatedTotalCost <= 0 && breakdown.tier.minCredits <= 0) {
    return 0;
  }

  return Math.max(minFloor, Math.ceil(Math.max(0, estimatedTotalCost)));
}
