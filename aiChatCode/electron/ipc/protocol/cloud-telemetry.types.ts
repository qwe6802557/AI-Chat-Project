/**
 * 工作区级云端知识库绑定与记忆策略配置（存于 <userData>/workspace-cloud-prefs.json）
 */
export interface WorkspaceCloudPrefs {
  workspaceRoot: string
  boundKnowledgeBaseIds: string[]
  memoryAutoRecall: boolean
  memoryAutoExtract: boolean
  includeGlobalChatMemory: boolean
  updatedAt: number
}

/**
 * 对话流内联溯源与分屏预览使用的云端 RAG 命中切片结构
 */
export interface CloudRagCitationItem {
  chunkId: string
  documentId: string
  documentTitle: string
  knowledgeBaseId: string
  knowledgeBaseName: string
  chunkIndex: number
  content: string
  score: number
  hitSource: string
  highlights?: Array<{ start: number; end: number }>
  pageNumber?: number | null
}

/**
 * 本地遥测来源、状态、导出格式与时间窗口枚举
 */
export type TelemetrySource = 'cloud' | 'byok'
export type TelemetryStatus = 'success' | 'error' | 'stopped'
export type TelemetryExportFormat = 'csv' | 'jsonl'

export interface TelemetryExportResult {
  fileName: string
  mimeType: string
  content: string
  count: number
}

export interface TelemetryClearResult {
  removedCount: number
  remainingCount: number
}

export type TelemetryTimeRange =
  | 'session'
  | 'today'
  | '24h'
  | 'yesterday'
  | 'week'
  | 'month'
  | '7d'
  | '30d'
  | 'all'

/**
 * 单步 LLM 调用遥测事件记录（本地 JSONL 持久化，零后端迁移）
 */
export interface TelemetryEventRecord {
  id: string
  timestamp: number
  /** 账号与节点隔离键（normalizedApiBaseUrl::userId，兼容无此字段的历史记录） */
  accountScope?: string
  sessionId: string
  sessionTitle: string
  /** 会话所属工作区根目录（独立会话为空字符串） */
  workspaceRoot?: string
  /** 项目展示名（独立会话默认为「未归属项目」） */
  projectName?: string
  turnId: string
  stepIndex: number
  modelId: string
  source: TelemetrySource
  status: TelemetryStatus
  durationMs: number
  ttftMs: number | null
  outputTokensPerSec: number | null
  promptTokens: number
  completionTokens: number
  cachedPromptTokens: number
  totalTokens: number
  creditsCharged: number | null
  finishReason: string | null
  errorMessage: string | null
  retried: boolean
  failoverFromModelId: string | null
}

/**
 * 遥测查询过滤条件
 */
export interface TelemetryQueryFilter {
  range: TelemetryTimeRange
  activeSessionId?: string
  accountScope?: string
  source?: 'all' | TelemetrySource
  projectKey?: string
  modelId?: string
  sessionId?: string
  status?: 'all' | TelemetryStatus
  search?: string
  limit?: number
}

export interface TelemetrySparklinePoint {
  label: string
  requests: number
  tokens: number
  credits: number
}

export interface TelemetryHeatmapBucket {
  key: string
  label: string
  startMs: number
  endMs: number
  requests: number
  tokens: number
  credits: number
}

export interface TelemetryModelHealthRow {
  modelId: string
  totalRequests: number
  successCount: number
  errorCount: number
  successRate: number
  slots: TelemetryStatus[]
}

export interface TelemetryDistributionItem {
  modelId: string
  value: number
  share: number
}

export interface TelemetryProjectSlot {
  label: string
  requests: number
  tokens: number
  credits: number
}

/**
 * 按项目聚合的用量统计与 24 槽活动条
 */
export interface TelemetryProjectStatRow {
  key: string
  name: string
  workspaceRoot: string
  requests: number
  tokens: number
  credits: number
  tokenShare: number
  requestShare: number
  creditShare: number
  slots: TelemetryProjectSlot[]
}

/**
 * 按模型聚合的性能与消耗明细表行
 */
export interface TelemetryModelStatRow {
  modelId: string
  requests: number
  retryCount: number
  tokens: number
  cacheHitRate: number
  credits: number
  avgTtftMs: number | null
  avgTokensPerSec: number | null
  peakTokensPerSec: number | null
}

/**
 * 遥测面板查询完整聚合快照
 */
export interface TelemetrySnapshot {
  summary: {
    totalRequests: number
    successRequests: number
    errorRequests: number
    stoppedRequests: number
    retryCount: number
    totalTokens: number
    totalPromptTokens: number
    totalCompletionTokens: number
    totalCachedPromptTokens: number
    cacheHitRate: number
    totalCredits: number
    avgCreditsPerRequest: number
    cloudCredits: number
    byokTokens: number
    windowStartMs: number | null
    windowEndMs: number | null
  }
  sparklines: TelemetrySparklinePoint[]
  heatmap: TelemetryHeatmapBucket[]
  modelHealth: TelemetryModelHealthRow[]
  tokenDistribution: TelemetryDistributionItem[]
  creditDistribution: TelemetryDistributionItem[]
  projectStats: TelemetryProjectStatRow[]
  modelStats: TelemetryModelStatRow[]
  events: TelemetryEventRecord[]
  filteredEventsTotal: number
  errorEvents: TelemetryEventRecord[]
  filteredErrorEventsTotal: number
  facets: {
    projects: Array<{ key: string; name: string }>
    models: string[]
    sessions: Array<{ id: string; title: string }>
  }
}
