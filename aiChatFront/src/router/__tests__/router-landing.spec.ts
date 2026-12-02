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
})
