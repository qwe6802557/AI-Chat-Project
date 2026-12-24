import type {
  AgentSpanItem,
  AgentTraceItem,
  AgentTraceSource,
  AgentTraceStatus,
} from '@/api/trace'
import type { DagNodeType } from '@/api/workflow'

/** TraceObservabilityPanel 组件入参 */
export interface TraceObservabilityPanelProps {
  initialTraceId?: string
}

/** 链路观测顶部筛选状态 */
export interface TraceFilterState {
  source: AgentTraceSource | ''
  status: AgentTraceStatus | ''
  days: number
  traceId: string
}

/** 延迟分布柱状图单柱配置 */
export interface LatencyHistogramBar {
  height: number
  fill: string
}

/** 执行成功率圆环周长 (r=13.5) */
export const DONUT_CIRCUMFERENCE = 2 * Math.PI * 13.5

/** 来源枚举映射为用户可读标签 */
export function getTraceSourceText(source: AgentTraceSource): string {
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

/** 链路状态枚举映射为中文文案 */
export function getTraceStatusText(status: AgentTraceStatus): string {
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

/** Span 类型映射为回放画布节点类型 */
export function mapSpanTypeToNodeType(spanType: AgentSpanItem['spanType']): DagNodeType {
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

/** 按时间序将当前窗口内的 Trace 分 8 桶，用于顶部链路数量 Sparkline */
export function computeTraceVolumeSeries(list: AgentTraceItem[]): number[] {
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
}

/** 基于对数分桶与对数柱高生成 9 柱延迟 Histogram，避免极端慢请求压扁其余柱体 */
export function computeLatencyHistogramBars(list: AgentTraceItem[]): LatencyHistogramBar[] {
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
}

/** 按时间序生成 Token 消耗折线序列 */
export function computeTokenUsageSeries(list: AgentTraceItem[]): number[] {
  if (list.length === 0) return [1, 1, 1, 1, 1, 1, 1, 1]
  const sorted = [...list]
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
    .slice(-12)
  const series = sorted.map((t) => (t.totalPromptTokens || 0) + (t.totalCompletionTokens || 0))
  return series.length >= 2 ? series : [0, series[0] ?? 0]
}

/** 将工作流拓扑按分层横向（LR）自动重排，确保紧凑回放画布清晰可读 */
export function layoutReplayGraphLR(
  rawNodes: Array<{ id: string }>,
  rawEdges: Array<{ source: string; target: string }>,
): Map<string, { x: number; y: number }> {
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
