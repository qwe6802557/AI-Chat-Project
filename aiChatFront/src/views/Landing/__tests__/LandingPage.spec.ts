import { mount } from '@vue/test-utils'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import LandingPage from '../index.vue'

const mockPush = vi.fn()

vi.mock('vue-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('vue-router')>()
  return {
    ...actual,
    useRouter: () => ({
      push: mockPush,
    }),
  }
})

describe('LandingPage', () => {
  beforeEach(() => {
    mockPush.mockReset()
  })

  it('renders ERJ Chat brand, ICP record, and free open-access messaging without pricing walls', () => {
    const wrapper = mount(LandingPage)
    const text = wrapper.text()

    expect(text).toContain('ERJ Chat')
    expect(text).toContain('免费开放 · 全栈 AI 协同平台')
    expect(text).toContain('蜀ICP备2026054363号-1')
    expect(text).not.toContain('AICHAT')
    expect(text).not.toContain('创作控制台')
    expect(text).not.toContain('立即订阅')
    expect(text).not.toContain('升级套餐')
  })

  it('switches hero preview sessions and toggles deep reasoning panel', async () => {
    const wrapper = mount(LandingPage)

    expect(wrapper.text()).toContain('erj-workspace / session_04')

    const sessionButtons = wrapper.findAll('.session-pill')
    expect(sessionButtons).toHaveLength(3)
    await sessionButtons[1]!.trigger('click')

    expect(wrapper.text()).toContain('erj-workspace / session_05')
    expect(wrapper.find('.reasoning-content').exists()).toBe(true)

    await wrapper.find('.reasoning-toggle').trigger('click')
    expect(wrapper.find('.reasoning-content').exists()).toBe(false)
  })

  it('provides ERJ Code, Android APK, Windows Releases links and workspace navigation CTAs', async () => {
    const wrapper = mount(LandingPage)
    const links = wrapper.findAll('#downloads a')

    const erjCodeLink = links.find((a) => a.text().includes('ERJ Code (Windows)'))
    const windowsLink = links.find((a) => a.text().includes('Windows 客户端'))
    const androidLink = links.find((a) => a.text().includes('Android APK'))

    expect(erjCodeLink?.attributes('href')).toContain('/downloads/ERJ-Code-latest-Setup.exe')
    expect(windowsLink?.attributes('href')).toContain('/releases/latest')
    expect(androidLink?.attributes('href')).toContain('/downloads/aichat-latest.apk')

    await wrapper.find('.landing-actions .btn-ghost').trigger('click')
    expect(mockPush).toHaveBeenCalledWith('/login')

    await wrapper.find('.landing-actions .btn-primary').trigger('click')
    expect(mockPush).toHaveBeenCalledWith('/chat')
  })
})
