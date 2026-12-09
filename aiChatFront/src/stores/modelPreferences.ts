import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import {
  DEFAULT_USER_ENABLED_CHAT_MODEL_IDS,
  type BackendAiModel,
  type UserModelPreferencesResponse,
} from '@/interface/model'
import { getUserModelPreferences, updateUserModelPreferences } from '@/api/user'

export type ModelCategoryKey = 'chat' | 'image' | 'video' | 'voice'

/**
 * 清洗并去重模型 ID 列表，保持原有序号
 */
const normalizeIdList = (ids?: readonly string[]): string[] => {
  if (!Array.isArray(ids)) return []
  const seen = new Set<string>()
  const next: string[] = []
  for (const raw of ids) {
    if (typeof raw !== 'string') continue
    const trimmed = raw.trim()
    if (!trimmed || seen.has(trimmed)) continue
    seen.add(trimmed)
    next.push(trimmed)
  }
  return next
}

/**
 * 用户个性化模型广场偏好 Store
 * - 管理当前登录用户启用的对话模型有序清单及非对话模态停用清单
 * - 负责与后端 /user/model-preferences 双向同步并提供乐观更新与失败回滚
 */
export const useModelPreferencesStore = defineStore('modelPreferences', () => {
  const enabledChatModelIds = ref<string[]>([...DEFAULT_USER_ENABLED_CHAT_MODEL_IDS])
  const disabledOtherModelIds = ref<string[]>([])
  const defaultChatModelIds = ref<string[]>([...DEFAULT_USER_ENABLED_CHAT_MODEL_IDS])
  const isCustomized = ref(false)
  const loaded = ref(false)
  const loading = ref(false)
  const saving = ref(false)

  let inFlightLoad: Promise<void> | null = null

  const enabledChatSet = computed(() => new Set(enabledChatModelIds.value))
  const disabledOtherSet = computed(() => new Set(disabledOtherModelIds.value))

  const applyServerSnapshot = (snapshot?: Partial<UserModelPreferencesResponse> | null) => {
    if (!snapshot) return
    if (Array.isArray(snapshot.defaultChatModelIds) && snapshot.defaultChatModelIds.length > 0) {
      defaultChatModelIds.value = normalizeIdList(snapshot.defaultChatModelIds)
    }
    if (Array.isArray(snapshot.enabledChatModelIds)) {
      enabledChatModelIds.value = normalizeIdList(snapshot.enabledChatModelIds)
    }
    if (Array.isArray(snapshot.disabledOtherModelIds)) {
      disabledOtherModelIds.value = normalizeIdList(snapshot.disabledOtherModelIds)
    }
    isCustomized.value = Boolean(snapshot.isCustomized)
  }

  /**
   * 拉取服务端用户模型偏好（默认带去重并发保护）
   */
  const loadPreferences = async (force = false): Promise<void> => {
    if (loaded.value && !force) {
      return
    }
    if (inFlightLoad && !force) {
      return inFlightLoad
    }

    const requestPromise = (async () => {
      loading.value = true
      try {
        const res = await getUserModelPreferences()
        if (res?.code === 0 && res.data) {
          applyServerSnapshot(res.data)
        }
        loaded.value = true
      } catch {
        // 接口不可用或未 mock 场景下保持默认 6 款可用，不阻塞工作台渲染
        loaded.value = true
      } finally {
        loading.value = false
        inFlightLoad = null
      }
    })()

    inFlightLoad = requestPromise
    return requestPromise
  }

  /**
   * 判定指定模型在当前用户的个人工作台是否处于启用状态
   */
  const isModelEnabled = (
    model: Pick<BackendAiModel, 'modelId' | 'category'>,
  ): boolean => {
    const category = (model.category || 'chat') as ModelCategoryKey
    if (category === 'chat') {
      return enabledChatSet.value.has(model.modelId)
    }
    return !disabledOtherSet.value.has(model.modelId)
  }

  /**
   * 获取对话模型在用户个性化下拉列表中的 1-based 序号；未启用返回 -1
   */
  const getChatModelOrderIndex = (modelId: string): number => {
    const idx = enabledChatModelIds.value.indexOf(modelId)
    return idx >= 0 ? idx + 1 : -1
  }

  /**
   * 内部提交方法：乐观更新并在失败时回滚
   */
  const persistPreferences = async (
    nextChatIds: string[],
    nextDisabledOtherIds: string[],
    nextCustomized: boolean,
    resetToDefault = false,
  ): Promise<boolean> => {
    const prevChatIds = [...enabledChatModelIds.value]
    const prevDisabledOtherIds = [...disabledOtherModelIds.value]
    const prevCustomized = isCustomized.value

    enabledChatModelIds.value = [...nextChatIds]
    disabledOtherModelIds.value = [...nextDisabledOtherIds]
    isCustomized.value = nextCustomized
    saving.value = true

    try {
      const res = await updateUserModelPreferences(
        resetToDefault
          ? { resetToDefault: true }
          : {
              enabledChatModelIds: nextChatIds,
              disabledOtherModelIds: nextDisabledOtherIds,
            },
      )
      if (res?.code === 0 && res.data) {
        applyServerSnapshot(res.data)
        loaded.value = true
        return true
      }
      enabledChatModelIds.value = prevChatIds
      disabledOtherModelIds.value = prevDisabledOtherIds
      isCustomized.value = prevCustomized
      return false
    } catch {
      enabledChatModelIds.value = prevChatIds
      disabledOtherModelIds.value = prevDisabledOtherIds
      isCustomized.value = prevCustomized
      return false
    } finally {
      saving.value = false
    }
  }

  /**
   * 切换单个模型在个人工作台的启用/停用状态
   */
  const toggleModelEnabled = async (
    model: Pick<BackendAiModel, 'modelId' | 'category'>,
    forceEnabled?: boolean,
  ): Promise<boolean> => {
    const category = (model.category || 'chat') as ModelCategoryKey
    const currentlyEnabled = isModelEnabled(model)
    const targetEnabled = forceEnabled === undefined ? !currentlyEnabled : forceEnabled
    if (targetEnabled === currentlyEnabled) {
      return true
    }

    if (category === 'chat') {
      const nextChatIds = targetEnabled
        ? normalizeIdList([...enabledChatModelIds.value, model.modelId])
        : enabledChatModelIds.value.filter((id) => id !== model.modelId)
      return persistPreferences(nextChatIds, disabledOtherModelIds.value, true)
    }

    const nextDisabledOther = targetEnabled
      ? disabledOtherModelIds.value.filter((id) => id !== model.modelId)
      : normalizeIdList([...disabledOtherModelIds.value, model.modelId])
    return persistPreferences(enabledChatModelIds.value, nextDisabledOther, true)
  }

  /**
   * 确保模型已开启（用于点击「开启并对话」快捷动作）
   */
  const ensureModelEnabled = async (
    model: Pick<BackendAiModel, 'modelId' | 'category'>,
  ): Promise<boolean> => {
    if (isModelEnabled(model)) {
      return true
    }
    return toggleModelEnabled(model, true)
  }

  /**
   * 整体保存重排后的对话模型顺序
   */
  const reorderChatModels = async (nextIds: string[]): Promise<boolean> => {
    const normalized = normalizeIdList(nextIds)
    return persistPreferences(normalized, disabledOtherModelIds.value, true)
  }

  /**
   * 调整单个已启用对话模型在对话列表中的排序（上移 / 下移 / 置顶）
   */
  const moveChatModel = async (
    modelId: string,
    direction: 'top' | 'up' | 'down',
  ): Promise<boolean> => {
    const list = [...enabledChatModelIds.value]
    const idx = list.indexOf(modelId)
    if (idx < 0) return false

    if (direction === 'top') {
      if (idx === 0) return true
      list.splice(idx, 1)
      list.unshift(modelId)
    } else if (direction === 'up') {
      if (idx === 0) return true
      const prev = list[idx - 1]
      if (prev === undefined) return false
      list[idx - 1] = modelId
      list[idx] = prev
    } else {
      if (idx >= list.length - 1) return true
      const next = list[idx + 1]
      if (next === undefined) return false
      list[idx + 1] = modelId
      list[idx] = next
    }

    return reorderChatModels(list)
  }

  /**
   * 一键恢复系统默认 6 款有序对话模型并清空非对话停用项
   */
  const resetToDefault = async (): Promise<boolean> => {
    return persistPreferences([...defaultChatModelIds.value], [], false, true)
  }

  /**
   * 退出登录时清理本地缓存态
   * 先将 loaded 置为 false 再归位列表，阻止保活工作台组件将重置态误判为偏好变更而重拉受保护接口
   */
  const resetLocalState = () => {
    loaded.value = false
    loading.value = false
    saving.value = false
    inFlightLoad = null
    isCustomized.value = false
    if (disabledOtherModelIds.value.length > 0) {
      disabledOtherModelIds.value = []
    }
    const isDefaultChatOrder =
      enabledChatModelIds.value.length === DEFAULT_USER_ENABLED_CHAT_MODEL_IDS.length &&
      enabledChatModelIds.value.every((id, idx) => id === DEFAULT_USER_ENABLED_CHAT_MODEL_IDS[idx])
    if (!isDefaultChatOrder) {
      enabledChatModelIds.value = [...DEFAULT_USER_ENABLED_CHAT_MODEL_IDS]
    }
    defaultChatModelIds.value = [...DEFAULT_USER_ENABLED_CHAT_MODEL_IDS]
  }

  return {
    enabledChatModelIds,
    disabledOtherModelIds,
    defaultChatModelIds,
    isCustomized,
    loaded,
    loading,
    saving,
    loadPreferences,
    isModelEnabled,
    getChatModelOrderIndex,
    toggleModelEnabled,
    ensureModelEnabled,
    reorderChatModels,
    moveChatModel,
    resetToDefault,
    resetLocalState,
  }
})
