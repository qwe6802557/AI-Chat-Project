import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BackendAiModel } from '@/interface/model'

const {
  mockPush,
  mockGetActiveModels,
  mockGetUserModelPreferences,
  mockUpdateUserModelPreferences,
} = vi.hoisted(() => ({
  mockPush: vi.fn(),
  mockGetActiveModels: vi.fn(),
  mockGetUserModelPreferences: vi.fn(),
  mockUpdateUserModelPreferences: vi.fn(),
}))

vi.mock('vue-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('vue-router')>()
  return {
    ...actual,
    useRouter: () => ({
      push: mockPush,
    }),
  }
})

vi.mock('@/api/model', () => ({
  getActiveModels: mockGetActiveModels,
}))

vi.mock('@/api/user', () => ({
  getUserModelPreferences: mockGetUserModelPreferences,
  updateUserModelPreferences: mockUpdateUserModelPreferences,
}))

import ModelPlazaPage from '../index.vue'
import { useAuthStore } from '@/stores'

const FIXTURE_MODELS: BackendAiModel[] = [
  {
    id: 'm1',
    modelId: 'qiniu/conatus-free',
    modelName: 'Conatus Free (Qiniu)',
    shortName: 'Conatus Free',
    inputPrice: 0,
    outputPrice: 0,
    contextLength: 1000000,
    maxOutput: 65536,
    availability: 99.9,
    tps: 90,
    isActive: true,
    category: 'chat',
    creditCost: 0,
    supportsVision: true,
    supportsReasoning: true,
    providerId: 'p-qiniu',
    provider: { id: 'p-qiniu', name: '七牛云', isActive: true },
  },
  {
    id: 'm2',
    modelId: 'deepseek/deepseek-v4.1-flash',
    modelName: 'DeepSeek V4.1 Flash (Qiniu)',
    shortName: 'DeepSeek V4.1 Flash',
    inputPrice: 0,
    outputPrice: 0,
    contextLength: 262144,
    maxOutput: 65536,
    availability: 99.9,
    tps: 100,
    isActive: true,
    category: 'chat',
    creditCost: 5,
    supportsReasoning: true,
    providerId: 'p-qiniu',
    provider: { id: 'p-qiniu', name: '七牛云', isActive: true },
  },
]

const mountPlaza = async (role: 'user' | 'admin' = 'user') => {
  const pinia = createPinia()
  setActivePinia(pinia)
  const authStore = useAuthStore()
  authStore.setAuthSession({
    token: 'tok-1',
    user: {
      id: 'u-1',
      username: 'tester',
      credits: { total: 2000, consumed: 0, remaining: 2000, reserved: 0 },
      role,
      isActive: true,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  })

  const wrapper = mount(ModelPlazaPage, {
    global: {
      plugins: [pinia],
      stubs: {
        'a-switch': {
          props: ['checked', 'loading'],
          emits: ['change'],
          template:
            '<button type="button" class="switch-stub" :data-checked="String(checked)" @click="$emit(\'change\', !checked)" />',
        },
        'a-drawer': {
          props: ['open'],
          template: '<div v-if="open" class="drawer-stub"><slot /></div>',
        },
      },
    },
  })

  await flushPromises()
  return wrapper
}

describe('ModelPlazaPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetActiveModels.mockResolvedValue({
      code: 0,
      data: FIXTURE_MODELS,
    })
    mockGetUserModelPreferences.mockResolvedValue({
      code: 0,
      data: {
        enabledChatModelIds: ['qiniu/conatus-free'],
        disabledOtherModelIds: [],
        defaultChatModelIds: ['qiniu/conatus-free'],
        isCustomized: false,
      },
    })
    mockUpdateUserModelPreferences.mockImplementation(async (payload) => ({
      code: 0,
      data: {
        enabledChatModelIds: payload.enabledChatModelIds ?? ['qiniu/conatus-free'],
        disabledOtherModelIds: payload.disabledOtherModelIds ?? [],
        defaultChatModelIds: ['qiniu/conatus-free'],
        isCustomized: true,
      },
    }))
  })

  it('renders enabled ON cards and disabled OFF cards distinctly, and shows admin shortcut only for admins', async () => {
    const userWrapper = await mountPlaza('user')
    expect(userWrapper.find('.admin-manage-btn').exists()).toBe(false)

    const onCard = userWrapper.find('[data-model-card-id="qiniu/conatus-free"]')
    const offCard = userWrapper.find('[data-model-card-id="deepseek/deepseek-v4.1-flash"]')
    expect(onCard.classes()).toContain('is-enabled')
    expect(offCard.classes()).toContain('is-disabled')
    expect(onCard.text()).toContain('立即对话')
    expect(offCard.text()).toContain('开启并对话')

    const adminWrapper = await mountPlaza('admin')
    expect(adminWrapper.find('.admin-manage-btn').exists()).toBe(true)
  })

  it('auto-enables an OFF model when clicking 开启并对话 and navigates to /chat?model=...', async () => {
    const wrapper = await mountPlaza('user')
    const offCard = wrapper.find('[data-model-card-id="deepseek/deepseek-v4.1-flash"]')

    await offCard.find('.cta-btn').trigger('click')
    await flushPromises()

    expect(mockUpdateUserModelPreferences).toHaveBeenCalledWith({
      enabledChatModelIds: ['qiniu/conatus-free', 'deepseek/deepseek-v4.1-flash'],
      disabledOtherModelIds: [],
    })
    expect(mockPush).toHaveBeenCalledWith({
      path: '/chat',
      query: { model: 'deepseek/deepseek-v4.1-flash' },
    })
  })
})
