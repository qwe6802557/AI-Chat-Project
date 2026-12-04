import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as presentationApi from '@/api/presentation'
import type { PresentationDeliveryItem } from '../../../utils/presentationPayload'
import PresentationRethemePopover from '../PresentationRethemePopover.vue'

describe('PresentationRethemePopover', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('calls retheme API with 0 credits and emits updated delivery item', async () => {
    const rethemeSpy = vi.spyOn(presentationApi, 'rethemePresentation').mockResolvedValueOnce({
      code: 0,
      message: 'success',
      data: {
        message: '已免费切换为「暖陶艺术建筑」（v2，消耗 0 积分）',
        presentation: {
          presentationId: 'ppt_v2_rethemed',
          artifactId: 'ppt_deck_1',
          version: 2,
          title: 'Q3 经营复盘报告',
          theme: 'terracotta_atelier',
          themeLabel: '暖陶艺术建筑',
          accentColor: '#0EA5E9',
          customAccentHex: '#0EA5E9',
          slideCount: 8,
          sizeBytes: 190000,
          fileName: 'Q3 经营复盘报告.pptx',
          downloadUrl: '/files/generated/ppt_v2_rethemed/download?sig=1',
          previewUrl: '/files/generated/ppt_v2_rethemed/preview?sig=1',
          creditsCharged: 0,
          createdAt: '2026-12-04T12:00:00.000Z',
        },
      },
    })

    const baseItem: PresentationDeliveryItem = {
      key: 'call_ppt_1',
      status: 'success',
      presentationId: 'ppt_v1_id',
      artifactId: 'ppt_deck_1',
      version: 1,
      title: 'Q3 经营复盘报告',
      theme: 'editorial_cobalt',
      themeLabel: '建筑画廊蓝',
      accentColor: '#2563EB',
      slideCount: 8,
      sizeBytes: 184320,
      downloadUrl: '/files/generated/ppt_v1_id/download',
      previewUrl: '/files/generated/ppt_v1_id/preview',
      creditsCharged: 30,
    }

    const wrapper = mount(PresentationRethemePopover, {
      props: { item: baseItem },
      global: {
        stubs: {
          'a-popover': {
            template: '<div><slot /><div class="popover-stub"><slot name="content" /></div></div>',
          },
        },
      },
    })

    await wrapper.find('[data-theme-id="terracotta_atelier"]').trigger('click')
    const hexInput = wrapper.find('.hex-input')
    await hexInput.setValue('#0EA5E9')
    await hexInput.trigger('blur')

    await wrapper.find('.apply-retheme-btn').trigger('click')
    await Promise.resolve()
    await Promise.resolve()

    expect(rethemeSpy).toHaveBeenCalledWith('ppt_v1_id', {
      theme: 'terracotta_atelier',
      customAccentHex: '#0EA5E9',
    })

    const emitted = wrapper.emitted('rethemed')
    expect(emitted).toHaveLength(1)
    expect(emitted?.[0]?.[0]).toMatchObject({
      key: 'call_ppt_1',
      presentationId: 'ppt_v2_rethemed',
      version: 2,
      theme: 'terracotta_atelier',
      themeLabel: '暖陶艺术建筑',
      creditsCharged: 0,
    })
  })
})
