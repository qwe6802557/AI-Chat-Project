import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '@/stores'
import LoginPage from '../Login/index.vue'
import RegisterPage from '../Register/index.vue'
import ForgotPasswordPage from '../ForgotPassword/index.vue'
import MockAuthorizePage from '../OAuth/MockAuthorize.vue'

const {
  routerPush,
  routerReplace,
  currentRoute,
  mockGetCaptcha,
  mockLogin,
  mockRegister,
  mockSendEmailCode,
  mockResetPassword,
  mockGetOAuthAuthorizeUrl,
  mockMessageSuccess,
  mockMessageError,
  mockMessageInfo,
} = vi.hoisted(() => ({
  routerPush: vi.fn(),
  routerReplace: vi.fn(),
  currentRoute: { value: { query: {} as Record<string, unknown> } },
  mockGetCaptcha: vi.fn(),
  mockLogin: vi.fn(),
  mockRegister: vi.fn(),
  mockSendEmailCode: vi.fn(),
  mockResetPassword: vi.fn(),
  mockGetOAuthAuthorizeUrl: vi.fn(),
  mockMessageSuccess: vi.fn(),
  mockMessageError: vi.fn(),
  mockMessageInfo: vi.fn(),
}))

vi.mock('vue-router', () => ({
  createRouter: () => ({
    beforeEach: vi.fn(),
    currentRoute: { value: { name: 'login' } },
    replace: vi.fn(),
    push: vi.fn(),
  }),
  createWebHistory: vi.fn(() => ({})),
  useRoute: () => currentRoute.value,
  useRouter: () => ({
    push: routerPush,
    replace: routerReplace,
    currentRoute,
  }),
}))

vi.mock('@/api/auth', () => ({
  getCaptcha: mockGetCaptcha,
  login: mockLogin,
  register: mockRegister,
  sendEmailCode: mockSendEmailCode,
  resetPassword: mockResetPassword,
}))

vi.mock('@/api/oauth', () => ({
  getOAuthAuthorizeUrl: mockGetOAuthAuthorizeUrl,
  handleOAuthCallback: vi.fn(),
}))

vi.mock('ant-design-vue', () => ({
  message: {
    success: mockMessageSuccess,
    error: mockMessageError,
    info: mockMessageInfo,
  },
}))

const globalStubs = {
  'a-form': true,
  'a-form-item': true,
  'a-input': true,
  'a-input-password': true,
  'a-button': true,
  'a-checkbox': true,
}

describe('auth page action chains', () => {
  let pinia: ReturnType<typeof createPinia>

  beforeEach(() => {
    vi.clearAllMocks()
    currentRoute.value.query = {}
    mockGetCaptcha.mockResolvedValue({
      code: 0,
      data: {
        captchaId: 'captcha-1',
        captchaImage: 'data:image/png;base64,xxx',
      },
      message: 'ok',
    })
    pinia = createPinia()
    setActivePinia(pinia)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('login page writes auth session and redirects to chat on success', async () => {
    mockLogin.mockResolvedValue({
      code: 0,
      data: {
        token: 'token-1',
        user: {
          id: 'user-1',
          username: 'tester',
          email: 'tester@example.com',
          role: 'user',
          isActive: true,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      },
      message: 'ok',
    })

    const wrapper = mount(LoginPage, {
      shallow: true,
      global: {
        plugins: [pinia],
        stubs: globalStubs,
      },
    })

    await flushPromises()

    const vm = wrapper.vm as any
    vm.formState.username = 'tester'
    vm.formState.password = 'password123'
    vm.formState.captcha = '1234'
    vm.formState.remember = true

    await vm.handleLogin()

    const store = useAuthStore()
    expect(store.isAuthenticated).toBe(true)
    expect(store.userId).toBe('user-1')
    expect(store.username).toBe('tester')
    expect(store.rememberedUsername).toBe('tester')
    expect(routerPush).toHaveBeenCalledWith('/chat')
  })

  it('login page allows logging in with email and preserves input in remembered credentials', async () => {
    mockLogin.mockResolvedValue({
      code: 0,
      data: {
        token: 'token-email',
        user: {
          id: 'user-email-1',
          username: 'account_name',
          email: 'my_email@example.com',
          role: 'user',
          isActive: true,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      },
      message: 'ok',
    })

    const wrapper = mount(LoginPage, {
      shallow: true,
      global: {
        plugins: [pinia],
        stubs: globalStubs,
      },
    })

    await flushPromises()

    const vm = wrapper.vm as any
    // 校验规则已更新为 用户名或邮箱
    expect(vm.rules.username[0].message).toBe('请输入用户名或邮箱!')

    vm.formState.username = 'my_email@example.com'
    vm.formState.password = 'password123'
    vm.formState.captcha = '1234'
    vm.formState.remember = true

    await vm.handleLogin()

    expect(mockLogin).toHaveBeenCalledWith(
      expect.objectContaining({
        username: 'my_email@example.com',
      })
    )

    const store = useAuthStore()
    expect(store.isAuthenticated).toBe(true)
    expect(store.rememberedUsername).toBe('my_email@example.com')
    expect(routerPush).toHaveBeenCalledWith('/chat')
  })

  it('login page handles OAUTH_LOGIN_SUCCESS message and navigates to chat', async () => {
    const wrapper = mount(LoginPage, {
      shallow: true,
      global: {
        plugins: [pinia],
        stubs: globalStubs,
      },
    })

    await flushPromises()

    const oauthPayload = {
      token: 'oauth-jwt-token',
      user: {
        id: 'oauth-user-id',
        username: 'qq_oauth_user',
        email: null,
        role: 'user',
        isActive: true,
        createdAt: '2026-01-01',
        updatedAt: '2026-01-01',
      },
    }

    // 触发 window message 事件
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        data: {
          type: 'OAUTH_LOGIN_SUCCESS',
          session: oauthPayload,
        },
      })
    )

    await flushPromises()

    const store = useAuthStore()
    expect(store.isAuthenticated).toBe(true)
    expect(store.userId).toBe('oauth-user-id')
    expect(store.username).toBe('qq_oauth_user')
    expect(routerPush).toHaveBeenCalledWith('/chat')
    wrapper.unmount()
  })

  it('register page writes auth session and redirects after timeout', async () => {
    vi.useFakeTimers()

    mockRegister.mockResolvedValue({
      code: 0,
      data: {
        token: 'token-2',
        user: {
          id: 'user-2',
          username: 'new-user',
          email: 'new@example.com',
          role: 'user',
          isActive: true,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      },
      message: 'ok',
    })

    const wrapper = mount(RegisterPage, {
      shallow: true,
      global: {
        plugins: [pinia],
        stubs: globalStubs,
      },
    })

    const vm = wrapper.vm as any
    vm.formState.name = 'new-user'
    vm.formState.password = 'password123'
    vm.formState.email = 'new@example.com'
    vm.formState.verifyCode = '123456'

    await vm.handleRegister()

    const store = useAuthStore()
    expect(store.isAuthenticated).toBe(true)
    expect(store.userId).toBe('user-2')
    expect(store.username).toBe('new-user')

    vi.advanceTimersByTime(1000)
    await flushPromises()

    expect(routerPush).toHaveBeenCalledWith({ name: 'chat' })
  })

  it('register page opens real OAuth popup and handles OAUTH_LOGIN_SUCCESS message', async () => {
    mockGetOAuthAuthorizeUrl.mockResolvedValue({
      code: 0,
      data: {
        platform: 'qq',
        url: '/oauth/mock-auth?platform=qq&state=reg-state',
        state: 'reg-state',
        isMock: true,
      },
      message: 'ok',
    })

    const mockFocus = vi.fn()
    const openSpy = vi
      .spyOn(window, 'open')
      .mockReturnValue({ closed: false, focus: mockFocus } as unknown as Window)

    const wrapper = mount(RegisterPage, {
      shallow: true,
      global: {
        plugins: [pinia],
        stubs: globalStubs,
      },
    })

    await flushPromises()
    const vm = wrapper.vm as any
    await vm.handleSocialLogin('qq')

    expect(mockGetOAuthAuthorizeUrl).toHaveBeenCalledWith('qq')
    expect(openSpy).toHaveBeenCalledWith(
      '/oauth/mock-auth?platform=qq&state=reg-state',
      'oauth_qq_window',
      expect.any(String),
    )
    expect(mockFocus).toHaveBeenCalled()

    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        data: {
          type: 'OAUTH_LOGIN_SUCCESS',
          session: {
            token: 'oauth-reg-token',
            user: {
              id: 'oauth-reg-1',
              username: 'qq_reg_user',
              email: null,
              role: 'user',
              isActive: true,
              createdAt: '2026-01-01',
              updatedAt: '2026-01-01',
            },
          },
        },
      }),
    )

    await flushPromises()

    const store = useAuthStore()
    expect(store.isAuthenticated).toBe(true)
    expect(store.userId).toBe('oauth-reg-1')
    expect(routerPush).toHaveBeenCalledWith('/chat')

    openSpy.mockRestore()
    wrapper.unmount()
  })

  it('forgot password page sends reset code and redirects to login after reset', async () => {
    vi.useFakeTimers()

    mockSendEmailCode.mockResolvedValue({
      code: 0,
      data: { sent: true },
      message: 'ok',
    })
    mockResetPassword.mockResolvedValue({
      code: 0,
      data: null,
      message: 'ok',
    })

    const wrapper = mount(ForgotPasswordPage, {
      shallow: true,
      global: {
        plugins: [pinia],
        stubs: globalStubs,
      },
    })

    const vm = wrapper.vm as any
    vm.formState.email = 'reset@example.com'
    await flushPromises()

    expect(vm.canSendCode).toBe(true)
    await vm.handleSendCode()

    expect(mockSendEmailCode).toHaveBeenCalledWith({
      email: 'reset@example.com',
      purpose: 'reset-password',
    })
    expect(vm.countdown).toBe(60)

    vm.formState.verifyCode = '654321'
    vm.formState.newPassword = 'newpassword123'
    vm.formState.confirmPassword = 'newpassword123'

    await vm.handleResetPassword()

    expect(mockResetPassword).toHaveBeenCalledWith({
      email: 'reset@example.com',
      emailCode: '654321',
      newPassword: 'newpassword123',
    })

    vi.advanceTimersByTime(1000)
    await flushPromises()

    expect(routerPush).toHaveBeenCalledWith({ name: 'login' })
    wrapper.unmount()
  })

  it('mock authorize page redirects to callback on approve and back to login on cancel', async () => {
    currentRoute.value.query = {
      platform: 'qq',
      state: 'sandbox-state-42',
    }

    const wrapper = mount(MockAuthorizePage, {
      global: {
        plugins: [pinia],
        stubs: {
          'router-link': true,
          BrandLogoMark: true,
          SiteIcpFooter: true,
        },
      },
    })

    await wrapper.find('.btn-primary').trigger('click')
    expect(routerReplace).toHaveBeenCalledWith({
      path: '/oauth/callback',
      query: {
        platform: 'qq',
        code: expect.stringMatching(/^mock_code_/),
        state: 'sandbox-state-42',
      },
    })

    vi.stubGlobal('opener', null)
    await wrapper.find('.btn-secondary').trigger('click')
    expect(routerReplace).toHaveBeenCalledWith('/login')
  })
})
