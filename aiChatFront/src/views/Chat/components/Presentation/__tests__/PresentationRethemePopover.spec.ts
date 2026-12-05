import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as presentationApi from '@/api/presentation'
import { usePresentationStyleStore } from '@/stores/presentationStyle'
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

  it('applies full multi-brand preset (theme, accent, scoped logo, brandName) with 0 credits', async () => {
    setActivePinia(createPinia())
    const store = usePresentationStyleStore()
    store.brandPresets = [
      {
        id: 'preset_client_gold',
        name: '客户鎏金版',
        theme: 'obsidian_gold',
        customAccentHex: '#E2B45C',
        brandName: '金石资本',
        logoId: 'logo_998877665544',
        logo: {
          logoId: 'logo_998877665544',
          assetPath: 'presentations/brands/u1/logo_998877665544.png',
          tone: 'light',
          width: 220,
          height: 70,
          updatedAt: '2026-12-05T08:00:00.000Z',
          previewDataUri: 'data:image/png;base64,gold',
        },
        isDefault: false,
        createdAt: '2026-12-05T08:00:00.000Z',
        updatedAt: '2026-12-05T08:00:00.000Z',
      },
    ]

    const rethemeSpy = vi.spyOn(presentationApi, 'rethemePresentation').mockResolvedValueOnce({
      code: 0,
      message: 'success',
      data: {
        message: '已免费切换为「鎏金黑炭年报」（v2，消耗 0 积分）',
        presentation: {
          presentationId: 'ppt_v2_gold',
          artifactId: 'ppt_deck_1',
          version: 2,
          title: 'Q3 经营复盘报告',
          theme: 'obsidian_gold',
          themeLabel: '鎏金黑炭年报',
          accentColor: '#E2B45C',
          customAccentHex: '#E2B45C',
          hasBrandLogo: true,
          brandLogoId: 'logo_998877665544',
          brandName: '金石资本',
          slideCount: 8,
          sizeBytes: 192000,
          fileName: 'Q3 经营复盘报告.pptx',
          downloadUrl: '/files/generated/ppt_v2_gold/download?sig=1',
          previewUrl: '/files/generated/ppt_v2_gold/preview?sig=1',
          creditsCharged: 0,
          createdAt: '2026-12-05T08:10:00.000Z',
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
          Teleport: true,
          'a-popover': {
            template: '<div><slot /><div class="popover-stub"><slot name="content" /></div></div>',
          },
        },
      },
    })

    await wrapper.find('[data-preset-id="preset_client_gold"]').trigger('click')
    await wrapper.find('.apply-retheme-btn').trigger('click')
    await flushPromises()

    expect(rethemeSpy).toHaveBeenCalledWith('ppt_v1_id', {
      theme: 'obsidian_gold',
      customAccentHex: '#E2B45C',
      brandLogoId: 'logo_998877665544',
      brandName: '金石资本',
    })
  })
})
