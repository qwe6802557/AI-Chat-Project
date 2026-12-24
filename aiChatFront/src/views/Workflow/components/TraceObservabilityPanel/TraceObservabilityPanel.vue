<template>
  <div class="trace-hub">
    <!-- 顶部真实聚合遥测 KPI + 微图表 -->
    <div class="kpi-strip">
      <div class="kpi-card">
        <div class="kpi-copy">
          <span class="kpi-label">追踪链路总数</span>
          <span class="kpi-value">{{ (stats?.totalTraces ?? 0).toLocaleString() }}</span>
        </div>
        <div class="kpi-visual">
          <MiniSparkline
            :values="traceVolumeSeries"
            :width="88"
            :height="38"
            stroke-start="#3B82F6"
            stroke-end="#1D4ED8"
            :stroke-width="2.2"
            :show-dots="false"
            :show-area="true"
            aria-label="追踪链路数量趋势"
          />
        </div>
      </div>

      <div class="kpi-card">
        <div class="kpi-copy">
          <span class="kpi-label">执行成功率</span>
          <span class="kpi-value is-success">{{ (stats?.successRate ?? 0).toFixed(1) }}%</span>
        </div>
        <div class="kpi-visual">
          <svg width="36" height="36" viewBox="0 0 36 36" class="kpi-donut-svg" role="img" aria-label="执行成功率占比">
            <circle
              cx="18"
              cy="18"
              r="13.5"
              fill="none"
              stroke="#E2E8F0"
              stroke-width="4"
            />
            <circle
              cx="18"
              cy="18"
              r="13.5"
              fill="none"
              stroke="#059669"
              stroke-width="4"
              stroke-linecap="round"
              :stroke-dasharray="DONUT_CIRCUMFERENCE"
              :stroke-dashoffset="successDonutOffset"
              transform="rotate(-90 18 18)"
            />
          </svg>
        </div>
      </div>

      <div class="kpi-card">
        <div class="kpi-copy">
          <span class="kpi-label">P95 链路耗时</span>
          <span class="kpi-value">{{ (stats?.p95DurationMs ?? 0).toLocaleString() }}<span class="kpi-unit">ms</span></span>
        </div>
        <div class="kpi-visual">
          <svg width="88" height="38" viewBox="0 0 88 38" class="kpi-hist-svg" role="img" aria-label="链路延迟分布">
            <rect
              v-for="(bar, idx) in latencyHistogramBars"
              :key="idx"
              :x="4 + idx * 9"
              :y="36 - bar.height"
              width="5.5"
              :height="bar.height"
              rx="2"
              :fill="bar.fill"
            />
          </svg>
        </div>
      </div>

      <div class="kpi-card">
        <div class="kpi-copy">
          <span class="kpi-label">累计消耗 Token / 积分</span>
          <span class="kpi-value is-compact">
            {{ (stats?.totalTokens ?? 0).toLocaleString() }}<span class="kpi-slash">/</span>{{ (stats?.totalCredits ?? 0).toLocaleString() }}<span class="kpi-unit">积分</span>
          </span>
        </div>
        <div class="kpi-visual">
          <MiniSparkline
            :values="tokenUsageSeries"
            :width="88"
            :height="38"
            stroke-start="#BDD4F7"
            stroke-end="#93B4EB"
            :stroke-width="2"
            :show-dots="false"
            :show-area="true"
            aria-label="Token 消耗趋势"
          />
        </div>
      </div>
    </div>

    <!-- 统一 36px 白瓷微浮雕过滤工具条 -->
    <div class="filter-bar">
      <div class="filter-controls">
        <a-select
          v-model:value="filters.source"
          class="ceramic-filter-select"
          style="width: 112px"
          @change="handleFilterChange"
        >
          <a-select-option value="">全部来源</a-select-option>
          <a-select-option value="web_chat">Web 对话</a-select-option>
          <a-select-option value="workflow_chat">工作流对话</a-select-option>
          <a-select-option value="workflow_debug">工作流调试</a-select-option>
          <a-select-option value="channel">外部接入通道</a-select-option>
          <a-select-option value="api_gateway">API 网关</a-select-option>
        </a-select>

        <a-select
          v-model:value="filters.status"
          class="ceramic-filter-select"
          style="width: 108px"
          @change="handleFilterChange"
        >
          <a-select-option value="">全部状态</a-select-option>
          <a-select-option value="completed">已完成</a-select-option>
          <a-select-option value="failed">异常失败</a-select-option>
          <a-select-option value="aborted">已中止</a-select-option>
          <a-select-option value="running">运行中</a-select-option>
        </a-select>

        <a-select
          v-model:value="filters.days"
          class="ceramic-filter-select"
          style="width: 104px"
          @change="handleFilterChange"
        >
          <a-select-option :value="1">近 24 小时</a-select-option>
          <a-select-option :value="7">近 7 天</a-select-option>
          <a-select-option :value="30">近 30 天</a-select-option>
        </a-select>

        <div class="trace-search-shell">
          <Search :size="14" :stroke-width="1.8" class="trace-search-icon" />
          <input
            v-model="filters.traceId"
            type="text"
            class="trace-search-input"
            placeholder="按 Trace ID 检索..."
            aria-label="按 Trace ID 检索"
            @keydown.enter="handleFilterChange"
            @change="handleFilterChange"
          />
          <button
            v-if="filters.traceId"
            type="button"
            class="trace-search-clear"
            title="清空检索"
            @click="clearTraceIdFilter"
          >
            <X :size="13" :stroke-width="2" />
          </button>
        </div>
      </div>

      <button type="button" class="refresh-btn" :disabled="loadingList" @click="loadAll">
        <RefreshCw :size="14" :stroke-width="1.9" :class="{ 'is-spinning': loadingList }" />
        <span>刷新数据</span>
      </button>
    </div>

    <!-- 主从列表与详情双栏 -->
    <div class="trace-split-body">
      <aside class="trace-list-pane">
        <div class="list-pane-header">
          <span>链路列表 ({{ traces.length }})</span>
        </div>
        <div v-if="loadingList && traces.length === 0" class="skeleton-list">
          <div v-for="i in 5" :key="i" class="trace-skeleton-row" />
        </div>

        <div v-else-if="traces.length === 0" class="trace-empty-box">
          <div class="empty-icon-badge">
            <Activity :size="20" :stroke-width="1.6" />
          </div>
          <p>暂无匹配的 Trace 追踪记录</p>
        </div>

        <div v-else class="trace-cards">
          <div
            v-for="item in traces"
            :key="item.traceId"
            :class="['trace-row-card', { active: selectedTrace?.traceId === item.traceId }]"
            @click="selectTrace(item.traceId)"
          >
            <div class="trace-row-status-line">
              <span :class="['trace-status-label', item.status]">
                <span :class="['trace-status-dot', item.status]" />
                <span>{{ getStatusText(item.status) }}</span>
              </span>
              <span class="meta-dot">·</span>
              <span class="mono-id" :title="item.traceId">{{ item.traceId }}</span>
            </div>

            <div class="trace-title" :title="item.title || item.traceId">
              {{ item.title || '未命名执行链路' }}
            </div>

            <div class="trace-row-meta">
              <span>{{ item.durationMs.toLocaleString() }} ms</span>
              <span class="meta-dot">·</span>
              <span>{{ getSourceText(item.source) }}</span>
              <span class="meta-dot">·</span>
              <span>{{ (item.totalPromptTokens + item.totalCompletionTokens).toLocaleString() }} tok</span>
            </div>
          </div>
        </div>
      </aside>

      <section class="trace-detail-pane">
        <div v-if="loadingDetail" class="detail-loading">
          <a-spin tip="加载全链路 Span 拓扑与瀑布流..." />
        </div>

        <div v-else-if="!selectedTrace" class="detail-empty">
          <div class="empty-icon-badge">
            <Activity :size="22" :stroke-width="1.5" />
          </div>
          <p class="detail-empty-title">选择左侧任意 Trace 记录查看全链路观测详情</p>
          <p class="detail-empty-sub">支持水平拓扑回放、节点级联过滤与毫秒级 Span 耗时瀑布流</p>
        </div>

        <template v-else>
          <div class="detail-summary-header">
            <div class="header-top-line">
              <div class="header-id-group">
                <span :class="['status-pill', selectedTrace.status]">
                  {{ getStatusText(selectedTrace.status) }}
                </span>
                <span class="detail-trace-id">{{ selectedTrace.traceId }}</span>
                <button type="button" class="copy-id-btn" @click="copyTraceId(selectedTrace.traceId)">
                  <Copy :size="12" :stroke-width="1.9" />
                  <span>复制</span>
                </button>
              </div>
              <div class="header-metrics">
                <span>总耗时 <strong>{{ selectedTrace.durationMs.toLocaleString() }} ms</strong></span>
                <span class="metric-sep">·</span>
                <span>Prompt <strong>{{ selectedTrace.totalPromptTokens.toLocaleString() }}</strong></span>
                <span class="metric-sep">·</span>
                <span>Completion <strong>{{ selectedTrace.totalCompletionTokens.toLocaleString() }}</strong></span>
                <span class="metric-sep">·</span>
                <span>积分 <strong>{{ Number(selectedTrace.totalCredits).toFixed(2) }}</strong></span>
              </div>
            </div>

            <div v-if="selectedTrace.errorSummary" class="trace-error-banner">
              {{ selectedTrace.errorSummary }}
            </div>
          </div>

          <!-- 上半区：紧凑水平 LR 只读拓扑图回放 -->
          <div class="topology-replay-box">
            <button
              v-if="highlightedNodeId"
              type="button"
              class="clear-filter-pill"
              @click="highlightedNodeId = null"
            >
              <X :size="12" :stroke-width="2" />
              <span>清除节点过滤</span>
            </button>
            <div ref="replayContainerRef" class="replay-flow-container">
              <VueFlow
                id="trace-replay-flow"
                v-model:nodes="replayNodes"
                v-model:edges="replayEdges"
                :nodes-draggable="false"
                :nodes-connectable="false"
                :min-zoom="0.45"
                :max-zoom="1"
                fit-view-on-init
                @node-click="handleReplayNodeClick"
              >
                <template #node-start="nodeProps">
                  <TraceReplayNode v-bind="nodeProps" type="start" />
                </template>
                <template #node-agent="nodeProps">
                  <TraceReplayNode v-bind="nodeProps" type="agent" />
                </template>
                <template #node-rag="nodeProps">
                  <TraceReplayNode v-bind="nodeProps" type="rag" />
                </template>
                <template #node-tool="nodeProps">
                  <TraceReplayNode v-bind="nodeProps" type="tool" />
                </template>
                <template #node-condition="nodeProps">
                  <TraceReplayNode v-bind="nodeProps" type="condition" />
                </template>
                <template #node-end="nodeProps">
                  <TraceReplayNode v-bind="nodeProps" type="end" />
                </template>
              </VueFlow>
            </div>
          </div>

          <!-- 下半区：Span 时间瀑布流 -->
          <div class="waterfall-section">
            <div class="waterfall-section-title">Span 耗时瀑布流 (Waterfall)</div>
            <TraceWaterfallView
              :spans="selectedSpans"
              :trace-duration-ms="selectedTrace.durationMs"
              :highlighted-node-id="highlightedNodeId"
              @select-node="handleSelectNodeFromWaterfall"
            />
          </div>
        </template>
      </section>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Activity, Copy, RefreshCw, Search, X } from 'lucide-vue-next'
import { VueFlow } from '@vue-flow/core'
import MiniSparkline from '@/components/common/MiniSparkline.vue'
import TraceReplayNode from '../TraceReplayNode.vue'
import TraceWaterfallView from '../TraceWaterfallView.vue'
import {
  DONUT_CIRCUMFERENCE,
  getTraceSourceText as getSourceText,
  getTraceStatusText as getStatusText,
  type TraceObservabilityPanelProps,
} from './TraceObservabilityPanel.types'
import { useTraceObservabilityPanel } from './TraceObservabilityPanel'

defineOptions({
  name: 'TraceObservabilityPanel',
})

const props = defineProps<TraceObservabilityPanelProps>()

const {
  replayContainerRef,
  filters,
  stats,
  traces,
  loadingList,
  loadingDetail,
  selectedTrace,
  selectedSpans,
  highlightedNodeId,
  replayNodes,
  replayEdges,
  successDonutOffset,
  traceVolumeSeries,
  latencyHistogramBars,
  tokenUsageSeries,
  selectTrace,
  loadAll,
  handleFilterChange,
  clearTraceIdFilter,
  handleReplayNodeClick,
  handleSelectNodeFromWaterfall,
  copyTraceId,
} = useTraceObservabilityPanel(props)
</script>

<style scoped lang="scss" src="./TraceObservabilityPanel.scss"></style>
