import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as presentationApi from '@/api/presentation'
import { usePresentationStyleStore } from '@/stores/presentationStyle'
import PptStylePopover from '../PptStylePopover.vue'

describe('PptStylePopover', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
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

  it('hydrates default brand preset and switches presets cleanly from BrandPresetBar', async () => {
    vi.spyOn(presentationApi, 'fetchBrandPresets').mockResolvedValueOnce({
      code: 0,
      message: 'success',
      data: {
        maxPresets: 8,
        currentLogo: null,
        presets: [
          {
            id: 'preset_default_01',
            name: '翡翠财报',
            theme: 'emerald_finance',
            customAccentHex: '#059669',
            brandName: '星澜财务部',
            logoId: 'logo_aaaa1111bbbb',
            logo: {
              logoId: 'logo_aaaa1111bbbb',
              assetPath: 'presentations/brands/u1/logo_aaaa1111bbbb.png',
              tone: 'dark',
              width: 200,
              height: 60,
              updatedAt: '2026-12-05T08:00:00.000Z',
              previewDataUri: 'data:image/png;base64,aaa',
            },
            isDefault: true,
            createdAt: '2026-12-05T08:00:00.000Z',
            updatedAt: '2026-12-05T08:00:00.000Z',
          },
          {
            id: 'preset_client_02',
            name: '客户黑金',
            theme: 'obsidian_gold',
            brandName: '客户集团',
            logo: null,
            isDefault: false,
            createdAt: '2026-12-05T08:01:00.000Z',
            updatedAt: '2026-12-05T08:01:00.000Z',
          },
        ],
      },
    })

    const store = usePresentationStyleStore()
    await store.ensureBrandPresetsLoaded()
    await flushPromises()

    expect(store.activePresetId).toBe('preset_default_01')
    expect(store.theme).toBe('emerald_finance')
    expect(store.toRequestPayload()).toMatchObject({
      theme: 'emerald_finance',
      customAccentHex: '#059669',
      brandLogoId: 'logo_aaaa1111bbbb',
      brandName: '星澜财务部',
    })

    const wrapper = mount(PptStylePopover, {
      global: {
        stubs: {
          Teleport: true,
          'a-popover': {
            template: '<div><slot /><div class="popover-stub"><slot name="content" /></div></div>',
          },
          'a-tooltip': {
            template: '<div><slot /></div>',
          },
          'a-switch': {
            props: ['checked'],
            emits: ['change'],
            template: '<button type="button" class="switch-stub" />',
          },
        },
      },
    })

    expect(wrapper.find('.trigger-theme-badge').text()).toBe('翡翠财报')

    // 切换至无 Logo 的「客户黑金」方案，自动关闭 Logo 避免误印旧客户徽标
    await wrapper.find('[data-preset-id="preset_client_02"]').trigger('click')
    expect(store.theme).toBe('obsidian_gold')
    expect(store.brandLogoEnabled).toBe(false)
    expect(store.toRequestPayload().brandLogoId).toBeUndefined()
    expect(store.toRequestPayload().brandName).toBe('客户集团')
  })
})
