import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  mockListApiKeys,
  mockCreateApiKey,
  mockUpdateApiKey,
  mockRevokeApiKey,
  mockDeleteApiKey,
  mockGetApiKeyStats,
  mockGetActiveModels,
  mockMessageSuccess,
  mockMessageWarning,
  mockModalConfirm,
} = vi.hoisted(() => ({
  mockListApiKeys: vi.fn(),
  mockCreateApiKey: vi.fn(),
  mockUpdateApiKey: vi.fn(),
  mockRevokeApiKey: vi.fn(),
  mockDeleteApiKey: vi.fn(),
  mockGetApiKeyStats: vi.fn(),
  mockGetActiveModels: vi.fn(),
  mockMessageSuccess: vi.fn(),
  mockMessageWarning: vi.fn(),
  mockModalConfirm: vi.fn(),
}))

vi.mock('@/api/api-keys', () => ({
  listApiKeys: mockListApiKeys,
  createApiKey: mockCreateApiKey,
  updateApiKey: mockUpdateApiKey,
  revokeApiKey: mockRevokeApiKey,
  deleteApiKey: mockDeleteApiKey,
  getApiKeyStats: mockGetApiKeyStats,
}))

vi.mock('@/api/model', () => ({
  getActiveModels: mockGetActiveModels,
}))

vi.mock('ant-design-vue', async () => {
  const actual = await vi.importActual<typeof import('ant-design-vue')>('ant-design-vue')
  return {
    ...actual,
    Modal: {
      confirm: mockModalConfirm,
    },
    message: {
      success: mockMessageSuccess,
      warning: mockMessageWarning,
      info: vi.fn(),
      error: vi.fn(),
    },
  }
})

const seedAuthenticated = async () => {
  const { useAuthStore } = await import('@/stores/auth')
  const authStore = useAuthStore()
  authStore.setAuthSession({
    token: 'jwt-test-token',
    user: {
      id: 'user-1',
      username: 'tester',
      role: 'user',
      isActive: true,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      credits: { total: 500, consumed: 20, remaining: 480, reserved: 0 },
    },
  })
}

const mountPanel = async (visible = true) => {
  const { default: ApiKeyManagerPanel } = await import('../ApiKeyManagerPanel.vue')
  return mount(ApiKeyManagerPanel, {
    props: { visible },
    global: {
      stubs: {
        'a-modal': {
          props: ['open', 'title', 'width', 'confirmLoading'],
          emits: ['ok', 'update:open'],
          template:
            '<div v-if="open" class="api-key-modal-stub" :data-title="title"><slot /><button type="button" class="modal-ok-btn" @click="$emit(\'ok\')">确认保存</button></div>',
        },
        'a-select': {
          props: ['value', 'options'],
          emits: ['update:value'],
          template: '<div class="a-select-stub" />',
        },
      },
    },
  })
}

const sampleKey = {
  id: 'key-1',
  name: 'Cursor IDE',
  keyPrefix: 'sk-erj-abcd...wxyz',
  isActive: true,
  revokedAt: null,
  expiresAt: null,
  lastUsedAt: '2026-12-17T08:00:00.000Z',
  lastUsedIp: '127.0.0.1',
  allowedModels: ['glm-4-flash'],
  rpmLimit: 60,
  creditLimit: 500,
  creditsUsed: 42,
  requestCount: 12,
  totalPromptTokens: 1200,
  totalCompletionTokens: 800,
  createdAt: '2026-12-01T00:00:00.000Z',
}

describe('ApiKeyManagerPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    setActivePinia(createPinia())
    mockGetActiveModels.mockResolvedValue({
      code: 0,
      data: [{ modelId: 'glm-4-flash', modelName: 'GLM-4-Flash' }],
      message: 'ok',
    })
    mockListApiKeys.mockResolvedValue({ code: 0, data: [sampleKey], message: 'ok' })
  })

  it('skips initial load when visible=false and loads once visible becomes true', async () => {
    await seedAuthenticated()
    const wrapper = await mountPanel(false)
    await flushPromises()
    expect(mockListApiKeys).not.toHaveBeenCalled()

    await wrapper.setProps({ visible: true })
    await flushPromises()
    expect(mockListApiKeys).toHaveBeenCalledTimes(1)
    expect(wrapper.text()).toContain('Cursor IDE')
    expect(wrapper.text()).toContain('sk-erj-abcd...wxyz')
  })

  it('creates a key, exposes once-only plainKey reveal banner, and switches SDK snippets', async () => {
    await seedAuthenticated()
    mockListApiKeys
      .mockResolvedValueOnce({ code: 0, data: [], message: 'ok' })
      .mockResolvedValueOnce({ code: 0, data: [sampleKey], message: 'ok' })
    mockCreateApiKey.mockResolvedValue({
      code: 0,
      data: {
        plainKey: 'sk-erj-live-secret-token-9999',
        key: sampleKey,
      },
      message: 'ok',
    })

    const wrapper = await mountPanel(true)
    await flushPromises()

    await wrapper.find('.gateway-overview-bar .create-primary-btn').trigger('click')
    expect(wrapper.find('.api-key-modal-stub').exists()).toBe(true)

    await wrapper.find('.form-input').setValue('ERJ Code CLI')
    const presets = wrapper.findAll('.preset-btn')
    await presets[1]?.trigger('click') // 30 天
    await wrapper.find('.advanced-toggle-btn').trigger('click')
    const advancedInputs = wrapper.findAll('.advanced-box .form-input')
    await advancedInputs[0]?.setValue(120)
    await advancedInputs[1]?.setValue('300')

    await wrapper.find('.modal-ok-btn').trigger('click')
    await flushPromises()

    expect(mockCreateApiKey).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'ERJ Code CLI',
        rpmLimit: 120,
        creditLimit: 300,
        allowedModels: null,
      }),
    )
    expect(wrapper.find('.reveal-secret-card').text()).toContain('sk-erj-live-secret-token-9999')
    expect(wrapper.find('.snippet-pre').text()).toContain('sk-erj-live-secret-token-9999')

    const snippetTabs = wrapper.findAll('.snippet-tab')
    await snippetTabs[1]?.trigger('click')
    expect(wrapper.find('.snippet-pre').text()).toContain('from openai import OpenAI')
    expect(wrapper.emitted('keys-changed')).toBeTruthy()
  })

  it('supports toggling active state, auditing trace drawer, revoking, and deleting keys', async () => {
    await seedAuthenticated()
    mockUpdateApiKey.mockResolvedValue({ code: 0, data: { ...sampleKey, isActive: false }, message: 'ok' })
    mockGetApiKeyStats.mockResolvedValue({
      code: 0,
      data: {
        key: sampleKey,
        recentTraces: [
          {
            id: 'tr-1',
            traceId: 'trace-gw-1',
            title: 'POST /v1/chat/completions',
            status: 'completed',
            totalPromptTokens: 200,
            totalCompletionTokens: 100,
            totalCredits: 6,
            durationMs: 420,
            createdAt: '2026-12-17T08:05:00.000Z',
          },
        ],
      },
      message: 'ok',
    })
    mockRevokeApiKey.mockResolvedValue({ code: 0, data: { ...sampleKey, revokedAt: '2026-12-17T09:00:00.000Z' }, message: 'ok' })
    mockDeleteApiKey.mockResolvedValue({ code: 0, data: { deleted: true }, message: 'ok' })
    mockModalConfirm.mockImplementation((opts: { onOk?: () => Promise<void> }) => {
      void opts.onOk?.()
    })

    const wrapper = await mountPanel(true)
    await flushPromises()

    const actionButtons = wrapper.findAll('.row-action-btn')
    await actionButtons[0]?.trigger('click') // 审计日志
    await flushPromises()
    expect(mockGetApiKeyStats).toHaveBeenCalledWith('key-1', 7)
    expect(wrapper.find('.key-audit-drawer').text()).toContain('trace-gw-1')

    await actionButtons[2]?.trigger('click') // 停用
    await flushPromises()
    expect(mockUpdateApiKey).toHaveBeenCalledWith('key-1', { isActive: false })

    await actionButtons[3]?.trigger('click') // 吊销
    await flushPromises()
    expect(mockRevokeApiKey).toHaveBeenCalledWith('key-1')

    await actionButtons[4]?.trigger('click') // 删除
    await flushPromises()
    expect(mockDeleteApiKey).toHaveBeenCalledWith('key-1')
  })
})
