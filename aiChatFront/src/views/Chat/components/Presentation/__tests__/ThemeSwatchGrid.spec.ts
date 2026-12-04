import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import ThemeSwatchGrid from '../ThemeSwatchGrid.vue'

describe('ThemeSwatchGrid', () => {
  it('renders all 8 commercial themes and emits selected theme & custom brand hex', async () => {
    const wrapper = mount(ThemeSwatchGrid, {
      props: {
        modelValue: 'editorial_cobalt',
        customAccentHex: '',
      },
    })

    const cards = wrapper.findAll('.swatch-card')
    expect(cards).toHaveLength(8)
    expect(wrapper.find('.swatch-card.is-active').attributes('data-theme-id')).toBe(
      'editorial_cobalt',
    )

    await wrapper.find('[data-theme-id="obsidian_gold"]').trigger('click')
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual(['obsidian_gold'])

    const hexInput = wrapper.find('.hex-input')
    await hexInput.setValue('#0ea5e9')
    await hexInput.trigger('blur')
    expect(wrapper.emitted('update:customAccentHex')?.[0]).toEqual(['#0EA5E9'])
  })
})
