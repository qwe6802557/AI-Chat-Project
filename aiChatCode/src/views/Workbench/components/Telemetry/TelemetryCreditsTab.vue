<template>
  <div class="cr-root">
    <!-- 区块一：账户积分余额与本地被动统计（原「额度」去商业化整合） -->
    <section class="cr-panel">
      <div class="cr-panel-head">
        <div class="cr-head-left">
          <span class="cr-panel-title">账户积分账本</span>
          <span class="cr-mode-pill mono-num">
            {{ layoutStore.isByokActive ? 'BYOK 已启用' : '透明按量计费' }}
          </span>
        </div>

        <button
          type="button"
          class="cr-ledger-toggle"
          @click="showLedger = !showLedger"
        >
          <span>{{ showLedger ? '收起流水' : '最近流水' }}</span>
          <ChevronUp v-if="showLedger" :size="12" :stroke-width="1.6" />
          <ChevronDown v-else :size="12" :stroke-width="1.6" />
        </button>
      </div>

      <div class="cr-balance-row">
        <div class="cr-balance-primary mono-num">
          <span class="cr-balance-num">{{ formatCreditNumber(credits.remaining) }}</span>
          <span class="cr-balance-unit">可用积分</span>
        </div>

        <div class="cr-balance-stats mono-num">
          <span>总额 {{ formatCreditNumber(credits.total) }}</span>
          <span>已消耗 {{ formatCreditNumber(credits.consumed) }}</span>
          <span v-if="credits.reserved > 0" class="cr-reserved">
            预占 {{ formatCreditNumber(credits.reserved) }}
          </span>
        </div>
      </div>

      <div class="cr-progress-track" aria-label="可用积分占比">
        <div class="cr-progress-fill" :style="{ width: `${remainingPercent}%` }" />
      </div>

      <div class="cr-local-meta mono-num">
        <span>本机统计（{{ activeScopeLabel }}）：云端 {{ formatCreditNumber(summary.cloudCredits) }} 积分</span>
        <span>BYOK {{ formatTokensCompact(summary.byokTokens) }} Token</span>
        <span v-if="authStore.isUiPreviewMode" class="cr-preview-tag">离线预览快照</span>
        <span v-else class="cr-muted">含主循环/子代理/压缩 · 失败自动退还</span>
      </div>

      <div v-if="showLedger" class="cr-ledger-box">
        <div v-if="telemetryStore.ledgerError" class="cr-ledger-empty is-err">
          {{ telemetryStore.ledgerError }}
        </div>
        <div v-else-if="telemetryStore.ledgerLoading && ledgerItems.length === 0" class="cr-ledger-empty">
          正在同步最近积分流水...
        </div>
        <div v-else-if="ledgerItems.length === 0" class="cr-ledger-empty">
          暂无积分变动流水
        </div>
        <ul v-else class="cr-ledger-list">
          <li v-for="item in ledgerItems" :key="item.id" class="cr-ledger-row">
            <div class="cr-ledger-main">
              <span class="cr-ledger-title">{{ item.title }}</span>
              <span class="cr-ledger-time mono-num">{{ formatLedgerTime(item.createdAt) }}</span>
            </div>
            <div class="cr-ledger-right mono-num">
              <span
                :class="[
                  'cr-ledger-amount',
                  item.amount > 0 ? 'is-pos' : item.amount < 0 ? 'is-neg' : 'is-zero',
                ]"
              >
                {{ item.amount > 0 ? '+' : item.amount < 0 ? '-' : '' }}{{ formatCreditNumber(Math.abs(item.amount)) }}
              </span>
              <span class="cr-ledger-after">余额 {{ formatCreditNumber(item.balanceAfter) }}</span>
            </div>
          </li>
        </ul>

        <div v-if="ledgerItems.length > 0" class="cr-ledger-foot mono-num">
          <span>已加载 {{ ledgerItems.length }} / 共 {{ ledgerTotal }} 条</span>
          <button
            v-if="telemetryStore.recentLedger?.hasMore"
            type="button"
            class="cr-load-more-btn"
            :disabled="telemetryStore.ledgerLoadingMore"
            @click="telemetryStore.loadMoreLedger()"
          >
            {{ telemetryStore.ledgerLoadingMore ? '加载中...' : '加载更多' }}
          </button>
        </div>
      </div>
    </section>

    <!-- 区块二：内联积分速算器（与后端 chat-pricing.util.ts / code-gateway.service.ts 公式一致） -->
    <section v-if="calcModel" class="cr-panel cr-calc-panel">
      <div class="cr-panel-head">
        <div class="cr-head-left">
          <span class="cr-panel-title">积分速算</span>
          <button
            v-if="latestRecordedEvent"
            type="button"
            class="cr-fill-btn"
            @click="fillFromLatestEvent"
          >
            带入最近请求
          </button>
        </div>
        <span class="cr-calc-badge mono-num">
          <template v-if="estimate.category === 'free'">免费模型 · 0 积分</template>
          <template v-else-if="estimate.category === 'flat'">
            固定 <strong>{{ estimate.estimatedActualCredits }}</strong> 积分 / 次
          </template>
          <template v-else>
            预计预占 {{ estimate.estimatedReserveCredits }} · 实扣
            <strong>{{ estimate.estimatedActualCredits }}</strong> 积分
            <template v-if="estimate.isLongContext">（长上下文阶梯）</template>
          </template>
        </span>
      </div>

      <div class="cr-calc-grid">
        <div class="cr-field">
          <span>模型</span>
          <TelemetrySelect
            v-model="calcModelId"
            variant="field"
            :options="calcModelOptions"
            aria-label="积分速算模型"
            :min-menu-width="220"
            @change="calcModelManuallyPicked = true"
          />
        </div>

        <label class="cr-field">
          <span>输入 Tokens</span>
          <input
            v-model.number="calcPromptTokens"
            type="number"
            min="0"
            step="1000"
            class="cr-input mono-num"
            :disabled="estimate.category !== 'tiered'"
          />
        </label>

        <label class="cr-field">
          <span>输出 Tokens</span>
          <input
            v-model.number="calcCompletionTokens"
            type="number"
            min="0"
            step="500"
            class="cr-input mono-num"
            :disabled="estimate.category !== 'tiered'"
          />
        </label>

        <label class="cr-field">
          <span>缓存命中 %</span>
          <input
            v-model.number="calcCacheHitPct"
            type="number"
            min="0"
            max="100"
            step="10"
            class="cr-input mono-num"
            :disabled="estimate.category !== 'tiered'"
          />
        </label>
      </div>

      <div v-if="estimate.category === 'tiered'" class="cr-calc-breakdown mono-num">
        <span>输入成本 {{ formatCreditRate(estimate.inputCost) }}</span>
        <span>输出成本 {{ formatCreditRate(estimate.outputCost) }}</span>
        <span>保底 {{ estimate.minCredits > 0 ? estimate.minCredits : 1 }} 积分</span>
      </div>
    </section>

    <!-- 区块三：模型积分换算表（原「价格」整合） -->
    <section class="cr-panel cr-rates-panel">
      <div class="cr-rates-toolbar">
        <div class="cr-rates-left">
          <span class="cr-panel-title">模型积分换算表</span>
          <span class="cr-unit-caption">
            单价单位：{{ telemetryStore.rateUnit === '1k' ? '积分 / 1K Tokens' : '积分 / 1M Tokens' }}
          </span>
        </div>

        <div class="cr-rates-right">
          <div class="cr-unit-pills" role="group" aria-label="单价口径切换">
            <button
              type="button"
              :class="['cr-unit-btn mono-num', { active: telemetryStore.rateUnit === '1k' }]"
              @click="telemetryStore.setRateUnit('1k')"
            >
              1K
            </button>
            <button
              type="button"
              :class="['cr-unit-btn mono-num', { active: telemetryStore.rateUnit === '1m' }]"
              @click="telemetryStore.setRateUnit('1m')"
            >
              1M
            </button>
          </div>

          <button
            type="button"
            class="cr-refresh-btn"
            :disabled="telemetryStore.ledgerLoading"
            @click="telemetryStore.refreshAccountAndRates()"
          >
            刷新费率
          </button>
        </div>
      </div>

      <div class="cr-filter-row">
        <label class="cr-search">
          <Search :size="12.5" :stroke-width="1.6" class="cr-search-icon" />
          <input v-model="rateSearch" type="text" placeholder="搜索模型名称或 ID" />
          <button
            v-if="rateSearch"
            type="button"
            class="cr-clear-btn"
            aria-label="清空模型搜索"
            @click="rateSearch = ''"
          >
            <X :size="11.5" :stroke-width="1.75" />
          </button>
        </label>

        <div class="cr-unit-pills" role="group" aria-label="计费模式筛选">
          <button
            v-for="item in BILLING_FILTERS"
            :key="item.key"
            type="button"
            :class="['cr-unit-btn', { active: billingFilter === item.key }]"
            @click="billingFilter = item.key"
          >
            {{ item.label }}
          </button>
        </div>
      </div>

      <div v-if="filteredRateRows.length === 0" class="cr-rates-empty">
        暂无匹配的模型费率记录
      </div>

      <div v-else class="cr-table-wrap">
        <table class="cr-table">
          <thead>
            <tr>
              <th>模型</th>
              <th>计费模式</th>
              <th class="is-num">输入</th>
              <th class="is-num">输出</th>
              <th class="is-num">缓存折扣</th>
              <th class="is-num">长上下文</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in filteredRateRows" :key="row.model.modelId">
              <td class="col-model">
                <div class="model-name">{{ row.model.plazaMeta?.shortName || row.model.modelName }}</div>
                <div class="model-meta">
                  <span v-if="row.model.plazaMeta?.vendor" class="vendor-text">
                    {{ row.model.plazaMeta.vendor }}
                  </span>
                  <span v-if="row.model.supportsVision" class="micro-tag">视觉</span>
                  <span v-if="row.model.supportsReasoning" class="micro-tag">思考</span>
                  <span v-if="row.model.plazaMeta?.supportsToolCalling" class="micro-tag">工具</span>
                </div>
              </td>
              <td class="mono-num col-mode">{{ row.summary.modeLabel }}</td>
              <td class="mono-num is-num">{{ row.summary.inputRateText }}</td>
              <td class="mono-num is-num">{{ row.summary.outputRateText }}</td>
              <td class="mono-num is-num col-muted">{{ row.summary.cachedRatioText }}</td>
              <td class="mono-num is-num col-muted" :title="row.summary.longContextTooltip || undefined">
                <div>{{ row.summary.longContextText }}</div>
                <div v-if="row.summary.longContextRateText" class="col-long-rate">
                  {{ row.summary.longContextRateText }}
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ChevronDown, ChevronUp, Search, X } from 'lucide-vue-next'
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
import TelemetrySelect, { type TelemetrySelectOption } from './TelemetrySelect.vue'

const BILLING_FILTERS: Array<{ key: 'all' | BillingCategory; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'flat', label: '固定按次' },
  { key: 'tiered', label: '阶梯按量' },
  { key: 'free', label: '免费' },
]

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
  return Math.min(100, Math.max(0, Math.round((credits.value.remaining / credits.value.total) * 100)))
})

watch(
  [models, () => agentStore.selectedModelId] as const,
  ([list, selectedId]) => {
    if (list.length === 0) return
    if (calcModelManuallyPicked.value && list.some((m) => m.modelId === calcModelId.value)) {
      return
    }
    const preferred =
      list.find((m) => m.modelId === selectedId) ||
      list.find((m) => m.isDefault) ||
      list[0]
    calcModelId.value = preferred.modelId
  },
  { immediate: true },
)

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
      const hay = `${model.modelId} ${model.modelName} ${model.plazaMeta?.vendor || ''} ${model.plazaMeta?.shortName || ''}`.toLowerCase()
      return hay.includes(kw)
    })
})

const formatLedgerTime = (raw: string) => {
  const trimmed = (raw || '').trim()
  if (!trimmed) return ''
  // 后端 credit_ledger.createdAt 若为无时区字符串（UTC），补齐 Z 以正确换算为本地时间
  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)
  const normalized = hasZone ? trimmed : `${trimmed.replace(' ', 'T')}Z`
  const ms = Date.parse(normalized)
  return Number.isFinite(ms) ? formatEventTime(ms).slice(5, 16) : trimmed
}
</script>

<style scoped>
.cr-root {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.cr-panel {
  padding: 13px;
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-border-subtle);
  background: color-mix(in srgb, var(--erj-bg-chrome) 52%, var(--erj-bg-well));
  display: flex;
  flex-direction: column;
  gap: 9px;
}

:root[data-theme='dark'] .cr-panel {
  background: var(--erj-bg-well);
}

.cr-panel-head,
.cr-rates-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.cr-head-left,
.cr-rates-left,
.cr-rates-right {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.cr-panel-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.cr-unit-caption {
  font-size: 11px;
  color: var(--erj-ink-subtle);
}

.cr-mode-pill {
  padding: 1px 8px;
  border-radius: var(--erj-radius-full);
  border: 1px solid var(--erj-border-default);
  background: var(--erj-bg-elevated);
  color: var(--erj-ink-secondary);
  font-size: 10.5px;
}

.cr-ledger-toggle {
  border: none;
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 11.5px;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  cursor: pointer;
}

.cr-ledger-toggle:hover {
  color: var(--erj-ink-primary);
}

.cr-balance-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.cr-balance-primary {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
}

.cr-balance-num {
  font-size: 22px;
  font-weight: 600;
  letter-spacing: -0.025em;
  color: var(--erj-ink-primary);
}

.cr-balance-unit {
  font-size: 11.5px;
  color: var(--erj-ink-muted);
}

.cr-balance-stats {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-size: 11.5px;
  color: var(--erj-ink-muted);
}

.cr-reserved {
  color: var(--erj-amber-ink);
}

.cr-progress-track {
  width: 100%;
  height: 4px;
  border-radius: var(--erj-radius-full);
  background: rgba(15, 23, 42, 0.08);
  overflow: hidden;
}

:root[data-theme='dark'] .cr-progress-track {
  background: rgba(255, 255, 255, 0.09);
}

.cr-progress-fill {
  height: 100%;
  border-radius: var(--erj-radius-full);
  background: var(--erj-accent);
  transition: width 0.2s var(--erj-ease-fast);
}

.cr-local-meta {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  font-size: 11px;
  color: var(--erj-ink-secondary);
}

.cr-muted {
  margin-left: auto;
  color: var(--erj-ink-subtle);
}

.cr-preview-tag {
  margin-left: auto;
  padding: 1px 7px;
  border-radius: var(--erj-radius-full);
  background: var(--erj-amber-soft);
  color: var(--erj-amber-ink);
}

.cr-ledger-box {
  margin-top: 2px;
  padding-top: 8px;
  border-top: 1px solid var(--erj-border-subtle);
}

.cr-ledger-empty {
  font-size: 11.5px;
  color: var(--erj-ink-subtle);
  padding: 6px 0;
}

.cr-ledger-empty.is-err {
  color: var(--erj-coral);
}

.cr-ledger-list {
  margin: 0;
  padding: 0 8px 0 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  max-height: 236px;
  overflow-y: auto;
}

.cr-ledger-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 6px 0;
  border-bottom: 1px solid var(--erj-border-subtle);
}

.cr-ledger-row:last-child {
  border-bottom: none;
}

.cr-ledger-main {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.cr-ledger-title {
  font-size: 11.5px;
  color: var(--erj-ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cr-ledger-time {
  font-size: 10.5px;
  color: var(--erj-ink-subtle);
}

.cr-ledger-right {
  text-align: right;
  white-space: nowrap;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.cr-ledger-amount {
  font-size: 12px;
  font-weight: 500;
}

.cr-ledger-amount.is-pos {
  color: var(--erj-mint-ink);
}

.cr-ledger-amount.is-neg {
  color: var(--erj-ink-primary);
}

.cr-ledger-amount.is-zero {
  color: var(--erj-ink-muted);
}

.cr-ledger-after {
  font-size: 10.5px;
  color: var(--erj-ink-subtle);
}

.cr-ledger-foot {
  margin-top: 6px;
  padding-top: 7px;
  border-top: 1px solid var(--erj-border-subtle);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
  color: var(--erj-ink-subtle);
}

.cr-load-more-btn {
  height: 22px;
  padding: 0 10px;
  border-radius: var(--erj-radius-full);
  border: 1px solid var(--erj-border-default);
  background: var(--erj-bg-elevated);
  color: var(--erj-ink-primary);
  font-size: 11px;
  cursor: pointer;
}

.cr-load-more-btn:hover:not(:disabled) {
  background: var(--erj-bg-hover);
}

.cr-load-more-btn:disabled {
  opacity: 0.5;
  cursor: default;
}

.cr-fill-btn {
  height: 21px;
  padding: 0 8px;
  border-radius: var(--erj-radius-full);
  border: 1px solid var(--erj-border-default);
  background: var(--erj-bg-elevated);
  color: var(--erj-ink-secondary);
  font-size: 10.5px;
  cursor: pointer;
  transition: background-color 0.11s var(--erj-ease-fast), color 0.11s var(--erj-ease-fast);
}

.cr-fill-btn:hover {
  background: var(--erj-bg-hover);
  color: var(--erj-ink-primary);
}

.cr-calc-breakdown {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  font-size: 11px;
  color: var(--erj-ink-muted);
}

.cr-calc-badge {
  padding: 2px 9px;
  border-radius: var(--erj-radius-full);
  border: 1px solid var(--erj-accent-border);
  background: var(--erj-accent-soft);
  font-size: 11.5px;
  color: var(--erj-ink-primary);
}

.cr-calc-badge strong {
  color: var(--erj-accent);
  font-weight: 600;
}

.cr-calc-grid {
  display: grid;
  grid-template-columns: minmax(150px, 1.8fr) repeat(3, minmax(84px, 1fr));
  gap: 8px;
}

.cr-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 11px;
  color: var(--erj-ink-muted);
}

.cr-input {
  height: 29px;
  padding: 0 9px;
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-border-default);
  background-color: var(--erj-bg-elevated);
  color: var(--erj-ink-primary);
  font-size: 12px;
  min-width: 0;
  transition: border-color 0.12s var(--erj-ease-fast), box-shadow 0.12s var(--erj-ease-fast);
}

.cr-input:focus-visible {
  outline: none;
  border-color: var(--erj-accent-border);
  box-shadow: 0 0 0 2px var(--erj-focus-ring);
}

.cr-input:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.cr-input[type='number'] {
  appearance: textfield;
  -moz-appearance: textfield;
}

.cr-input::-webkit-inner-spin-button,
.cr-input::-webkit-outer-spin-button {
  -webkit-appearance: none;
  margin: 0;
}

.cr-unit-pills {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: var(--erj-radius-full);
  border: 1px solid var(--erj-border-subtle);
  background: var(--erj-bg-chrome);
}

.cr-unit-btn {
  height: 21px;
  padding: 0 9px;
  border: none;
  border-radius: var(--erj-radius-full);
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 11px;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 0.11s var(--erj-ease-fast), color 0.11s var(--erj-ease-fast);
}

.cr-unit-btn:hover {
  color: var(--erj-ink-primary);
}

.cr-unit-btn.active {
  background: var(--erj-bg-elevated);
  color: var(--erj-ink-primary);
  box-shadow: 0 1px 2px rgba(11, 18, 32, 0.08);
}

:root[data-theme='dark'] .cr-unit-btn.active {
  background: var(--erj-bg-active);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06);
}

.cr-refresh-btn {
  height: 25px;
  padding: 0 11px;
  border-radius: var(--erj-radius-full);
  border: 1px solid var(--erj-border-default);
  background: var(--erj-bg-elevated);
  color: var(--erj-ink-primary);
  font-size: 11.5px;
  cursor: pointer;
  transition: background-color 0.11s var(--erj-ease-fast), border-color 0.11s var(--erj-ease-fast);
}

.cr-refresh-btn:hover:not(:disabled) {
  background: var(--erj-bg-hover);
  border-color: var(--erj-border-strong);
}

.cr-refresh-btn:disabled {
  opacity: 0.45;
  cursor: default;
}

.cr-filter-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.cr-search {
  flex: 1;
  min-width: 170px;
  height: 29px;
  padding: 0 9px 0 11px;
  border-radius: var(--erj-radius-full);
  border: 1px solid var(--erj-border-default);
  background: var(--erj-bg-elevated);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  transition: border-color 0.12s var(--erj-ease-fast), box-shadow 0.12s var(--erj-ease-fast);
}

.cr-search:focus-within {
  border-color: var(--erj-accent-border);
  box-shadow: 0 0 0 2px var(--erj-focus-ring);
}

.cr-search-icon {
  color: var(--erj-ink-subtle);
  flex-shrink: 0;
}

.cr-search input {
  width: 100%;
  border: none;
  background: transparent;
  color: var(--erj-ink-primary);
  font-size: 12px;
  outline: none;
}

.cr-clear-btn {
  width: 18px;
  height: 18px;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: var(--erj-ink-subtle);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
}

.cr-clear-btn:hover {
  background: var(--erj-bg-hover);
  color: var(--erj-ink-primary);
}

.cr-rates-empty {
  padding: 28px 16px;
  text-align: center;
  font-size: 12px;
  color: var(--erj-ink-subtle);
}

.cr-table-wrap {
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-border-subtle);
  overflow: auto;
  max-height: 300px;
  background: var(--erj-bg-elevated);
}

.usage-tools-card.is-expanded .cr-table-wrap {
  max-height: 460px;
}

.cr-table {
  width: 100%;
  min-width: 580px;
  border-collapse: collapse;
  font-size: 11.5px;
}

.cr-table th {
  position: sticky;
  top: 0;
  z-index: 1;
  padding: 8px 10px;
  text-align: left;
  font-weight: 500;
  color: #526071;
  background: var(--erj-bg-elevated);
  border-bottom: 1px solid var(--erj-border-subtle);
  white-space: nowrap;
}

:root[data-theme='dark'] .cr-table th {
  color: var(--erj-ink-muted);
  border-bottom-color: rgba(255, 255, 255, 0.07);
}

.cr-table td {
  padding: 9px 10px;
  color: var(--erj-ink-primary);
  border-bottom: 1px solid var(--erj-border-subtle);
  vertical-align: middle;
}

:root[data-theme='dark'] .cr-table td {
  border-bottom-color: rgba(255, 255, 255, 0.055);
}

.col-long-rate {
  margin-top: 2px;
  font-size: 10px;
  color: var(--erj-ink-subtle);
}

.cr-table tbody tr:last-child td {
  border-bottom: none;
}

.cr-table tbody tr:hover td {
  background: var(--erj-bg-hover);
}

.cr-table th.is-num,
.cr-table td.is-num,
.is-num {
  text-align: right;
  white-space: nowrap;
}

.col-model {
  min-width: 170px;
}

.model-name {
  font-size: 12px;
  font-weight: 500;
  color: var(--erj-ink-primary);
}

.model-meta {
  margin-top: 4px;
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
}

.vendor-text {
  font-size: 10.5px;
  color: var(--erj-ink-subtle);
  margin-right: 2px;
}

.micro-tag {
  padding: 0 5.5px;
  height: 16px;
  line-height: 14.5px;
  border-radius: 4.5px;
  border: 1px solid var(--erj-border-subtle);
  background: var(--erj-bg-well);
  color: var(--erj-ink-muted);
  font-size: 10px;
}

.col-mode {
  color: var(--erj-ink-secondary);
  white-space: nowrap;
}

.col-muted {
  color: var(--erj-ink-muted);
}

@media (max-width: 680px) {
  .cr-calc-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .cr-muted {
    margin-left: 0;
  }
}
</style>
