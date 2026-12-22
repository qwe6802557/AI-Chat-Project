import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_USER_ENABLED_CHAT_MODEL_IDS } from '@/interface/model'

const { mockGetUserModelPreferences, mockUpdateUserModelPreferences } = vi.hoisted(() => ({
  mockGetUserModelPreferences: vi.fn(),
  mockUpdateUserModelPreferences: vi.fn(),
}))

vi.mock('@/api/user', () => ({
  getUserModelPreferences: mockGetUserModelPreferences,
  updateUserModelPreferences: mockUpdateUserModelPreferences,
}))

import { useModelPreferencesStore } from '../modelPreferences'

describe('useModelPreferencesStore', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('defaults to the exact 7 ordered chat models and enables other modalities by default', () => {
    const store = useModelPreferencesStore()

    expect(store.enabledChatModelIds).toEqual([...DEFAULT_USER_ENABLED_CHAT_MODEL_IDS])
    expect(store.isModelEnabled({ modelId: 'deepseek/deepseek-v4.1-flash-1214', category: 'chat' })).toBe(true)
    expect(store.getChatModelOrderIndex('deepseek/deepseek-v4.1-flash-1214')).toBe(1)
    expect(store.getChatModelOrderIndex('qiniu/conatus-free')).toBe(2)
    expect(store.getChatModelOrderIndex('z-ai/glm-5.4')).toBe(6)
    expect(store.isModelEnabled({ modelId: 'deepseek/deepseek-v4.1-flash', category: 'chat' })).toBe(false)
    expect(store.isModelEnabled({ modelId: 'cogview-3-flash', category: 'image' })).toBe(true)
  })

  it('optimistically toggles chat models and rolls back when server save fails', async () => {
    const store = useModelPreferencesStore()
    mockUpdateUserModelPreferences.mockResolvedValueOnce({
      code: 0,
      data: {
        enabledChatModelIds: [...DEFAULT_USER_ENABLED_CHAT_MODEL_IDS, 'deepseek/deepseek-v4.1-flash'],
        disabledOtherModelIds: [],
        defaultChatModelIds: [...DEFAULT_USER_ENABLED_CHAT_MODEL_IDS],
        isCustomized: true,
      },
    })

    const ok = await store.toggleModelEnabled(
      { modelId: 'deepseek/deepseek-v4.1-flash', category: 'chat' },
      true,
    )
    expect(ok).toBe(true)
    expect(store.getChatModelOrderIndex('deepseek/deepseek-v4.1-flash')).toBe(8)

    // 模拟服务端异常，校验自动回滚
    mockUpdateUserModelPreferences.mockRejectedValueOnce(new Error('network error'))
    const failed = await store.toggleModelEnabled(
      { modelId: 'qiniu/conatus-free', category: 'chat' },
      false,
    )
    expect(failed).toBe(false)
    expect(store.isModelEnabled({ modelId: 'qiniu/conatus-free', category: 'chat' })).toBe(true)
  })

  it('supports moving order (top/up/down), disabling non-chat models, and resetting to default 7', async () => {
    const store = useModelPreferencesStore()
    mockUpdateUserModelPreferences.mockImplementation(async (payload) => {
      if (payload.resetToDefault) {
        return {
          code: 0,
          data: {
            enabledChatModelIds: [...DEFAULT_USER_ENABLED_CHAT_MODEL_IDS],
            disabledOtherModelIds: [],
            defaultChatModelIds: [...DEFAULT_USER_ENABLED_CHAT_MODEL_IDS],
            isCustomized: false,
          },
        }
      }
      return {
        code: 0,
        data: {
          enabledChatModelIds: payload.enabledChatModelIds ?? [...DEFAULT_USER_ENABLED_CHAT_MODEL_IDS],
          disabledOtherModelIds: payload.disabledOtherModelIds ?? [],
          defaultChatModelIds: [...DEFAULT_USER_ENABLED_CHAT_MODEL_IDS],
          isCustomized: true,
        },
      }
    })

    await store.moveChatModel('z-ai/glm-5.4', 'top')
    expect(store.enabledChatModelIds[0]).toBe('z-ai/glm-5.4')

    await store.toggleModelEnabled({ modelId: 'cogview-3-flash', category: 'image' }, false)
    expect(store.isModelEnabled({ modelId: 'cogview-3-flash', category: 'image' })).toBe(false)

    await store.resetToDefault()
    expect(store.enabledChatModelIds).toEqual([...DEFAULT_USER_ENABLED_CHAT_MODEL_IDS])
    expect(store.disabledOtherModelIds).toEqual([])
    expect(store.isCustomized).toBe(false)
  })
})
