import { describe, expect, it } from 'vitest'
import type { SharedAiModel } from '@erj/shared'
import {
  buildModelBillingSummary,
  estimateRequestCredits,
  formatCreditNumber,
  formatCreditRate,
  formatTokensCompact,
} from '../credit-pricing'

const freeModel: SharedAiModel = {
  id: 'm1',
  modelId: 'qiniu/conatus-free',
  modelName: 'Conatus Free',
  billingMode: 'flat_per_request',
  creditCost: 0,
  inputPrice: 0,
  outputPrice: 0,
}

const flatModel: SharedAiModel = {
  id: 'm2',
  modelId: 'deepseek/deepseek-v4.1-flash-1214',
  modelName: 'DeepSeek V4.1 Flash 1214',
  billingMode: 'flat_per_request',
  creditCost: 5,
  inputPrice: 0,
  outputPrice: 0,
}

const tieredModel: SharedAiModel = {
  id: 'm3',
  modelId: 'z-ai/glm-5.4',
  modelName: 'GLM 5.4',
  billingMode: 'token_usage_with_reserve',
  creditCost: 10,
  inputPrice: 0.2,
  outputPrice: 0.8,
  plazaMeta: {
    pricingRule: {
      minCredits: 2,
      cachedInputRatio: 0.2,
      longContextThreshold: 100_000,
      longContextInputPrice: 0.4,
      longContextOutputPrice: 1.6,
      longContextMinCredits: 10,
    },
  },
}

describe('credit-pricing', () => {
  it('正确格式化 1K / 1M 口径的模型积分摘要', () => {
    expect(buildModelBillingSummary(freeModel, '1k').modeLabel).toBe('免费')
    expect(buildModelBillingSummary(flatModel, '1k').modeLabel).toBe('固定 5 积分/次')

    const tiered1k = buildModelBillingSummary(tieredModel, '1k')
    expect(tiered1k.category).toBe('tiered')
    expect(tiered1k.inputRateText).toBe('0.2')
    expect(tiered1k.outputRateText).toBe('0.8')
    expect(tiered1k.cachedRatioText).toBe('20%')
    expect(tiered1k.longContextText).toContain('100K')

    const tiered1m = buildModelBillingSummary(tieredModel, '1m')
    expect(tiered1m.inputRateText).toBe('200')
    expect(tiered1m.outputRateText).toBe('800')
    expect(tiered1m.longContextRateText).toBe('入 400 / 出 1,600')
    expect(tiered1k.longContextRateText).toBe('入 0.4 / 出 1.6')

    const decimalModel: SharedAiModel = {
      ...tieredModel,
      inputPrice: 0.1255,
      outputPrice: 0.8,
    }
    expect(buildModelBillingSummary(decimalModel, '1m').inputRateText).toBe('125.5')
  })

  it('积分速算器与后端常规/缓存折扣/长上下文跳档公式一致', () => {
    const freeEst = estimateRequestCredits({
      model: freeModel,
      promptTokens: 5000,
      completionTokens: 1000,
    })
    expect(freeEst.estimatedActualCredits).toBe(0)

    const flatEst = estimateRequestCredits({
      model: flatModel,
      promptTokens: 5000,
      completionTokens: 1000,
    })
    expect(flatEst.estimatedActualCredits).toBe(5)
    expect(flatEst.estimatedReserveCredits).toBe(5)

    // 常规区：10k 输入（50% 缓存命中 -> 5k*0.2 + 5k*0.2*0.2 = 1.2）+ 2k 输出（2*0.8 = 1.6）=> ceil(2.8) = 3
    const normalEst = estimateRequestCredits({
      model: tieredModel,
      promptTokens: 10_000,
      completionTokens: 2_000,
      cachedHitPercent: 50,
    })
    expect(normalEst.isLongContext).toBe(false)
    expect(normalEst.estimatedActualCredits).toBe(3)
    expect(normalEst.estimatedReserveCredits).toBe(10)

    // 长上下文跳档区：实扣 120*0.4 + 2*1.6 = 51.2 -> 52；预占按网关上限 4096 输出估算 120*0.4 + 4.096*1.6 = 54.55 -> 55
    const longEst = estimateRequestCredits({
      model: tieredModel,
      promptTokens: 120_000,
      completionTokens: 2_000,
      cachedHitPercent: 0,
    })
    expect(longEst.isLongContext).toBe(true)
    expect(longEst.estimatedActualCredits).toBe(52)
    expect(longEst.estimatedReserveCredits).toBe(55)

    // 短输出仍按真实网关 4096 输出封顶预占（10*0.2 + 4.096*0.8 = 5.27 -> ceil 6，不低于 model.creditCost=10）
    const shortEst = estimateRequestCredits({
      model: { ...tieredModel, creditCost: 1, maxOutput: 8192 },
      promptTokens: 10_000,
      completionTokens: 500,
      cachedHitPercent: 0,
    })
    expect(shortEst.estimatedActualCredits).toBe(3)
    expect(shortEst.estimatedReserveCredits).toBe(6)
  })

  it('紧凑数字与 Token 格式化稳定', () => {
    expect(formatCreditNumber(0)).toBe('0')
    expect(formatCreditNumber(0.075)).toBe('0.075')
    expect(formatCreditNumber(1234)).toBe('1,234')
    expect(formatCreditNumber(125.5)).toBe('125.5')
    expect(formatCreditRate(125.5)).toBe('125.5')
    expect(formatTokensCompact(645_540)).toBe('645.5K')
    expect(formatTokensCompact(1_250_000)).toBe('1.25M')
  })
})
