import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useWorkbenchLayoutStore } from '../workbenchLayout'

describe('useWorkbenchLayoutStore', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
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
})
