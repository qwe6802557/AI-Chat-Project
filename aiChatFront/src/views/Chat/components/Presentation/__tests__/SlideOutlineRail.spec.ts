import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import SlideOutlineRail from '../SlideOutlineRail.vue'

describe('SlideOutlineRail', () => {
  const slides = [
    {
      uid: 's0',
      sourceIndex: 0,
      layout: 'cover',
      layoutLabel: '封面',
      title: '战略蓝图',
      speakerNotes: '开场词',
    },
    {
      uid: 's1',
      sourceIndex: 1,
      layout: 'funnel_flow',
      layoutLabel: '转化漏斗',
      title: '增长漏斗',
      speakerNotes: '',
    },
  ]

  it('renders outline items with layout labels, notes indicator, and emits reorder/delete events', async () => {
    const wrapper = mount(SlideOutlineRail, {
      props: { slides, activeUid: 's0' },
    })

    const items = wrapper.findAll('[data-testid="outline-slide-item"]')
    expect(items).toHaveLength(2)
    expect(wrapper.text()).toContain('转化漏斗')
    expect(items[0]!.find('.notes-dot').exists()).toBe(true)
    expect(items[1]!.find('.notes-dot').exists()).toBe(false)

    // 第 1 页禁用上移，第 2 页禁用下移
    expect(items[0]!.find('[data-testid="move-up-btn"]').attributes('disabled')).toBeDefined()
    expect(items[1]!.find('[data-testid="move-down-btn"]').attributes('disabled')).toBeDefined()

    await items[1]!.trigger('click')
    expect(wrapper.emitted('select')?.[0]).toEqual(['s1'])

    await items[1]!.find('[data-testid="move-up-btn"]').trigger('click')
    expect(wrapper.emitted('moveUp')?.[0]).toEqual([1])

    await items[0]!.find('[data-testid="delete-slide-btn"]').trigger('click')
    expect(wrapper.emitted('remove')?.[0]).toEqual([0])
  })

  it('disables delete button when only one slide remains', () => {
    const wrapper = mount(SlideOutlineRail, {
      props: { slides: [slides[0]!], activeUid: 's0' },
    })

    expect(
      wrapper.find('[data-testid="delete-slide-btn"]').attributes('disabled'),
    ).toBeDefined()
  })
})
