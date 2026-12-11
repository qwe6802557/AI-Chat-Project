import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import ArtifactSandbox from '../ArtifactSandbox.vue'

describe('ArtifactSandbox', () => {
  it('renders sandboxed iframe for html content', () => {
    const wrapper = mount(ArtifactSandbox, {
      props: {
        type: 'text/html',
        content: '<h1>Hello Sandbox</h1>',
        viewportMode: 'responsive',
      },
    })

    const iframe = wrapper.find('iframe.sandbox-iframe')
    expect(iframe.exists()).toBe(true)
    expect(iframe.attributes('sandbox')).toBe('allow-scripts allow-modals')
    expect(iframe.attributes('srcdoc')).toContain('<h1>Hello Sandbox</h1>')
    expect(iframe.attributes('srcdoc')).toContain('Content-Security-Policy')
    expect(iframe.attributes('srcdoc')).toContain("connect-src 'none'")
  })

  it('renders svg stage for svg content with sanitization', () => {
    const wrapper = mount(ArtifactSandbox, {
      props: {
        type: 'image/svg+xml',
        content: '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="40"/></svg>',
        viewportMode: 'responsive',
      },
    })

    expect(wrapper.find('.svg-stage').exists()).toBe(true)
    expect(wrapper.html()).toContain('<circle cx="50" cy="50" r="40"')
  })

  it('applies device viewport styles correctly for mobile mode', () => {
    const wrapper = mount(ArtifactSandbox, {
      props: {
        type: 'text/html',
        content: '<p>Mobile Content</p>',
        viewportMode: 'mobile',
      },
    })

    const stage = wrapper.find('.viewport-stage')
    expect(stage.attributes('style')).toContain('375px')
  })

  it('forwards presentation-edit-request postMessage to editSlide emit', () => {
    const wrapper = mount(ArtifactSandbox, {
      props: {
        type: 'text/html',
        content: '<!DOCTYPE html><html><body>Deck</body></html>',
        viewportMode: 'responsive',
      },
    })

    window.dispatchEvent(
      new MessageEvent('message', {
        data: { type: 'presentation-edit-request', slideIndex: 2 },
      }),
    )

    expect(wrapper.emitted('editSlide')?.[0]).toEqual([2])
    wrapper.unmount()
  })

  it('rejects postMessage from untrusted window source and caps console entries at 200', async () => {
    const wrapper = mount(ArtifactSandbox, {
      props: {
        type: 'text/html',
        content: '<!DOCTYPE html><html><head></head><body>Safe Deck</body></html>',
        viewportMode: 'responsive',
      },
    })

    // 模拟来自父窗口/非沙箱 iframe 的伪造消息源（source: window !== iframe.contentWindow）
    window.dispatchEvent(
      new MessageEvent('message', {
        data: { type: 'presentation-edit-request', slideIndex: 9 },
        source: window,
      }),
    )
    expect(wrapper.emitted('editSlide')).toBeUndefined()

    // 连续推送 210 条沙箱日志，验证环形缓冲区上限保持在 200 条
    for (let i = 1; i <= 210; i++) {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: {
            type: 'artifact-console-log',
            level: 'log',
            message: `entry-${i}`,
          },
        }),
      )
    }

    await wrapper.vm.$nextTick()
    const consoleDrawer = wrapper.findComponent({ name: 'ArtifactConsoleDrawer' })
    const entries = consoleDrawer.props('entries') as Array<{ message: string }>
    expect(entries).toHaveLength(200)
    expect(entries[0]?.message).toBe('entry-11')
    expect(entries[199]?.message).toBe('entry-210')

    wrapper.unmount()
  })
})
