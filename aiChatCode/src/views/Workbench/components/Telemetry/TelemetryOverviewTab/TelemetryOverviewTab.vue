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
import { Activity, ArrowLeftRight, Coins, ExternalLink, Layers } from 'lucide-vue-next'
import TelemetrySelect from '../TelemetrySelect.vue'
import { useTelemetryOverviewTab } from './TelemetryOverviewTab'

const {
  TELEMETRY_TIME_RANGE_OPTIONS,
  TELEMETRY_SOURCE_OPTIONS,
  METRIC_OPTIONS,
  MATRIX_ROWS,
  reqSparkGradId,
  tokSparkGradId,
  crdSparkGradId,
  telemetryStore,
  hoveredTokenModel,
  hoveredCreditModel,
  hoveredProjectKey,
  summary,
  heatmapBuckets,
  modelHealth,
  projectStats,
  modelStats,
  windowSummaryText,
  overallSuccessRateText,
  requestLinePoints,
  requestAreaPoints,
  tokenLinePoints,
  tokenAreaPoints,
  creditLinePoints,
  creditAreaPoints,
  heatmapGridStyle,
  heatmapAxisLabels,
  tokenDonutSegments,
  creditDonutSegments,
  projectMetricLabel,
  projectTotalDisplay,
  sortedProjectItems,
  projectDonutSegments,
  projectAxisLabels,
  formatShortModelId,
  formatHealthRate,
  heatCellLevelClass,
  formatHeatTooltip,
  getEmptySlotCount,
  slotLabel,
  getModelColor,
  formatProjectMetricValue,
  projectSlotLevelClass,
  formatCreditNumber,
  formatDurationCompact,
  formatTokensCompact,
} = useTelemetryOverviewTab()
</script>

<style scoped lang="scss" src="./TelemetryOverviewTab.scss"></style>
