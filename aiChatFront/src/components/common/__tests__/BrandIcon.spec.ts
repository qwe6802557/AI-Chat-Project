import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import BrandIcon, { type BrandIconName } from '../BrandIcon.vue'

describe('BrandIcon', () => {
  const brands: BrandIconName[] = ['wechat', 'qq', 'feishu', 'dingtalk', 'wecom']

  it.each(brands)('renders %s vector icon cleanly in color and mono variants', (name) => {
    const colorWrapper = mount(BrandIcon, {
      props: { name, variant: 'color', size: 20 },
    })
    const monoWrapper = mount(BrandIcon, {
      props: { name, variant: 'mono', size: 18 },
    })

    expect(colorWrapper.find('svg').exists()).toBe(true)
    expect(colorWrapper.find('svg').attributes('width')).toBe('20')
    expect(monoWrapper.find('svg').attributes('width')).toBe('18')
    expect(monoWrapper.html()).toContain('currentColor')
  })
})
