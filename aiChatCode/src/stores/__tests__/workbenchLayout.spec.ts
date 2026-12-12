import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useWorkbenchLayoutStore } from '../workbenchLayout'

describe('useWorkbenchLayoutStore', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('支持双形态切换、默认视图持久化、BYOK 路由配置与 MCP 服务登记', () => {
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

    store.addMcpServer({
      name: 'context7',
      transport: 'stdio',
      endpoint: 'npx -y @upstash/context7-mcp',
      enabled: true,
    })
    expect(store.enabledMcpCount).toBe(1)

    const srvId = store.mcpServers[0].id
    store.toggleMcpServer(srvId)
    expect(store.enabledMcpCount).toBe(0)
    store.toggleMcpServer(srvId)

    // 重建 Pinia 实例验证持久化恢复
    setActivePinia(createPinia())
    const restored = useWorkbenchLayoutStore()
    expect(restored.defaultViewMode).toBe('split')
    expect(restored.viewMode).toBe('split')
    expect(restored.isByokActive).toBe(true)
    expect(restored.byokConfig.modelId).toBe('deepseek-reasoner')
    expect(restored.mcpServers).toHaveLength(1)

    restored.removeMcpServer(srvId)
    expect(restored.mcpServers).toHaveLength(0)
  })
})
