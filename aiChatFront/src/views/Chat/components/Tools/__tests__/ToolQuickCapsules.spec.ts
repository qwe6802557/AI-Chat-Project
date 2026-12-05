import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { useToolsStore } from '@/stores/tools'
import ToolQuickCapsules from '../../ToolQuickCapsules.vue'

describe('ToolQuickCapsules', () => {
  beforeEach(() => {
    window.localStorage.clear()
    setActivePinia(createPinia())
  })

  function mountPopover() {
    return mount(ToolQuickCapsules, {
      global: {
        stubs: {
          'a-popover': {
            template: '<div><slot /><div class="popover-stub"><slot name="content" /></div></div>',
          },
          'a-tooltip': {
            template: '<div><slot /></div>',
          },
          'a-switch': {
            props: ['checked', 'disabled'],
            emits: ['change'],
            template:
              '<button type="button" class="switch-stub" :disabled="disabled" @click="$emit(\'change\', !checked)">{{ checked }}</button>',
          },
        },
      },
    })
  }

  it('renders all 9 real tools across categorized rows and compact utility pills', async () => {
    const store = useToolsStore()
    const wrapper = mountPopover()

    expect(wrapper.find('.active-counter').text()).toBe('3 / 9 已启用')
    expect(wrapper.findAll('.tool-row')).toHaveLength(6)
    expect(wrapper.findAll('.utility-pill')).toHaveLength(3)
    expect(wrapper.find('[data-quick-tool="generate_presentation"]').text()).toContain('30 积分')

    // 点击实用胶囊「实时天气」切换启用态
    await wrapper.find('[data-quick-tool="weather"]').trigger('click')
    expect(store.isToolEnabled('weather')).toBe(true)
    expect(wrapper.find('.active-counter').text()).toBe('4 / 9 已启用')
  })

  it('toggles quick scenario presets, resets defaults, and opens PluginCenterModal', async () => {
    const store = useToolsStore()
    const wrapper = mountPopover()

    await wrapper.find('[data-scenario-id="data_ppt_suite"]').trigger('click')
    expect(store.isDataPresentationSuiteEnabled()).toBe(true)

    await wrapper.find('.header-ghost-btn:not(.is-accent)').trigger('click')
    expect(store.enabledTools).toEqual(['web_search_v2', 'code_interpreter', 'calculator'])

    await wrapper.find('.center-entry-btn').trigger('click')
    expect(store.isPluginCenterOpen).toBe(true)
  })
})
