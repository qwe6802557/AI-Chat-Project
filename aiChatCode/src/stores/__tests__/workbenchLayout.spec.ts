import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useWorkbenchLayoutStore } from '../workbenchLayout'

const originalErjCodeAPI = window.erjCodeAPI
const flushAsync = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

describe('useWorkbenchLayoutStore', () => {
  beforeEach(() => {
    localStorage.clear()
    window.erjCodeAPI = undefined
    setActivePinia(createPinia())
  })

  afterEach(() => {
    window.erjCodeAPI = originalErjCodeAPI
    vi.restoreAllMocks()
  })

  it('支持双形态切换、默认视图持久化与 BYOK / 双模型路由配置', () => {
    const store = useWorkbenchLayoutStore()

    expect(store.viewMode).toBe('overview')
    expect(store.isByokActive).toBe(false)

    store.switchToSplit('terminal')
    expect(store.viewMode).toBe('split')
    expect(store.splitCenterMode).toBe('terminal')

    store.setDefaultViewMode('split')
    store.updateByokConfig({
      enabled: true,
      baseUrl: 'https://api.deepseek.com/v1',
      apiKey: 'sk-test-byok-key',
      modelId: 'deepseek-reasoner',
    })
    expect(store.isByokActive).toBe(true)

    store.updateDualModelConfig({
      enabled: true,
      plannerModelId: 'deepseek/deepseek-r1',
      executorModelId: 'z-ai/glm-5.4',
    })

    // 重建 Pinia 实例验证持久化恢复
    setActivePinia(createPinia())
    const restored = useWorkbenchLayoutStore()
    expect(restored.defaultViewMode).toBe('split')
    expect(restored.viewMode).toBe('split')
    expect(restored.isByokActive).toBe(true)
    expect(restored.byokConfig.modelId).toBe('deepseek-reasoner')
    expect(restored.dualModelConfig.enabled).toBe(true)
    expect(restored.dualModelConfig.plannerModelId).toBe('deepseek/deepseek-r1')
  })

  it('桌面端自动将历史 localStorage BYOK 明文密钥迁移至 safeStorage 保险库并彻底擦除本地明文', async () => {
    let vaultValue: string | null = null
    const saveByokApiKey = vi.fn(async (key: string) => {
      vaultValue = key
      return { persisted: true, encrypted: true }
    })
    const loadByokApiKey = vi.fn(async () => vaultValue)
    const clearByokApiKey = vi.fn(async () => {
      vaultValue = null
      return true
    })

    window.erjCodeAPI = {
      saveByokApiKey,
      loadByokApiKey,
      clearByokApiKey,
    } as unknown as Window['erjCodeAPI']

    localStorage.setItem(
      'erj_code_byok_v1',
      JSON.stringify({
        enabled: true,
        providerName: 'DeepSeek',
        baseUrl: 'https://api.deepseek.com/v1',
        apiKey: 'sk-legacy-plain-999',
        modelId: 'deepseek-chat',
      }),
    )

    const store = useWorkbenchLayoutStore()
    await store.initByokCredentials()

    expect(saveByokApiKey).toHaveBeenCalledWith('sk-legacy-plain-999')
    expect(store.byokConfig.apiKey).toBe('sk-legacy-plain-999')
    expect(store.isByokActive).toBe(true)
    const migratedRaw = localStorage.getItem('erj_code_byok_v1') || ''
    expect(migratedRaw).not.toContain('sk-legacy-plain-999')
    expect('apiKey' in JSON.parse(migratedRaw)).toBe(false)

    setActivePinia(createPinia())
    const restored = useWorkbenchLayoutStore()
    expect(restored.byokConfig.apiKey).toBe('')
    await restored.initByokCredentials()
    expect(loadByokApiKey).toHaveBeenCalledTimes(1)
    expect(restored.byokConfig.apiKey).toBe('sk-legacy-plain-999')
    expect(restored.isByokActive).toBe(true)

    restored.updateByokConfig({ apiKey: 'sk-rapid-1' })
    restored.updateByokConfig({ apiKey: 'sk-rapid-2' })
    await flushAsync()
    expect(vaultValue).toBe('sk-rapid-2')
    expect(localStorage.getItem('erj_code_byok_v1') || '').not.toContain('sk-rapid-2')

    restored.updateByokConfig({ apiKey: '' })
    await flushAsync()
    expect(clearByokApiKey).toHaveBeenCalledTimes(1)
    expect(vaultValue).toBeNull()
    expect(restored.isByokActive).toBe(false)
  })
})
