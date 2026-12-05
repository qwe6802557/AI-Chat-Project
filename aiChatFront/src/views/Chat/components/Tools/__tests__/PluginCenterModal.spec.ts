import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { useToolsStore } from '@/stores/tools'
import PluginCenterModal from '../../PluginCenterModal.vue'

describe('PluginCenterModal', () => {
  beforeEach(() => {
    window.localStorage.clear()
    setActivePinia(createPinia())
  })

  function mountModal() {
    return mount(PluginCenterModal, {
      global: {
        stubs: {
          Teleport: true,
          'a-switch': {
            props: ['checked'],
            emits: ['change'],
            template:
              '<button type="button" class="switch-stub" @click="$emit(\'change\', !checked)">{{ checked }}</button>',
          },
        },
      },
    })
  }

  it('filters 9 plugins by segmented category tabs and live search, with empty-state reset', async () => {
    const store = useToolsStore()
    store.openPluginCenter()
    const wrapper = mountModal()

    expect(wrapper.findAll('[data-tool-card]')).toHaveLength(9)
    expect(wrapper.find('.enabled-stat-pill').text()).toBe('已启用 3 / 9')

    await wrapper.find('[data-category-tab="data"]').trigger('click')
    expect(wrapper.findAll('[data-tool-card]')).toHaveLength(4)

    await wrapper.find('[data-category-tab="all"]').trigger('click')
    await wrapper.find('.search-input').setValue('PPT')
    expect(wrapper.findAll('[data-tool-card]')).toHaveLength(1)
    expect(wrapper.find('[data-tool-card="generate_presentation"]').exists()).toBe(true)

    await wrapper.find('.search-input').setValue('不存在的关键词')
    expect(wrapper.find('.empty-filter-state').exists()).toBe(true)
    await wrapper.find('.empty-reset-btn').trigger('click')
    expect(wrapper.findAll('[data-tool-card]')).toHaveLength(9)
  })

  it('supports one-click scenario presets, batch actions, card toggle, and closing', async () => {
    const store = useToolsStore()
    store.openPluginCenter()
    const wrapper = mountModal()

    await wrapper.find('[data-scenario-id="data_ppt_suite"]').trigger('click')
    expect(store.isDataPresentationSuiteEnabled()).toBe(true)
    expect(
      wrapper.find('[data-tool-card="generate_presentation"] .mounted-indicator').text(),
    ).toContain('已挂载')

    await wrapper.find('.batch-link-btn.is-danger').trigger('click')
    expect(store.enabledTools).toHaveLength(0)

    await wrapper.find('.batch-link-btn.is-accent').trigger('click')
    expect(store.enabledTools).toHaveLength(9)

    await wrapper.find('[data-scenario-action="reset-default"]').trigger('click')
    expect(store.enabledTools).toEqual(['web_search_v2', 'code_interpreter', 'calculator'])

    await wrapper.find('.done-primary-btn').trigger('click')
    expect(store.isPluginCenterOpen).toBe(false)
  })
})
