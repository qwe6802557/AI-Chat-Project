import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ContextRingMeter from '../ContextRingMeter.vue'

describe('ContextRingMeter', () => {
  afterEach(() => {
    document.body.innerHTML = ''
    vi.useRealTimers()
  })

  it('鼠标悬停时展示中文上下文窗口详情卡片，并在触发压缩时派发 compact 事件', async () => {
    vi.useFakeTimers()
    const wrapper = mount(ContextRingMeter, {
      attachTo: document.body,
      props: {
        percent: 99,
        estimatedTokens: 506_500,
        instructionsTokens: 35_300,
        conversationTokens: 471_200,
        maxTokens: 512_000,
        canCompact: true,
      },
    })

    const triggerBtn = wrapper.find('.context-ring-inline')
    expect(triggerBtn.attributes('title')).toBeUndefined()
    expect(document.body.querySelector('.erj-ctx-popover')).toBeNull()

    await wrapper.find('.context-meter-anchor').trigger('mouseenter')

    const popover = document.body.querySelector('.erj-ctx-popover')
    expect(popover).not.toBeNull()
    const text = popover?.textContent || ''
    expect(text).toContain('上下文窗口')
    expect(text).toContain('已使用 99%')
    expect(text).toContain('506.5K / 512K tokens')
    expect(text).toContain('系统指令与工具')
    expect(text).toContain('35.3K')
    expect(text).toContain('会话')
    expect(text).toContain('471.2K')
    expect(text).toContain('剩余可用')
    expect(text).toContain('5.5K')

    const compactBtn = popover?.querySelector('.erj-ctx-compact-btn') as HTMLButtonElement | null
    expect(compactBtn).not.toBeNull()
    // 直接点击触发按钮仅切换详情浮层，不再误触发压缩
    await triggerBtn.trigger('click')
    expect(wrapper.emitted('compact')).toBeUndefined()
    await triggerBtn.trigger('click')
    const reopenedCompactBtn = document.body.querySelector('.erj-ctx-compact-btn') as HTMLButtonElement | null
    reopenedCompactBtn?.click()
    await wrapper.vm.$nextTick()

    expect(wrapper.emitted('compact')).toHaveLength(1)
    wrapper.unmount()
  })

  it('鼠标移出后平滑关闭悬浮卡片', async () => {
    vi.useFakeTimers()
    const wrapper = mount(ContextRingMeter, {
      attachTo: document.body,
      props: {
        percent: 2,
        instructionsTokens: 1800,
        conversationTokens: 600,
        maxTokens: 128_000,
      },
    })

    await wrapper.find('.context-meter-anchor').trigger('mouseenter')
    expect(document.body.querySelector('.erj-ctx-popover')).not.toBeNull()

    await wrapper.find('.context-meter-anchor').trigger('mouseleave')
    vi.advanceTimersByTime(150)
    await wrapper.vm.$nextTick()

    expect(document.body.querySelector('.erj-ctx-popover')).toBeNull()
    wrapper.unmount()
  })
})
