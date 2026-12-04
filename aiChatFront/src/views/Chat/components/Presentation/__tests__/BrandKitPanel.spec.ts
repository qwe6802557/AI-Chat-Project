import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import BrandKitPanel from '../BrandKitPanel.vue'

describe('BrandKitPanel', () => {
  it('displays tone badge, emits brandName and logoEnabled updates, and triggers logo deletion', async () => {
    const wrapper = mount(BrandKitPanel, {
      props: {
        brandName: '星澜科技',
        logoEnabled: true,
        logo: {
          logoId: 'logo_a1b2c3d4e5f6',
          assetPath: 'presentations/brands/u1/logo_a1b2c3d4e5f6.png',
          tone: 'dark',
          width: 240,
          height: 80,
          updatedAt: '2026-12-05T06:00:00.000Z',
          previewDataUri: 'data:image/png;base64,iVBORw0KGgo=',
        },
      },
      global: {
        stubs: {
          'a-switch': {
            props: ['checked'],
            emits: ['change'],
            template:
              '<button type="button" class="switch-stub" @click="$emit(\'change\', !checked)">{{ checked }}</button>',
          },
        },
      },
    })

    expect(wrapper.find('.tone-chip').text()).toContain('深色标')
    expect(wrapper.find('.logo-preview-img').exists()).toBe(true)

    await wrapper.find('[data-testid="brand-name-input"]').setValue('华东事业部')
    expect(wrapper.emitted('update:brandName')).toEqual([['华东事业部']])

    await wrapper.find('.switch-stub').trigger('click')
    expect(wrapper.emitted('update:logoEnabled')).toEqual([[false]])

    await wrapper.find('[data-testid="brand-logo-delete"]').trigger('click')
    expect(wrapper.emitted('deleteLogo')).toHaveLength(1)
  })
})
