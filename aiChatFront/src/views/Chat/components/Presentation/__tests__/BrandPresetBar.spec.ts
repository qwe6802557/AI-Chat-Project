import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import type { BrandPresetItem } from '@/interface/presentation'
import BrandPresetBar from '../BrandPresetBar.vue'

const SAMPLE_PRESETS: BrandPresetItem[] = [
  {
    id: 'preset_cobalt_01',
    name: '星澜蓝路演',
    theme: 'editorial_cobalt',
    customAccentHex: '#2563EB',
    brandName: '星澜科技',
    logoId: 'logo_111122223333',
    logo: {
      logoId: 'logo_111122223333',
      assetPath: 'presentations/brands/u1/logo_111122223333.png',
      tone: 'dark',
      width: 240,
      height: 80,
      updatedAt: '2026-12-05T08:00:00.000Z',
      previewDataUri: 'data:image/png;base64,abc',
    },
    isDefault: true,
    createdAt: '2026-12-05T08:00:00.000Z',
    updatedAt: '2026-12-05T08:00:00.000Z',
  },
  {
    id: 'preset_gold_02',
    name: '鎏金董事会',
    theme: 'obsidian_gold',
    brandName: '董事会办公室',
    logo: null,
    isDefault: false,
    createdAt: '2026-12-05T08:01:00.000Z',
    updatedAt: '2026-12-05T08:01:00.000Z',
  },
]

describe('BrandPresetBar', () => {
  it('renders empty CTA when no presets exist and emits save-current', async () => {
    const wrapper = mount(BrandPresetBar, {
      props: { presets: [], maxPresets: 8 },
    })
    expect(wrapper.find('.preset-count').text()).toBe('0/8')
    await wrapper.find('.preset-empty-cta').trigger('click')
    expect(wrapper.emitted('save-current')).toHaveLength(1)
  })

  it('renders preset pills, emits select and dirty update-active, and hides save when at limit', async () => {
    const wrapper = mount(BrandPresetBar, {
      props: {
        presets: SAMPLE_PRESETS,
        maxPresets: 2,
        activePresetId: 'preset_cobalt_01',
        dirty: true,
      },
    })

    expect(wrapper.find('.preset-count').text()).toBe('2/2')
    expect(wrapper.findAll('.preset-pill')).toHaveLength(2)
    expect(wrapper.find('[data-preset-id="preset_cobalt_01"]').classes()).toContain('is-active')
    expect(wrapper.find('.preset-default-star').exists()).toBe(true)

    // 达上限时隐藏「存为方案」，微调脏态展示「更新方案」
    expect(wrapper.text()).not.toContain('存为方案')
    const updateBtn = wrapper.find('.preset-link-btn.is-accent')
    expect(updateBtn.exists()).toBe(true)
    await updateBtn.trigger('click')
    expect(wrapper.emitted('update-active')?.[0]?.[0]).toEqual(SAMPLE_PRESETS[0])

    await wrapper.find('[data-preset-id="preset_gold_02"]').trigger('click')
    expect(wrapper.emitted('select')?.[0]?.[0]).toEqual(SAMPLE_PRESETS[1])
  })
})
