import { computed, ref, watch } from 'vue'
import type { AgentSpanItem, AgentSpanType } from '@/api/trace'

/** Trace 瀑布时序图 Props */
export interface TraceWaterfallViewProps {
  spans: AgentSpanItem[]
  traceDurationMs: number
  highlightedNodeId?: string | null
}

/** Trace 瀑布时序图事件发射器 */
export interface TraceWaterfallViewEmit {
  (e: 'select-node', nodeId: string | null): void
}

/** 扁平化后的 Span 渲染行 */
export interface FlattenedSpanRow {
  span: AgentSpanItem
  depth: number
  leftPct: number
  widthPct: number
}

/** 将 Span 类型转换为简短徽章文案 */
export function getTraceSpanBadge(spanType: AgentSpanType): string {
  switch (spanType) {
    case 'workflow':
      return 'FLOW'
    case 'dag_node':
      return 'NODE'
    case 'llm':
      return 'LLM'
    case 'tool':
      return 'TOOL'
    case 'rag':
      return 'RAG'
    case 'memory':
      return 'MEM'
    case 'swarm_handoff':
      return 'SWARM'
    case 'channel_dispatch':
      return 'CHAN'
    default:
      return 'SPAN'
  }
}

/** 去除与左侧类型徽章重复的前缀，完整名称通过 title 保留 */
export function formatTraceSpanName(name: string): string {
  return name.replace(/^(Node|LLM|Flow)\s*·\s*/i, '')
}

/** Trace Span 树状扁平化、比例轴计算与行选中逻辑 */
export function useTraceWaterfallView(
  props: TraceWaterfallViewProps,
  emit: TraceWaterfallViewEmit,
) {
  const selectedSpanId = ref<string | null>(null)

  watch(
    () => props.spans,
    (list) => {
      if (!list.some((s) => s.spanId === selectedSpanId.value)) {
        selectedSpanId.value = null
      }
    },
  )

  const selectedSpan = computed(
    () => props.spans.find((s) => s.spanId === selectedSpanId.value) || null,
  )

  const minStartedAt = computed(() => {
    if (props.spans.length === 0) return 0
    return Math.min(...props.spans.map((s) => Number(s.startedAt || 0)))
  })

  const totalWindowMs = computed(() => {
    if (props.spans.length === 0) return Math.max(1, props.traceDurationMs)
    const origin = minStartedAt.value
    const maxEndOffset = Math.max(
      props.traceDurationMs,
      ...props.spans.map(
        (s) => Number(s.startedAt || origin) - origin + Number(s.durationMs || 0),
      ),
    )
    return Math.max(1, maxEndOffset)
  })

  const flattenedRows = computed<FlattenedSpanRow[]>(() => {
    const byParent = new Map<string | null, AgentSpanItem[]>()
    const spanIdSet = new Set(props.spans.map((s) => s.spanId))

    for (const span of props.spans) {
      const parentKey =
        span.parentSpanId && spanIdSet.has(span.parentSpanId)
          ? span.parentSpanId
          : null
      const list = byParent.get(parentKey) || []
      list.push(span)
      byParent.set(parentKey, list)
    }

    for (const list of byParent.values()) {
      list.sort((a, b) => Number(a.startedAt) - Number(b.startedAt))
    }

    const ordered: Array<{ span: AgentSpanItem; depth: number }> = []
    const visited = new Set<string>()

    const walk = (parentId: string | null, depth: number) => {
      for (const item of byParent.get(parentId) || []) {
        if (visited.has(item.spanId)) continue
        visited.add(item.spanId)
        ordered.push({ span: item, depth: Math.min(5, depth) })
        walk(item.spanId, depth + 1)
      }
    }
    walk(null, 0)

    // 兜底补全潜在孤立节点
    for (const span of props.spans) {
      if (!visited.has(span.spanId)) {
        ordered.push({ span, depth: 0 })
      }
    }

    const origin = minStartedAt.value
    const total = totalWindowMs.value

    return ordered.map(({ span, depth }) => {
      const offsetMs = Math.max(0, Number(span.startedAt || origin) - origin)
      const leftPct = Math.min(98, (offsetMs / total) * 100)
      const rawWidthPct = (Math.max(1, Number(span.durationMs || 0)) / total) * 100
      const widthPct = Math.max(1.5, Math.min(100 - leftPct, rawWidthPct))
      return { span, depth, leftPct, widthPct }
    })
  })

  const handleSelectRow = (span: AgentSpanItem) => {
    const nextId = selectedSpanId.value === span.spanId ? null : span.spanId
    selectedSpanId.value = nextId
    emit('select-node', nextId ? span.nodeId || null : null)
  }

  return {
    selectedSpanId,
    selectedSpan,
    totalWindowMs,
    flattenedRows,
    getSpanBadge: getTraceSpanBadge,
    formatSpanName: formatTraceSpanName,
    handleSelectRow,
  }
}
