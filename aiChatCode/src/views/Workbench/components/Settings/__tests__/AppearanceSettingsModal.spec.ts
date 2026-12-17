import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppearanceStore } from '@/stores/appearance'
import { useAuthStore } from '@/stores/auth'
import { useWorkbenchLayoutStore } from '@/stores/workbenchLayout'
import AppearanceSettingsModal from '../AppearanceSettingsModal.vue'

const {
  mockQuickCreatePersonalApiKey,
  mockMessageSuccess,
  mockMessageWarning,
  mockMessageError,
} = vi.hoisted(() => ({
  mockQuickCreatePersonalApiKey: vi.fn(),
  mockMessageSuccess: vi.fn(),
  mockMessageWarning: vi.fn(),
  mockMessageError: vi.fn(),
}))

vi.mock('@/api/apiKeys', () => ({
  quickCreatePersonalApiKey: mockQuickCreatePersonalApiKey,
}))

vi.mock('ant-design-vue', () => ({
  message: {
    success: mockMessageSuccess,
    warning: mockMessageWarning,
    error: mockMessageError,
    info: vi.fn(),
  },
}))

let mountedWrappers: Array<ReturnType<typeof mount>> = []

const mountSettingsModal = () => {
  const wrapper = mount(AppearanceSettingsModal, {
    global: {
      stubs: {
        Teleport: true,
        ThemeModeSegment: true,
        ThemeCodePreviewBox: true,
      },
    },
  })
  mountedWrappers.push(wrapper)
  return wrapper
}

describe('AppearanceSettingsModal - BYOK 个人 API Key 快捷签发', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    setActivePinia(createPinia())
  })

  afterEach(() => {
    for (const w of mountedWrappers) {
      w.unmount()
    }
    mountedWrappers = []
  })

  it('未登录 ERJ 账号时拦截快捷签发并给出提示', async () => {
    const appearanceStore = useAppearanceStore()
    appearanceStore.openSettings('models')

    const wrapper = mountSettingsModal()
    await wrapper.find('.quick-issue-byok-btn').trigger('click')
    await flushPromises()

    expect(mockQuickCreatePersonalApiKey).not.toHaveBeenCalled()
    expect(mockMessageWarning).toHaveBeenCalledTimes(1)
  })

  it('已登录账号点击快捷签发会生成个人 Key 并自动回填 BYOK BaseURL 与密钥', async () => {
    const authStore = useAuthStore()
    authStore.switchApiBaseUrl('http://localhost:3000')
    authStore.token = 'jwt-token-desktop'
    authStore.user = {
      id: 'u-desktop',
      username: 'coder',
      credits: { total: 1000, consumed: 0, remaining: 1000, reserved: 0 },
    }

    const appearanceStore = useAppearanceStore()
    appearanceStore.openSettings('models')
    const layoutStore = useWorkbenchLayoutStore()

    mockQuickCreatePersonalApiKey.mockResolvedValue({
      code: 0,
      data: {
        plainKey: 'sk-erj-desktop-quick-9999',
        key: {
          id: 'k-desktop-1',
          name: 'ERJ Code BYOK',
          keyPrefix: 'sk-erj-desk...9999',
          isActive: true,
          revokedAt: null,
          expiresAt: null,
          lastUsedAt: null,
          lastUsedIp: null,
          allowedModels: null,
          rpmLimit: 60,
          creditLimit: null,
          creditsUsed: 0,
          requestCount: 0,
          totalPromptTokens: 0,
          totalCompletionTokens: 0,
          createdAt: '2026-12-17T08:00:00.000Z',
        },
      },
      message: 'ok',
    })

    const wrapper = mountSettingsModal()
    await wrapper.find('.quick-issue-byok-btn').trigger('click')
    await flushPromises()

    expect(mockQuickCreatePersonalApiKey).toHaveBeenCalledWith({ name: 'ERJ Code BYOK' })
    expect(layoutStore.byokConfig.enabled).toBe(true)
    expect(layoutStore.byokConfig.baseUrl).toBe('http://localhost:3000/v1')
    expect(layoutStore.byokConfig.apiKey).toBe('sk-erj-desktop-quick-9999')
    expect(wrapper.find('.issued-key-banner').text()).toContain('sk-erj-desktop-quick-9999')
    expect(mockMessageSuccess).toHaveBeenCalledWith(
      expect.objectContaining({
        content: '已签发个人 API Key 并回填至 BYOK 配置',
        key: 'byok-quick-issue',
      }),
    )
    expect(mockMessageSuccess).toHaveBeenCalledTimes(1)
  })
})
