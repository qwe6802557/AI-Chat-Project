import { computed, nextTick, onBeforeUnmount, onMounted, provide, reactive, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { MarkerType, useVueFlow, type Edge, type Node } from '@vue-flow/core'
import {
  getTraceDetail,
  getTraceList,
  getTraceStats,
  type AgentSpanItem,
  type AgentTraceItem,
  type TraceStatsSummary,
} from '@/api/trace'
import { getWorkflowDetail, type DagNodeRuntimeStatus } from '@/api/workflow'
import {
  DONUT_CIRCUMFERENCE,
  computeLatencyHistogramBars,
  computeTokenUsageSeries,
  computeTraceVolumeSeries,
  layoutReplayGraphLR,
  mapSpanTypeToNodeType,
  type TraceFilterState,
  type TraceObservabilityPanelProps,
} from './TraceObservabilityPanel.types'

/**
 * 链路可观测面板状态管理、KPI 遥测聚合与只读拓扑回放逻辑
 */
export function useTraceObservabilityPanel(props: TraceObservabilityPanelProps) {
  const { fitView } = useVueFlow({ id: 'trace-replay-flow' })
  const replayContainerRef = ref<HTMLElement | null>(null)
  let replayResizeObserver: ResizeObserver | null = null

  const filters = reactive<TraceFilterState>({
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

  const successDonutOffset = computed(() => {
    const pct = Math.min(100, Math.max(0, stats.value?.successRate ?? 0))
    return Number((DONUT_CIRCUMFERENCE * (1 - pct / 100)).toFixed(2))
  })

  const traceVolumeSeries = computed(() => computeTraceVolumeSeries(traces.value))
  const latencyHistogramBars = computed(() => computeLatencyHistogramBars(traces.value))
  const tokenUsageSeries = computed(() => computeTokenUsageSeries(traces.value))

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

    // 按时间序横向排布执行拓扑，保证紧凑回放画布清晰舒展
    const orderedSpans = [...spans].sort(
      (a, b) => Number(a.startedAt || 0) - Number(b.startedAt || 0),
    )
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

  const clearTraceIdFilter = () => {
    filters.traceId = ''
    handleFilterChange()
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
  watch(replayContainerRef, (el) => {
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
  })

  onMounted(() => {
    void loadAll()
  })

  onBeforeUnmount(() => {
    replayResizeObserver?.disconnect()
    replayResizeObserver = null
  })

  return {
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
  }
}
