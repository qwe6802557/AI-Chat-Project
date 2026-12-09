import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Modal, message } from 'ant-design-vue'
import AppHeaderNav from '../AppHeaderNav.vue'
import { useAuthStore, useConversationStore, useModelPreferencesStore } from '@/stores'

const mockPush = vi.fn()
let mockRoutePath = '/chat'

vi.mock('vue-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('vue-router')>()
  return {
    ...actual,
    useRouter: () => ({
      push: mockPush,
    }),
    useRoute: () => ({
      get path() {
        return mockRoutePath
      },
    }),
  }
})

vi.mock('@/views/Chat/components/AccountModal.vue', () => ({
  default: { name: 'AccountModal', template: '<div />' },
}))
vi.mock('@/views/Chat/components/AboutModal.vue', () => ({
  default: { name: 'AboutModal', template: '<div />' },
}))
vi.mock('../ModelManageModal.vue', () => ({
  default: { name: 'ModelManageModal', template: '<div />' },
}))
vi.mock('../AssistantChannelModal.vue', () => ({
  default: { name: 'AssistantChannelModal', template: '<div />' },
}))

const mountHeader = (role: 'user' | 'admin' = 'user') => {
  const pinia = createPinia()
  setActivePinia(pinia)
  const authStore = useAuthStore()
  authStore.setAuthSession({
    token: 'test-token',
    user: {
      id: 'user-1',
      username: 'luoyang',
      email: 'luoyang@erj.chat',
      credits: { total: 3000, consumed: 550, remaining: 2450, reserved: 0 },
      role,
      isActive: true,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  })

  return mount(AppHeaderNav, {
    global: {
      plugins: [pinia],
      stubs: {
        'a-dropdown': { template: '<div><slot /><slot name="overlay" /></div>' },
        'a-menu': { template: '<div><slot /></div>' },
        'a-menu-item': { template: '<div class="menu-item"><slot /></div>' },
        'a-menu-divider': { template: '<hr />' },
        'a-avatar': { template: '<span class="avatar"><slot /></span>' },
      },
    },
  })
}

describe('AppHeaderNav', () => {
  beforeEach(() => {
    mockPush.mockReset()
    mockRoutePath = '/chat'
    localStorage.clear()
  })

  it('renders ERJ Chat branding, formatted credits, 7 mode tabs including Model Plaza, and removes exposed mobile download button', async () => {
    const wrapper = mountHeader('user')

    expect(wrapper.text()).toContain('ERJ Chat')
    expect(wrapper.text()).not.toContain('创作控制台')
    expect(wrapper.find('.mobile-download-btn').exists()).toBe(false)
    expect(wrapper.find('.credits-badge').text()).toContain('2,450 积分')

    const tabs = wrapper.findAll('.mode-tab')
    expect(tabs.map((tab) => tab.text().trim())).toEqual([
      '聊天',
      '图片',
      '视频',
      '语音',
      '知识库',
      '智能编排',
      '模型广场',
    ])

    await tabs[4]!.trigger('click')
    expect(mockPush).toHaveBeenCalledWith('/knowledge')

    await tabs[6]!.trigger('click')
    expect(mockPush).toHaveBeenCalledWith('/models')
  })

  it('shows dropdown user summary and admin role pill only for admin role', () => {
    const userWrapper = mountHeader('user')
    const adminWrapper = mountHeader('admin')

    const summaryText = userWrapper.find('.user-dropdown-summary').text()
    expect(summaryText).toContain('luoyang')
    expect(summaryText).toContain('luoyang@erj.chat')
    expect(summaryText).toContain('2,450 积分')
    expect(userWrapper.find('.summary-role-tag').exists()).toBe(false)

    expect(userWrapper.text()).not.toContain('模型管理')
    expect(userWrapper.text()).toContain('下载手机端')
    expect(userWrapper.text()).toContain('退出登录')

    expect(adminWrapper.find('.summary-role-tag').text()).toBe('超管')
    expect(adminWrapper.find('.menu-role-pill').text()).toBe('超管')
    expect(adminWrapper.text()).toContain('模型管理')
  })

  it('optimistically highlights target tab and shows loading bar while async route chunk is loading', async () => {
    let resolveNav: (() => void) | null = null
    mockPush.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveNav = resolve
        }),
    )

    const wrapper = mountHeader('user')
    const tabs = wrapper.findAll('.mode-tab')

    await tabs[1]!.trigger('click')
    expect(tabs[1]!.classes()).toContain('active')
    expect(tabs[1]!.classes()).toContain('loading')
    expect(wrapper.find('.nav-loading-bar').exists()).toBe(true)

    resolveNav?.()
    await flushPromises()
    expect(wrapper.find('.nav-loading-bar').exists()).toBe(false)
  })

  it('clears auth and completes navigation to /login before resetting local stores on logout', async () => {
    const callOrder: string[] = []
    let resolveNav: (() => void) | null = null
    mockPush.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          callOrder.push('router.push')
          resolveNav = resolve
        }),
    )

    const confirmSpy = vi.spyOn(Modal, 'confirm').mockImplementation((config) => {
      void config.onOk?.()
      return { destroy: vi.fn(), update: vi.fn() }
    })
    const successSpy = vi.spyOn(message, 'success').mockImplementation(() => (() => {}) as never)

    const wrapper = mountHeader('user')
    const authStore = useAuthStore()
    const conversationStore = useConversationStore()
    const modelPreferencesStore = useModelPreferencesStore()

    const clearAuthSpy = vi.spyOn(authStore, 'clearAuth').mockImplementation(() => {
      callOrder.push('clearAuth')
    })
    const resetConvSpy = vi.spyOn(conversationStore, 'resetLocalState').mockImplementation(() => {
      callOrder.push('resetConversation')
    })
    const resetPrefsSpy = vi.spyOn(modelPreferencesStore, 'resetLocalState').mockImplementation(() => {
      callOrder.push('resetModelPreferences')
    })

    const logoutItem = wrapper.findAll('.menu-item').find((el) => el.text().includes('退出登录'))
    expect(logoutItem).toBeDefined()
    await logoutItem!.trigger('click')

    // 导航尚未完成前不得提前重置本地偏好状态
    expect(callOrder).toEqual(['clearAuth', 'router.push'])
    expect(mockPush).toHaveBeenCalledWith('/login')

    resolveNav?.()
    await flushPromises()

    expect(callOrder).toEqual([
      'clearAuth',
      'router.push',
      'resetConversation',
      'resetModelPreferences',
    ])
    expect(successSpy).toHaveBeenCalledWith('已成功退出登录')

    confirmSpy.mockRestore()
    successSpy.mockRestore()
    clearAuthSpy.mockRestore()
    resetConvSpy.mockRestore()
    resetPrefsSpy.mockRestore()
  })
})
