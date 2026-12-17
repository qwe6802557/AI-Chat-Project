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
import { computed, nextTick, onBeforeUnmount, onMounted, provide, reactive, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { Activity, Copy, RefreshCw, Search, X } from 'lucide-vue-next'
import { MarkerType, VueFlow, useVueFlow, type Edge, type Node } from '@vue-flow/core'
import MiniSparkline from '@/components/common/MiniSparkline.vue'
import TraceReplayNode from './TraceReplayNode.vue'
import TraceWaterfallView from './TraceWaterfallView.vue'
import {
  getTraceDetail,
  getTraceList,
  getTraceStats,
  type AgentSpanItem,
  type AgentTraceItem,
  type AgentTraceSource,
  type AgentTraceStatus,
  type TraceStatsSummary,
} from '@/api/trace'
import {
  getWorkflowDetail,
  type DagNodeRuntimeStatus,
  type DagNodeType,
} from '@/api/workflow'

const props = defineProps<{
  initialTraceId?: string
}>()

const { fitView } = useVueFlow({ id: 'trace-replay-flow' })
const replayContainerRef = ref<HTMLElement | null>(null)
let replayResizeObserver: ResizeObserver | null = null

const filters = reactive<{
  source: AgentTraceSource | ''
  status: AgentTraceStatus | ''
  days: number
  traceId: string
}>({
  source: '',
  status: '',
  days: 7,
  traceId: '',
})

const stats = ref<TraceStatsSummary | null>(null)
const traces = ref<AgentTraceItem[]>([])
const loadingList = ref(false)
const loadingDetail = ref(false)

const selectedTrace = ref<AgentTraceItem | null>(null)
const selectedSpans = ref<AgentSpanItem[]>([])
const highlightedNodeId = ref<string | null>(null)

const replayNodes = ref<Node[]>([])
const replayEdges = ref<Edge[]>([])
const replayStatusMap = ref<Record<string, DagNodeRuntimeStatus>>({})
const replayDurationMap = ref<Record<string, number>>({})
const replayErrorMap = ref<Record<string, string>>({})

provide('dagRuntimeState', {
  statusMap: replayStatusMap,
  durationMap: replayDurationMap,
  errorMap: replayErrorMap,
})
provide('traceReplayHighlightId', highlightedNodeId)

const DONUT_CIRCUMFERENCE = 2 * Math.PI * 13.5

const successDonutOffset = computed(() => {
  const pct = Math.min(100, Math.max(0, stats.value?.successRate ?? 0))
  return Number((DONUT_CIRCUMFERENCE * (1 - pct / 100)).toFixed(2))
})

// 按时间序将当前窗口内的 Trace 分 8 桶，用于顶部链路数量 Sparkline
const traceVolumeSeries = computed<number[]>(() => {
  const list = traces.value
  if (list.length === 0) return [1, 1, 1, 1, 1, 1, 1, 1]
  const sorted = [...list].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  )
  const buckets = new Array<number>(8).fill(0)
  const firstTs = new Date(sorted[0]!.createdAt).getTime()
  const lastTs = new Date(sorted[sorted.length - 1]!.createdAt).getTime()
  const span = Math.max(1, lastTs - firstTs)
  sorted.forEach((item, idx) => {
    const bucketIdx =
      lastTs === firstTs
        ? Math.min(7, Math.floor((idx * 8) / sorted.length))
        : Math.min(7, Math.floor(((new Date(item.createdAt).getTime() - firstTs) / span) * 7.99))
    buckets[bucketIdx] = (buckets[bucketIdx] || 0) + 1
  })
  return buckets
})

// 基于对数分桶与对数柱高生成 9 柱延迟 Histogram，避免极端慢请求压扁其余柱体
const latencyHistogramBars = computed<Array<{ height: number; fill: string }>>(() => {
  const list = traces.value
  if (list.length === 0) {
    return Array.from({ length: 9 }, () => ({ height: 5, fill: '#E5ECF6' }))
  }
  const logDurations = list.map((t) => Math.log1p(Math.max(1, Number(t.durationMs || 0))))
  const minD = Math.min(...logDurations)
  const maxD = Math.max(...logDurations)
  const counts = new Array<number>(9).fill(0)
  if (maxD === minD) {
    counts[4] = logDurations.length
  } else {
    for (const d of logDurations) {
      const idx = Math.min(8, Math.floor(((d - minD) / (maxD - minD)) * 8.99))
      counts[idx] = (counts[idx] || 0) + 1
    }
  }
  const maxLogCount = Math.max(Math.log1p(1), ...counts.map((c) => Math.log1p(c)))
  return counts.map((count) => {
    const ratio = count === 0 ? 0 : Math.log1p(count) / maxLogCount
    const height = count === 0 ? 5 : Math.max(8, Math.round(ratio * 32))
    const fill =
      count === 0 ? '#E5ECF6' : ratio >= 0.78 ? '#7FA8F0' : ratio >= 0.45 ? '#9EBDF3' : '#BACFF5'
    return { height, fill }
  })
})

// 按时间序生成 Token 消耗折线序列
const tokenUsageSeries = computed<number[]>(() => {
  const list = traces.value
  if (list.length === 0) return [1, 1, 1, 1, 1, 1, 1, 1]
  const sorted = [...list]
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
    .slice(-12)
  const series = sorted.map((t) => (t.totalPromptTokens || 0) + (t.totalCompletionTokens || 0))
  return series.length >= 2 ? series : [0, series[0] ?? 0]
})

const clearTraceIdFilter = () => {
  filters.traceId = ''
  handleFilterChange()
}

const getSourceText = (source: AgentTraceSource) => {
  switch (source) {
    case 'web_chat':
      return 'Web对话'
    case 'workflow_chat':
      return '工作流对话'
    case 'workflow_debug':
      return '画板调试'
    case 'channel':
      return '接入通道'
    case 'api_gateway':
      return 'API 网关'
    default:
      return source
  }
}

const getStatusText = (status: AgentTraceStatus) => {
  switch (status) {
    case 'completed':
      return '执行完成'
    case 'failed':
      return '执行失败'
    case 'aborted':
      return '已中止'
    case 'running':
      return '运行中'
    default:
      return status
  }
}

const mapSpanTypeToNodeType = (spanType: AgentSpanItem['spanType']): DagNodeType => {
  switch (spanType) {
    case 'rag':
      return 'rag'
    case 'tool':
      return 'tool'
    case 'workflow':
    case 'channel_dispatch':
      return 'start'
    default:
      return 'agent'
  }
}

// 将工作流拓扑按分层横向（LR）自动重排，确保 170px 矮回放画布清晰可读
const layoutReplayGraphLR = (
  rawNodes: Array<{ id: string }>,
  rawEdges: Array<{ source: string; target: string }>,
): Map<string, { x: number; y: number }> => {
  const inDegree = new Map<string, number>()
  const adj = new Map<string, string[]>()
  for (const n of rawNodes) {
    inDegree.set(n.id, 0)
    adj.set(n.id, [])
  }
  for (const e of rawEdges) {
    if (adj.has(e.source) && inDegree.has(e.target)) {
      adj.get(e.source)!.push(e.target)
      inDegree.set(e.target, (inDegree.get(e.target) || 0) + 1)
    }
  }

  const rankMap = new Map<string, number>()
  const queue: string[] = []
  for (const n of rawNodes) {
    if ((inDegree.get(n.id) || 0) === 0) {
      rankMap.set(n.id, 0)
      queue.push(n.id)
    }
  }
  while (queue.length > 0) {
    const cur = queue.shift()!
    const curRank = rankMap.get(cur) || 0
    for (const next of adj.get(cur) || []) {
      rankMap.set(next, Math.max(rankMap.get(next) || 0, curRank + 1))
      const deg = (inDegree.get(next) || 1) - 1
      inDegree.set(next, deg)
      if (deg === 0) queue.push(next)
    }
  }

  // 未参与连线的孤立节点单独排到最末列之后，避免挤压主干垂直高度
  const connectedMaxRank = Math.max(0, ...Array.from(rankMap.values()))
  let orphanRank = connectedMaxRank + 1
  for (const n of rawNodes) {
    if (!rankMap.has(n.id)) {
      rankMap.set(n.id, orphanRank++)
    }
  }

  const columns = new Map<number, string[]>()
  for (const n of rawNodes) {
    const r = rankMap.get(n.id) || 0
    const list = columns.get(r) || []
    list.push(n.id)
    columns.set(r, list)
  }

  const posMap = new Map<string, { x: number; y: number }>()
  for (const [col, ids] of columns.entries()) {
    const rowStep = 74
    const totalH = (ids.length - 1) * rowStep
    ids.forEach((id, rowIdx) => {
      posMap.set(id, {
        x: 24 + col * 196,
        y: Math.round(46 - totalH / 2 + rowIdx * rowStep),
      })
    })
  }
  return posMap
}

const buildReplayTopology = async (trace: AgentTraceItem, spans: AgentSpanItem[]) => {
  const statusMap: Record<string, DagNodeRuntimeStatus> = {}
  const durationMap: Record<string, number> = {}
  const errorMap: Record<string, string> = {}

  for (const s of spans) {
    const key = s.nodeId || s.spanId
    statusMap[key] = s.status
    durationMap[key] = s.durationMs
    if (s.status === 'failed' && s.outputSummary) {
      errorMap[key] = s.outputSummary
    }
  }
  replayStatusMap.value = statusMap
  replayDurationMap.value = durationMap
  replayErrorMap.value = errorMap

  if (trace.workflowId) {
    try {
      const wfRes = await getWorkflowDetail(trace.workflowId)
      const graph = wfRes.data?.publishedGraph || wfRes.data?.draftGraph
      if (graph && graph.nodes?.length > 0) {
        const edgeList = graph.edges || []
        const posMap = layoutReplayGraphLR(graph.nodes, edgeList)
        replayNodes.value = graph.nodes.map((n) => ({
          id: n.id,
          type: n.type,
          position: posMap.get(n.id) || n.position,
          data: { ...n.data },
        }))
        replayEdges.value = edgeList.map((e) => ({
          id: e.id,
          source: e.source,
          target: e.target,
          sourceHandle: e.sourceHandle || undefined,
          targetHandle: e.targetHandle || undefined,
          markerEnd: {
            type: MarkerType.ArrowClosed,
            color:
              statusMap[e.source] === 'skipped' || statusMap[e.target] === 'skipped'
                ? '#cbd5e1'
                : '#94a3b8',
          },
          style: {
            stroke:
              statusMap[e.source] === 'skipped' || statusMap[e.target] === 'skipped'
                ? '#cbd5e1'
                : '#94a3b8',
            strokeWidth: 1.5,
          },
        }))
        await nextTick()
        void fitView({ padding: 0.22, maxZoom: 1 })
        return
      }
    } catch {
      // 关联工作流可能已被删除，降级走 Span 合成拓扑
    }
  }

  // 按时间序横向排布执行拓扑，保证 170px 紧凑回放画布清晰舒展
  const orderedSpans = [...spans].sort((a, b) => Number(a.startedAt || 0) - Number(b.startedAt || 0))
  const nodes: Node[] = []
  const edges: Edge[] = []
  const spanIdSet = new Set(orderedSpans.map((s) => s.spanId))

  orderedSpans.forEach((s, idx) => {
    const row = idx >= 6 ? 1 : 0
    const col = idx >= 6 ? idx - 6 : idx
    nodes.push({
      id: s.spanId,
      type: mapSpanTypeToNodeType(s.spanType),
      position: { x: 24 + col * 204, y: row === 0 ? 48 : 124 },
      data: {
        label: s.name,
        modelId: s.modelId || undefined,
      },
    })

    const prevSpan = idx > 0 ? orderedSpans[idx - 1] : null
    const edgeSource =
      s.parentSpanId && spanIdSet.has(s.parentSpanId) && orderedSpans.length <= 4
        ? s.parentSpanId
        : prevSpan?.spanId
    if (edgeSource && edgeSource !== s.spanId) {
      const edgeColor = s.status === 'failed' ? '#ef4444' : '#94a3b8'
      edges.push({
        id: `e-${edgeSource}-${s.spanId}`,
        source: edgeSource,
        target: s.spanId,
        markerEnd: { type: MarkerType.ArrowClosed, color: edgeColor },
        style: { stroke: edgeColor, strokeWidth: 1.6 },
      })
    }
  })

  replayNodes.value = nodes
  replayEdges.value = edges
  await nextTick()
  void fitView({ padding: 0.22, maxZoom: 1 })
}

const selectTrace = async (traceId: string) => {
  try {
    loadingDetail.value = true
    highlightedNodeId.value = null
    const res = await getTraceDetail(traceId)
    if (res.data) {
      selectedTrace.value = res.data.trace
      selectedSpans.value = res.data.spans || []
      await buildReplayTopology(res.data.trace, res.data.spans || [])
    }
  } catch (err: unknown) {
    message.error(err instanceof Error && err.message ? err.message : '加载 Trace 详情失败')
  } finally {
    loadingDetail.value = false
  }
}

const loadAll = async () => {
  try {
    loadingList.value = true
    const [statsRes, listRes] = await Promise.all([
      getTraceStats({
        source: filters.source || undefined,
        days: filters.days,
      }),
      getTraceList({
        source: filters.source || undefined,
        status: filters.status || undefined,
        days: filters.days,
        traceId: filters.traceId.trim() || undefined,
        pageSize: 30,
      }),
    ])
    stats.value = statsRes.data || null
    traces.value = listRes.data?.items || []

    const targetTraceId =
      props.initialTraceId && props.initialTraceId.trim()
        ? props.initialTraceId.trim()
        : traces.value[0]?.traceId

    if (targetTraceId) {
      await selectTrace(targetTraceId)
    } else {
      selectedTrace.value = null
      selectedSpans.value = []
    }
  } catch (err: unknown) {
    message.error(err instanceof Error && err.message ? err.message : '加载可观测数据失败')
  } finally {
    loadingList.value = false
  }
}

const handleFilterChange = () => {
  void loadAll()
}

const handleReplayNodeClick = ({ node }: { node: Node }) => {
  highlightedNodeId.value = node.id
}

const handleSelectNodeFromWaterfall = (nodeId: string | null) => {
  highlightedNodeId.value = nodeId
}

const copyTraceId = async (traceId: string) => {
  try {
    await navigator.clipboard.writeText(traceId)
    message.success('已复制 Trace ID')
  } catch {
    message.info(traceId)
  }
}

watch(
  () => props.initialTraceId,
  (nextId) => {
    if (nextId && nextId.trim()) {
      void selectTrace(nextId.trim())
    }
  },
)

// 监听拓扑回放容器尺寸变化，确保宽屏伸缩或切换视图时自动居中适配
watch(
  replayContainerRef,
  (el) => {
    replayResizeObserver?.disconnect()
    replayResizeObserver = null
    if (el && typeof ResizeObserver !== 'undefined') {
      replayResizeObserver = new ResizeObserver(() => {
        if (replayNodes.value.length > 0) {
          void fitView({ padding: 0.22, maxZoom: 1 })
        }
      })
      replayResizeObserver.observe(el)
    }
  },
)

onMounted(() => {
  void loadAll()
})

onBeforeUnmount(() => {
  replayResizeObserver?.disconnect()
  replayResizeObserver = null
})
</script>

<style scoped>
@keyframes trace-spin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}

.is-spinning {
  animation: trace-spin 0.9s linear infinite;
}

.trace-hub {
  --trace-grid-gap: 20px;
  display: flex;
  flex-direction: column;
  gap: 16px;
  flex: 1;
  height: 100%;
  min-height: 0;
  font-family: var(--erj-font-body);
}

.kpi-strip {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--trace-grid-gap);
  flex-shrink: 0;
}

.kpi-card {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
  height: 104px;
  padding: 20px 24px;
  box-sizing: border-box;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 14px;
  box-shadow: 0 2px 6px rgba(15, 23, 42, 0.025), 0 8px 24px -6px rgba(15, 23, 42, 0.045);
}

.kpi-copy {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

.kpi-label {
  font-size: 13px;
  font-weight: 500;
  color: var(--erj-ink-muted);
}

.kpi-value {
  font-size: clamp(22px, 1.5vw, 26px);
  font-weight: 700;
  letter-spacing: -0.025em;
  color: #0f172a;
  font-family: var(--erj-font-display);
  font-variant-numeric: tabular-nums;
  line-height: 1.15;
  white-space: nowrap;
}

.kpi-value.is-success {
  color: #059669;
}

.kpi-value.is-compact {
  font-size: clamp(20px, 1.38vw, 24px);
}

.kpi-slash {
  margin: 0 5px;
  color: #94a3b8;
  font-weight: 600;
}

.kpi-unit {
  font-size: 13px;
  font-weight: 600;
  color: #334155;
  margin-left: 4px;
}

.kpi-visual {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: flex-end;
}

.kpi-donut-svg,
.kpi-hist-svg {
  display: block;
}

.filter-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  flex-shrink: 0;
}

.filter-controls {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.ceramic-filter-select :deep(.ant-select-selector) {
  height: 36px !important;
  border-radius: 9px !important;
  border-color: #d8e1ee !important;
  background: #ffffff !important;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
  align-items: center;
}

.ceramic-filter-select :deep(.ant-select-selection-item) {
  line-height: 34px !important;
  font-size: 13px;
}

.trace-search-shell {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 256px;
  height: 36px;
  padding: 0 11px;
  border-radius: 9px;
  border: 1px solid #d8e1ee;
  background: #ffffff;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.trace-search-shell:focus-within {
  border-color: var(--erj-accent);
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.1);
}

.trace-search-icon {
  color: var(--erj-ink-subtle);
  flex-shrink: 0;
}

.trace-search-input {
  flex: 1;
  min-width: 0;
  border: none;
  outline: none;
  background: transparent;
  font-size: 13px;
  color: var(--erj-ink-primary);
}

.trace-search-input::placeholder {
  color: var(--erj-ink-subtle);
}

.trace-search-clear {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border: none;
  background: transparent;
  color: var(--erj-ink-subtle);
  cursor: pointer;
  border-radius: 50%;
}

.trace-search-clear:hover {
  background: #f1f5f9;
  color: var(--erj-ink-primary);
}

.refresh-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 36px;
  padding: 0 15px;
  border-radius: 9px;
  border: 1px solid #d8e1ee;
  background: #ffffff;
  color: var(--erj-ink-primary);
  font-size: 13px;
  font-weight: 600;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
  cursor: pointer;
  transition: border-color 0.16s ease, color 0.16s ease, box-shadow 0.16s ease;
}

.refresh-btn:hover:not(:disabled) {
  border-color: #94a3b8;
  color: var(--erj-accent);
  box-shadow: 0 2px 6px rgba(15, 23, 42, 0.05);
}

.refresh-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

/* 与顶部 4 列 KPI 共享列宽公式与列距，锁死 1:3 竖向中缝零错位并撑满全屏剩余高度 */
.trace-split-body {
  display: grid;
  grid-template-columns: calc((100% - var(--trace-grid-gap) * 3) / 4) minmax(0, 1fr);
  gap: var(--trace-grid-gap);
  flex: 1;
  min-height: 0;
  align-items: stretch;
}

.trace-list-pane {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 14px;
  box-shadow: 0 2px 6px rgba(15, 23, 42, 0.025), 0 8px 24px -6px rgba(15, 23, 42, 0.045);
  overflow: hidden;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}

.list-pane-header {
  display: flex;
  align-items: center;
  padding: 18px 18px 8px;
  box-sizing: border-box;
  font-family: var(--erj-font-display);
  font-size: 14.5px;
  font-weight: 700;
  color: var(--erj-ink-primary);
  flex-shrink: 0;
}

.skeleton-list {
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.trace-skeleton-row {
  height: 76px;
  border-radius: 10px;
  background: #eef2f7;
  animation: to-pulse 1.4s infinite ease-in-out;
}

@keyframes to-pulse {
  0%, 100% { opacity: 0.45; }
  50% { opacity: 0.9; }
}

.empty-icon-badge {
  width: 46px;
  height: 46px;
  border-radius: 12px;
  background: #f1f5f9;
  border: 1px solid #e2e8f0;
  color: var(--erj-ink-subtle);
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.trace-empty-box {
  flex: 1;
  padding: 48px 16px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  text-align: center;
  color: var(--erj-ink-muted);
  font-size: 13px;
}

.trace-empty-box p {
  margin: 0;
}

.trace-cards {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 6px 14px 14px;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: rgba(148, 163, 184, 0.38) transparent;
}

.trace-cards::-webkit-scrollbar {
  width: 5px;
}

.trace-cards::-webkit-scrollbar-button {
  display: none;
}

.trace-cards::-webkit-scrollbar-thumb {
  background: rgba(148, 163, 184, 0.38);
  border-radius: 9999px;
}

.trace-row-card {
  padding: 11px 14px;
  border-radius: 10px;
  border: 1px solid #e6ecf4;
  background: #ffffff;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 4px;
  transition: background-color 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease;
}

.trace-row-card:hover {
  border-color: #cbd5e1;
  background: #f8fafc;
}

.trace-row-card.active {
  background: #f2f7ff;
  border-color: #c9dcf8;
  box-shadow: inset 3.5px 0 0 #2563eb;
}

.trace-row-status-line {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.trace-status-label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  font-weight: 600;
  color: var(--erj-ink-secondary);
  flex-shrink: 0;
}

.trace-status-label.completed {
  color: var(--erj-mint);
}

.trace-status-label.failed,
.trace-status-label.aborted {
  color: var(--erj-coral);
}

.trace-status-label.running {
  color: var(--erj-accent);
}

.trace-status-dot {
  width: 6.5px;
  height: 6.5px;
  border-radius: 50%;
  flex-shrink: 0;
  background: var(--erj-ink-subtle);
}

.trace-status-dot.completed {
  background: var(--erj-mint-bright);
}

.trace-status-dot.failed,
.trace-status-dot.aborted {
  background: var(--erj-coral);
}

.trace-status-dot.running {
  background: var(--erj-accent);
}

.meta-dot {
  color: #cbd5e1;
  flex-shrink: 0;
}

.trace-title {
  font-family: var(--erj-font-display);
  font-size: 13.5px;
  font-weight: 700;
  color: var(--erj-ink-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.trace-row-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 11.5px;
  color: var(--erj-ink-muted);
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
}

.mono-id {
  font-size: 11.5px;
  color: var(--erj-ink-muted);
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.trace-detail-pane {
  min-width: 0;
  height: 100%;
  min-height: 0;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 14px;
  box-shadow: 0 2px 6px rgba(15, 23, 42, 0.025), 0 8px 24px -6px rgba(15, 23, 42, 0.045);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.detail-loading,
.detail-empty {
  flex: 1;
  min-height: 480px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 40px 24px;
  text-align: center;
}

.detail-empty-title {
  margin: 4px 0 0;
  font-family: var(--erj-font-display);
  font-size: 14.5px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.detail-empty-sub {
  margin: 0;
  font-size: 12.5px;
  color: var(--erj-ink-muted);
}

.detail-summary-header {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 8px;
  min-height: 58px;
  padding: 12px 24px;
  box-sizing: border-box;
  border-bottom: 1px solid #eaeff5;
  flex-shrink: 0;
}

.header-top-line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.header-id-group {
  display: flex;
  align-items: center;
  gap: 8px;
}

.status-pill {
  font-size: 11.5px;
  font-weight: 600;
  padding: 2px 9px;
  border-radius: var(--erj-radius-full);
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-secondary);
}

.status-pill.completed {
  background: #dcfce7;
  color: #059669;
}

.status-pill.failed,
.status-pill.aborted {
  background: var(--erj-coral-soft);
  color: var(--erj-error);
  border: 1px solid #fecaca;
}

.detail-trace-id {
  font-size: 13px;
  font-weight: 600;
  color: var(--erj-ink-primary);
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
}

.copy-id-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border: 1px solid #dce3ec;
  background: #ffffff;
  border-radius: 6px;
  padding: 3px 9px;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--erj-ink-secondary);
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
  cursor: pointer;
  transition: all 0.14s ease;
}

.copy-id-btn:hover {
  border-color: var(--erj-accent-border);
  color: var(--erj-accent);
  background: var(--erj-accent-soft);
}

.header-metrics {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 12px;
  color: var(--erj-ink-muted);
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
}

.header-metrics strong {
  color: var(--erj-ink-primary);
  font-weight: 600;
}

.metric-sep {
  color: #cbd5e1;
}

.trace-error-banner {
  padding: 8px 12px;
  border-radius: var(--erj-radius-md);
  background: var(--erj-coral-soft);
  border: 1px solid #fecaca;
  color: var(--erj-error);
  font-size: 12px;
}

.topology-replay-box {
  position: relative;
  border-bottom: 1px solid #eaeff5;
  background: #f8fafd;
  flex-shrink: 0;
}

.clear-filter-pill {
  position: absolute;
  top: 10px;
  right: 14px;
  z-index: 6;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid var(--erj-accent-border);
  background: rgba(255, 255, 255, 0.94);
  color: var(--erj-accent);
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
  box-shadow: var(--erj-shadow-subtle);
}

.replay-flow-container {
  height: 138px;
  background: #f8fafd;
}

.waterfall-section {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: rgba(148, 163, 184, 0.38) transparent;
  padding: 16px 24px 18px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.waterfall-section::-webkit-scrollbar {
  width: 5px;
}

.waterfall-section::-webkit-scrollbar-button {
  display: none;
}

.waterfall-section::-webkit-scrollbar-thumb {
  background: rgba(148, 163, 184, 0.38);
  border-radius: 9999px;
}

.waterfall-section-title {
  font-family: var(--erj-font-display);
  font-size: 15px;
  font-weight: 700;
  color: var(--erj-ink-primary);
}

.font-mono {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
}

@media (max-width: 1100px) {
  .trace-hub {
    height: auto;
  }

  .kpi-strip {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .trace-split-body {
    grid-template-columns: minmax(0, 1fr);
  }

  .trace-list-pane {
    height: auto;
    max-height: 280px;
  }

  .trace-detail-pane {
    height: auto;
    min-height: 480px;
  }
}
</style>
