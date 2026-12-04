import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { usePresentationStyleStore } from '@/stores/presentationStyle'
import PptStylePopover from '../PptStylePopover.vue'

describe('PptStylePopover', () => {
  beforeEach(() => {
    window.localStorage.clear()
    setActivePinia(createPinia())
  })

  it('syncs selected theme, density and speaker notes preference with presentationStyle store', async () => {
    const store = usePresentationStyleStore()
    const wrapper = mount(PptStylePopover, {
      global: {
        stubs: {
          'a-popover': {
            template: '<div><slot /><div class="popover-stub"><slot name="content" /></div></div>',
          },
          'a-tooltip': {
            template: '<div><slot /></div>',
          },
          'a-switch': {
            props: ['checked'],
            emits: ['change'],
            template:
              '<button type="button" class="switch-stub" @click="$emit(\'change\', !checked)">{{ checked }}</button>',
          },
        },
      },
    })

    expect(wrapper.find('.trigger-theme-badge').text()).toBe('画廊蓝')
    expect(store.visualMode).toBe('editorial')

    await wrapper.find('[data-theme-id="obsidian_gold"]').trigger('click')
    expect(store.theme).toBe('obsidian_gold')
    expect(wrapper.find('.trigger-theme-badge').text()).toBe('鎏金黑炭')

    await wrapper.find('[data-visual-mode="showcase"]').trigger('click')
    expect(store.visualMode).toBe('showcase')

    await wrapper.findAll('.density-btn')[1]!.trigger('click')
    expect(store.density).toBe('detailed')

    await wrapper.find('.switch-stub').trigger('click')
    expect(store.includeSpeakerNotes).toBe(true)

    expect(store.toRequestPayload()).toEqual({
      theme: 'obsidian_gold',
      density: 'detailed',
      includeSpeakerNotes: true,
      visualMode: 'showcase',
    })

    await wrapper.find('.reset-link').trigger('click')
    expect(store.visualMode).toBe('editorial')
  })
})
