import { computed, ref, useId } from 'vue'
import type {
  TelemetryDistributionItem,
  TelemetryHeatmapBucket,
  TelemetryProjectSlot,
  TelemetryStatus,
} from '../../../../../../electron/ipc/protocol'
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

export const METRIC_OPTIONS: Array<{ key: HeatmapMetricKey; label: string }> = [
  { key: 'tokens', label: 'Token' },
  { key: 'requests', label: '请求' },
  { key: 'credits', label: '积分' },
]

/** 顶部至底部绘制 5 行信号强度单元格（第 5 行代表最低非零档） */
export const MATRIX_ROWS = [5, 4, 3, 2, 1] as const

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

export const formatShortModelId = (modelId: string): string => {
  const slashIdx = modelId.indexOf('/')
  return slashIdx > 0 ? modelId.slice(slashIdx + 1) : modelId
}

export const formatHealthRate = (rate: number): string =>
  Number.isInteger(rate) ? `${rate}%` : `${rate.toFixed(1)}%`

export const getEmptySlotCount = (actualLen: number): number =>
  Math.max(0, HEALTH_TIMELINE_SLOTS - actualLen)

export const slotLabel = (status: TelemetryStatus): string => {
  if (status === 'success') return '成功'
  if (status === 'error') return '错误'
  return '已中止'
}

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

const dedupeAdjacentLabels = (labels: string[]): string[] => {
  const result: string[] = []
  for (const label of labels) {
    if (result[result.length - 1] !== label) {
      result.push(label)
    }
  }
  return result
}

/**
 * 遥测观测面板「概览」页签逻辑
 * 统一计算 KPI 微折线、5 阶信号热力图、模型健康时间线、双环图分布与项目用量活动条
 */
export function useTelemetryOverviewTab() {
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
    if (telemetryStore.projectMetric === 'credits') {
      return formatCreditNumber(summary.value.totalCredits)
    }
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
        value:
          metric === 'requests'
            ? proj.requests
            : metric === 'credits'
              ? proj.credits
              : proj.tokens,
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
              const mergedSlots: TelemetryProjectSlot[] = Array.from(
                { length: slotCount },
                (_, idx) => {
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
                },
              )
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

  return {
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
  }
}
