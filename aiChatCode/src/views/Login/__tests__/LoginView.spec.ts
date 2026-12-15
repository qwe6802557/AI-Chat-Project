import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '@/stores/auth'
import LoginView from '../LoginView.vue'

const { mockGetCaptcha } = vi.hoisted(() => ({
  mockGetCaptcha: vi.fn(),
}))

vi.mock('@/api/auth', () => ({
  getCaptcha: mockGetCaptcha,
  login: vi.fn(),
  getCurrentUserAccount: vi.fn(),
}))

describe('LoginView', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
    mockGetCaptcha.mockReset()
    mockGetCaptcha.mockResolvedValue({
      code: 0,
      message: 'ok',
      data: {
        captchaId: 'cap-1',
        captchaImage: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
      },
    })
  })

  it('登录失败自动刷新验证码后应保留错误提示横幅，不再静默吞错', async () => {
    const authStore = useAuthStore()
    vi.spyOn(authStore, 'signIn').mockRejectedValueOnce(new Error('用户名或密码错误'))

    const wrapper = mount(LoginView, {
      global: {
        stubs: {
          ThemeModeSegment: true,
          LoginBrandGallery: true,
        },
      },
    })
    await flushPromises()

    await wrapper.find('input[autocomplete="username"]').setValue('admin')
    await wrapper.find('input[autocomplete="current-password"]').setValue('wrong123')
    await wrapper.find('input[placeholder="输入右侧字符"]').setValue('abcd')

    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(mockGetCaptcha).toHaveBeenCalledTimes(2)
    const banner = wrapper.find('.error-banner')
    expect(banner.exists()).toBe(true)
    expect(banner.text()).toBe('用户名或密码错误')

    // 用户主动点击刷新验证码后应清空旧错误提示
    await wrapper.find('.captcha-box').trigger('click')
    await flushPromises()
    expect(wrapper.find('.error-banner').exists()).toBe(false)
  })
})
