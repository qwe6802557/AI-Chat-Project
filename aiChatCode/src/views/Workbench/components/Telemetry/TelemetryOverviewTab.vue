<template>
  <div class="ov-root">
    <!-- 顶部胶囊筛选条（自定义淡入淡出下拉菜单） -->
    <div class="ov-filter-bar">
      <div class="ov-filter-group">
        <TelemetrySelect
          v-model="telemetryStore.range"
          :options="TELEMETRY_TIME_RANGE_OPTIONS"
          aria-label="时间范围"
          :min-menu-width="164"
          @change="telemetryStore.refreshSnapshot()"
        />

        <TelemetrySelect
          v-model="telemetryStore.sourceFilter"
          :options="TELEMETRY_SOURCE_OPTIONS"
          aria-label="调用来源"
          :min-menu-width="156"
          @change="telemetryStore.refreshSnapshot()"
        />
      </div>

      <span class="ov-window-label mono-num">{{ windowSummaryText }}</span>
    </div>

    <!-- 空态引导（零伪造数字） -->
    <div v-if="summary.totalRequests === 0 && !telemetryStore.loading" class="ov-empty-state">
      <Activity :size="20" :stroke-width="1.5" class="ov-empty-icon" />
      <p class="ov-empty-title">当前时间窗暂无调用记录</p>
      <p class="ov-empty-desc">
        发起一次云端或 BYOK 对话后，<br />此处将自动采集真实的耗时、首 Token 延迟、Token 与积分消耗。
      </p>
    </div>

    <template v-else>
      <!-- 3 张扁平 KPI 微折线卡 -->
      <div class="ov-kpi-grid">
        <article class="ov-kpi-card">
          <div class="ov-kpi-head">
            <span class="ov-kpi-label">请求次数</span>
            <span class="ov-kpi-badge">
              <ArrowLeftRight :size="12.5" :stroke-width="1.65" />
            </span>
          </div>
          <div class="ov-kpi-value mono-num">{{ summary.totalRequests }}</div>
          <div class="ov-kpi-meta mono-num">
            <div class="ov-meta-row">
              <span class="ov-dot-stat">
                <i class="dot ok" /> {{ summary.successRequests }} 成功
              </span>
              <span class="ov-dot-stat">
                <i class="dot err" /> {{ summary.errorRequests }} 错误
              </span>
            </div>
            <span v-if="summary.retryCount > 0" class="ov-muted-note">
              {{ summary.retryCount }} 次降级/重试
            </span>
            <span v-else-if="summary.stoppedRequests > 0" class="ov-muted-note">
              {{ summary.stoppedRequests }} 已中止
            </span>
            <span v-else class="ov-muted-note">运行平稳</span>
          </div>
          <svg
            class="ov-sparkline"
            viewBox="0 0 180 34"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <defs>
              <linearGradient :id="reqSparkGradId" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="var(--erj-accent)" stop-opacity="0.2" />
                <stop offset="100%" stop-color="var(--erj-accent)" stop-opacity="0" />
              </linearGradient>
            </defs>
            <polygon :points="requestAreaPoints" :fill="`url(#${reqSparkGradId})`" />
            <polyline :points="requestLinePoints" class="spark-line" vector-effect="non-scaling-stroke" />
          </svg>
        </article>

        <article class="ov-kpi-card">
          <div class="ov-kpi-head">
            <span class="ov-kpi-label">累计 Token</span>
            <span class="ov-kpi-badge">
              <Layers :size="12.5" :stroke-width="1.65" />
            </span>
          </div>
          <div class="ov-kpi-value mono-num">{{ formatTokensCompact(summary.totalTokens) }}</div>
          <div class="ov-kpi-meta mono-num">
            <span>
              {{ formatTokensCompact(summary.totalPromptTokens) }} 输入 /
              {{ formatTokensCompact(summary.totalCompletionTokens) }} 输出
            </span>
            <span v-if="summary.totalCachedPromptTokens > 0" class="ov-cache-note">
              缓存命中 {{ summary.cacheHitRate }}% ({{ formatTokensCompact(summary.totalCachedPromptTokens) }})
            </span>
            <span v-else class="ov-muted-note">无缓存读取上报</span>
          </div>
          <svg
            class="ov-sparkline"
            viewBox="0 0 180 34"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <defs>
              <linearGradient :id="tokSparkGradId" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="var(--erj-accent)" stop-opacity="0.2" />
                <stop offset="100%" stop-color="var(--erj-accent)" stop-opacity="0" />
              </linearGradient>
            </defs>
            <polygon :points="tokenAreaPoints" :fill="`url(#${tokSparkGradId})`" />
            <polyline :points="tokenLinePoints" class="spark-line" vector-effect="non-scaling-stroke" />
          </svg>
        </article>

        <article class="ov-kpi-card">
          <div class="ov-kpi-head">
            <span class="ov-kpi-label">积分消耗</span>
            <span class="ov-kpi-badge">
              <Coins :size="12.5" :stroke-width="1.65" />
            </span>
          </div>
          <div class="ov-kpi-value mono-num">{{ formatCreditNumber(summary.totalCredits) }}</div>
          <div class="ov-kpi-meta mono-num">
            <span>单次均耗 {{ formatCreditNumber(summary.avgCreditsPerRequest) }} 积分</span>
            <span v-if="summary.byokTokens > 0" class="ov-muted-note">
              含 BYOK {{ formatTokensCompact(summary.byokTokens) }} Token
            </span>
            <span v-else class="ov-muted-note">
              云端账本实扣统计
            </span>
          </div>
          <svg
            class="ov-sparkline"
            viewBox="0 0 180 34"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <defs>
              <linearGradient :id="crdSparkGradId" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="var(--erj-accent)" stop-opacity="0.2" />
                <stop offset="100%" stop-color="var(--erj-accent)" stop-opacity="0" />
              </linearGradient>
            </defs>
            <polygon :points="creditAreaPoints" :fill="`url(#${crdSparkGradId})`" />
            <polyline :points="creditLinePoints" class="spark-line" vector-effect="non-scaling-stroke" />
          </svg>
        </article>
      </div>

      <!-- 5 阶信号矩阵热力图 -->
      <section class="ov-panel">
        <div class="ov-panel-head">
          <span class="ov-panel-title">用量热力图</span>
          <div class="ov-heat-controls">
            <div class="ov-heat-legend" aria-hidden="true">
              <span>少</span>
              <i class="lg-dot lv-0" />
              <i class="lg-dot lv-1" />
              <i class="lg-dot lv-2" />
              <i class="lg-dot lv-3" />
              <i class="lg-dot lv-4" />
              <i class="lg-dot lv-5" />
              <span>多</span>
            </div>
            <div class="ov-seg-pills" role="group" aria-label="热力图指标">
              <button
                v-for="metric in METRIC_OPTIONS"
                :key="metric.key"
                type="button"
                :class="['ov-seg-btn', { active: telemetryStore.heatmapMetric === metric.key }]"
                @click="telemetryStore.heatmapMetric = metric.key"
              >
                {{ metric.label }}
              </button>
            </div>
          </div>
        </div>

        <div class="ov-heatmap-matrix" :style="heatmapGridStyle">
          <div
            v-for="bucket in heatmapBuckets"
            :key="bucket.key"
            class="ov-heat-col"
            :title="formatHeatTooltip(bucket)"
          >
            <span
              v-for="row in MATRIX_ROWS"
              :key="`${bucket.key}_${row}`"
              :class="['ov-heat-cell', heatCellLevelClass(bucket, row)]"
            />
          </div>
        </div>

        <div v-if="heatmapAxisLabels.length > 0" class="ov-heat-axis mono-num">
          <span v-for="(label, idx) in heatmapAxisLabels" :key="`${label}_${idx}`">{{ label }}</span>
        </div>
      </section>

      <!-- 模型健康时间线 -->
      <section class="ov-panel">
        <div class="ov-panel-head">
          <span class="ov-panel-title">模型健康时间线</span>
          <span class="ov-panel-hint mono-num">{{ overallSuccessRateText }}</span>
        </div>

        <div class="ov-health-list">
          <div v-for="row in modelHealth" :key="row.modelId" class="ov-health-row">
            <span class="ov-health-model mono-num" :title="row.modelId">
              {{ formatShortModelId(row.modelId) }}
            </span>
            <div class="ov-health-slots">
              <span
                v-for="emptyIdx in getEmptySlotCount(row.slots.length)"
                :key="`${row.modelId}_pad_${emptyIdx}`"
                class="ov-health-slot st-empty"
                aria-hidden="true"
              />
              <span
                v-for="(slot, idx) in row.slots"
                :key="`${row.modelId}_${idx}`"
                :class="['ov-health-slot', `st-${slot}`]"
                :title="slotLabel(slot)"
              />
            </div>
            <span class="ov-health-rate mono-num">{{ formatHealthRate(row.successRate) }}</span>
          </div>
        </div>
      </section>

      <!-- 双栏环形分布图（Token 分布 | 积分分布） -->
      <div class="ov-donut-grid">
        <section class="ov-panel ov-donut-panel">
          <div class="ov-panel-head">
            <span class="ov-panel-title">Token 分布</span>
          </div>
          <div class="ov-donut-body">
            <div class="ov-donut-chart">
              <svg viewBox="0 0 112 112" aria-label="Token 分布环图">
                <circle cx="56" cy="56" r="47" class="donut-track" />
                <circle
                  v-for="seg in tokenDonutSegments"
                  :key="seg.modelId"
                  cx="56"
                  cy="56"
                  r="47"
                  :class="[
                    'donut-seg',
                    { 'is-dimmed': hoveredTokenModel && hoveredTokenModel !== seg.modelId },
                  ]"
                  :stroke="seg.color"
                  :stroke-dasharray="seg.dashArray"
                  :stroke-dashoffset="seg.dashOffset"
                  @mouseenter="hoveredTokenModel = seg.modelId"
                  @mouseleave="hoveredTokenModel = null"
                />
              </svg>
              <div class="ov-donut-center mono-num">
                <strong>{{ formatTokensCompact(summary.totalTokens) }}</strong>
                <span>Token</span>
              </div>
            </div>

            <div v-if="tokenDonutSegments.length > 0" class="ov-legend-list">
              <div
                v-for="seg in tokenDonutSegments"
                :key="seg.modelId"
                :class="[
                  'ov-legend-row',
                  {
                    'is-active': hoveredTokenModel === seg.modelId,
                    'is-dimmed': hoveredTokenModel && hoveredTokenModel !== seg.modelId,
                  },
                ]"
                @mouseenter="hoveredTokenModel = seg.modelId"
                @mouseleave="hoveredTokenModel = null"
              >
                <span class="ov-legend-dot" :style="{ background: seg.color }" />
                <span class="ov-legend-name" :title="seg.tooltip || seg.modelId">
                  {{ seg.label }}
                </span>
                <span class="ov-legend-val mono-num">{{ formatTokensCompact(seg.value) }}</span>
                <span class="ov-legend-share mono-num">{{ seg.share.toFixed(1) }}%</span>
              </div>
            </div>
            <div v-else class="ov-legend-empty">暂无 Token 数据</div>
          </div>
        </section>

        <section class="ov-panel ov-donut-panel">
          <div class="ov-panel-head">
            <span class="ov-panel-title">积分分布</span>
          </div>
          <div class="ov-donut-body">
            <div class="ov-donut-chart">
              <svg viewBox="0 0 112 112" aria-label="积分分布环图">
                <circle cx="56" cy="56" r="47" class="donut-track" />
                <circle
                  v-for="seg in creditDonutSegments"
                  :key="seg.modelId"
                  cx="56"
                  cy="56"
                  r="47"
                  :class="[
                    'donut-seg',
                    { 'is-dimmed': hoveredCreditModel && hoveredCreditModel !== seg.modelId },
                  ]"
                  :stroke="seg.color"
                  :stroke-dasharray="seg.dashArray"
                  :stroke-dashoffset="seg.dashOffset"
                  @mouseenter="hoveredCreditModel = seg.modelId"
                  @mouseleave="hoveredCreditModel = null"
                />
              </svg>
              <div class="ov-donut-center mono-num">
                <strong>{{ formatCreditNumber(summary.totalCredits) }}</strong>
                <span>积分</span>
              </div>
            </div>

            <div v-if="creditDonutSegments.length > 0" class="ov-legend-list">
              <div
                v-for="seg in creditDonutSegments"
                :key="seg.modelId"
                :class="[
                  'ov-legend-row',
                  {
                    'is-active': hoveredCreditModel === seg.modelId,
                    'is-dimmed': hoveredCreditModel && hoveredCreditModel !== seg.modelId,
                  },
                ]"
                @mouseenter="hoveredCreditModel = seg.modelId"
                @mouseleave="hoveredCreditModel = null"
              >
                <span class="ov-legend-dot" :style="{ background: seg.color }" />
                <span class="ov-legend-name" :title="seg.tooltip || seg.modelId">
                  {{ seg.label }}
                </span>
                <span class="ov-legend-val mono-num">{{ formatCreditNumber(seg.value) }}</span>
                <span class="ov-legend-share mono-num">{{ seg.share.toFixed(1) }}%</span>
              </div>
            </div>
            <div v-else class="ov-legend-empty">暂无云端扣费记录</div>
          </div>
        </section>
      </div>

      <!-- 项目用量统计（对齐参考图：左环图 + 右项目活动条卡片组） -->
      <section v-if="projectStats.length > 0" class="ov-panel ov-project-panel">
        <div class="ov-panel-head">
          <span class="ov-panel-title">项目用量统计</span>
          <div class="ov-seg-pills" role="group" aria-label="项目统计指标">
            <button
              v-for="metric in METRIC_OPTIONS"
              :key="metric.key"
              type="button"
              :class="['ov-seg-btn', { active: telemetryStore.projectMetric === metric.key }]"
              @click="telemetryStore.projectMetric = metric.key"
            >
              {{ metric.label }}
            </button>
          </div>
        </div>

        <div class="ov-project-body">
          <div class="ov-project-donut">
            <svg viewBox="0 0 128 128" aria-label="项目用量环图">
              <circle cx="64" cy="64" r="54" class="donut-track-lg" />
              <circle
                v-for="seg in projectDonutSegments"
                :key="seg.key"
                cx="64"
                cy="64"
                r="54"
                :class="[
                  'donut-seg-lg',
                  { 'is-dimmed': hoveredProjectKey && hoveredProjectKey !== seg.key },
                ]"
                :stroke="seg.color"
                :stroke-dasharray="seg.dashArray"
                :stroke-dashoffset="seg.dashOffset"
                @mouseenter="hoveredProjectKey = seg.key"
                @mouseleave="hoveredProjectKey = null"
              />
            </svg>
            <div class="ov-donut-center mono-num">
              <strong>{{ projectTotalDisplay }}</strong>
              <span>{{ projectMetricLabel }}</span>
            </div>
          </div>

          <div class="ov-project-list">
            <div
              v-for="proj in sortedProjectItems"
              :key="proj.key"
              :class="[
                'ov-project-card',
                {
                  'is-active': hoveredProjectKey === proj.key,
                  'is-dimmed': hoveredProjectKey && hoveredProjectKey !== proj.key,
                },
              ]"
              @mouseenter="hoveredProjectKey = proj.key"
              @mouseleave="hoveredProjectKey = null"
            >
              <div class="ov-project-top">
                <div class="ov-project-identity">
                  <span class="ov-legend-dot" :style="{ background: proj.color }" />
                  <span class="ov-project-name" :title="proj.workspaceRoot || proj.name">
                    {{ proj.name }}
                  </span>
                  <span class="ov-project-share mono-num">{{ proj.share.toFixed(1) }}%</span>
                </div>

                <div class="ov-project-stats mono-num">
                  <span class="ov-project-val">{{ formatProjectMetricValue(proj.value) }}</span>
                  <span class="ov-project-reqs">{{ proj.requests }} 次</span>
                  <button
                    v-if="!proj.isOther"
                    type="button"
                    class="ov-project-jump"
                    :title="`在请求事件中筛选 ${proj.name}`"
                    :aria-label="`查看 ${proj.name} 的请求事件`"
                    @click="telemetryStore.jumpToProjectRequests(proj.key)"
                  >
                    <ExternalLink :size="11.5" :stroke-width="1.65" />
                  </button>
                </div>
              </div>

              <div class="ov-project-strip" :aria-label="`${proj.name} 时间活动条`">
                <span
                  v-for="(slot, idx) in proj.slots"
                  :key="`${proj.key}_s_${idx}`"
                  :class="['ov-proj-slot', projectSlotLevelClass(slot)]"
                  :title="`${slot.label} · ${slot.requests} 次请求 · ${formatTokensCompact(slot.tokens)} Token · ${formatCreditNumber(slot.credits)} 积分`"
                />
              </div>
            </div>

            <div v-if="projectAxisLabels.length > 0" class="ov-project-axis mono-num">
              <span v-for="(label, idx) in projectAxisLabels" :key="`${label}_${idx}`">
                {{ label }}
              </span>
            </div>
          </div>
        </div>
      </section>

      <!-- 模型数据明细表 -->
      <section v-if="modelStats.length > 0" class="ov-panel ov-model-panel">
        <div class="ov-panel-head">
          <span class="ov-panel-title">模型数据</span>
        </div>

        <div class="ov-model-table-wrap">
          <table class="ov-model-table">
            <thead>
              <tr>
                <th>模型</th>
                <th class="is-num">请求次数</th>
                <th class="is-num">Token</th>
                <th class="is-num">缓存命中</th>
                <th class="is-num">积分</th>
                <th class="is-num">平均首字</th>
                <th class="is-num">平均速度</th>
                <th class="is-num">峰值速度</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(row, idx) in modelStats" :key="row.modelId">
                <td class="col-model-name">
                  <div class="ov-model-cell">
                    <span
                      class="ov-legend-dot"
                      :style="{ background: getModelColor(row.modelId, idx) }"
                    />
                    <span class="ov-model-label" :title="row.modelId">
                      {{ formatShortModelId(row.modelId) }}
                    </span>
                    <span v-if="row.retryCount > 0" class="ov-retry-chip mono-num" title="故障转移或重试次数">
                      重试 {{ row.retryCount }}
                    </span>
                  </div>
                </td>
                <td class="mono-num is-num">{{ row.requests }}</td>
                <td class="mono-num is-num">{{ formatTokensCompact(row.tokens) }}</td>
                <td
                  :class="[
                    'mono-num',
                    'is-num',
                    row.cacheHitRate > 0 ? 'ov-cell-hit' : 'ov-cell-muted',
                  ]"
                >
                  {{ row.cacheHitRate.toFixed(1) }}%
                </td>
                <td class="mono-num is-num">{{ formatCreditNumber(row.credits) }}</td>
                <td class="mono-num is-num ov-cell-secondary">
                  {{ row.avgTtftMs !== null ? formatDurationCompact(row.avgTtftMs) : '-' }}
                </td>
                <td class="mono-num is-num ov-cell-secondary">
                  {{ row.avgTokensPerSec !== null ? `${row.avgTokensPerSec.toFixed(1)} tok/s` : '-' }}
                </td>
                <td class="mono-num is-num ov-cell-secondary">
                  {{ row.peakTokensPerSec !== null ? `${row.peakTokensPerSec.toFixed(1)} tok/s` : '-' }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import { Activity, ArrowLeftRight, Coins, ExternalLink, Layers } from 'lucide-vue-next'
import type {
  TelemetryDistributionItem,
  TelemetryHeatmapBucket,
  TelemetryProjectSlot,
  TelemetryStatus,
} from '../../../../../electron/ipc/protocol'
import {
  TELEMETRY_SOURCE_OPTIONS,
  TELEMETRY_TIME_RANGE_OPTIONS,
  useTelemetryStore,
  type HeatmapMetricKey,
} from '@/stores/telemetry'
import {
  formatCreditNumber,
  formatDurationCompact,
  formatEventTime,
  formatTokensCompact,
} from '@/utils/credit-pricing'
import TelemetrySelect from './TelemetrySelect.vue'

const METRIC_OPTIONS: Array<{ key: HeatmapMetricKey; label: string }> = [
  { key: 'tokens', label: 'Token' },
  { key: 'requests', label: '请求' },
  { key: 'credits', label: '积分' },
]

/** 顶部至底部绘制 5 行信号强度单元格（第 5 行代表最低非零档） */
const MATRIX_ROWS = [5, 4, 3, 2, 1] as const
const HEALTH_TIMELINE_SLOTS = 28

/** 低饱和 7 阶语义图表色阶与长尾聚合色（由 UsageToolsPopover 按浅/深主题注入） */
const CHART_COLORS = [
  'var(--erj-chart-1)',
  'var(--erj-chart-2)',
  'var(--erj-chart-3)',
  'var(--erj-chart-4)',
  'var(--erj-chart-5)',
  'var(--erj-chart-6)',
  'var(--erj-chart-7)',
]
const CHART_OTHER_COLOR = 'var(--erj-chart-other)'
const MAX_VISIBLE_DONUT_ITEMS = 5
const OTHER_BUCKET_ID = '__other__'

const DONUT_CIRCUMFERENCE = 2 * Math.PI * 47
const PROJECT_DONUT_CIRCUMFERENCE = 2 * Math.PI * 54
const DONUT_SEGMENT_GAP = 2.4

const instanceUid = useId()
const reqSparkGradId = `erj-sp-req-${instanceUid}`
const tokSparkGradId = `erj-sp-tok-${instanceUid}`
const crdSparkGradId = `erj-sp-crd-${instanceUid}`

const telemetryStore = useTelemetryStore()
const hoveredTokenModel = ref<string | null>(null)
const hoveredCreditModel = ref<string | null>(null)
const hoveredProjectKey = ref<string | null>(null)

const summary = computed(() => telemetryStore.snapshot.summary)
const heatmapBuckets = computed(() => telemetryStore.snapshot.heatmap)
const modelHealth = computed(() => telemetryStore.snapshot.modelHealth)
const projectStats = computed(() => telemetryStore.snapshot.projectStats)
const modelStats = computed(() => telemetryStore.snapshot.modelStats)

const windowSummaryText = computed(() => {
  const { windowStartMs, windowEndMs } = summary.value
  if (!windowStartMs || !windowEndMs) return '仅统计本机被动采集记录'
  return `${formatEventTime(windowStartMs).slice(0, 16)} - ${formatEventTime(windowEndMs).slice(0, 16)}`
})

const overallSuccessRateText = computed(() => {
  const decided = summary.value.successRequests + summary.value.errorRequests
  if (decided <= 0) return '暂无已完成调用'
  const rate = (summary.value.successRequests / decided) * 100
  return `${Number.isInteger(rate) ? rate : rate.toFixed(1)}% 成功`
})

const formatShortModelId = (modelId: string) => {
  const slashIdx = modelId.indexOf('/')
  return slashIdx > 0 ? modelId.slice(slashIdx + 1) : modelId
}

const formatHealthRate = (rate: number) =>
  Number.isInteger(rate) ? `${rate}%` : `${rate.toFixed(1)}%`

const buildSparkPoints = (values: number[]): { line: string; area: string } => {
  const width = 180
  const height = 34
  const padTop = 5
  const padBottom = 3
  if (values.length === 0) {
    return { line: `0,${height - padBottom} ${width},${height - padBottom}`, area: '' }
  }
  const maxVal = Math.max(...values, 1)
  const stepX = values.length > 1 ? width / (values.length - 1) : width
  const coords = values.map((v, i) => {
    const x = Number((i * stepX).toFixed(1))
    const ratio = v / maxVal
    const y = Number((height - padBottom - ratio * (height - padTop - padBottom)).toFixed(1))
    return { x, y }
  })
  const line = coords.map((p) => `${p.x},${p.y}`).join(' ')
  return {
    line,
    area: `0,${height} ${line} ${width},${height}`,
  }
}

const requestSpark = computed(() =>
  buildSparkPoints(telemetryStore.snapshot.sparklines.map((p) => p.requests)),
)
const tokenSpark = computed(() =>
  buildSparkPoints(telemetryStore.snapshot.sparklines.map((p) => p.tokens)),
)
const creditSpark = computed(() =>
  buildSparkPoints(telemetryStore.snapshot.sparklines.map((p) => p.credits)),
)

const requestLinePoints = computed(() => requestSpark.value.line)
const requestAreaPoints = computed(() => requestSpark.value.area)
const tokenLinePoints = computed(() => tokenSpark.value.line)
const tokenAreaPoints = computed(() => tokenSpark.value.area)
const creditLinePoints = computed(() => creditSpark.value.line)
const creditAreaPoints = computed(() => creditSpark.value.area)

const heatmapGridStyle = computed(() => ({
  gridTemplateColumns: `repeat(${Math.max(1, heatmapBuckets.value.length)}, minmax(0, 1fr))`,
}))

const dedupeAdjacentLabels = (labels: string[]): string[] => {
  const result: string[] = []
  for (const label of labels) {
    if (result[result.length - 1] !== label) {
      result.push(label)
    }
  }
  return result
}

const heatmapAxisLabels = computed(() => {
  const list = heatmapBuckets.value
  if (list.length === 0) return []
  if (list.length < 16) {
    return dedupeAdjacentLabels([
      list[0].label,
      list[Math.floor(list.length / 2)].label,
      list[list.length - 1].label,
    ])
  }
  const q1 = Math.floor((list.length - 1) * 0.25)
  const mid = Math.floor((list.length - 1) * 0.5)
  const q3 = Math.floor((list.length - 1) * 0.75)
  return dedupeAdjacentLabels([
    list[0].label,
    list[q1].label,
    list[mid].label,
    list[q3].label,
    list[list.length - 1].label,
  ])
})

const maxHeatmapValue = computed(() => {
  const metric = telemetryStore.heatmapMetric
  return Math.max(1, ...heatmapBuckets.value.map((b) => b[metric]))
})

const heatCellLevelClass = (bucket: TelemetryHeatmapBucket, rowIndex: number) => {
  const val = bucket[telemetryStore.heatmapMetric]
  if (val <= 0) return 'lv-0'
  const filledRows = Math.max(1, Math.min(5, Math.ceil((val / maxHeatmapValue.value) * 5)))
  if (rowIndex > filledRows) return 'lv-0'
  return `lv-${filledRows}`
}

const formatHeatTooltip = (bucket: TelemetryHeatmapBucket) => {
  return `${bucket.label} · ${bucket.requests} 次请求 · ${formatTokensCompact(bucket.tokens)} Token · ${formatCreditNumber(bucket.credits)} 积分`
}

const getEmptySlotCount = (actualLen: number) => Math.max(0, HEALTH_TIMELINE_SLOTS - actualLen)

const slotLabel = (status: TelemetryStatus) => {
  if (status === 'success') return '成功'
  if (status === 'error') return '错误'
  return '已中止'
}

/** 全局统一模型色板，确保 Token 环图、积分环图与模型数据表同模型同色 */
const modelColorMap = computed(() => {
  const orderedIds: string[] = []
  const seen = new Set<string>()
  const push = (id: string) => {
    if (!id || seen.has(id)) return
    seen.add(id)
    orderedIds.push(id)
  }
  modelStats.value.forEach((row) => push(row.modelId))
  telemetryStore.snapshot.tokenDistribution.forEach((item) => push(item.modelId))
  telemetryStore.snapshot.creditDistribution.forEach((item) => push(item.modelId))
  const map = new Map<string, string>()
  orderedIds.forEach((id, idx) => map.set(id, CHART_COLORS[idx % CHART_COLORS.length]))
  return map
})

const getModelColor = (modelId: string, fallbackIdx = 0) =>
  modelColorMap.value.get(modelId) || CHART_COLORS[fallbackIdx % CHART_COLORS.length]

const buildDonutSegments = (items: TelemetryDistributionItem[], circumference: number) => {
  const positiveItems = items.filter((item) => item.value > 0)
  if (positiveItems.length === 0) return []

  const totalValue = positiveItems.reduce((sum, item) => sum + item.value, 0)
  const grouped =
    positiveItems.length > MAX_VISIBLE_DONUT_ITEMS
      ? [
          ...positiveItems.slice(0, MAX_VISIBLE_DONUT_ITEMS - 1).map((item, idx) => ({
            modelId: item.modelId,
            label: formatShortModelId(item.modelId),
            tooltip: item.modelId,
            value: item.value,
            color: getModelColor(item.modelId, idx),
          })),
          (() => {
            const rest = positiveItems.slice(MAX_VISIBLE_DONUT_ITEMS - 1)
            const restVal = rest.reduce((sum, item) => sum + item.value, 0)
            return {
              modelId: OTHER_BUCKET_ID,
              label: `其他 (+${rest.length})`,
              tooltip: rest.map((item) => item.modelId).join('、'),
              value: restVal,
              color: CHART_OTHER_COLOR,
            }
          })(),
        ]
      : positiveItems.map((item, idx) => ({
          modelId: item.modelId,
          label: formatShortModelId(item.modelId),
          tooltip: item.modelId,
          value: item.value,
          color: getModelColor(item.modelId, idx),
        }))

  // 基于精确 value/total 计算弧长并钳制 segLen <= rawLen，消除微切片首尾重叠
  let offset = 0
  const gap = grouped.length > 1 ? DONUT_SEGMENT_GAP : 0
  return grouped.map((item) => {
    const ratio = totalValue > 0 ? item.value / totalValue : 0
    const rawLen = ratio * circumference
    const segLen = Math.min(rawLen, Math.max(0.6, rawLen - gap))
    const seg = {
      ...item,
      share: Number((ratio * 100).toFixed(1)),
      dashArray: `${segLen} ${circumference}`,
      dashOffset: -offset,
    }
    offset += rawLen
    return seg
  })
}

const tokenDonutSegments = computed(() =>
  buildDonutSegments(telemetryStore.snapshot.tokenDistribution, DONUT_CIRCUMFERENCE),
)
const creditDonutSegments = computed(() =>
  buildDonutSegments(telemetryStore.snapshot.creditDistribution, DONUT_CIRCUMFERENCE),
)

const projectMetricLabel = computed(() => {
  if (telemetryStore.projectMetric === 'requests') return '请求'
  if (telemetryStore.projectMetric === 'credits') return '积分'
  return 'Token'
})

const formatProjectMetricValue = (val: number) => {
  if (telemetryStore.projectMetric === 'requests') return `${val}`
  if (telemetryStore.projectMetric === 'credits') return formatCreditNumber(val)
  return formatTokensCompact(val)
}

const projectTotalDisplay = computed(() => {
  if (telemetryStore.projectMetric === 'requests') return `${summary.value.totalRequests}`
  if (telemetryStore.projectMetric === 'credits') return formatCreditNumber(summary.value.totalCredits)
  return formatTokensCompact(summary.value.totalTokens)
})

const sortedProjectItems = computed(() => {
  const metric = telemetryStore.projectMetric
  const rawItems = projectStats.value
    .map((proj) => ({
      key: proj.key,
      name: proj.name,
      workspaceRoot: proj.workspaceRoot,
      requests: proj.requests,
      slots: proj.slots,
      value: metric === 'requests' ? proj.requests : metric === 'credits' ? proj.credits : proj.tokens,
      isOther: false,
    }))
    .sort((a, b) => b.value - a.value || b.requests - a.requests)

  const totalValue = rawItems.reduce((sum, item) => sum + item.value, 0)
  const merged =
    rawItems.length > MAX_VISIBLE_DONUT_ITEMS
      ? [
          ...rawItems.slice(0, MAX_VISIBLE_DONUT_ITEMS - 1).map((item, idx) => ({
            ...item,
            color: CHART_COLORS[idx % CHART_COLORS.length],
          })),
          (() => {
            const rest = rawItems.slice(MAX_VISIBLE_DONUT_ITEMS - 1)
            const slotCount = rest[0]?.slots.length || 24
            const mergedSlots: TelemetryProjectSlot[] = Array.from({ length: slotCount }, (_, idx) => {
              let requests = 0
              let tokens = 0
              let credits = 0
              for (const proj of rest) {
                const s = proj.slots[idx]
                if (!s) continue
                requests += s.requests
                tokens += s.tokens
                credits += s.credits
              }
              return { label: rest[0]?.slots[idx]?.label || '', requests, tokens, credits }
            })
            return {
              key: OTHER_BUCKET_ID,
              name: `其他 (+${rest.length})`,
              workspaceRoot: rest.map((item) => item.name).join('、'),
              requests: rest.reduce((sum, item) => sum + item.requests, 0),
              slots: mergedSlots,
              value: rest.reduce((sum, item) => sum + item.value, 0),
              isOther: true,
              color: CHART_OTHER_COLOR,
            }
          })(),
        ]
      : rawItems.map((item, idx) => ({
          ...item,
          color: CHART_COLORS[idx % CHART_COLORS.length],
        }))

  return merged.map((item) => ({
    ...item,
    ratio: totalValue > 0 ? item.value / totalValue : 0,
    share: totalValue > 0 ? Number(((item.value / totalValue) * 100).toFixed(1)) : 0,
  }))
})

const projectDonutSegments = computed(() => {
  let offset = 0
  const nonZero = sortedProjectItems.value.filter((item) => item.value > 0)
  const gap = nonZero.length > 1 ? DONUT_SEGMENT_GAP : 0
  return nonZero.map((item) => {
    const rawLen = item.ratio * PROJECT_DONUT_CIRCUMFERENCE
    const segLen = Math.min(rawLen, Math.max(0.6, rawLen - gap))
    const seg = {
      key: item.key,
      color: item.color,
      dashArray: `${segLen} ${PROJECT_DONUT_CIRCUMFERENCE}`,
      dashOffset: -offset,
    }
    offset += rawLen
    return seg
  })
})

const maxProjectSlotVal = computed(() => {
  const metric = telemetryStore.projectMetric
  let maxVal = 1
  for (const proj of projectStats.value) {
    for (const slot of proj.slots) {
      if (slot[metric] > maxVal) maxVal = slot[metric]
    }
  }
  return maxVal
})

const projectSlotLevelClass = (slot: TelemetryProjectSlot) => {
  const val = slot[telemetryStore.projectMetric]
  if (val <= 0) return 'lv-0'
  const lv = Math.max(1, Math.min(5, Math.ceil((val / maxProjectSlotVal.value) * 5)))
  return `lv-${lv}`
}

const projectAxisLabels = computed(() => {
  const slots = projectStats.value[0]?.slots || []
  if (slots.length === 0) return []
  return dedupeAdjacentLabels([
    slots[0].label,
    slots[Math.floor(slots.length / 2)].label,
    slots[slots.length - 1].label,
  ])
})
</script>

<style scoped>
.ov-root {
  display: flex;
  flex-direction: column;
  gap: 11px;
}

.ov-filter-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.ov-filter-group {
  display: inline-flex;
  align-items: center;
  gap: 7px;
}

.ov-window-label {
  font-size: 11.5px;
  color: var(--erj-ink-subtle);
}

.ov-empty-state {
  padding: 44px 20px;
  border-radius: 10px;
  border: 1px solid var(--erj-border-subtle);
  background: var(--erj-bg-well);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  gap: 6px;
}

.ov-empty-icon {
  color: var(--erj-ink-subtle);
  margin-bottom: 2px;
}

.ov-empty-title {
  margin: 0;
  font-size: 13px;
  font-weight: 500;
  color: var(--erj-ink-primary);
}

.ov-empty-desc {
  margin: 0;
  max-width: 468px;
  text-wrap: balance;
  font-size: 12px;
  line-height: 1.55;
  color: var(--erj-ink-muted);
}

.ov-kpi-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}

.ov-kpi-card {
  position: relative;
  padding: 13px 14px 9px;
  border-radius: 10px;
  border: 1px solid var(--erj-border-subtle);
  background: color-mix(in srgb, var(--erj-bg-chrome) 52%, var(--erj-bg-well));
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  transition: border-color 0.12s var(--erj-ease-fast);
}

.ov-panel {
  padding: 13px 14px;
  border-radius: 10px;
  border: 1px solid var(--erj-border-subtle);
  background: color-mix(in srgb, var(--erj-bg-chrome) 52%, var(--erj-bg-well));
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

:root[data-theme='dark'] .ov-kpi-card,
:root[data-theme='dark'] .ov-panel {
  border-color: rgba(255, 255, 255, 0.075);
  background: #131217;
}

.ov-kpi-card:hover {
  border-color: var(--erj-border-default);
}

:root[data-theme='dark'] .ov-kpi-card:hover {
  border-color: rgba(255, 255, 255, 0.13);
}

.ov-kpi-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.ov-kpi-label {
  font-size: 12px;
  color: var(--erj-ink-muted);
}

.ov-kpi-badge {
  width: 26px;
  height: 26px;
  border-radius: 7px;
  border: 1px solid color-mix(in srgb, var(--erj-accent) 22%, transparent);
  background: color-mix(in srgb, var(--erj-accent) 10%, transparent);
  color: var(--erj-accent);
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.ov-kpi-value {
  font-size: 25px;
  font-weight: 600;
  letter-spacing: -0.028em;
  color: var(--erj-ink-primary);
  line-height: 1.18;
}

.ov-kpi-meta {
  display: flex;
  flex-direction: column;
  gap: 2.5px;
  font-size: 11px;
  color: var(--erj-ink-muted);
  min-height: 32px;
}

.ov-meta-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.ov-dot-stat {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  display: inline-block;
}

.dot.ok {
  background: var(--erj-mint);
}

.dot.err {
  background: var(--erj-coral);
}

.ov-cache-note {
  color: var(--erj-mint-ink);
}

.ov-muted-note {
  color: var(--erj-ink-muted);
  opacity: 0.85;
}

.ov-sparkline {
  width: 100%;
  height: 32px;
  margin-top: 2px;
  display: block;
}

.spark-line {
  fill: none;
  stroke: var(--erj-accent);
  stroke-width: 1.45;
  stroke-linejoin: round;
  stroke-linecap: round;
}

.ov-panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.ov-panel-title {
  font-size: 13px;
  font-weight: 500;
  color: var(--erj-ink-primary);
}

.ov-panel-hint {
  font-size: 11.5px;
  color: var(--erj-ink-muted);
}

.ov-heat-controls {
  display: inline-flex;
  align-items: center;
  gap: 10px;
}

.ov-heat-legend {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 10px;
  color: var(--erj-ink-subtle);
}

.lg-dot {
  width: 7px;
  height: 7px;
  border-radius: 2px;
  display: inline-block;
}

.ov-seg-pills {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2.5px;
  border-radius: var(--erj-radius-full);
  border: 1px solid var(--erj-border-subtle);
  background: var(--erj-bg-chrome);
}

:root[data-theme='dark'] .ov-seg-pills {
  border-color: rgba(255, 255, 255, 0.08);
  background: #1a1920;
}

.ov-seg-btn {
  height: 22px;
  padding: 0 10px;
  border: none;
  border-radius: var(--erj-radius-full);
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 11.5px;
  cursor: pointer;
  transition: background-color 0.11s var(--erj-ease-fast), color 0.11s var(--erj-ease-fast);
}

.ov-seg-btn:hover {
  color: var(--erj-ink-primary);
}

.ov-seg-btn.active {
  background: var(--erj-bg-elevated);
  color: var(--erj-ink-primary);
  box-shadow: 0 1px 2px rgba(11, 18, 32, 0.08);
}

:root[data-theme='dark'] .ov-seg-btn.active {
  background: #2c2b34;
  color: var(--erj-ink-primary);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08);
}

.ov-heatmap-matrix {
  display: grid;
  gap: 5px;
}

.ov-heat-col {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 1px 0;
  border-radius: 3px;
  transition: background-color 0.1s var(--erj-ease-fast);
}

.ov-heat-col:hover {
  background: var(--erj-bg-hover);
}

.ov-heat-cell {
  height: 15px;
  border-radius: 3px;
  transition: opacity 0.12s var(--erj-ease-fast);
}

.usage-tools-card.is-expanded .ov-heat-cell {
  height: 16px;
}

.ov-heat-cell.lv-0,
.lg-dot.lv-0,
.ov-proj-slot.lv-0 {
  background: rgba(15, 23, 42, 0.065);
}

:root[data-theme='dark'] .ov-heat-cell.lv-0,
:root[data-theme='dark'] .lg-dot.lv-0,
:root[data-theme='dark'] .ov-proj-slot.lv-0 {
  background: rgba(255, 255, 255, 0.055);
}

.ov-heat-cell.lv-1,
.lg-dot.lv-1,
.ov-proj-slot.lv-1 {
  background: color-mix(in srgb, var(--erj-accent) 34%, transparent);
}

.ov-heat-cell.lv-2,
.lg-dot.lv-2,
.ov-proj-slot.lv-2 {
  background: color-mix(in srgb, var(--erj-accent) 52%, transparent);
}

.ov-heat-cell.lv-3,
.lg-dot.lv-3,
.ov-proj-slot.lv-3 {
  background: color-mix(in srgb, var(--erj-accent) 70%, transparent);
}

.ov-heat-cell.lv-4,
.lg-dot.lv-4,
.ov-proj-slot.lv-4 {
  background: color-mix(in srgb, var(--erj-accent) 86%, transparent);
}

.ov-heat-cell.lv-5,
.lg-dot.lv-5,
.ov-proj-slot.lv-5 {
  background: var(--erj-accent);
}

.ov-heat-axis {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 10.5px;
  color: var(--erj-ink-subtle);
}

.ov-health-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ov-health-row {
  display: grid;
  grid-template-columns: minmax(150px, 210px) minmax(0, 1fr) 44px;
  align-items: center;
  gap: 12px;
}

.usage-tools-card.is-expanded .ov-health-row {
  grid-template-columns: minmax(190px, 260px) minmax(0, 1fr) 48px;
}

.ov-health-model {
  font-size: 12px;
  color: var(--erj-ink-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ov-health-slots {
  display: grid;
  grid-template-columns: repeat(28, minmax(0, 1fr));
  gap: 3.5px;
  align-items: center;
}

.ov-health-slot {
  height: 14px;
  border-radius: 3px;
  min-width: 0;
}

.usage-tools-card.is-expanded .ov-health-slot {
  height: 15px;
}

.ov-health-slot.st-empty {
  background: rgba(15, 23, 42, 0.06);
}

:root[data-theme='dark'] .ov-health-slot.st-empty {
  background: rgba(255, 255, 255, 0.06);
}

.ov-health-slot.st-success {
  background: var(--erj-mint);
}

:root[data-theme='dark'] .ov-health-slot.st-success {
  background: #4e905e;
}

.ov-health-slot.st-error {
  background: var(--erj-coral);
}

:root[data-theme='dark'] .ov-health-slot.st-error {
  background: #df5454;
}

.ov-health-slot.st-stopped {
  background: var(--erj-amber);
}

.ov-health-rate {
  text-align: right;
  font-size: 12px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

/* 双栏环形分布图 */
.ov-donut-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.ov-donut-body {
  display: flex;
  align-items: center;
  gap: 18px;
  min-width: 0;
  padding: 2px 0;
}

.ov-donut-chart {
  position: relative;
  width: 112px;
  height: 112px;
  flex-shrink: 0;
}

.ov-donut-chart svg,
.ov-project-donut svg {
  width: 100%;
  height: 100%;
  transform: rotate(-90deg);
}

.donut-track {
  fill: none;
  stroke: var(--erj-border-subtle);
  stroke-width: 7.5;
}

.donut-seg {
  fill: none;
  stroke-width: 7.5;
  stroke-linecap: butt;
  cursor: pointer;
  transition: opacity 0.14s var(--erj-ease-fast);
}

.donut-track-lg {
  fill: none;
  stroke: var(--erj-border-subtle);
  stroke-width: 8;
}

.donut-seg-lg {
  fill: none;
  stroke-width: 8;
  stroke-linecap: butt;
  cursor: pointer;
  transition: opacity 0.14s var(--erj-ease-fast);
}

.donut-seg.is-dimmed,
.donut-seg-lg.is-dimmed {
  opacity: 0.24;
}

.ov-donut-center {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  pointer-events: none;
  padding: 0 14px;
}

.ov-donut-center strong {
  font-size: 13.5px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--erj-ink-primary);
  line-height: 1.2;
}

.ov-donut-center span {
  margin-top: 2px;
  font-size: 10.5px;
  color: var(--erj-ink-subtle);
}

.ov-legend-list {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ov-legend-row {
  display: grid;
  grid-template-columns: 7px minmax(0, 1fr) auto 42px;
  align-items: center;
  gap: 8px;
  padding: 2px 5px;
  margin: 0 -5px;
  border-radius: var(--erj-radius-xs);
  font-size: 11.5px;
  cursor: pointer;
  transition: opacity 0.12s var(--erj-ease-fast), background-color 0.12s var(--erj-ease-fast);
}

.ov-legend-row.is-active {
  background: var(--erj-bg-hover);
}

.ov-legend-row.is-dimmed {
  opacity: 0.42;
}

.ov-legend-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
}

.ov-legend-name {
  color: var(--erj-ink-primary);
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ov-legend-val {
  color: var(--erj-ink-primary);
  font-weight: 600;
  text-align: right;
}

.ov-legend-share {
  color: var(--erj-ink-muted);
  text-align: right;
}

.ov-legend-empty {
  font-size: 12px;
  color: var(--erj-ink-subtle);
}

/* 项目用量统计 */
.ov-project-body {
  display: grid;
  grid-template-columns: 152px minmax(0, 1fr);
  align-items: center;
  gap: 20px;
}

.ov-project-donut {
  position: relative;
  width: 138px;
  height: 138px;
  margin: 0 auto;
}

.ov-project-donut .ov-donut-center strong {
  font-size: 15.5px;
}

.ov-project-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

.ov-project-card {
  padding: 9px 11px;
  border-radius: 8px;
  border: 1px solid var(--erj-border-subtle);
  background: var(--erj-bg-elevated);
  display: flex;
  flex-direction: column;
  gap: 7px;
  transition: border-color 0.12s var(--erj-ease-fast), opacity 0.12s var(--erj-ease-fast);
}

:root[data-theme='dark'] .ov-project-card {
  border-color: rgba(255, 255, 255, 0.06);
  background: rgba(255, 255, 255, 0.028);
}

.ov-project-card.is-active {
  border-color: var(--erj-border-default);
}

:root[data-theme='dark'] .ov-project-card.is-active {
  border-color: rgba(255, 255, 255, 0.14);
}

.ov-project-card.is-dimmed {
  opacity: 0.45;
}

.ov-project-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.ov-project-identity {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.ov-project-name {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--erj-ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ov-project-share {
  font-size: 11px;
  color: var(--erj-ink-muted);
}

.ov-project-stats {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.ov-project-val {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.ov-project-reqs {
  font-size: 11px;
  color: var(--erj-ink-muted);
}

.ov-project-jump {
  width: 20px;
  height: 20px;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--erj-ink-subtle);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background-color 0.11s var(--erj-ease-fast), color 0.11s var(--erj-ease-fast);
}

.ov-project-jump:hover {
  background: var(--erj-bg-hover);
  color: var(--erj-ink-primary);
}

.ov-project-strip {
  display: grid;
  grid-template-columns: repeat(24, minmax(0, 1fr));
  gap: 3.5px;
}

.ov-proj-slot {
  height: 11px;
  border-radius: 2.5px;
}

.ov-project-axis {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 2px;
  font-size: 10.5px;
  color: var(--erj-ink-subtle);
}

/* 模型数据明细表 */
.ov-model-panel {
  padding-bottom: 6px;
}

.ov-model-table-wrap {
  margin: 0 -14px;
  overflow-x: auto;
}

.ov-model-table {
  width: 100%;
  min-width: 640px;
  border-collapse: collapse;
  font-size: 12px;
}

.ov-model-table th {
  padding: 9px 10px;
  text-align: left;
  font-size: 11.5px;
  font-weight: 500;
  color: #526071;
  border-bottom: 1px solid var(--erj-border-subtle);
  white-space: nowrap;
}

:root[data-theme='dark'] .ov-model-table th {
  color: var(--erj-ink-muted);
  border-bottom-color: rgba(255, 255, 255, 0.07);
}

.ov-model-table th:first-child,
.ov-model-table td:first-child {
  padding-left: 14px;
}

.ov-model-table th:last-child,
.ov-model-table td:last-child {
  padding-right: 14px;
}

.ov-model-table td {
  padding: 10px 10px;
  border-bottom: 1px solid var(--erj-border-subtle);
  color: var(--erj-ink-primary);
  vertical-align: middle;
}

:root[data-theme='dark'] .ov-model-table td {
  border-bottom-color: rgba(255, 255, 255, 0.055);
}

.ov-model-table tbody tr:last-child td {
  border-bottom: none;
}

.ov-model-table tbody tr:hover td {
  background: var(--erj-bg-hover);
}

.is-num {
  text-align: right !important;
  white-space: nowrap;
}

.col-model-name {
  white-space: nowrap;
}

.ov-model-cell {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.ov-model-label {
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.ov-retry-chip {
  padding: 1px 6px;
  border-radius: 4px;
  border: 1px solid var(--erj-border-subtle);
  background: var(--erj-bg-hover);
  font-size: 10.5px;
  color: var(--erj-ink-muted);
}

/* 提升特异性以覆盖 .ov-model-table td 默认文字色，确保缓存命中绿高亮生效 */
.ov-model-table td.ov-cell-hit {
  color: var(--erj-mint-ink);
  font-weight: 600;
}

.ov-model-table td.ov-cell-secondary {
  color: var(--erj-ink-secondary);
}

.ov-model-table td.ov-cell-muted {
  color: var(--erj-ink-subtle);
}

@media (max-width: 680px) {
  .ov-kpi-grid,
  .ov-donut-grid,
  .ov-project-body {
    grid-template-columns: 1fr;
  }

  .ov-heat-legend {
    display: none;
  }

  .ov-health-row {
    grid-template-columns: minmax(90px, 120px) minmax(0, 1fr) 44px;
  }
}
</style>
