import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { useAuthStore } from '@/stores/auth'
import { useCloudSyncStore } from '@/stores/cloudSync'
import { useEcosystemStore } from '@/stores/ecosystem'
import { PLUGIN_MARKETPLACE_CATALOG, usePluginsStore } from '@/stores/plugins'
import { usePresentationStore } from '@/stores/presentation'
import { useWorkbenchLayoutStore } from '@/stores/workbenchLayout'
import PluginsView from '../PluginsView.vue'

describe('PluginsView', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
    const auth = useAuthStore()
    auth.enterUiPreview()
    useEcosystemStore().hydratePreviewEcosystem()
    useCloudSyncStore().hydratePreviewCloud()
    void usePresentationStore().refreshAll()
  })

  it('支持市场/已安装切换、搜索过滤且不展示隐式后端基础工具', async () => {
    const layout = useWorkbenchLayoutStore()
    layout.openPluginsView({ segment: 'marketplace' })

    const wrapper = mount(PluginsView)
    expect(wrapper.find('.featured-banner').text()).toContain('ERJ PPT 引擎')

    // 隐式系统内置工具不得显式出现在插件市场中
    const catalogIds = PLUGIN_MARKETPLACE_CATALOG.map((p) => p.id)
    expect(catalogIds).not.toContain('web_search_v2')
    expect(catalogIds).not.toContain('weather')
    expect(catalogIds).not.toContain('calculator')
    expect(catalogIds).not.toContain('clock_calendar')
    expect(catalogIds).not.toContain('url_fetcher')
    expect(catalogIds).not.toContain('code_interpreter')

    // 检索过滤
    await wrapper.find('.search-input').setValue('Context7')
    await wrapper.vm.$nextTick()
    expect(wrapper.findAll('.shelf-row')).toHaveLength(1)
    expect(wrapper.find('.shelf-row').text()).toContain('Context7')

    // 切换至已安装视图
    await wrapper.find('.search-input').setValue('')
    await wrapper.findAll('.seg-btn')[1]!.trigger('click')
    await wrapper.vm.$nextTick()
    expect(layout.pluginViewSegment).toBe('installed')
    expect(wrapper.text()).toContain('ERJ PPT 引擎')
    expect(wrapper.text()).toContain('技能与规则')
    expect(wrapper.text()).toContain('+ 5 内置')
    expect(wrapper.text()).toContain('MCP 服务器')
  })

  it('兼容 openMcpModal(tab) 直接跳转至对应管理面板并可进入 PPT 工作室', async () => {
    const layout = useWorkbenchLayoutStore()
    const plugins = usePluginsStore()
    await plugins.syncPrefs()

    layout.openMcpModal('cloud-kb')
    expect(layout.viewMode).toBe('plugins')
    expect(layout.pluginManageTab).toBe('cloud-kb')

    const wrapper = mount(PluginsView)
    expect(wrapper.find('.stage-title').text()).toBe('知识库挂载')

    layout.pluginManageTab = 'ppt-studio'
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain('默认视觉偏好')
    expect(wrapper.text()).toContain('我的演示文稿')
  })
})
