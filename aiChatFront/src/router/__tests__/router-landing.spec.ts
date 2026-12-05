import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { createAppRouter } from '../index'
import { useAuthStore } from '@/stores'

describe('router landing & auth guards', () => {
  const originalLocation = window.location

  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.clear()
  })

  afterEach(() => {
    Object.defineProperty(window, 'location', {
      value: originalLocation,
      writable: true,
      configurable: true,
    })
  })

  it('keeps unauthenticated web visitors on landing page at /', async () => {
    const router = createAppRouter(createMemoryHistory())
    await router.push('/')
    await router.isReady()

    expect(router.currentRoute.value.name).toBe('landing')
    expect(document.title).toContain('ERJ Chat')
  })

  it('redirects authenticated users visiting / to /chat', async () => {
    const authStore = useAuthStore()
    authStore.setAuthSession({
      token: 'valid-token',
      user: {
        id: 'user-1',
        username: 'tester',
        credits: { total: 2000, consumed: 0, remaining: 2000, reserved: 0 },
        role: 'user',
        isActive: true,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    })

    const router = createAppRouter(createMemoryHistory())
    await router.push('/')
    await router.isReady()

    expect(router.currentRoute.value.name).toBe('chat')
    expect(router.currentRoute.value.path).toBe('/chat')
  })

  it('redirects unauthenticated Electron file:// protocol users from / to /login', async () => {
    Object.defineProperty(window, 'location', {
      value: { ...originalLocation, protocol: 'file:' },
      writable: true,
      configurable: true,
    })

    const router = createAppRouter(createMemoryHistory())
    await router.push('/')
    await router.isReady()

    expect(router.currentRoute.value.name).toBe('login')
    expect(router.currentRoute.value.path).toBe('/login')
  })

  it('uses localized Chinese titles on auth routes and redirects legacy/unknown paths cleanly', async () => {
    const router = createAppRouter(createMemoryHistory())

    await router.push('/login')
    await router.isReady()
    expect(document.title).toBe('登录 - ERJ Chat')

    await router.push('/register')
    expect(document.title).toBe('注册账号 - ERJ Chat')

    await router.push('/forgot-password')
    expect(document.title).toBe('找回密码 - ERJ Chat')

    // 未登录访问已废弃脚手架路径 /test 或未知路径应回退至落地页 /
    await router.push('/test')
    expect(router.currentRoute.value.name).toBe('landing')
    expect(router.currentRoute.value.path).toBe('/')

    // 已登录访问未知路径经 / 守卫平滑进入 /chat
    const authStore = useAuthStore()
    authStore.setAuthSession({
      token: 'valid-token',
      user: {
        id: 'user-2',
        username: 'tester2',
        credits: { total: 2000, consumed: 0, remaining: 2000, reserved: 0 },
        role: 'user',
        isActive: true,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    })
    await router.push('/home')
    expect(router.currentRoute.value.name).toBe('chat')
  })
})
