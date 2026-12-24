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
import { ChevronDown, ChevronUp, Search, X } from 'lucide-vue-next'
import TelemetrySelect from '../TelemetrySelect.vue'
import { useTelemetryCreditsTab } from './TelemetryCreditsTab'

const {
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
} = useTelemetryCreditsTab()
</script>

<style scoped lang="scss" src="./TelemetryCreditsTab.scss"></style>
