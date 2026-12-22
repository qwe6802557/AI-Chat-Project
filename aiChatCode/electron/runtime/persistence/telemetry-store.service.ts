import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import type {
  TelemetryDistributionItem,
  TelemetryEventRecord,
  TelemetryHeatmapBucket,
  TelemetryModelHealthRow,
  TelemetryModelStatRow,
  TelemetryProjectSlot,
  TelemetryProjectStatRow,
  TelemetryQueryFilter,
  TelemetrySnapshot,
  TelemetrySparklinePoint,
  TelemetryTimeRange,
} from '../../ipc/protocol'

const MAX_STORED_EVENTS = 5000
const TRIM_TARGET_EVENTS = 3500
const MAX_STORE_FILE_BYTES = 5 * 1024 * 1024
const MAX_ERROR_MESSAGE_LENGTH = 1000
const HEALTH_TIMELINE_SLOTS = 28
const PROJECT_STRIP_SLOTS = 24
const DEFAULT_EVENTS_LIMIT = 300
const UNASSIGNED_PROJECT_NAME = '未归属项目'
const UNASSIGNED_PROJECT_KEY = '__standalone__'

const RANGE_DURATION_MS: Record<'24h' | '7d' | '30d', number> = {
  '24h': 24 * 60 * 60 * 1000,
  '7d': 7 * 24 * 60 * 60 * 1000,
  '30d': 30 * 24 * 60 * 60 * 1000,
}

/**
 * 脱敏错误摘要，移除可能包含的 API Key、Bearer Token 与 URL 查询凭证
 */
export function sanitizeTelemetryError(raw: string | null | undefined): string | null {
  if (!raw) return null
  const cleaned = raw
    .replace(/Bearer\s+[A-Za-z0-9._\-+=]+/gi, 'Bearer [REDACTED]')
    .replace(/\b(sk-[A-Za-z0-9_\-]{10,})\b/gi, '[REDACTED_KEY]')
    .replace(/([?&](?:api_?key|token|secret|password)=)[^&\s]+/gi, '$1[REDACTED]')
    .replace(/\s+/g, ' ')
    .trim()
  if (!cleaned) return null
  return cleaned.length > MAX_ERROR_MESSAGE_LENGTH
    ? `${cleaned.slice(0, MAX_ERROR_MESSAGE_LENGTH)}...`
    : cleaned
}

function getRangeBounds(
  range: TelemetryTimeRange,
  nowMs: number,
): { startMs: number | null; endMs: number | null } {
  if (range === 'all' || range === 'session') {
    return { startMs: null, endMs: null }
  }
  if (range === 'today') {
    const startOfDay = new Date(nowMs)
    startOfDay.setHours(0, 0, 0, 0)
    return { startMs: startOfDay.getTime(), endMs: null }
  }
  if (range === 'yesterday') {
    const startOfToday = new Date(nowMs)
    startOfToday.setHours(0, 0, 0, 0)
    const startOfYesterday = new Date(startOfToday.getTime())
    startOfYesterday.setDate(startOfYesterday.getDate() - 1)
    return { startMs: startOfYesterday.getTime(), endMs: startOfToday.getTime() - 1 }
  }
  if (range === 'week') {
    const startOfWeek = new Date(nowMs)
    startOfWeek.setHours(0, 0, 0, 0)
    const day = startOfWeek.getDay()
    const diffToMonday = day === 0 ? 6 : day - 1
    startOfWeek.setDate(startOfWeek.getDate() - diffToMonday)
    return { startMs: startOfWeek.getTime(), endMs: null }
  }
  if (range === 'month') {
    const startOfMonth = new Date(nowMs)
    startOfMonth.setHours(0, 0, 0, 0)
    startOfMonth.setDate(1)
    return { startMs: startOfMonth.getTime(), endMs: null }
  }
  return { startMs: nowMs - RANGE_DURATION_MS[range], endMs: null }
}

function getRangeStartMs(
  range: TelemetryTimeRange,
  nowMs: number,
  records: TelemetryEventRecord[],
): number | null {
  if (range === 'all' || range === 'session') {
    if (records.length === 0) return null
    return records.reduce((min, item) => Math.min(min, item.timestamp), records[0].timestamp)
  }
  return getRangeBounds(range, nowMs).startMs
}

function resolveProjectIdentity(item: TelemetryEventRecord): {
  key: string
  name: string
  workspaceRoot: string
} {
  const workspaceRoot = (item.workspaceRoot || '').trim()
  const rawName = (item.projectName || '').trim()
  if (workspaceRoot) {
    const fallbackName = workspaceRoot
      .replace(/[/\\]+$/, '')
      .split(/[/\\]/)
      .pop()
    return {
      key: workspaceRoot.toLowerCase(),
      name: rawName || fallbackName || UNASSIGNED_PROJECT_NAME,
      workspaceRoot,
    }
  }
  if (rawName && rawName !== UNASSIGNED_PROJECT_NAME) {
    return { key: `name:${rawName.toLowerCase()}`, name: rawName, workspaceRoot: '' }
  }
  return { key: UNASSIGNED_PROJECT_KEY, name: UNASSIGNED_PROJECT_NAME, workspaceRoot: '' }
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function formatBucketLabel(timestampMs: number, spanMs: number): string {
  const d = new Date(timestampMs)
  if (spanMs <= 2 * 60 * 60 * 1000) {
    return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
  }
  if (spanMs <= 2 * 24 * 60 * 60 * 1000) {
    return `${pad2(d.getMonth() + 1)}/${pad2(d.getDate())} ${pad2(d.getHours())}:00`
  }
  return `${pad2(d.getMonth() + 1)}/${pad2(d.getDate())}`
}

function buildHeatmapBuckets(
  records: TelemetryEventRecord[],
  range: TelemetryTimeRange,
  windowStartMs: number,
  windowEndMs: number,
): TelemetryHeatmapBucket[] {
  const bucketCount = range === '7d' || range === 'week' ? 28 : range === '30d' || range === 'month' ? 30 : 24
  let start: number
  let stepMs: number
  if (range === 'today' || range === 'yesterday') {
    const base = new Date(windowStartMs)
    base.setHours(0, 0, 0, 0)
    start = base.getTime()
    stepMs = 60 * 60 * 1000
  } else {
    const rawSpan = Math.max(60 * 1000, windowEndMs - windowStartMs)
    stepMs = Math.max(60 * 1000, Math.ceil(rawSpan / bucketCount))
    start = windowEndMs - stepMs * bucketCount
  }

  const buckets: TelemetryHeatmapBucket[] = Array.from({ length: bucketCount }, (_, idx) => {
    const bucketStart = start + idx * stepMs
    const bucketEnd = bucketStart + stepMs
    return {
      key: `b_${idx}_${bucketStart}`,
      label:
        range === 'today' || range === 'yesterday'
          ? `${pad2(new Date(bucketStart).getHours())}:00`
          : formatBucketLabel(bucketStart, stepMs * bucketCount),
      startMs: bucketStart,
      endMs: bucketEnd,
      requests: 0,
      tokens: 0,
      credits: 0,
    }
  })

  for (const item of records) {
    const idx = Math.floor((item.timestamp - start) / stepMs)
    const clampedIdx = Math.min(bucketCount - 1, Math.max(0, idx))
    const bucket = buckets[clampedIdx]
    bucket.requests += 1
    bucket.tokens += item.totalTokens
    bucket.credits += item.creditsCharged ?? 0
  }

  return buckets
}

function buildDistribution(
  records: TelemetryEventRecord[],
  valueSelector: (item: TelemetryEventRecord) => number,
): TelemetryDistributionItem[] {
  const grouped = new Map<string, number>()
  let total = 0
  for (const item of records) {
    const value = valueSelector(item)
    if (value <= 0) continue
    grouped.set(item.modelId, (grouped.get(item.modelId) ?? 0) + value)
    total += value
  }
  if (total <= 0) return []
  return Array.from(grouped.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([modelId, value]) => ({
      modelId,
      value,
      share: Number(((value / total) * 100).toFixed(1)),
    }))
}

function buildModelHealth(records: TelemetryEventRecord[]): TelemetryModelHealthRow[] {
  const byModel = new Map<string, TelemetryEventRecord[]>()
  for (const item of records) {
    const list = byModel.get(item.modelId)
    if (list) list.push(item)
    else byModel.set(item.modelId, [item])
  }
  return Array.from(byModel.entries())
    .map(([modelId, list]) => {
      const sorted = [...list].sort((a, b) => a.timestamp - b.timestamp)
      const tail = sorted.slice(-HEALTH_TIMELINE_SLOTS)
      const successCount = sorted.filter((r) => r.status === 'success').length
      const errorCount = sorted.filter((r) => r.status === 'error').length
      const decidedTotal = successCount + errorCount
      const successRate =
        decidedTotal > 0 ? Number(((successCount / decidedTotal) * 100).toFixed(1)) : 100
      return {
        modelId,
        totalRequests: sorted.length,
        successCount,
        errorCount,
        successRate,
        slots: tail.map((r) => r.status),
      }
    })
    .sort((a, b) => b.totalRequests - a.totalRequests)
}

function buildProjectStats(
  records: TelemetryEventRecord[],
  range: TelemetryTimeRange,
  windowStartMs: number,
  windowEndMs: number,
  totalTokens: number,
  totalRequests: number,
  totalCredits: number,
): TelemetryProjectStatRow[] {
  if (records.length === 0) return []
  let start: number
  let stepMs: number
  if (range === 'today' || range === 'yesterday') {
    const base = new Date(windowStartMs)
    base.setHours(0, 0, 0, 0)
    start = base.getTime()
    stepMs = 60 * 60 * 1000
  } else {
    const rawSpan = Math.max(60 * 1000, windowEndMs - windowStartMs)
    stepMs = Math.max(60 * 1000, Math.ceil(rawSpan / PROJECT_STRIP_SLOTS))
    start = windowEndMs - stepMs * PROJECT_STRIP_SLOTS
  }

  const slotLabels = Array.from({ length: PROJECT_STRIP_SLOTS }, (_, idx) => {
    const slotStart = start + idx * stepMs
    return range === 'today' || range === 'yesterday'
      ? `${pad2(new Date(slotStart).getHours())}:00`
      : formatBucketLabel(slotStart, stepMs * PROJECT_STRIP_SLOTS)
  })

  const grouped = new Map<
    string,
    {
      key: string
      name: string
      workspaceRoot: string
      requests: number
      tokens: number
      credits: number
      slots: TelemetryProjectSlot[]
    }
  >()

  for (const item of records) {
    const id = resolveProjectIdentity(item)
    let entry = grouped.get(id.key)
    if (!entry) {
      entry = {
        key: id.key,
        name: id.name,
        workspaceRoot: id.workspaceRoot,
        requests: 0,
        tokens: 0,
        credits: 0,
        slots: slotLabels.map((label) => ({ label, requests: 0, tokens: 0, credits: 0 })),
      }
      grouped.set(id.key, entry)
    }
    const credits = item.creditsCharged ?? 0
    entry.requests += 1
    entry.tokens += item.totalTokens
    entry.credits += credits

    const idx = Math.floor((item.timestamp - start) / stepMs)
    const clampedIdx = Math.min(PROJECT_STRIP_SLOTS - 1, Math.max(0, idx))
    const slot = entry.slots[clampedIdx]
    slot.requests += 1
    slot.tokens += item.totalTokens
    slot.credits += credits
  }

  return Array.from(grouped.values())
    .sort((a, b) => b.tokens - a.tokens || b.requests - a.requests)
    .map((entry) => ({
      ...entry,
      tokenShare: totalTokens > 0 ? Number(((entry.tokens / totalTokens) * 100).toFixed(1)) : 0,
      requestShare:
        totalRequests > 0 ? Number(((entry.requests / totalRequests) * 100).toFixed(1)) : 0,
      creditShare: totalCredits > 0 ? Number(((entry.credits / totalCredits) * 100).toFixed(1)) : 0,
    }))
}

function buildModelStats(records: TelemetryEventRecord[]): TelemetryModelStatRow[] {
  const byModel = new Map<
    string,
    {
      requests: number
      retryCount: number
      promptTokens: number
      cachedPromptTokens: number
      tokens: number
      credits: number
      ttftSum: number
      ttftCount: number
      speedSum: number
      speedCount: number
      peakSpeed: number | null
    }
  >()

  for (const item of records) {
    let agg = byModel.get(item.modelId)
    if (!agg) {
      agg = {
        requests: 0,
        retryCount: 0,
        promptTokens: 0,
        cachedPromptTokens: 0,
        tokens: 0,
        credits: 0,
        ttftSum: 0,
        ttftCount: 0,
        speedSum: 0,
        speedCount: 0,
        peakSpeed: null,
      }
      byModel.set(item.modelId, agg)
    }
    agg.requests += 1
    if (item.retried) agg.retryCount += 1
    agg.promptTokens += item.promptTokens
    agg.cachedPromptTokens += item.cachedPromptTokens
    agg.tokens += item.totalTokens
    agg.credits += item.creditsCharged ?? 0
    if (typeof item.ttftMs === 'number' && Number.isFinite(item.ttftMs) && item.ttftMs > 0) {
      agg.ttftSum += item.ttftMs
      agg.ttftCount += 1
    }
    if (
      typeof item.outputTokensPerSec === 'number' &&
      Number.isFinite(item.outputTokensPerSec) &&
      item.outputTokensPerSec > 0
    ) {
      agg.speedSum += item.outputTokensPerSec
      agg.speedCount += 1
      agg.peakSpeed =
        agg.peakSpeed === null
          ? item.outputTokensPerSec
          : Math.max(agg.peakSpeed, item.outputTokensPerSec)
    }
  }

  return Array.from(byModel.entries())
    .map(([modelId, agg]) => ({
      modelId,
      requests: agg.requests,
      retryCount: agg.retryCount,
      tokens: agg.tokens,
      cacheHitRate:
        agg.promptTokens > 0
          ? Number(((agg.cachedPromptTokens / agg.promptTokens) * 100).toFixed(1))
          : 0,
      credits: agg.credits,
      avgTtftMs: agg.ttftCount > 0 ? Math.round(agg.ttftSum / agg.ttftCount) : null,
      avgTokensPerSec:
        agg.speedCount > 0 ? Number((agg.speedSum / agg.speedCount).toFixed(1)) : null,
      peakTokensPerSec: agg.peakSpeed !== null ? Number(agg.peakSpeed.toFixed(1)) : null,
    }))
    .sort((a, b) => b.tokens - a.tokens || b.requests - a.requests)
}

/**
 * 纯函数聚合遥测事件为仪表盘快照，便于单测直接验证分桶、命中率与筛选逻辑
 */
export function buildTelemetrySnapshot(
  allRecords: TelemetryEventRecord[],
  filter: TelemetryQueryFilter,
  nowMs = Date.now(),
): TelemetrySnapshot {
  const range: TelemetryTimeRange = filter.range || 'today'
  const sortedDesc = [...allRecords].sort((a, b) => b.timestamp - a.timestamp)

  // 汇总筛选下拉候选项（始终基于全量本地记录，避免选中某一项后其他选项消失）
  const modelSet = new Set<string>()
  const sessionMap = new Map<string, string>()
  for (const item of sortedDesc) {
    if (item.modelId) modelSet.add(item.modelId)
    if (item.sessionId && !sessionMap.has(item.sessionId)) {
      sessionMap.set(item.sessionId, item.sessionTitle || '未命名会话')
    }
  }

  // 第一阶段：按时间窗过滤，供 KPI / 热力图 / 模型健康 / 双环图 / 项目用量 / 模型数据使用
  const { startMs: timeStartBound, endMs: timeEndBound } = getRangeBounds(range, nowMs)

  const rangedRecords = sortedDesc.filter((item) => {
    if (range === 'session') {
      if (!filter.activeSessionId) return false
      return item.sessionId === filter.activeSessionId
    }
    if (timeStartBound !== null && item.timestamp < timeStartBound) return false
    if (timeEndBound !== null && item.timestamp > timeEndBound) return false
    return true
  })

  // 第二阶段：按来源过滤（概览 KPI 与明细共享）
  const sourceFiltered = rangedRecords.filter((item) => {
    if (filter.source && filter.source !== 'all' && item.source !== filter.source) {
      return false
    }
    return true
  })

  let successRequests = 0
  let errorRequests = 0
  let stoppedRequests = 0
  let retryCount = 0
  let totalPromptTokens = 0
  let totalCompletionTokens = 0
  let totalCachedPromptTokens = 0
  let totalCredits = 0
  let cloudCredits = 0
  let byokTokens = 0

  for (const item of sourceFiltered) {
    if (item.status === 'success') successRequests += 1
    else if (item.status === 'error') errorRequests += 1
    else stoppedRequests += 1
    if (item.retried) retryCount += 1

    totalPromptTokens += item.promptTokens
    totalCompletionTokens += item.completionTokens
    totalCachedPromptTokens += item.cachedPromptTokens
    const credits = item.creditsCharged ?? 0
    totalCredits += credits
    if (item.source === 'cloud') cloudCredits += credits
    if (item.source === 'byok') byokTokens += item.totalTokens
  }

  const totalRequests = sourceFiltered.length
  const totalTokens = totalPromptTokens + totalCompletionTokens
  const cacheHitRate =
    totalPromptTokens > 0
      ? Number(((totalCachedPromptTokens / totalPromptTokens) * 100).toFixed(1))
      : 0
  const avgCreditsPerRequest =
    totalRequests > 0 ? Number((totalCredits / totalRequests).toFixed(2)) : 0

  const windowStartMs = getRangeStartMs(range, nowMs, sourceFiltered)
  const windowEndMs =
    timeEndBound !== null
      ? timeEndBound
      : sourceFiltered.length > 0
        ? Math.max(nowMs, sourceFiltered[0].timestamp)
        : nowMs
  const effectiveWindowStartMs = windowStartMs ?? windowEndMs - 60 * 60 * 1000
  const heatmap = buildHeatmapBuckets(
    sourceFiltered,
    range,
    effectiveWindowStartMs,
    windowEndMs,
  )
  const sparklines: TelemetrySparklinePoint[] = heatmap.map((b) => ({
    label: b.label,
    requests: b.requests,
    tokens: b.tokens,
    credits: b.credits,
  }))

  // 第三阶段：明细表筛选（叠加模型、会话、结果、关键字）
  const keyword = (filter.search || '').trim().toLowerCase()
  const limit = Math.min(1000, Math.max(10, filter.limit ?? DEFAULT_EVENTS_LIMIT))

  const matchesDetailFilter = (item: TelemetryEventRecord, includeStatus: boolean) => {
    if (filter.modelId && filter.modelId !== 'all' && item.modelId !== filter.modelId) {
      return false
    }
    if (filter.sessionId && filter.sessionId !== 'all' && item.sessionId !== filter.sessionId) {
      return false
    }
    if (
      includeStatus &&
      filter.status &&
      filter.status !== 'all' &&
      item.status !== filter.status
    ) {
      return false
    }
    if (keyword) {
      const projectName = resolveProjectIdentity(item).name
      const hay =
        `${item.modelId} ${item.sessionTitle} ${projectName} ${item.workspaceRoot || ''} ${item.errorMessage || ''} ${item.source}`
          .toLowerCase()
      if (!hay.includes(keyword)) return false
    }
    return true
  }

  const events = sourceFiltered.filter((item) => matchesDetailFilter(item, true)).slice(0, limit)
  const errorEvents = sourceFiltered
    .filter((item) => item.status === 'error' && matchesDetailFilter(item, false))
    .slice(0, limit)

  return {
    summary: {
      totalRequests,
      successRequests,
      errorRequests,
      stoppedRequests,
      retryCount,
      totalTokens,
      totalPromptTokens,
      totalCompletionTokens,
      totalCachedPromptTokens,
      cacheHitRate,
      totalCredits,
      avgCreditsPerRequest,
      cloudCredits,
      byokTokens,
      windowStartMs,
      windowEndMs,
    },
    sparklines,
    heatmap,
    modelHealth: buildModelHealth(sourceFiltered),
    tokenDistribution: buildDistribution(sourceFiltered, (item) => item.totalTokens),
    creditDistribution: buildDistribution(sourceFiltered, (item) => item.creditsCharged ?? 0),
    projectStats: buildProjectStats(
      sourceFiltered,
      range,
      effectiveWindowStartMs,
      windowEndMs,
      totalTokens,
      totalRequests,
      totalCredits,
    ),
    modelStats: buildModelStats(sourceFiltered),
    events,
    errorEvents,
    facets: {
      models: Array.from(modelSet).sort((a, b) => a.localeCompare(b)),
      sessions: Array.from(sessionMap.entries()).map(([id, title]) => ({ id, title })),
    },
  }
}

/**
 * 本地 LLM 调用遥测持久化存储（纯 Node fs 实现，不引入远端代理依赖）
 * - 数据路径：{storageBaseDir}/telemetry/events.jsonl
 * - 自动脱敏错误摘要，超限时原子重写裁剪，单行损坏容错跳过
 */
export class TelemetryStoreService {
  private readonly filePath: string
  private loaded = false
  private records: TelemetryEventRecord[] = []
  private writeChain: Promise<void> = Promise.resolve()

  constructor(private readonly storageBaseDir: string) {
    this.filePath = path.join(this.storageBaseDir, 'telemetry', 'events.jsonl')
  }

  private async ensureLoaded(): Promise<void> {
    if (this.loaded) return
    this.loaded = true
    try {
      const content = await fs.readFile(this.filePath, 'utf8')
      const parsed: TelemetryEventRecord[] = []
      for (const line of content.split(/\r?\n/)) {
        const trimmed = line.trim()
        if (!trimmed) continue
        try {
          const obj = JSON.parse(trimmed) as Partial<TelemetryEventRecord>
          if (obj && typeof obj.timestamp === 'number' && typeof obj.modelId === 'string') {
            parsed.push({
              id: obj.id || `tel_${crypto.randomUUID().slice(0, 12)}`,
              timestamp: obj.timestamp,
              sessionId: obj.sessionId || '',
              sessionTitle: obj.sessionTitle || '未命名会话',
              workspaceRoot: typeof obj.workspaceRoot === 'string' ? obj.workspaceRoot : '',
              projectName: typeof obj.projectName === 'string' ? obj.projectName : undefined,
              turnId: obj.turnId || '',
              stepIndex: Number(obj.stepIndex || 1),
              modelId: obj.modelId,
              source: obj.source === 'byok' ? 'byok' : 'cloud',
              status:
                obj.status === 'error'
                  ? 'error'
                  : obj.status === 'stopped'
                    ? 'stopped'
                    : 'success',
              durationMs: Math.max(0, Number(obj.durationMs || 0)),
              ttftMs: typeof obj.ttftMs === 'number' ? Math.max(0, obj.ttftMs) : null,
              outputTokensPerSec:
                typeof obj.outputTokensPerSec === 'number' &&
                Number.isFinite(obj.outputTokensPerSec)
                  ? obj.outputTokensPerSec
                  : null,
              promptTokens: Math.max(0, Number(obj.promptTokens || 0)),
              completionTokens: Math.max(0, Number(obj.completionTokens || 0)),
              cachedPromptTokens: Math.max(0, Number(obj.cachedPromptTokens || 0)),
              totalTokens: Math.max(0, Number(obj.totalTokens || 0)),
              creditsCharged:
                typeof obj.creditsCharged === 'number' && Number.isFinite(obj.creditsCharged)
                  ? obj.creditsCharged
                  : null,
              finishReason: obj.finishReason ?? null,
              errorMessage: sanitizeTelemetryError(obj.errorMessage),
              retried: Boolean(obj.retried),
              failoverFromModelId: obj.failoverFromModelId ?? null,
            })
          }
        } catch {
          // 跳过损坏的单行 JSONL 记录
        }
      }
      this.records = parsed.slice(-MAX_STORED_EVENTS)
    } catch {
      this.records = []
    }
  }

  /**
   * 脱敏并追加单条遥测事件，串行落盘并在超限后原子裁剪
   */
  async recordEvent(input: TelemetryEventRecord): Promise<TelemetryEventRecord> {
    await this.ensureLoaded()
    const normalized: TelemetryEventRecord = {
      ...input,
      id: input.id || `tel_${crypto.randomUUID().slice(0, 12)}`,
      errorMessage: sanitizeTelemetryError(input.errorMessage),
    }
    this.records.push(normalized)
    if (this.records.length > MAX_STORED_EVENTS) {
      this.records = this.records.slice(-TRIM_TARGET_EVENTS)
    }

    this.writeChain = this.writeChain
      .then(async () => {
        await fs.mkdir(path.dirname(this.filePath), { recursive: true })
        await fs.appendFile(this.filePath, `${JSON.stringify(normalized)}\n`, 'utf8')
        const stat = await fs.stat(this.filePath).catch(() => null)
        if (stat && stat.size > MAX_STORE_FILE_BYTES) {
          this.records = this.records.slice(-TRIM_TARGET_EVENTS)
          const tmpPath = `${this.filePath}.${process.pid}.tmp`
          const payload = this.records.map((r) => JSON.stringify(r)).join('\n')
          await fs.writeFile(tmpPath, payload ? `${payload}\n` : '', 'utf8')
          await fs.rename(tmpPath, this.filePath)
        }
      })
      .catch(() => {
        // 忽略后台遥测落盘异常，禁止影响主推理链路
      })
    await this.writeChain
    return normalized
  }

  async queryTelemetry(filter: TelemetryQueryFilter, nowMs = Date.now()): Promise<TelemetrySnapshot> {
    await this.ensureLoaded()
    return buildTelemetrySnapshot(this.records, filter, nowMs)
  }
}
