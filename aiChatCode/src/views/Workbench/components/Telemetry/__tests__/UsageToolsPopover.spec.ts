import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as authApi from '@/api/auth'
import { runtimeBridge } from '@/services/runtime-bridge'
import { useAgentTaskStore } from '@/stores/agentTask'
import { useAuthStore } from '@/stores/auth'
import { useTelemetryStore } from '@/stores/telemetry'
import UsageToolsPopover from '../UsageToolsPopover.vue'

describe('UsageToolsPopover', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  afterEach(() => {
    document.body.innerHTML = ''
    vi.restoreAllMocks()
  })

  it('展示四个精简标签（无额度/价格/设置），支持展开切换与积分换算 1K/1M 口径切换', async () => {
    const authStore = useAuthStore()
    authStore.enterUiPreview()
    const agentStore = useAgentTaskStore()
    agentStore.models = [
      {
        id: 'm1',
        modelId: 'z-ai/glm-5.4',
        modelName: 'GLM 5.4',
        billingMode: 'token_usage_with_reserve',
        creditCost: 10,
        inputPrice: 0.2,
        outputPrice: 0.8,
        supportsVision: true,
        supportsReasoning: true,
        plazaMeta: {
          shortName: 'GLM 5.4',
          vendor: 'zAI',
          pricingRule: {
            minCredits: 2,
            cachedInputRatio: 0.2,
            longContextThreshold: 100_000,
          },
        },
      },
    ]

    const telemetryStore = useTelemetryStore()
    telemetryStore.snapshot = {
      summary: {
        totalRequests: 2,
        successRequests: 1,
        errorRequests: 1,
        stoppedRequests: 0,
        retryCount: 0,
        totalTokens: 1500,
        totalPromptTokens: 1000,
        totalCompletionTokens: 500,
        totalCachedPromptTokens: 200,
        cacheHitRate: 20,
        totalCredits: 5,
        avgCreditsPerRequest: 2.5,
        cloudCredits: 5,
        byokTokens: 0,
        windowStartMs: Date.now() - 60_000,
        windowEndMs: Date.now(),
      },
      sparklines: [{ label: '21:00', requests: 2, tokens: 1500, credits: 5 }],
      heatmap: [
        {
          key: 'b1',
          label: '21:00',
          startMs: Date.now() - 60_000,
          endMs: Date.now(),
          requests: 2,
          tokens: 1500,
          credits: 5,
        },
      ],
      modelHealth: [
        {
          modelId: 'z-ai/glm-5.4',
          totalRequests: 2,
          successCount: 1,
          errorCount: 1,
          successRate: 50,
          slots: ['success', 'error'],
        },
      ],
      tokenDistribution: [{ modelId: 'z-ai/glm-5.4', value: 1500, share: 100 }],
      creditDistribution: [{ modelId: 'z-ai/glm-5.4', value: 5, share: 100 }],
      projectStats: [
        {
          key: 'd:/repo/aichatprojects',
          name: 'aiChatProjects',
          workspaceRoot: 'D:/repo/aiChatProjects',
          requests: 2,
          tokens: 1500,
          credits: 5,
          tokenShare: 100,
          requestShare: 100,
          creditShare: 100,
          slots: Array.from({ length: 24 }, (_, idx) => ({
            label: `${String(idx).padStart(2, '0')}:00`,
            requests: idx === 21 ? 2 : 0,
            tokens: idx === 21 ? 1500 : 0,
            credits: idx === 21 ? 5 : 0,
          })),
        },
      ],
      modelStats: [
        {
          modelId: 'z-ai/glm-5.4',
          requests: 2,
          retryCount: 1,
          tokens: 1500,
          cacheHitRate: 20,
          credits: 5,
          avgTtftMs: 320,
          avgTokensPerSec: 88.5,
          peakTokensPerSec: 112.3,
        },
      ],
      events: [
        {
          id: 'e1',
          timestamp: Date.now(),
          sessionId: 's1',
          sessionTitle: '测试',
          turnId: 't1',
          stepIndex: 1,
          modelId: 'z-ai/glm-5.4',
          source: 'cloud',
          status: 'success',
          durationMs: 1200,
          ttftMs: 320,
          outputTokensPerSec: 88.5,
          promptTokens: 1000,
          completionTokens: 500,
          cachedPromptTokens: 200,
          totalTokens: 1500,
          creditsCharged: 5,
          finishReason: 'stop',
          errorMessage: null,
          retried: false,
          failoverFromModelId: null,
        },
      ],
      filteredEventsTotal: 1,
      errorEvents: [
        {
          id: 'e2',
          timestamp: Date.now(),
          sessionId: 's1',
          sessionTitle: '测试',
          turnId: 't1',
          stepIndex: 2,
          modelId: 'z-ai/glm-5.4',
          source: 'cloud',
          status: 'error',
          durationMs: 400,
          ttftMs: null,
          outputTokensPerSec: null,
          promptTokens: 0,
          completionTokens: 0,
          cachedPromptTokens: 0,
          totalTokens: 0,
          creditsCharged: 0,
          finishReason: null,
          errorMessage: 'HTTP 503 No capacity available',
          retried: false,
          failoverFromModelId: null,
        },
      ],
      filteredErrorEventsTotal: 1,
      facets: {
        projects: [{ key: 'd:/repo/aichatprojects', name: 'aiChatProjects' }],
        models: ['z-ai/glm-5.4'],
        sessions: [{ id: 's1', title: '测试' }],
      },
    }
    telemetryStore.open = true

    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })

    const wrapper = mount(UsageToolsPopover, {
      props: { anchorEl: null },
      attachTo: document.body,
    })

    const tabs = Array.from(document.body.querySelectorAll<HTMLButtonElement>('.tools-tab-btn'))
    const tabTexts = tabs.map((t) => t.querySelector('span')?.textContent?.trim())
    expect(tabTexts).toEqual(['概览', '请求事件', '错误事件', '积分换算'])
    expect(document.body.textContent).not.toContain('订阅方案')
    expect(document.body.textContent).not.toContain('Powertools')
    expect(document.body.textContent).toContain('项目用量统计')
    expect(document.body.textContent).toContain('aiChatProjects')
    expect(document.body.textContent).toContain('模型数据')
    expect(document.body.textContent).toContain('112.3 tok/s')

    // 自定义下拉支持打开与 Esc 先关闭下拉而不关闭主浮层
    const rangeTrigger = document.body.querySelector<HTMLButtonElement>('button[aria-label="时间范围"]')
    rangeTrigger?.click()
    await wrapper.vm.$nextTick()
    expect(document.body.querySelector('[data-telemetry-select-panel]')).not.toBeNull()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    await wrapper.vm.$nextTick()
    expect(document.body.querySelector('[data-telemetry-select-panel]')).toBeNull()
    expect(telemetryStore.open).toBe(true)

    // 展开居中视图
    const expandBtn = document.body.querySelector<HTMLButtonElement>('button[aria-label="展开居中视图"]')
    expandBtn?.click()
    await wrapper.vm.$nextTick()
    expect(document.body.querySelector('.usage-tools-card')?.classList.contains('is-expanded')).toBe(
      true,
    )

    // 验证请求事件速度固定保留一位小数且显式展示时间范围、项目筛选与精确分母
    tabs[1].click()
    await wrapper.vm.$nextTick()
    expect(document.body.textContent).toContain('88.5 tok/s')
    expect(document.body.querySelector('button[aria-label="时间范围"]')).not.toBeNull()
    expect(document.body.querySelector('button[aria-label="项目筛选"]')).not.toBeNull()
    expect(document.body.textContent).toContain('匹配 1 条（当前时间窗共 2 条）')

    // 切换到错误事件并验证显式时间窗、项目筛选与一键复制
    tabs[2].click()
    await wrapper.vm.$nextTick()
    expect(document.body.querySelector('button[aria-label="时间范围"]')).not.toBeNull()
    expect(document.body.querySelector('button[aria-label="项目筛选"]')).not.toBeNull()
    expect(document.body.textContent).toContain('HTTP 503 No capacity available')
    document.body.querySelector<HTMLButtonElement>('.err-copy-btn')?.click()
    await Promise.resolve()
    expect(writeText).toHaveBeenCalledTimes(1)

    // 切换到积分换算并验证默认 1K 口径与 1M 切换，以及负数/正数/零积分流水渲染
    telemetryStore.recentLedger = {
      items: [
        {
          id: 'l-neg',
          type: 'capture',
          title: '对话扣费',
          amount: -5,
          balanceAfter: 2445,
          createdAt: '2026-12-22T13:00:00',
        },
        {
          id: 'l-pos',
          type: 'refund',
          title: '退还预占',
          amount: 10,
          balanceAfter: 2450,
          createdAt: '2026-12-22T12:55:00.000Z',
        },
        {
          id: 'l-zero',
          type: 'capture',
          title: '免费调用',
          amount: 0,
          balanceAfter: 2450,
          createdAt: '2026-12-22T12:50:00.000Z',
        },
      ],
      total: 3,
      page: 1,
      pageSize: 10,
      hasMore: false,
    }
    tabs[3].click()
    await wrapper.vm.$nextTick()
    expect(document.body.textContent).toContain('本机统计（今天）：云端 5 积分')
    expect(document.body.textContent).toContain('积分 / 1K Tokens')
    expect(document.body.textContent).toContain('0.2')
    document.body.querySelector<HTMLButtonElement>('.cr-ledger-toggle')?.click()
    await wrapper.vm.$nextTick()
    const ledgerAmounts = Array.from(
      document.body.querySelectorAll('.cr-ledger-amount'),
    ).map((el) => el.textContent?.trim())
    expect(ledgerAmounts).toEqual(['-5', '+10', '0'])
    const expectedLocalTime = (() => {
      const d = new Date('2026-12-22T13:00:00Z')
      const pad = (n: number) => String(n).padStart(2, '0')
      return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
    })()
    expect(document.body.querySelector('.cr-ledger-time')?.textContent?.trim()).toBe(expectedLocalTime)
    const oneMBtn = Array.from(
      document.body.querySelectorAll<HTMLButtonElement>('.cr-unit-btn'),
    ).find((b) => b.textContent?.trim() === '1M')
    oneMBtn?.click()
    await wrapper.vm.$nextTick()
    expect(document.body.textContent).toContain('积分 / 1M Tokens')
    expect(document.body.textContent).toContain('200')

    wrapper.unmount()
  })

  it('项目跳转走精确 projectFilter 且不污染 searchQuery，空态下支持完整重置 sourceFilter 与 projectFilter', async () => {
    const authStore = useAuthStore()
    authStore.enterUiPreview()
    const telemetryStore = useTelemetryStore()
    telemetryStore.range = 'session'
    telemetryStore.searchQuery = '旧关键词'
    telemetryStore.snapshot = {
      ...telemetryStore.snapshot,
      summary: {
        ...telemetryStore.snapshot.summary,
        totalRequests: 1,
        errorRequests: 1,
      },
      projectStats: [
        {
          key: 'd:/repo/ai',
          name: 'ai',
          workspaceRoot: 'D:/repo/ai',
          requests: 1,
          tokens: 1000,
          credits: 5,
          tokenShare: 100,
          requestShare: 100,
          creditShare: 100,
          slots: Array.from({ length: 24 }, (_, idx) => ({
            label: `${String(idx).padStart(2, '0')}:00`,
            requests: 0,
            tokens: 0,
            credits: 0,
          })),
        },
      ],
      events: [],
      filteredEventsTotal: 0,
      errorEvents: [],
      filteredErrorEventsTotal: 0,
      facets: {
        projects: [{ key: 'd:/repo/ai', name: 'ai' }],
        models: ['z-ai/glm-5.4'],
        sessions: [],
      },
    }
    telemetryStore.open = true

    const wrapper = mount(UsageToolsPopover, {
      props: { anchorEl: null },
      attachTo: document.body,
    })

    document.body.querySelector<HTMLButtonElement>('.ov-project-jump')?.click()
    await wrapper.vm.$nextTick()
    expect(telemetryStore.activeTab).toBe('requests')
    expect(telemetryStore.range).toBe('today')
    expect(telemetryStore.projectFilter).toBe('d:/repo/ai')
    expect(telemetryStore.searchQuery).toBe('')

    telemetryStore.projectFilter = 'all'
    telemetryStore.sourceFilter = 'byok'
    await wrapper.vm.$nextTick()
    const resetReqBtn = document.body.querySelector<HTMLButtonElement>('.req-reset-btn')
    expect(resetReqBtn).not.toBeNull()
    resetReqBtn?.click()
    await wrapper.vm.$nextTick()
    expect(telemetryStore.sourceFilter).toBe('all')

    telemetryStore.sourceFilter = 'byok'
    telemetryStore.setTab('errors')
    await wrapper.vm.$nextTick()
    const resetErrBtn = document.body.querySelector<HTMLButtonElement>('.err-reset-btn')
    expect(resetErrBtn).not.toBeNull()
    resetErrBtn?.click()
    await wrapper.vm.$nextTick()
    expect(telemetryStore.sourceFilter).toBe('all')

    wrapper.unmount()
  })

  it('超过 5 个模型时环图与图例聚合其他(+N)且双环图同模型同色，支持红点直达错误页、搜索防抖、节点切换清流水与带入最近请求', async () => {
    vi.useFakeTimers()
    const authStore = useAuthStore()
    authStore.enterUiPreview()
    const agentStore = useAgentTaskStore()
    agentStore.models = [
      {
        id: 'mt',
        modelId: 'z-ai/glm-5.4',
        modelName: 'GLM 5.4',
        billingMode: 'token_usage_with_reserve',
        creditCost: 10,
        inputPrice: 0.2,
        outputPrice: 0.8,
        maxOutput: 8192,
      },
    ]

    const telemetryStore = useTelemetryStore()
    const modelIds = ['m/one', 'm/two', 'm/three', 'm/four', 'm/five', 'm/six']
    telemetryStore.hasUnreadError = true
    telemetryStore.openPanel()
    expect(telemetryStore.activeTab).toBe('errors')

    telemetryStore.snapshot = {
      ...telemetryStore.snapshot,
      summary: {
        ...telemetryStore.snapshot.summary,
        totalRequests: 6,
        successRequests: 6,
        totalTokens: 6000,
        totalCredits: 30,
      },
      tokenDistribution: modelIds.map((modelId, i) => ({
        modelId,
        value: (6 - i) * 100,
        share: 16.7,
      })),
      creditDistribution: [
        { modelId: 'm/two', value: 20, share: 66.7 },
        { modelId: 'm/one', value: 10, share: 33.3 },
      ],
      modelStats: modelIds.map((modelId, i) => ({
        modelId,
        requests: 1,
        retryCount: i === 0 ? 2 : 0,
        tokens: (6 - i) * 100,
        cacheHitRate: 0,
        credits: 5,
        avgTtftMs: 200,
        avgTokensPerSec: 90,
        peakTokensPerSec: 100,
      })),
      events: [
        {
          id: 'evt_latest',
          timestamp: Date.now(),
          sessionId: 's1',
          sessionTitle: 's1',
          turnId: 't1',
          stepIndex: 1,
          modelId: 'z-ai/glm-5.4',
          source: 'cloud',
          status: 'success',
          durationMs: 1000,
          ttftMs: 200,
          outputTokensPerSec: 80,
          promptTokens: 4000,
          completionTokens: 1000,
          cachedPromptTokens: 2000,
          totalTokens: 5000,
          creditsCharged: 5,
          finishReason: 'stop',
          errorMessage: null,
          retried: false,
          failoverFromModelId: 'primary/old-model',
        },
      ],
      filteredEventsTotal: 1,
      errorEvents: [],
      filteredErrorEventsTotal: 0,
      facets: { projects: [], models: modelIds, sessions: [] },
    }
    telemetryStore.setTab('overview')
    const wrapper = mount(UsageToolsPopover, {
      props: { anchorEl: null },
      attachTo: document.body,
    })
    await wrapper.vm.$nextTick()
    expect(document.body.textContent).toContain('其他 (+2)')
    expect(document.body.textContent).toContain('重试 2')
    const donutDots = Array.from(
      document.body.querySelectorAll<HTMLElement>('.ov-donut-panel'),
    ).map((panel) => {
      const map = new Map<string, string>()
      panel.querySelectorAll('.ov-legend-row').forEach((row) => {
        const name = row.querySelector('.ov-legend-name')?.textContent?.trim() || ''
        const color = (row.querySelector('.ov-legend-dot') as HTMLElement | null)?.style.background || ''
        map.set(name, color)
      })
      return map
    })
    expect(donutDots[0].get('two')).toBe(donutDots[1].get('two'))

    // 请求事件渲染 Failover 标签且搜索支持 200ms 静默防抖
    telemetryStore.setTab('requests')
    await wrapper.vm.$nextTick()
    expect(document.body.textContent).toContain('降级自 old-model')
    authStore.isUiPreviewMode = false
    vi.spyOn(runtimeBridge, 'isElectronRuntimeAvailable').mockReturnValue(true)
    const invokeSpy = vi.spyOn(runtimeBridge, 'invoke').mockResolvedValue(telemetryStore.snapshot)
    const input = document.body.querySelector<HTMLInputElement>('.req-search input')
    if (input) {
      input.value = 'abc'
      input.dispatchEvent(new Event('input'))
    }
    vi.advanceTimersByTime(100)
    expect(invokeSpy).not.toHaveBeenCalled()
    expect(telemetryStore.loading).toBe(false)
    vi.advanceTimersByTime(120)
    expect(invokeSpy).toHaveBeenCalledTimes(1)
    expect(telemetryStore.loading).toBe(false)
    authStore.isUiPreviewMode = true

    // 积分换算支持一键带入最近请求与成本拆解，切换后端节点自动清空旧流水
    telemetryStore.setTab('credits')
    telemetryStore.recentLedger = {
      items: [],
      total: 0,
      page: 1,
      pageSize: 10,
      hasMore: false,
    }
    await wrapper.vm.$nextTick()
    document.body.querySelector<HTMLButtonElement>('.cr-fill-btn')?.click()
    await wrapper.vm.$nextTick()
    expect(document.body.textContent).toContain('输入成本')
    expect(document.body.textContent).toContain('输出成本')
    authStore.switchApiBaseUrl('http://localhost:3000')
    await wrapper.vm.$nextTick()
    expect(telemetryStore.recentLedger).toBeNull()

    wrapper.unmount()
    vi.useRealTimers()
  })

  it('支持请求行展开详情与定位会话、tablist/下拉键盘无障碍、流水加载更多及导出/清空确认', async () => {
    const authStore = useAuthStore()
    authStore.enterUiPreview()
    const agentStore = useAgentTaskStore()
    const selectSessionSpy = vi.spyOn(agentStore, 'selectSession').mockResolvedValue(undefined)
    const telemetryStore = useTelemetryStore()
    telemetryStore.snapshot = {
      ...telemetryStore.snapshot,
      summary: {
        ...telemetryStore.snapshot.summary,
        totalRequests: 1,
        successRequests: 1,
      },
      events: [
        {
          id: 'evt_detail',
          timestamp: Date.now(),
          sessionId: 'sess_target',
          sessionTitle: '目标调试会话',
          workspaceRoot: 'D:/repo/demo',
          projectName: 'demo',
          turnId: 'turn_d1',
          stepIndex: 3,
          modelId: 'z-ai/glm-5.4',
          source: 'cloud',
          status: 'success',
          durationMs: 2400,
          ttftMs: 400,
          outputTokensPerSec: 100,
          promptTokens: 1200,
          completionTokens: 200,
          cachedPromptTokens: 0,
          totalTokens: 1400,
          creditsCharged: 5,
          finishReason: 'tool_calls',
          errorMessage: null,
          retried: false,
          failoverFromModelId: null,
        },
      ],
      filteredEventsTotal: 1,
      errorEvents: [],
      filteredErrorEventsTotal: 0,
      facets: { projects: [], models: ['z-ai/glm-5.4'], sessions: [] },
    }
    telemetryStore.open = true

    const wrapper = mount(UsageToolsPopover, {
      props: { anchorEl: null },
      attachTo: document.body,
    })

    // tablist 方向键切换
    const firstTab = document.body.querySelector<HTMLButtonElement>('.tools-tab-btn')
    firstTab?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    await wrapper.vm.$nextTick()
    expect(telemetryStore.activeTab).toBe('requests')

    // 请求行展开详情并定位会话
    document.body.querySelector<HTMLTableRowElement>('.req-row')?.click()
    await wrapper.vm.$nextTick()
    expect(document.body.querySelector('.req-detail-tr')).not.toBeNull()
    expect(document.body.textContent).toContain('工具调用 (tool_calls)')
    expect(document.body.textContent).toContain('Step #3')
    expect(document.body.textContent).toContain('2.00s')
    document.body.querySelector<HTMLButtonElement>('.rd-jump-btn')?.click()
    await Promise.resolve()
    expect(selectSessionSpy).toHaveBeenCalledWith('sess_target', 'D:/repo/demo')
    expect(telemetryStore.open).toBe(false)

    // TelemetrySelect 打开定位选中项与 ArrowDown scrollIntoView
    telemetryStore.open = true
    telemetryStore.setTab('overview')
    await wrapper.vm.$nextTick()
    const scrollSpy = vi.fn()
    HTMLElement.prototype.scrollIntoView = scrollSpy
    const rangeBtn = document.body.querySelector<HTMLButtonElement>('button[aria-label="时间范围"]')
    rangeBtn?.click()
    await wrapper.vm.$nextTick()
    const listbox = document.body.querySelector('[data-telemetry-select-panel]')
    expect(listbox?.getAttribute('aria-activedescendant')).toBeTruthy()
    const beforeId = listbox?.getAttribute('aria-activedescendant')
    rangeBtn?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    await wrapper.vm.$nextTick()
    expect(listbox?.getAttribute('aria-activedescendant')).not.toBe(beforeId)
    expect(scrollSpy).toHaveBeenCalled()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    await wrapper.vm.$nextTick()

    // 导出 CSV 与二次确认清空
    document.body.querySelector<HTMLButtonElement>('button[aria-label="导出遥测数据"]')?.click()
    await wrapper.vm.$nextTick()
    const exportCsvBtn = Array.from(
      document.body.querySelectorAll<HTMLButtonElement>('.tools-export-menu button'),
    ).find((b) => b.textContent?.includes('CSV'))
    exportCsvBtn?.click()
    await Promise.resolve()

    document.body.querySelector<HTMLButtonElement>('button[aria-label="清空本机遥测记录"]')?.click()
    await wrapper.vm.$nextTick()
    expect(document.body.querySelector('.tools-confirm-banner')).not.toBeNull()
    document.body.querySelector<HTMLButtonElement>('.tools-confirm-btn.is-danger')?.click()
    await Promise.resolve()
    await wrapper.vm.$nextTick()
    expect(telemetryStore.snapshot.summary.totalRequests).toBe(0)

    // 最近积分流水加载更多并去重追加
    authStore.isUiPreviewMode = false
    authStore.token = 'jwt-test'
    const getAccountSpy = vi.spyOn(authApi, 'getCurrentUserAccount').mockResolvedValue({
      code: 0,
      message: 'ok',
      data: {
        user: { id: 'u1', username: 'dev', credits: { total: 100, consumed: 20, remaining: 80, reserved: 0 } },
        recentLedger: {
          items: [
            { id: 'l1', type: 'capture', title: '重复项', amount: -5, balanceAfter: 95, createdAt: '2026-12-23T01:00:00Z' },
            { id: 'l2', type: 'capture', title: '第2页扣费', amount: -5, balanceAfter: 90, createdAt: '2026-12-23T00:50:00Z' },
          ],
          total: 2,
          page: 2,
          pageSize: 1,
          hasMore: false,
        },
      },
    })
    telemetryStore.recentLedger = {
      items: [
        { id: 'l1', type: 'capture', title: '第1页扣费', amount: -5, balanceAfter: 95, createdAt: '2026-12-23T01:00:00Z' },
      ],
      total: 2,
      page: 1,
      pageSize: 1,
      hasMore: true,
    }
    telemetryStore.setTab('credits')
    await wrapper.vm.$nextTick()
    document.body.querySelector<HTMLButtonElement>('.cr-ledger-toggle')?.click()
    await wrapper.vm.$nextTick()
    document.body.querySelector<HTMLButtonElement>('.cr-load-more-btn')?.click()
    await Promise.resolve()
    await wrapper.vm.$nextTick()
    expect(getAccountSpy).toHaveBeenCalledWith({ ledgerPage: 2, ledgerPageSize: 1 })
    expect(telemetryStore.recentLedger?.items.map((i) => i.id)).toEqual(['l1', 'l2'])

    wrapper.unmount()
  })
})
