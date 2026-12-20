import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { useAuthStore } from '@/stores/auth'
import { usePluginsStore } from '@/stores/plugins'
import { usePresentationStore } from '@/stores/presentation'
import PptEnginePanel from '../PptEnginePanel.vue'

describe('PptEnginePanel', () => {
  beforeEach(async () => {
    localStorage.clear()
    setActivePinia(createPinia())
    useAuthStore().enterUiPreview()
    await usePluginsStore().syncPrefs()
    await usePresentationStore().refreshAll()
  })

  it('展示默认视觉偏好与演示文稿列表，并支持发起带参对话创作与切换插件开关', async () => {
    const plugins = usePluginsStore()
    const wrapper = mount(PptEnginePanel)

    expect(wrapper.findAll('.deck-row')).toHaveLength(2)

    // 切换默认主题偏好
    const secondTheme = wrapper.findAll('.theme-chip')[1]!
    await secondTheme.trigger('click')
    expect(plugins.pptStylePref.theme).toBe('obsidian_slate')

    // 打开新建 PPT 表单并带入对话
    await wrapper.find('.head-actions .cta-primary').trigger('click')
    await wrapper.find('.composer-box input[type="text"]').setValue('ERJ Code 插件中心方案')
    await wrapper.find('.composer-box').trigger('submit')

    const emitted = wrapper.emitted('apply-skill')
    expect(emitted?.[0]?.[0]).toContain('generate_presentation')
    expect(emitted?.[0]?.[0]).toContain('ERJ Code 插件中心方案')

    // 停用插件开关
    await wrapper.find('.switch-btn').trigger('click')
    expect(plugins.isPluginEnabled('erj-ppt')).toBe(false)
  })
})
