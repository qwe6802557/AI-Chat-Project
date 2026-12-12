import {
  calculateActualChargeCredits,
  calculateReserveCredits,
  calculateUsageCostBreakdown,
} from './chat-pricing.util';
import type { AiModelTieredPricingRule } from '../../ai-provider/types/model-plaza.types';

const HAIKU_RULE: AiModelTieredPricingRule = {
  minCredits: 10,
  cachedInputRatio: 0.1,
  longContextThreshold: 100000,
  longContextInputPrice: 0.45,
  longContextOutputPrice: 2.2,
  longContextMinCredits: 35,
  billingBadge: '10 积分起 · >100K 阶梯',
};

const LUNA_RULE: AiModelTieredPricingRule = {
  minCredits: 10,
  cachedInputRatio: 0.1,
  longContextThreshold: 272000,
  longContextInputPrice: 0.18,
  longContextOutputPrice: 0.65,
  longContextMinCredits: 30,
  billingBadge: '10 积分起 · >272K 阶梯',
};

const GEMINI_RULE: AiModelTieredPricingRule = {
  minCredits: 15,
  cachedInputRatio: 0.1,
  billingBadge: '15 积分起 · 按量',
};

describe('chat-pricing.util (方案 A 阶梯保底按量计费)', () => {
  it('预占阶段对 64K maxOutput 实施 4096 封顶，避免短聊虚高锁积分', () => {
    const reserveHaiku = calculateReserveCredits({
      promptTokens: 500,
      outputTokenBudget: 65536,
      billingMode: 'token_usage_with_reserve',
      reserveCredits: 10,
      defaultFlatCredits: 10,
      inputPrice: 0.1,
      outputPrice: 0.45,
      pricingRule: HAIKU_RULE,
    });
    expect(reserveHaiku).toBe(10);

    const reserveGemini = calculateReserveCredits({
      promptTokens: 500,
      outputTokenBudget: 65536,
      billingMode: 'token_usage_with_reserve',
      reserveCredits: 15,
      defaultFlatCredits: 10,
      inputPrice: 0.65,
      outputPrice: 3.25,
      pricingRule: GEMINI_RULE,
    });
    expect(reserveGemini).toBe(15);
  });

  it('Claude Haiku 5.5 常规对话按 10 积分保底，跨过 100K 立即切换 5 倍长上下文阶梯', () => {
    const shortCharge = calculateActualChargeCredits({
      usage: { promptTokens: 4000, completionTokens: 1200, totalTokens: 5200 },
      billingMode: 'token_usage_with_reserve',
      reserveCredits: 10,
      defaultFlatCredits: 10,
      inputPrice: 0.1,
      outputPrice: 0.45,
      pricingRule: HAIKU_RULE,
    });
    expect(shortCharge).toBe(10);

    // 120K 输入（50% 缓存命中）+ 3K 输出：60*0.45 + 60*0.045 + 3*2.2 = 27 + 2.7 + 6.6 = 36.3 -> 37 积分
    const longCached = calculateActualChargeCredits({
      usage: {
        promptTokens: 120000,
        cachedPromptTokens: 60000,
        completionTokens: 3000,
        totalTokens: 123000,
      },
      billingMode: 'token_usage_with_reserve',
      reserveCredits: 10,
      defaultFlatCredits: 10,
      inputPrice: 0.1,
      outputPrice: 0.45,
      pricingRule: HAIKU_RULE,
    });
    expect(longCached).toBe(37);

    // 120K 无缓存 + 3K 输出：120*0.45 + 3*2.2 = 54 + 6.6 = 60.6 -> 61 积分
    const longUncached = calculateActualChargeCredits({
      usage: {
        promptTokens: 120000,
        completionTokens: 3000,
        totalTokens: 123000,
      },
      billingMode: 'token_usage_with_reserve',
      reserveCredits: 10,
      defaultFlatCredits: 10,
      inputPrice: 0.1,
      outputPrice: 0.45,
      pricingRule: HAIKU_RULE,
    });
    expect(longUncached).toBe(61);

    // 预占提前识别 >100K 长上下文，至少预占长上下文区保底 + 预估输入
    const longReserve = calculateReserveCredits({
      promptTokens: 120000,
      outputTokenBudget: 65536,
      billingMode: 'token_usage_with_reserve',
      reserveCredits: 10,
      defaultFlatCredits: 10,
      inputPrice: 0.1,
      outputPrice: 0.45,
      pricingRule: HAIKU_RULE,
    });
    expect(longReserve).toBeGreaterThanOrEqual(63);
  });

  it('GPT-6 Luna 常规区 10 积分保底，跨过 272K 自动切换超长上下文阶梯', () => {
    const regularAgent = calculateActualChargeCredits({
      usage: {
        promptTokens: 25000,
        cachedPromptTokens: 17500,
        completionTokens: 2500,
        totalTokens: 27500,
      },
      billingMode: 'token_usage_with_reserve',
      reserveCredits: 10,
      defaultFlatCredits: 10,
      inputPrice: 0.1,
      outputPrice: 0.45,
      pricingRule: LUNA_RULE,
    });
    expect(regularAgent).toBe(10);

    // 300K 输入（50% 缓存）+ 3K 输出：150*0.18 + 150*0.018 + 3*0.65 = 27 + 2.7 + 1.95 = 31.65 -> 32 积分
    const ultraLongCached = calculateActualChargeCredits({
      usage: {
        promptTokens: 300000,
        cachedPromptTokens: 150000,
        completionTokens: 3000,
        totalTokens: 303000,
      },
      billingMode: 'token_usage_with_reserve',
      reserveCredits: 10,
      defaultFlatCredits: 10,
      inputPrice: 0.1,
      outputPrice: 0.45,
      pricingRule: LUNA_RULE,
    });
    expect(ultraLongCached).toBe(32);

    // 300K 无缓存 + 3K 输出：300*0.18 + 3*0.65 = 54 + 1.95 = 55.95 -> 56 积分
    const ultraLongUncached = calculateActualChargeCredits({
      usage: {
        promptTokens: 300000,
        completionTokens: 3000,
        totalTokens: 303000,
      },
      billingMode: 'token_usage_with_reserve',
      reserveCredits: 10,
      defaultFlatCredits: 10,
      inputPrice: 0.1,
      outputPrice: 0.45,
      pricingRule: LUNA_RULE,
    });
    expect(ultraLongUncached).toBe(56);
  });

  it('Gemini 3.8 Flash 起步 15 积分，长文档与缓存折扣平滑结算', () => {
    const shortCharge = calculateActualChargeCredits({
      usage: { promptTokens: 4000, completionTokens: 1200, totalTokens: 5200 },
      billingMode: 'token_usage_with_reserve',
      reserveCredits: 15,
      defaultFlatCredits: 10,
      inputPrice: 0.65,
      outputPrice: 3.25,
      pricingRule: GEMINI_RULE,
    });
    expect(shortCharge).toBe(15);

    // 120K（50% 缓存）+ 3K 输出：60*0.65 + 60*0.065 + 3*3.25 = 39 + 3.9 + 9.75 = 52.65 -> 53 积分
    const longCached = calculateActualChargeCredits({
      usage: {
        promptTokens: 120000,
        cachedPromptTokens: 60000,
        completionTokens: 3000,
        totalTokens: 123000,
      },
      billingMode: 'token_usage_with_reserve',
      reserveCredits: 15,
      defaultFlatCredits: 10,
      inputPrice: 0.65,
      outputPrice: 3.25,
      pricingRule: GEMINI_RULE,
    });
    expect(longCached).toBe(53);

    // 验证 breakdown 缓存折算精确性
    const breakdown = calculateUsageCostBreakdown({
      promptTokens: 10000,
      cachedPromptTokens: 8000,
      completionTokens: 2000,
      inputPrice: 0.65,
      outputPrice: 3.25,
      pricingRule: GEMINI_RULE,
    });
    // 2*0.65 + 8*0.065 = 1.3 + 0.52 = 1.82; out = 2*3.25 = 6.5
    expect(breakdown.estimatedInputCost).toBeCloseTo(1.82, 4);
    expect(breakdown.estimatedOutputCost).toBeCloseTo(6.5, 4);
  });

  it('固定一口价模型（如 Muse Spark 1.3 5 积分）始终按固定档结算', () => {
    expect(
      calculateActualChargeCredits({
        usage: {
          promptTokens: 50000,
          completionTokens: 4000,
          totalTokens: 54000,
        },
        billingMode: 'flat_per_request',
        reserveCredits: 5,
        defaultFlatCredits: 10,
        inputPrice: 0,
        outputPrice: 0,
      }),
    ).toBe(5);
  });
});
