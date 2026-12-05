import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import PresentationTelemetryBadges from '../PresentationTelemetryBadges.vue'
import type { PresentationDeliveryItem } from '../../../utils/presentationPayload'

describe('PresentationTelemetryBadges', () => {
  const baseItem: PresentationDeliveryItem = {
    key: 'ppt-badge-1',
    status: 'success',
    presentationId: 'ppt_1',
    artifactId: 'art_1',
    version: 1,
    title: '战略蓝图',
    themeLabel: '建筑画廊蓝',
    accentColor: '#2563EB',
    slideCount: 10,
    visualCount: 2,
    infographicCount: 3,
    brandName: '星澜科技',
    sizeBytes: 245760,
    creditsCharged: 30,
  }

  it('renders infographic count chip alongside visual and brand chips', () => {
    const wrapper = mount(PresentationTelemetryBadges, {
      props: { item: baseItem },
    })

    expect(wrapper.text()).toContain('10 页')
    expect(wrapper.text()).toContain('建筑画廊蓝')
    expect(wrapper.text()).toContain('含 2 张定制配图')
    expect(wrapper.find('[data-testid="infographic-count-chip"]').text()).toBe(
      '含 3 页矢量信息图',
    )
    expect(wrapper.text()).toContain('品牌 · 星澜科技')
    expect(wrapper.text()).toContain('消耗 30 积分')
  })

  it('hides infographic count chip when infographicCount is zero or undefined', () => {
    const wrapper = mount(PresentationTelemetryBadges, {
      props: {
        item: {
          ...baseItem,
          infographicCount: 0,
          creditsCharged: 0,
          freeActionLabel: '免费精修 · 0 积分',
        },
      },
    })

    expect(wrapper.find('[data-testid="infographic-count-chip"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('免费精修 · 0 积分')
  })
})
