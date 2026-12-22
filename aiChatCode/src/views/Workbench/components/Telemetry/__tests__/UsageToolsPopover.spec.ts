import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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
      facets: {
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

    // 验证请求事件速度固定保留一位小数
    tabs[1].click()
    await wrapper.vm.$nextTick()
    expect(document.body.textContent).toContain('88.5 tok/s')

    // 切换到错误事件并验证一键复制
    tabs[2].click()
    await wrapper.vm.$nextTick()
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
})
