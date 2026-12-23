import type { SharedAiModel } from '@erj/shared'

export type CreditRateUnit = '1k' | '1m'
export type BillingCategory = 'free' | 'flat' | 'tiered'

/** 与 aiChatNode 后端 credits.types.ts 及 code-gateway.service.ts 保持一致的默认兜底值 */
export const DEFAULT_CHAT_FLAT_CREDITS = 10
export const RESERVE_OUTPUT_TOKEN_CAP = 4096
export const MAX_GATEWAY_DEFAULT_OUTPUT_TOKENS = 16384
export const FALLBACK_GATEWAY_OUTPUT_TOKENS = 8192

export interface ModelBillingSummary {
  category: BillingCategory
  modeLabel: string
  inputRate: number
  outputRate: number
  inputRateText: string
  outputRateText: string
  cachedRatioText: string
  longContextText: string
  longContextRateText: string
  longContextTooltip: string
  minCredits: number
}

export interface EstimatedCreditsBreakdown {
  category: BillingCategory
  isLongContext: boolean
  uncachedPromptTokens: number
  cachedPromptTokens: number
  inputCost: number
  outputCost: number
  estimatedActualCredits: number
  estimatedReserveCredits: number
  minCredits: number
}

/**
 * 格式化积分数量，保留两位以内有效小数（整数不补零）
 */
export function formatCreditNumber(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0'
  if (value >= 100) {
    return Number(value.toFixed(2)).toLocaleString('en-US', { maximumFractionDigits: 2 })
  }
  if (value >= 10) return Number(value.toFixed(2)).toString()
  if (value >= 1) return Number(value.toFixed(2)).toString()
  return Number(value.toFixed(4)).toString()
}

/**
 * 格式化费率单价（1K / 1M），避免 >= 100 时四舍五入抹除小数造成换算偏差
 */
export function formatCreditRate(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0'
  const rounded = Number(value.toFixed(4))
  if (rounded >= 1000) {
    return rounded.toLocaleString('en-US', { maximumFractionDigits: 2 })
  }
  return rounded.toString()
}

/**
 * 格式化 Token 数量为紧凑人类可读字符串
 */
export function formatTokensCompact(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0'
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`
  if (value >= 1_000) return `${(value / 1_000).toFixed(value >= 100_000 ? 1 : 2).replace(/\.0+$/, '')}K`
  return Math.round(value).toString()
}

/**
 * 格式化毫秒耗时为紧凑秒/毫秒文本
 */
export function formatDurationCompact(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) return '-'
  if (ms < 1000) return `${Math.round(ms)}ms`
  return `${(ms / 1000).toFixed(ms >= 10000 ? 1 : 2)}s`
}

/**
 * 格式化时间戳为 yyyy-MM-dd HH:mm:ss
 */
export function formatEventTime(timestampMs: number): string {
  const d = new Date(timestampMs)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

/**
 * 识别模型计费分类（免费 / 固定按次 / 阶梯按量）
 */
export function resolveModelBillingCategory(model: SharedAiModel): BillingCategory {
  const billingMode = model.billingMode || 'flat_per_request'
  const inputPrice = Number(model.inputPrice ?? 0)
  const outputPrice = Number(model.outputPrice ?? 0)
  const creditCost = Number(model.creditCost ?? 0)
  const minCredits = Number(model.plazaMeta?.pricingRule?.minCredits ?? 0)

  if (billingMode === 'token_usage_with_reserve' && (inputPrice > 0 || outputPrice > 0 || minCredits > 0)) {
    return 'tiered'
  }
  if (creditCost <= 0 && inputPrice <= 0 && outputPrice <= 0 && minCredits <= 0) {
    return 'free'
  }
  return 'flat'
}

/**
 * 生成模型在「积分换算」表中的标准化费率摘要
 */
export function buildModelBillingSummary(
  model: SharedAiModel,
  unit: CreditRateUnit = '1k',
): ModelBillingSummary {
  const category = resolveModelBillingSummaryCategory(model)
  const multiplier = unit === '1m' ? 1000 : 1
  const inputBase = Math.max(0, Number(model.inputPrice ?? 0))
  const outputBase = Math.max(0, Number(model.outputPrice ?? 0))
  const rule = model.plazaMeta?.pricingRule
  const creditCost = Math.max(0, Number(model.creditCost ?? 0))
  const minCredits =
    category === 'tiered'
      ? Math.max(0, Math.trunc(Number(rule?.minCredits ?? 0)))
      : category === 'flat'
        ? creditCost || DEFAULT_CHAT_FLAT_CREDITS
        : 0

  const modeLabel =
    category === 'free'
      ? '免费'
      : category === 'tiered'
        ? rule?.billingBadge || `按量 · 保底 ${minCredits || 1} 积分`
        : `固定 ${minCredits} 积分/次`

  const inputRate = inputBase * multiplier
  const outputRate = outputBase * multiplier
  const inputRateText =
    category === 'tiered' && inputBase > 0 ? `${formatCreditRate(inputRate)}` : '-'
  const outputRateText =
    category === 'tiered' && outputBase > 0 ? `${formatCreditRate(outputRate)}` : '-'

  const rawCachedRatio = rule?.cachedInputRatio
  const cachedRatioText =
    category === 'tiered' &&
    rawCachedRatio !== undefined &&
    Number.isFinite(Number(rawCachedRatio)) &&
    Number(rawCachedRatio) < 1
      ? `${Math.round(Number(rawCachedRatio) * 100)}%`
      : '-'

  const threshold = Number(rule?.longContextThreshold ?? 0)
  const hasLongRates =
    category === 'tiered' &&
    threshold > 0 &&
    (rule?.longContextInputPrice !== undefined || rule?.longContextOutputPrice !== undefined)
  const longIn =
    rule?.longContextInputPrice !== undefined
      ? Math.max(0, Number(rule.longContextInputPrice)) * multiplier
      : inputRate
  const longOut =
    rule?.longContextOutputPrice !== undefined
      ? Math.max(0, Number(rule.longContextOutputPrice)) * multiplier
      : outputRate
  const longContextText =
    category === 'tiered' && threshold > 0
      ? `>${formatTokensCompact(threshold)}${
          rule?.longContextMinCredits ? ` (保底 ${rule.longContextMinCredits})` : ''
        }`
      : '-'
  const longContextRateText = hasLongRates
    ? `入 ${formatCreditRate(longIn)} / 出 ${formatCreditRate(longOut)}`
    : ''
  const unitSuffix = unit === '1m' ? '积分 / 1M Tokens' : '积分 / 1K Tokens'
  const longContextTooltip =
    category === 'tiered' && threshold > 0
      ? `输入超过 ${formatTokensCompact(threshold)} Tokens 切换长上下文阶梯${
          longContextRateText ? `：${longContextRateText} ${unitSuffix}` : ''
        }${rule?.longContextMinCredits ? `，保底 ${rule.longContextMinCredits} 积分` : ''}`
      : ''

  return {
    category,
    modeLabel,
    inputRate,
    outputRate,
    inputRateText,
    outputRateText,
    cachedRatioText,
    longContextText,
    longContextRateText,
    longContextTooltip,
    minCredits,
  }
}

function resolveModelBillingSummaryCategory(model: SharedAiModel): BillingCategory {
  return resolveModelBillingCategory(model)
}

/**
 * 与 aiChatNode chat-pricing.util.ts 对齐的客户端积分试算器
 */
export function estimateRequestCredits(params: {
  model: SharedAiModel
  promptTokens: number
  completionTokens: number
  cachedHitPercent?: number
}): EstimatedCreditsBreakdown {
  const category = resolveModelBillingCategory(params.model)
  const promptTokens = Math.max(0, Math.round(params.promptTokens || 0))
  const completionTokens = Math.max(0, Math.round(params.completionTokens || 0))
  const clampedHitPct = Math.min(100, Math.max(0, Number(params.cachedHitPercent ?? 0)))
  const cachedPromptTokens = Math.min(
    promptTokens,
    Math.round((promptTokens * clampedHitPct) / 100),
  )
  const uncachedPromptTokens = Math.max(0, promptTokens - cachedPromptTokens)

  if (category === 'free') {
    return {
      category,
      isLongContext: false,
      uncachedPromptTokens,
      cachedPromptTokens,
      inputCost: 0,
      outputCost: 0,
      estimatedActualCredits: 0,
      estimatedReserveCredits: 0,
      minCredits: 0,
    }
  }

  if (category === 'flat') {
    const flatCredits = Math.max(0, Number(params.model.creditCost ?? 0)) || DEFAULT_CHAT_FLAT_CREDITS
    return {
      category,
      isLongContext: false,
      uncachedPromptTokens,
      cachedPromptTokens,
      inputCost: 0,
      outputCost: 0,
      estimatedActualCredits: flatCredits,
      estimatedReserveCredits: flatCredits,
      minCredits: flatCredits,
    }
  }

  const rule = params.model.plazaMeta?.pricingRule
  const threshold = Number(rule?.longContextThreshold ?? 0)
  const isLongContext = threshold > 0 && promptTokens > threshold

  const inputPrice =
    isLongContext && rule?.longContextInputPrice !== undefined
      ? Math.max(0, Number(rule.longContextInputPrice))
      : Math.max(0, Number(params.model.inputPrice ?? 0))
  const outputPrice =
    isLongContext && rule?.longContextOutputPrice !== undefined
      ? Math.max(0, Number(rule.longContextOutputPrice))
      : Math.max(0, Number(params.model.outputPrice ?? 0))
  const minCredits =
    isLongContext && rule?.longContextMinCredits !== undefined
      ? Math.max(0, Math.trunc(Number(rule.longContextMinCredits)))
      : Math.max(0, Math.trunc(Number(rule?.minCredits ?? 0)))

  const rawCacheRatio = rule?.cachedInputRatio
  const cachedInputRatio =
    rawCacheRatio !== undefined && Number.isFinite(Number(rawCacheRatio))
      ? Math.min(1, Math.max(0, Number(rawCacheRatio)))
      : 1

  const inputCost =
    (uncachedPromptTokens / 1000) * inputPrice +
    (cachedPromptTokens / 1000) * inputPrice * cachedInputRatio
  const outputCost = (completionTokens / 1000) * outputPrice
  const totalCost = inputCost + outputCost

  // 与后端 code-gateway.service.ts 预占口径一致，按模型默认输出预算上限封顶 4096 冻结
  const rawMaxOutput = Number(params.model.maxOutput ?? 0)
  const outputTokenBudget =
    rawMaxOutput > 0
      ? Math.min(rawMaxOutput, MAX_GATEWAY_DEFAULT_OUTPUT_TOKENS)
      : FALLBACK_GATEWAY_OUTPUT_TOKENS
  const reserveOutputBudget = Math.min(outputTokenBudget, RESERVE_OUTPUT_TOKEN_CAP)
  const reserveRaw =
    (promptTokens / 1000) * inputPrice + (reserveOutputBudget / 1000) * outputPrice
  const floorCredits = Math.max(Number(params.model.creditCost ?? 0), minCredits)
  const estimatedReserveCredits = Math.max(floorCredits, Math.ceil(reserveRaw))

  const minFloor = minCredits > 0 ? minCredits : 1
  const estimatedActualCredits =
    promptTokens <= 0 && completionTokens <= 0
      ? 0
      : totalCost <= 0 && minCredits <= 0
        ? 0
        : Math.max(minFloor, Math.ceil(Math.max(0, totalCost)))

  return {
    category,
    isLongContext,
    uncachedPromptTokens,
    cachedPromptTokens,
    inputCost,
    outputCost,
    estimatedActualCredits,
    estimatedReserveCredits,
    minCredits,
  }
}
