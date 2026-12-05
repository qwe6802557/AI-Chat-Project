import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import StudioSubmitButton from '../StudioSubmitButton.vue'

describe('StudioSubmitButton', () => {
  it('默认未激活时禁用，激活后可点击并触发 click 事件', async () => {
    const wrapper = mount(StudioSubmitButton, {
      props: {
        active: false,
        title: '请输入提示词',
      },
    })

    const btn = wrapper.find('.submit-btn')
    expect(btn.attributes('disabled')).toBeDefined()
    expect(btn.classes()).not.toContain('active')

    await wrapper.setProps({ active: true, title: '开始生成' })
    expect(btn.attributes('disabled')).toBeUndefined()
    expect(btn.classes()).toContain('active')

    await btn.trigger('click')
    expect(wrapper.emitted('click')).toHaveLength(1)
  })

  it('supportsStop 为 true 且 loading 时展示可点击停止方块，supportsStop 为 false 时展示禁用加载态', async () => {
    const stopWrapper = mount(StudioSubmitButton, {
      props: {
        active: false,
        loading: true,
        supportsStop: true,
        title: '停止生成',
      },
    })

    const stopBtn = stopWrapper.find('.submit-btn')
    expect(stopBtn.classes()).toContain('stop-mode')
    expect(stopBtn.attributes('disabled')).toBeUndefined()
    expect(stopWrapper.find('.stop-square-icon').exists()).toBe(true)

    await stopBtn.trigger('click')
    expect(stopWrapper.emitted('click')).toHaveLength(1)

    const videoWrapper = mount(StudioSubmitButton, {
      props: {
        active: true,
        loading: true,
        supportsStop: false,
        title: '视频生成中...',
      },
    })

    const videoBtn = videoWrapper.find('.submit-btn')
    expect(videoBtn.classes()).toContain('loading')
    expect(videoBtn.classes()).not.toContain('stop-mode')
    expect(videoBtn.attributes('disabled')).toBeDefined()
    expect(videoWrapper.find('.stop-square-icon').exists()).toBe(false)
  })
})
