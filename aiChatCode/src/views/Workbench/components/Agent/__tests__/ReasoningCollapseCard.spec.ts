import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { beforeEach, describe, expect, it } from 'vitest'
import { useAppearanceStore } from '@/stores/appearance'
import ReasoningCollapseCard from '../ReasoningCollapseCard.vue'

describe('ReasoningCollapseCard', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('流式思考中自动展开并追底滚动，用户上滚回看后停止抢滚', async () => {
    const wrapper = mount(ReasoningCollapseCard, {
      props: {
        content: '第一段分析内容',
        status: 'thinking',
      },
    })

    const bodyEl = wrapper.find('.trace-body').element as HTMLElement
    expect(wrapper.find('.trace-body').exists()).toBe(true)

    Object.defineProperty(bodyEl, 'clientHeight', { value: 180, configurable: true })
    Object.defineProperty(bodyEl, 'scrollHeight', { value: 640, configurable: true })

    await wrapper.setProps({ content: '第一段分析内容\n第二段追加推导' })
    await nextTick()
    expect(bodyEl.scrollTop).toBe(640)

    // 用户向上滚回前文后，新增流式内容不应再强制拉回底部
    bodyEl.scrollTop = 40
    await wrapper.find('.trace-body').trigger('scroll')
    expect(wrapper.find('.trace-body').classes()).toContain('is-fade-both')

    Object.defineProperty(bodyEl, 'scrollHeight', { value: 780, configurable: true })
    await wrapper.setProps({ content: '第一段分析内容\n第二段追加推导\n第三段继续推导' })
    await nextTick()
    expect(bodyEl.scrollTop).toBe(40)
  })

  it('思考从 thinking 转为 done 时在默认模式下自动折叠收起，点击可手动展开查看', async () => {
    const wrapper = mount(ReasoningCollapseCard, {
      props: {
        content: '完整推理链路正文',
        status: 'thinking',
      },
    })
    expect(wrapper.find('.trace-body').exists()).toBe(true)

    await wrapper.setProps({ status: 'done' })
    await nextTick()
    expect(wrapper.find('.trace-body').exists()).toBe(false)
    expect(wrapper.find('.trace-trigger').attributes('aria-expanded')).toBe('false')

    await wrapper.find('.trace-trigger').trigger('click')
    expect(wrapper.find('.trace-body').exists()).toBe(true)
    expect(wrapper.find('.trace-trigger').attributes('aria-expanded')).toBe('true')
  })

  it('详细模式下思考完成后保持展开，方便持续审查思考细节', async () => {
    const appearanceStore = useAppearanceStore()
    appearanceStore.setSessionDetailMode('detailed')

    const wrapper = mount(ReasoningCollapseCard, {
      props: {
        content: '详细模式下的推理链路',
        status: 'thinking',
      },
    })

    await wrapper.setProps({ status: 'done' })
    await nextTick()
    expect(wrapper.find('.trace-body').exists()).toBe(true)
  })
})
