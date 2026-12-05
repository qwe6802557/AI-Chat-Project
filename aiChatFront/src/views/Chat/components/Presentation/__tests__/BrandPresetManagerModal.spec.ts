import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as presentationApi from '@/api/presentation'
import type { BrandPresetItem } from '@/interface/presentation'
import BrandPresetManagerModal from '../BrandPresetManagerModal.vue'

const INITIAL_PRESET: BrandPresetItem = {
  id: 'preset_init_01',
  name: '星澜蓝路演',
  theme: 'editorial_cobalt',
  customAccentHex: '#2563EB',
  brandName: '星澜科技',
  logo: null,
  isDefault: true,
  createdAt: '2026-12-05T08:00:00.000Z',
  updatedAt: '2026-12-05T08:00:00.000Z',
}

describe('BrandPresetManagerModal', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    window.localStorage.clear()
    setActivePinia(createPinia())
  })

  it('creates a new brand preset from initial draft and emits applied on save-and-apply', async () => {
    vi.spyOn(presentationApi, 'fetchBrandPresets').mockResolvedValue({
      code: 0,
      message: 'success',
      data: {
        presets: [INITIAL_PRESET],
        maxPresets: 8,
        currentLogo: null,
      },
    })

    const createdPreset: BrandPresetItem = {
      id: 'preset_new_02',
      name: '鎏金年报方案',
      theme: 'obsidian_gold',
      customAccentHex: '#E2B45C',
      brandName: '董事会战略组',
      logo: null,
      isDefault: false,
      createdAt: '2026-12-05T08:05:00.000Z',
      updatedAt: '2026-12-05T08:05:00.000Z',
    }

    const createSpy = vi.spyOn(presentationApi, 'createBrandPreset').mockResolvedValueOnce({
      code: 0,
      message: 'success',
      data: {
        preset: createdPreset,
        presets: [INITIAL_PRESET, createdPreset],
        message: '已保存品牌方案「鎏金年报方案」',
      },
    })

    const wrapper = mount(BrandPresetManagerModal, {
      props: {
        open: true,
        initialMode: 'create',
        initialDraft: {
          theme: 'obsidian_gold',
          customAccentHex: '#E2B45C',
          brandName: '董事会战略组',
          logo: null,
        },
      },
      global: {
        stubs: {
          Teleport: true,
          'a-switch': {
            props: ['checked'],
            emits: ['update:checked'],
            template:
              '<button type="button" class="switch-stub" @click="$emit(\'update:checked\', !checked)">{{ checked }}</button>',
          },
        },
      },
    })

    await flushPromises()

    const nameInput = wrapper.find('#brand-preset-name-input')
    await nameInput.setValue('鎏金年报方案')
    await wrapper.find('.footer-btn.is-primary').trigger('click')
    await flushPromises()

    expect(createSpy).toHaveBeenCalledWith({
      name: '鎏金年报方案',
      theme: 'obsidian_gold',
      customAccentHex: '#E2B45C',
      brandName: '董事会战略组',
      logoId: null,
      isDefault: false,
    })
    expect(wrapper.emitted('applied')?.[0]?.[0]).toEqual(createdPreset)
    expect(wrapper.emitted('update:open')?.[0]).toEqual([false])
  })

  it('supports inline two-step deletion of an existing preset', async () => {
    vi.spyOn(presentationApi, 'fetchBrandPresets').mockResolvedValue({
      code: 0,
      message: 'success',
      data: {
        presets: [INITIAL_PRESET],
        maxPresets: 8,
        currentLogo: null,
      },
    })

    const deleteSpy = vi.spyOn(presentationApi, 'deleteBrandPreset').mockResolvedValueOnce({
      code: 0,
      message: 'success',
      data: {
        deleted: true,
        presets: [],
        message: '已删除企业品牌方案',
      },
    })

    const wrapper = mount(BrandPresetManagerModal, {
      props: {
        open: true,
        initialMode: 'manage',
      },
      global: {
        stubs: {
          Teleport: true,
          'a-switch': {
            props: ['checked'],
            emits: ['update:checked'],
            template: '<button type="button" class="switch-stub" />',
          },
        },
      },
    })

    await flushPromises()

    await wrapper.find('.footer-btn.is-danger-ghost').trigger('click')
    expect(wrapper.find('.delete-confirm-text').text()).toContain('星澜蓝路演')
    await wrapper.find('.footer-btn.is-danger-solid').trigger('click')
    await flushPromises()

    expect(deleteSpy).toHaveBeenCalledWith('preset_init_01')
  })
})
