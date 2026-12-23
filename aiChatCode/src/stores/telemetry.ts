import { computed, ref, watch } from 'vue'
import { acceptHMRUpdate, defineStore } from 'pinia'
import type { RecentCreditLedgerPage } from '@erj/shared'
import type {
  TelemetryClearResult,
  TelemetryExportFormat,
  TelemetryExportResult,
  TelemetryQueryFilter,
  TelemetrySnapshot,
  TelemetrySource,
  TelemetryStatus,
  TelemetryTimeRange,
} from '../../electron/ipc/protocol'
import { getCurrentUserAccount } from '@/api/auth'
import { runtimeBridge } from '@/services/runtime-bridge'
import type { CreditRateUnit } from '@/utils/credit-pricing'
import { useAgentTaskStore } from './agentTask'
import { useAuthStore } from './auth'

export type UsageToolsTabKey = 'overview' | 'requests' | 'errors' | 'credits'
export type HeatmapMetricKey = 'tokens' | 'requests' | 'credits'

export const TELEMETRY_TIME_RANGE_OPTIONS: Array<{ value: TelemetryTimeRange; label: string }> = [
  { value: 'session', label: '本轮会话' },
  { value: 'today', label: '今天' },
  { value: '24h', label: '最近 24 小时' },
  { value: 'yesterday', label: '昨天' },
  { value: 'week', label: '本周' },
  { value: 'month', label: '本月' },
  { value: '30d', label: '最近 30 天' },
  { value: 'all', label: '全部时间' },
]

export const TELEMETRY_SOURCE_OPTIONS: Array<{ value: 'all' | TelemetrySource; label: string }> = [
  { value: 'all', label: '全部来源' },
  { value: 'cloud', label: '云端代理' },
  { value: 'byok', label: 'BYOK 自有 Key' },
]

export function getTelemetryRangeLabel(range: TelemetryTimeRange): string {
  return TELEMETRY_TIME_RANGE_OPTIONS.find((item) => item.value === range)?.label || '今天'
}

const EMPTY_SNAPSHOT: TelemetrySnapshot = {
  summary: {
    totalRequests: 0,
    successRequests: 0,
    errorRequests: 0,
    stoppedRequests: 0,
    retryCount: 0,
    totalTokens: 0,
    totalPromptTokens: 0,
    totalCompletionTokens: 0,
    totalCachedPromptTokens: 0,
    cacheHitRate: 0,
    totalCredits: 0,
    avgCreditsPerRequest: 0,
    cloudCredits: 0,
    byokTokens: 0,
    windowStartMs: null,
    windowEndMs: null,
  },
  sparklines: [],
  heatmap: [],
  modelHealth: [],
  tokenDistribution: [],
  creditDistribution: [],
  projectStats: [],
  modelStats: [],
  events: [],
  filteredEventsTotal: 0,
  errorEvents: [],
  filteredErrorEventsTotal: 0,
  facets: {
    projects: [],
    models: [],
    sessions: [],
  },
}

/**
 * ERJ Code 右上角「工具观测」浮层状态与真实遥测/积分流水数据源
 */
export const useTelemetryStore = defineStore('telemetry', () => {
  const open = ref(false)
  const expanded = ref(false)
  const activeTab = ref<UsageToolsTabKey>('overview')
  const heatmapMetric = ref<HeatmapMetricKey>('tokens')
  const projectMetric = ref<HeatmapMetricKey>('tokens')
  const rateUnit = ref<CreditRateUnit>('1k')
  const hasUnreadError = ref(false)

  const range = ref<TelemetryTimeRange>('today')
  const sourceFilter = ref<'all' | TelemetrySource>('all')
  const projectFilter = ref('all')
  const modelFilter = ref('all')
  const sessionFilter = ref('all')
  const statusFilter = ref<'all' | TelemetryStatus>('all')
  const searchQuery = ref('')

  const snapshot = ref<TelemetrySnapshot>(EMPTY_SNAPSHOT)
  const loading = ref(false)
  const error = ref<string | null>(null)

  const recentLedger = ref<RecentCreditLedgerPage | null>(null)
  const ledgerLoading = ref(false)
  const ledgerLoadingMore = ref(false)
  const ledgerError = ref<string | null>(null)
  const exporting = ref(false)
  const clearing = ref(false)

  let unsubscribeRuntime: (() => void) | null = null
  let refreshDebounceTimer: ReturnType<typeof setTimeout> | null = null
  let filterDebounceTimer: ReturnType<typeof setTimeout> | null = null
  let pendingCloudLedgerRefresh = false

  const activeAccountScope = computed<string | undefined>(() => {
    const authStore = useAuthStore()
    const base = (authStore.apiBaseUrl || '').trim().replace(/\/+$/, '').toLowerCase()
    const uid = (authStore.user?.id || '').trim()
    if (!base || !uid || authStore.isUiPreviewMode) return undefined
    return `${base}::${uid}`
  })

  const currentFilter = computed<TelemetryQueryFilter>(() => {
    const agentStore = useAgentTaskStore()
    return {
      range: range.value,
      activeSessionId: agentStore.activeSessionId || undefined,
      accountScope: activeAccountScope.value,
      source: sourceFilter.value,
      projectKey: projectFilter.value,
      modelId: modelFilter.value,
      sessionId: sessionFilter.value,
      status: statusFilter.value,
      search: searchQuery.value,
      limit: 300,
    }
  })

  const refreshSnapshot = async (options?: { silent?: boolean }) => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      snapshot.value = EMPTY_SNAPSHOT
      error.value = null
      return
    }
    const showSpinner = !options?.silent
    if (showSpinner) loading.value = true
    error.value = null
    try {
      const result = await runtimeBridge.invoke<TelemetrySnapshot>({
        type: 'telemetry:query',
        filter: currentFilter.value,
      })
      snapshot.value = result
    } catch (err) {
      error.value = err instanceof Error ? err.message : '读取本地调用遥测失败'
    } finally {
      if (showSpinner) loading.value = false
    }
  }

  const cancelFilterRefresh = () => {
    if (filterDebounceTimer) {
      clearTimeout(filterDebounceTimer)
      filterDebounceTimer = null
    }
  }

  const scheduleFilterRefresh = (delayMs = 200) => {
    cancelFilterRefresh()
    filterDebounceTimer = setTimeout(() => {
      filterDebounceTimer = null
      void refreshSnapshot({ silent: true })
    }, delayMs)
  }

  const refreshAccountAndRates = async () => {
    const authStore = useAuthStore()
    const agentStore = useAgentTaskStore()
    if (authStore.isUiPreviewMode) {
      recentLedger.value = null
      ledgerError.value = null
      return
    }
    if (!authStore.token) return
    ledgerLoading.value = true
    ledgerError.value = null
    try {
      const [accountRes] = await Promise.all([
        getCurrentUserAccount({ ledgerPage: 1, ledgerPageSize: 10 }),
        agentStore.loadModels().catch(() => undefined),
      ])
      if (accountRes?.data?.user) {
        authStore.updateCreditsSnapshot(
          accountRes.data.user.credits || authStore.credits,
        )
      }
      recentLedger.value = accountRes?.data?.recentLedger || null
    } catch (err) {
      ledgerError.value = err instanceof Error ? err.message : '刷新账户积分与费率失败'
    } finally {
      ledgerLoading.value = false
    }
  }

  const refreshAll = async () => {
    await Promise.all([refreshSnapshot(), refreshAccountAndRates()])
  }

  const loadMoreLedger = async () => {
    const authStore = useAuthStore()
    const current = recentLedger.value
    if (
      authStore.isUiPreviewMode ||
      !authStore.token ||
      !current ||
      !current.hasMore ||
      ledgerLoading.value ||
      ledgerLoadingMore.value
    ) {
      return
    }
    ledgerLoadingMore.value = true
    ledgerError.value = null
    try {
      const nextPage = current.page + 1
      const pageSize = current.pageSize || 10
      const res = await getCurrentUserAccount({ ledgerPage: nextPage, ledgerPageSize: pageSize })
      if (res?.data?.user) {
        authStore.updateCreditsSnapshot(res.data.user.credits || authStore.credits)
      }
      const nextLedger = res?.data?.recentLedger
      if (nextLedger) {
        const seen = new Set(current.items.map((item) => item.id))
        const appended = nextLedger.items.filter((item) => !seen.has(item.id))
        recentLedger.value = {
          items: [...current.items, ...appended],
          total: nextLedger.total,
          page: nextLedger.page,
          pageSize: nextLedger.pageSize,
          hasMore: nextLedger.hasMore,
        }
      }
    } catch (err) {
      ledgerError.value = err instanceof Error ? err.message : '加载更多积分流水失败'
    } finally {
      ledgerLoadingMore.value = false
    }
  }

  const exportTelemetryData = async (format: TelemetryExportFormat): Promise<number> => {
    if (exporting.value) return 0
    exporting.value = true
    try {
      const authStore = useAuthStore()
      let result: TelemetryExportResult
      if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
        const list = snapshot.value.events
        result = {
          fileName: `erj-telemetry-preview.${format}`,
          mimeType:
            format === 'jsonl'
              ? 'application/x-ndjson;charset=utf-8'
              : 'text/csv;charset=utf-8',
          content:
            format === 'jsonl'
              ? list.map((r) => JSON.stringify(r)).join('\n')
              : `\uFEFFid,modelId,source,status,totalTokens,creditsCharged\n${list
                  .map((r) => `${r.id},${r.modelId},${r.source},${r.status},${r.totalTokens},${r.creditsCharged ?? ''}`)
                  .join('\n')}`,
          count: list.length,
        }
      } else {
        result = await runtimeBridge.invoke<TelemetryExportResult>({
          type: 'telemetry:export',
          filter: currentFilter.value,
          format,
        })
      }
      if (typeof document !== 'undefined' && typeof URL.createObjectURL === 'function') {
        const blob = new Blob([result.content], { type: result.mimeType })
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = result.fileName
        link.click()
        setTimeout(() => URL.revokeObjectURL(url), 1000)
      }
      return result.count
    } finally {
      exporting.value = false
    }
  }

  const clearLocalTelemetry = async (): Promise<number> => {
    if (clearing.value) return 0
    clearing.value = true
    try {
      const authStore = useAuthStore()
      if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
        const removed = snapshot.value.summary.totalRequests
        snapshot.value = EMPTY_SNAPSHOT
        hasUnreadError.value = false
        return removed
      }
      const res = await runtimeBridge.invoke<TelemetryClearResult>({
        type: 'telemetry:clear',
        accountScope: activeAccountScope.value,
      })
      hasUnreadError.value = false
      await refreshSnapshot({ silent: true })
      return res.removedCount
    } finally {
      clearing.value = false
    }
  }

  const scheduleRefresh = () => {
    if (refreshDebounceTimer) clearTimeout(refreshDebounceTimer)
    refreshDebounceTimer = setTimeout(() => {
      refreshDebounceTimer = null
      const shouldRefreshLedger =
        pendingCloudLedgerRefresh && (activeTab.value === 'credits' || recentLedger.value !== null)
      pendingCloudLedgerRefresh = false
      if (open.value) {
        void refreshSnapshot({ silent: true })
        if (shouldRefreshLedger) {
          void refreshAccountAndRates()
        }
      }
    }, 300)
  }

  const ensureSubscribed = () => {
    if (unsubscribeRuntime || !runtimeBridge.isElectronRuntimeAvailable()) return
    unsubscribeRuntime = runtimeBridge.onEvent((evt) => {
      if (evt.type !== 'telemetry:recorded') return
      if (evt.record.status === 'error' && !open.value) {
        hasUnreadError.value = true
      }
      if (evt.record.source === 'cloud') {
        pendingCloudLedgerRefresh = true
      }
      if (open.value) {
        scheduleRefresh()
      }
    })
  }

  const disposeSubscription = () => {
    if (refreshDebounceTimer) {
      clearTimeout(refreshDebounceTimer)
      refreshDebounceTimer = null
    }
    cancelFilterRefresh()
    pendingCloudLedgerRefresh = false
    unsubscribeRuntime?.()
    unsubscribeRuntime = null
  }

  const openPanel = (tab?: UsageToolsTabKey) => {
    if (tab) {
      activeTab.value = tab
    } else if (hasUnreadError.value) {
      activeTab.value = 'errors'
    }
    open.value = true
    hasUnreadError.value = false
    ensureSubscribed()
    void refreshAll()
  }

  const authStoreRef = useAuthStore()
  const agentStoreRef = useAgentTaskStore()

  watch(
    () => agentStoreRef.activeSessionId,
    (nextId, prevId) => {
      if (nextId !== prevId && open.value && range.value === 'session') {
        void refreshSnapshot({ silent: true })
      }
    },
  )

  watch(
    () =>
      [
        authStoreRef.user?.id || '',
        authStoreRef.apiBaseUrl,
        Boolean(authStoreRef.token),
        authStoreRef.isUiPreviewMode,
      ] as const,
    ([nextUser, nextBase, hasToken, previewMode], [prevUser, prevBase]) => {
      if (nextUser === prevUser && nextBase === prevBase) return
      recentLedger.value = null
      ledgerLoadingMore.value = false
      ledgerError.value = null
      hasUnreadError.value = false
      pendingCloudLedgerRefresh = false
      if (!hasToken && !previewMode) {
        open.value = false
        expanded.value = false
        snapshot.value = EMPTY_SNAPSHOT
        return
      }
      if (open.value) {
        void refreshAll()
      }
    },
  )

  const closePanel = () => {
    open.value = false
    expanded.value = false
  }

  const togglePanel = () => {
    if (open.value) closePanel()
    else openPanel()
  }

  const toggleExpanded = () => {
    expanded.value = !expanded.value
  }

  const setTab = (tab: UsageToolsTabKey) => {
    activeTab.value = tab
    if (tab === 'credits' && !recentLedger.value && !ledgerLoading.value) {
      void refreshAccountAndRates()
    }
  }

  const setRateUnit = (unit: CreditRateUnit) => {
    rateUnit.value = unit
  }

  const resetDetailFilters = () => {
    const agentStore = useAgentTaskStore()
    if (range.value === 'session' && !agentStore.activeSessionId) {
      range.value = 'today'
    }
    sourceFilter.value = 'all'
    projectFilter.value = 'all'
    modelFilter.value = 'all'
    sessionFilter.value = 'all'
    statusFilter.value = 'all'
    searchQuery.value = ''
    void refreshSnapshot()
  }

  /** 从项目用量统计精确跳转至请求事件并按 projectKey 过滤（若仍停留在单会话窗则切至今天以防跨项目空态） */
  const jumpToProjectRequests = (projectKey: string) => {
    if (range.value === 'session') {
      range.value = 'today'
    }
    projectFilter.value = projectKey
    modelFilter.value = 'all'
    sessionFilter.value = 'all'
    statusFilter.value = 'all'
    searchQuery.value = ''
    activeTab.value = 'requests'
    void refreshSnapshot()
  }

  return {
    open,
    expanded,
    activeTab,
    heatmapMetric,
    projectMetric,
    rateUnit,
    hasUnreadError,
    range,
    sourceFilter,
    projectFilter,
    modelFilter,
    sessionFilter,
    statusFilter,
    searchQuery,
    snapshot,
    loading,
    error,
    recentLedger,
    ledgerLoading,
    ledgerLoadingMore,
    ledgerError,
    exporting,
    clearing,
    currentFilter,
    refreshSnapshot,
    scheduleFilterRefresh,
    cancelFilterRefresh,
    refreshAccountAndRates,
    refreshAll,
    loadMoreLedger,
    exportTelemetryData,
    clearLocalTelemetry,
    ensureSubscribed,
    disposeSubscription,
    openPanel,
    closePanel,
    togglePanel,
    toggleExpanded,
    setTab,
    setRateUnit,
    resetDetailFilters,
    jumpToProjectRequests,
  }
})

if (import.meta.hot) {
  import.meta.hot.accept(acceptHMRUpdate(useTelemetryStore, import.meta.hot))
}
