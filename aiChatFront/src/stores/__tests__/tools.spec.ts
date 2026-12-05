import { describe, it, expect, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useToolsStore } from '../tools'

describe('useToolsStore', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.clear()
  })

  it('应该包含 9 大核心内置工具（含多表格分析与 PPT 生成）', () => {
    const store = useToolsStore()
    expect(store.availableTools.length).toBe(9)
    const ids = store.availableTools.map((t) => t.id)
    expect(ids).toContain('code_interpreter')
    expect(ids).toContain('web_search_v2')
    expect(ids).toContain('calculator')
    expect(ids).toContain('weather')
    expect(ids).toContain('clock_calendar')
    expect(ids).toContain('url_fetcher')
    expect(ids).toContain('inspect_spreadsheets')
    expect(ids).toContain('query_spreadsheets')
    expect(ids).toContain('generate_presentation')

    expect(store.isDataPresentationSuiteEnabled()).toBe(false)
    store.enableDataPresentationSuite()
    expect(store.isDataPresentationSuiteEnabled()).toBe(true)
  })

  it('能够切换工具的启用与禁用状态', () => {
    const store = useToolsStore()
    store.disableTool('weather')
    expect(store.isToolEnabled('weather')).toBe(false)

    store.toggleTool('weather')
    expect(store.isToolEnabled('weather')).toBe(true)

    store.toggleTool('weather')
    expect(store.isToolEnabled('weather')).toBe(false)
  })

  it('支持打开与关闭插件中心弹窗', () => {
    const store = useToolsStore()
    expect(store.isPluginCenterOpen).toBe(false)

    store.openPluginCenter()
    expect(store.isPluginCenterOpen).toBe(true)

    store.closePluginCenter()
    expect(store.isPluginCenterOpen).toBe(false)
  })

  it('支持快捷场景套件切换、恢复默认推荐与批量启停', () => {
    const store = useToolsStore()
    store.disableAllTools()
    expect(store.enabledTools).toEqual([])

    const mounted = store.toggleToolSuite([
      'inspect_spreadsheets',
      'query_spreadsheets',
      'generate_presentation',
    ])
    expect(mounted).toBe(true)
    expect(store.isDataPresentationSuiteEnabled()).toBe(true)

    const unmounted = store.toggleToolSuite([
      'inspect_spreadsheets',
      'query_spreadsheets',
      'generate_presentation',
    ])
    expect(unmounted).toBe(false)
    expect(store.isDataPresentationSuiteEnabled()).toBe(false)

    store.enableAllTools()
    expect(store.enabledTools).toHaveLength(9)

    store.resetToDefaultTools()
    expect(store.enabledTools).toEqual(['web_search_v2', 'code_interpreter', 'calculator'])
  })
})
