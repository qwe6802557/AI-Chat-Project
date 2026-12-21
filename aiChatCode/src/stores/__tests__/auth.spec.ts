import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '../auth'

const { mockGetCurrentUserAccount, mockLogin } = vi.hoisted(() => ({
  mockGetCurrentUserAccount: vi.fn(),
  mockLogin: vi.fn(),
}))

vi.mock('@/api/auth', () => ({
  getCurrentUserAccount: mockGetCurrentUserAccount,
  login: mockLogin,
}))

describe('useAuthStore', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
    mockGetCurrentUserAccount.mockReset()
    mockLogin.mockReset()
  })

  it('refreshAccount 应正确解包 /user/account 返回的 { user, recentLedger } 嵌套结构并恢复真实积分余额', async () => {
    mockLogin.mockResolvedValue({
      code: 0,
      message: 'ok',
      data: {
        token: 'jwt-live-token',
        user: {
          id: 'u-admin',
          username: 'admin',
        },
      },
    })
    mockGetCurrentUserAccount.mockResolvedValue({
      code: 0,
      message: '操作成功',
      data: {
        user: {
          id: 'u-admin',
          username: 'admin',
          role: 'admin',
          credits: {
            total: 1000299999,
            consumed: 3400,
            remaining: 1000296579,
            reserved: 20,
          },
        },
        recentLedger: {
          items: [],
          total: 0,
          page: 1,
          pageSize: 10,
          hasMore: false,
        },
      },
    })

    const authStore = useAuthStore()
    await authStore.signIn({
      username: 'admin',
      password: 'secret',
      captcha: 'ABCD',
      captchaId: 'cap-1',
    })

    expect(authStore.user?.username).toBe('admin')
    expect(authStore.credits.remaining).toBe(1000296579)
    expect(authStore.isAuthenticated).toBe(true)
  })
})
