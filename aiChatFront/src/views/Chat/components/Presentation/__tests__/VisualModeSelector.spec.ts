import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import VisualModeSelector from '../VisualModeSelector.vue'

describe('VisualModeSelector', () => {
  it('renders all 3 visual modes with editorial selected by default and emits updates', async () => {
    const wrapper = mount(VisualModeSelector, {
      props: {
        modelValue: 'editorial',
      },
    })

    const buttons = wrapper.findAll('.mode-btn')
    expect(buttons).toHaveLength(3)
    expect(buttons.map((b) => b.text())).toEqual(['纯矢量', '精装', '画报'])
    expect(wrapper.find('[data-visual-mode="editorial"]').classes()).toContain('is-active')
    expect(wrapper.find('.visual-mode-desc').text()).toContain('2~3 张定制配图')

    await wrapper.find('[data-visual-mode="showcase"]').trigger('click')
    expect(wrapper.emitted('update:modelValue')).toEqual([['showcase']])

    await wrapper.setProps({ modelValue: 'none' })
    expect(wrapper.find('[data-visual-mode="none"]').classes()).toContain('is-active')
    expect(wrapper.find('.visual-mode-desc').text()).toContain('零生图耗时')
  })

  it('does not emit when disabled or clicking the already active mode', async () => {
    const wrapper = mount(VisualModeSelector, {
      props: {
        modelValue: 'editorial',
        disabled: true,
      },
    })

    await wrapper.find('[data-visual-mode="showcase"]').trigger('click')
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
  })
})
