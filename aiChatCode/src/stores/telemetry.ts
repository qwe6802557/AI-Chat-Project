import { computed, ref } from 'vue'
import { acceptHMRUpdate, defineStore } from 'pinia'
import type { RecentCreditLedgerPage } from '@erj/shared'
import type {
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
  errorEvents: [],
  facets: {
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
  const modelFilter = ref('all')
  const sessionFilter = ref('all')
  const statusFilter = ref<'all' | TelemetryStatus>('all')
  const searchQuery = ref('')

  const snapshot = ref<TelemetrySnapshot>(EMPTY_SNAPSHOT)
  const loading = ref(false)
  const error = ref<string | null>(null)

  const recentLedger = ref<RecentCreditLedgerPage | null>(null)
  const ledgerLoading = ref(false)
  const ledgerError = ref<string | null>(null)

  let unsubscribeRuntime: (() => void) | null = null
  let refreshDebounceTimer: ReturnType<typeof setTimeout> | null = null

  const currentFilter = computed<TelemetryQueryFilter>(() => {
    const agentStore = useAgentTaskStore()
    return {
      range: range.value,
      activeSessionId: agentStore.activeSessionId || undefined,
      source: sourceFilter.value,
      modelId: modelFilter.value,
      sessionId: sessionFilter.value,
      status: statusFilter.value,
      search: searchQuery.value,
      limit: 300,
    }
  })

  const refreshSnapshot = async () => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      snapshot.value = EMPTY_SNAPSHOT
      error.value = null
      return
    }
    loading.value = true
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
      loading.value = false
    }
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

  const scheduleRefresh = () => {
    if (refreshDebounceTimer) clearTimeout(refreshDebounceTimer)
    refreshDebounceTimer = setTimeout(() => {
      refreshDebounceTimer = null
      if (open.value) {
        void refreshSnapshot()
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
    unsubscribeRuntime?.()
    unsubscribeRuntime = null
  }

  const openPanel = (tab?: UsageToolsTabKey) => {
    if (tab) activeTab.value = tab
    open.value = true
    hasUnreadError.value = false
    ensureSubscribed()
    void refreshAll()
  }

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
    modelFilter.value = 'all'
    sessionFilter.value = 'all'
    statusFilter.value = 'all'
    searchQuery.value = ''
    void refreshSnapshot()
  }

  /** 从项目用量统计跳转至请求事件并按项目名过滤 */
  const jumpToProjectRequests = (projectName: string) => {
    modelFilter.value = 'all'
    sessionFilter.value = 'all'
    statusFilter.value = 'all'
    searchQuery.value = projectName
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
    modelFilter,
    sessionFilter,
    statusFilter,
    searchQuery,
    snapshot,
    loading,
    error,
    recentLedger,
    ledgerLoading,
    ledgerError,
    currentFilter,
    refreshSnapshot,
    refreshAccountAndRates,
    refreshAll,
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
