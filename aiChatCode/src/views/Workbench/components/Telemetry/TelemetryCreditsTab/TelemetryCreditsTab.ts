import { computed, ref, watch } from 'vue'
import { useAgentTaskStore } from '@/stores/agentTask'
import { useAuthStore } from '@/stores/auth'
import { getTelemetryRangeLabel, useTelemetryStore } from '@/stores/telemetry'
import { useWorkbenchLayoutStore } from '@/stores/workbenchLayout'
import {
  buildModelBillingSummary,
  estimateRequestCredits,
  formatCreditNumber,
  formatCreditRate,
  formatEventTime,
  formatTokensCompact,
  type BillingCategory,
} from '@/utils/credit-pricing'
import type { TelemetrySelectOption } from '../TelemetrySelect.vue'

/** 计费模式筛选选项 */
export const BILLING_FILTERS: Array<{ key: 'all' | BillingCategory; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'flat', label: '固定按次' },
  { key: 'tiered', label: '阶梯按量' },
  { key: 'free', label: '免费' },
]

/** 格式化后端积分流水时间（兼容无时区 UTC 字符串） */
export function formatLedgerTime(raw: string): string {
  const trimmed = (raw || '').trim()
  if (!trimmed) return ''
  // 后端 credit_ledger.createdAt 若为无时区字符串（UTC），补齐 Z 以正确换算为本地时间
  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)
  const normalized = hasZone ? trimmed : `${trimmed.replace(' ', 'T')}Z`
  const ms = Date.parse(normalized)
  return Number.isFinite(ms) ? formatEventTime(ms).slice(5, 16) : trimmed
}

/**
 * 遥测面板「积分账本、速算器与模型换算表」页签核心逻辑
 */
export function useTelemetryCreditsTab() {
  const authStore = useAuthStore()
  const agentStore = useAgentTaskStore()
  const layoutStore = useWorkbenchLayoutStore()
  const telemetryStore = useTelemetryStore()

  const showLedger = ref(false)
  const rateSearch = ref('')
  const billingFilter = ref<'all' | BillingCategory>('all')

  const calcModelId = ref('')
  const calcModelManuallyPicked = ref(false)
  const calcPromptTokens = ref(10000)
  const calcCompletionTokens = ref(2000)
  const calcCacheHitPct = ref(0)

  const latestRecordedEvent = computed(() => telemetryStore.snapshot.events[0] || null)

  const credits = computed(() => authStore.credits)
  const summary = computed(() => telemetryStore.snapshot.summary)
  const activeScopeLabel = computed(() => {
    const rangeLabel = getTelemetryRangeLabel(telemetryStore.range)
    if (telemetryStore.sourceFilter === 'cloud') return `${rangeLabel} · 云端代理`
    if (telemetryStore.sourceFilter === 'byok') return `${rangeLabel} · BYOK`
    return rangeLabel
  })
  const models = computed(() => agentStore.models)
  const calcModelOptions = computed<TelemetrySelectOption[]>(() =>
    models.value.map((m) => ({
      value: m.modelId,
      label: m.modelName || m.modelId,
      title: m.modelId,
    })),
  )
  const ledgerItems = computed(() => telemetryStore.recentLedger?.items || [])
  const ledgerTotal = computed(() => telemetryStore.recentLedger?.total ?? ledgerItems.value.length)

  const remainingPercent = computed(() => {
    if (credits.value.total <= 0) return 0
    return Math.min(
      100,
      Math.max(0, Math.round((credits.value.remaining / credits.value.total) * 100)),
    )
  })

  watch(
    [models, () => agentStore.selectedModelId] as const,
    ([list, selectedId]) => {
      if (list.length === 0) return
      if (calcModelManuallyPicked.value && list.some((m) => m.modelId === calcModelId.value)) {
        return
      }
      const preferred =
        list.find((m) => m.modelId === selectedId) || list.find((m) => m.isDefault) || list[0]
      calcModelId.value = preferred.modelId
    },
    { immediate: true },
  )

  /** 从最近一条遥测请求带入模型、输入/输出 Token 与缓存命中率 */
  const fillFromLatestEvent = () => {
    const latest = latestRecordedEvent.value
    if (!latest) return
    if (models.value.some((m) => m.modelId === latest.modelId)) {
      calcModelId.value = latest.modelId
      calcModelManuallyPicked.value = true
    }
    calcPromptTokens.value = latest.promptTokens
    calcCompletionTokens.value = latest.completionTokens
    calcCacheHitPct.value =
      latest.promptTokens > 0
        ? Math.round((latest.cachedPromptTokens / latest.promptTokens) * 100)
        : 0
  }

  const calcModel = computed(
    () => models.value.find((m) => m.modelId === calcModelId.value) || models.value[0] || null,
  )

  const estimate = computed(() => {
    if (!calcModel.value) {
      return {
        category: 'free' as BillingCategory,
        isLongContext: false,
        uncachedPromptTokens: 0,
        cachedPromptTokens: 0,
        inputCost: 0,
        outputCost: 0,
        estimatedActualCredits: 0,
        estimatedReserveCredits: 0,
        minCredits: 0,
      }
    }
    return estimateRequestCredits({
      model: calcModel.value,
      promptTokens: calcPromptTokens.value,
      completionTokens: calcCompletionTokens.value,
      cachedHitPercent: calcCacheHitPct.value,
    })
  })

  const filteredRateRows = computed(() => {
    const kw = rateSearch.value.trim().toLowerCase()
    return models.value
      .map((model) => ({
        model,
        summary: buildModelBillingSummary(model, telemetryStore.rateUnit),
      }))
      .filter(({ model, summary: itemSummary }) => {
        if (billingFilter.value !== 'all' && itemSummary.category !== billingFilter.value) {
          return false
        }
        if (!kw) return true
        const hay =
          `${model.modelId} ${model.modelName} ${model.plazaMeta?.vendor || ''} ${model.plazaMeta?.shortName || ''}`.toLowerCase()
        return hay.includes(kw)
      })
  })

  return {
    BILLING_FILTERS,
    authStore,
    layoutStore,
    telemetryStore,
    showLedger,
    rateSearch,
    billingFilter,
    calcModelId,
    calcModelManuallyPicked,
    calcPromptTokens,
    calcCompletionTokens,
    calcCacheHitPct,
    latestRecordedEvent,
    credits,
    summary,
    activeScopeLabel,
    calcModelOptions,
    ledgerItems,
    ledgerTotal,
    remainingPercent,
    calcModel,
    estimate,
    filteredRateRows,
    fillFromLatestEvent,
    formatLedgerTime,
    formatCreditNumber,
    formatCreditRate,
    formatTokensCompact,
  }
}
