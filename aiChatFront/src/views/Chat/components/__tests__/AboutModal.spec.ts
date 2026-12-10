import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import AboutModal from '../AboutModal.vue'

const mountAboutModal = (open = true) => {
  return mount(AboutModal, {
    props: { open },
    global: {
      stubs: {
        'a-modal': {
          props: ['open'],
          template: '<div v-if="open" class="about-modal-stub"><slot /></div>',
        },
        'a-button': {
          emits: ['click'],
          template: '<button type="button" v-bind="$attrs" @click="$emit(\'click\', $event)"><slot /></button>',
        },
      },
    },
  })
}

describe('AboutModal', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('renders ERJ Chat brand, v1.5.0 version pill, and ICP footer', () => {
    const wrapper = mountAboutModal(true)

    expect(wrapper.text()).toContain('ERJ Chat')
    expect(wrapper.text()).toContain('v1.5.0')
    expect(wrapper.text()).toContain('蜀ICP备2026054363号-1')
    expect(wrapper.text()).not.toContain('v1.0.0')
  })

  it('opens latest APK download URL when Android download button is clicked', async () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    const wrapper = mountAboutModal(true)

    await wrapper.find('.download-mobile-btn').trigger('click')

    expect(openSpy).toHaveBeenCalledTimes(1)
    expect(openSpy).toHaveBeenCalledWith(
      expect.stringContaining('/downloads/aichat-latest.apk'),
      '_blank',
    )
  })
})
