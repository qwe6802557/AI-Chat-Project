import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import ImageLightboxModal from '../ImageLightboxModal.vue'
import type { LightboxImageItem } from '../MessageImageGallery.vue'

const items: LightboxImageItem[] = [
  {
    id: 'img_1',
    name: 'error-stack.png',
    src: 'data:image/png;base64,iVBORw0KGgo=',
    width: 1920,
    height: 1080,
    sizeBytes: 120 * 1024,
  },
  {
    id: 'img_2',
    name: 'design-spec.webp',
    src: 'data:image/webp;base64,UklGRg==',
    width: 1440,
    height: 900,
    sizeBytes: 86 * 1024,
  },
]

describe('ImageLightboxModal', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('支持多图切换、无级缩放、1:1 原始像素切换及 Esc 关闭', async () => {
    const wrapper = mount(ImageLightboxModal, {
      props: { open: true, items, initialIndex: 0 },
      global: { stubs: { teleport: true } },
    })

    expect(wrapper.find('.meta-name').text()).toBe('error-stack.png')
    expect(wrapper.find('.meta-counter').text()).toBe('1 / 2')
    expect(wrapper.find('.zoom-readout').text()).toBe('100%')

    // 点击放大与 1:1 像素模式
    await wrapper.find('button[aria-label="放大"]').trigger('click')
    expect(wrapper.find('.zoom-readout').text()).toBe('125%')

    const pixelBtn = wrapper.findAll('.mode-pill').find((b) => b.text() === '1:1')
    expect(pixelBtn?.exists()).toBe(true)
    await pixelBtn!.trigger('click')
    expect(wrapper.find('.lightbox-img').classes()).toContain('pixel-mode')

    // 切换至下一张自动重置缩放与像素模式
    await wrapper.find('button[aria-label="下一张图片"]').trigger('click')
    expect(wrapper.find('.meta-name').text()).toBe('design-spec.webp')
    expect(wrapper.find('.meta-counter').text()).toBe('2 / 2')
    expect(wrapper.find('.lightbox-img').classes()).not.toContain('pixel-mode')

    // Esc 触发 close
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(wrapper.emitted('close')).toHaveLength(1)

    wrapper.unmount()
  })
})
