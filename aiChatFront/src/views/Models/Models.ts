import { computed, onActivated, onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { message } from 'ant-design-vue'
import { getActiveModels } from '@/api/model'
import type { BackendAiModel } from '@/interface/model'
import { useAuthStore, useModelPreferencesStore } from '@/stores'
import {
  computeVendorCounts,
  filterAndSortPlazaModels,
  resolveDisplayShortName,
  resolveModelRouteMeta,
  type PlazaCapabilityKey,
  type PlazaCategoryFilter,
  type PlazaEnabledFilter,
  type PlazaScope,
  type PlazaSortMode,
} from './utils/modelPlazaFilter'
import type { PlazaViewMode } from './Models.types'

/**
 * 模型广场目录加载、多维筛选、个性化启停排序与横向对比逻辑
 */
export function useModelPlazaPage() {
  const router = useRouter()
  const authStore = useAuthStore()
  const modelPreferencesStore = useModelPreferencesStore()

  const models = ref<BackendAiModel[]>([])
  const loading = ref(false)
  const togglingModelId = ref<string | null>(null)

  const scope = ref<PlazaScope>('all')
  const enabledFilter = ref<PlazaEnabledFilter>('all')
  const categoryFilter = ref<PlazaCategoryFilter>('all')
  const capabilityFilters = ref<PlazaCapabilityKey[]>([])
  const vendorFilters = ref<string[]>([])
  const keyword = ref('')
  const sortBy = ref<PlazaSortMode>('personal_first')
  const viewMode = ref<PlazaViewMode>('grid')

  const activeDetailModel = ref<BackendAiModel | null>(null)
  const compareModelIds = ref<string[]>([])
  const compareDrawerOpen = ref(false)

  const isAdmin = computed(
    () =>
      authStore.isAdmin ||
      authStore.userProfile?.role === 'admin' ||
      authStore.getUserAccount().role === 'admin',
  )

  const toggleQuickCapability = (key: PlazaCapabilityKey) => {
    if (capabilityFilters.value.includes(key)) {
      capabilityFilters.value = capabilityFilters.value.filter((item) => item !== key)
    } else {
      capabilityFilters.value = [...capabilityFilters.value, key]
    }
  }

  /** 加载广场上架模型与当前用户个性化偏好 */
  const loadPlazaData = async (forcePrefs = false) => {
    loading.value = true
    try {
      const [modelsRes] = await Promise.all([
        getActiveModels({ includeProvider: true }),
        modelPreferencesStore.loadPreferences(forcePrefs),
      ])
      if (modelsRes?.code === 0 && Array.isArray(modelsRes.data)) {
        models.value = modelsRes.data
        // 若超管下架了正在查看或对比的模型，自动清理无效引用
        const activeSet = new Set(modelsRes.data.map((m) => m.modelId))
        compareModelIds.value = compareModelIds.value.filter((id) => activeSet.has(id))
        if (activeDetailModel.value && !activeSet.has(activeDetailModel.value.modelId)) {
          activeDetailModel.value = null
        }
      }
    } catch {
      message.error('加载模型广场失败，请稍后重试')
    } finally {
      loading.value = false
    }
  }

  const enabledChatModels = computed(() => {
    const byId = new Map(
      models.value
        .filter((m) => (m.category || 'chat') === 'chat')
        .map((m) => [m.modelId, m]),
    )
    return modelPreferencesStore.enabledChatModelIds
      .map((id) => byId.get(id))
      .filter((m): m is BackendAiModel => Boolean(m))
  })

  const enabledTotalCount = computed(
    () => models.value.filter((m) => modelPreferencesStore.isModelEnabled(m)).length,
  )
  const disabledTotalCount = computed(() =>
    Math.max(0, models.value.length - enabledTotalCount.value),
  )

  const categoryCounts = computed<Record<PlazaCategoryFilter, number>>(() => {
    const counts: Record<PlazaCategoryFilter, number> = {
      all: models.value.length,
      chat: 0,
      image: 0,
      video: 0,
      voice: 0,
    }
    for (const model of models.value) {
      const cat = (model.category || 'chat') as Exclude<PlazaCategoryFilter, 'all'>
      if (cat in counts) {
        counts[cat] += 1
      }
    }
    return counts
  })

  const vendorCounts = computed(() => computeVendorCounts(models.value))

  const hasActiveFilters = computed(
    () =>
      enabledFilter.value !== 'all' ||
      categoryFilter.value !== 'all' ||
      capabilityFilters.value.length > 0 ||
      vendorFilters.value.length > 0 ||
      keyword.value.trim().length > 0,
  )

  const filteredModels = computed(() =>
    filterAndSortPlazaModels(
      models.value,
      {
        scope: scope.value,
        enabledFilter: enabledFilter.value,
        category: categoryFilter.value,
        capabilities: capabilityFilters.value,
        vendors: vendorFilters.value,
        keyword: keyword.value,
        sortBy: sortBy.value,
      },
      {
        isModelEnabled: modelPreferencesStore.isModelEnabled,
        getChatModelOrderIndex: modelPreferencesStore.getChatModelOrderIndex,
      },
    ),
  )

  const comparedModels = computed(() =>
    compareModelIds.value
      .map((id) => models.value.find((m) => m.modelId === id))
      .filter((m): m is BackendAiModel => Boolean(m)),
  )

  const switchScope = (nextScope: PlazaScope) => {
    scope.value = nextScope
    if (nextScope === 'enabled') {
      enabledFilter.value = 'all'
      viewMode.value = 'table'
    } else {
      viewMode.value = 'grid'
    }
  }

  const handleFilterFree = () => {
    scope.value = 'all'
    capabilityFilters.value = ['free']
  }

  const handleManageEnabledOrder = () => {
    scope.value = 'enabled'
    categoryFilter.value = 'chat'
    viewMode.value = 'table'
  }

  const resetFilters = () => {
    enabledFilter.value = 'all'
    categoryFilter.value = 'all'
    capabilityFilters.value = []
    vendorFilters.value = []
    keyword.value = ''
  }

  const openDetailDrawer = (model: BackendAiModel) => {
    activeDetailModel.value = model
  }

  const openAdminModelManage = () => {
    window.dispatchEvent(new CustomEvent('aichat:open-model-manage'))
  }

  const handleToggleModel = async (model: BackendAiModel, nextEnabled: boolean) => {
    togglingModelId.value = model.modelId
    const shortName = resolveDisplayShortName(model)
    try {
      const ok = await modelPreferencesStore.toggleModelEnabled(model, nextEnabled)
      if (ok) {
        message.success(
          nextEnabled
            ? `已将 ${shortName} 加入我的工作台`
            : `已从我的工作台停用 ${shortName}`,
        )
      } else {
        message.error('保存模型偏好失败，请稍后重试')
      }
    } finally {
      togglingModelId.value = null
    }
  }

  const handleUseModel = async (model: BackendAiModel) => {
    const wasEnabled = modelPreferencesStore.isModelEnabled(model)
    if (!wasEnabled) {
      togglingModelId.value = model.modelId
      try {
        const ok = await modelPreferencesStore.ensureModelEnabled(model)
        if (!ok) {
          message.error('自动开启模型失败，请稍后重试')
          return
        }
        message.success(`已自动开启 ${resolveDisplayShortName(model)} 并进入工作台`)
      } finally {
        togglingModelId.value = null
      }
    }

    const routeMeta = resolveModelRouteMeta(model, true)
    activeDetailModel.value = null
    compareDrawerOpen.value = false
    await router.push({
      path: routeMeta.path,
      query: { model: model.modelId },
    })
  }

  const handleMoveChatOrder = async (modelId: string, direction: 'top' | 'up' | 'down') => {
    const ok = await modelPreferencesStore.moveChatModel(modelId, direction)
    if (!ok) {
      message.error('调整模型顺序失败，请稍后重试')
    }
  }

  const handleResetDefaultPreferences = async () => {
    const ok = await modelPreferencesStore.resetToDefault()
    if (ok) {
      message.success('已恢复默认 7 款有序对话模型')
    } else {
      message.error('恢复默认偏好失败，请稍后重试')
    }
  }

  const handleToggleCompare = (model: BackendAiModel) => {
    if (compareModelIds.value.includes(model.modelId)) {
      compareModelIds.value = compareModelIds.value.filter((id) => id !== model.modelId)
      return
    }
    if (compareModelIds.value.length >= 3) {
      message.info('每次最多支持 3 款模型同时横向对比')
      return
    }
    compareModelIds.value = [...compareModelIds.value, model.modelId]
  }

  const removeCompareModel = (modelId: string) => {
    compareModelIds.value = compareModelIds.value.filter((id) => id !== modelId)
    if (compareModelIds.value.length < 2) {
      compareDrawerOpen.value = false
    }
  }

  const handleGlobalModelsUpdated = () => {
    void loadPlazaData(false)
  }

  let skipFirstActivated = true

  onMounted(() => {
    void loadPlazaData(false)
    window.addEventListener('aichat:models-updated', handleGlobalModelsUpdated)
  })

  onActivated(() => {
    if (skipFirstActivated) {
      skipFirstActivated = false
      return
    }
    void loadPlazaData(false)
  })

  onUnmounted(() => {
    window.removeEventListener('aichat:models-updated', handleGlobalModelsUpdated)
  })

  return {
    modelPreferencesStore,
    models,
    loading,
    togglingModelId,
    scope,
    enabledFilter,
    categoryFilter,
    capabilityFilters,
    vendorFilters,
    keyword,
    sortBy,
    viewMode,
    activeDetailModel,
    compareModelIds,
    compareDrawerOpen,
    isAdmin,
    enabledChatModels,
    enabledTotalCount,
    disabledTotalCount,
    categoryCounts,
    vendorCounts,
    hasActiveFilters,
    filteredModels,
    comparedModels,
    toggleQuickCapability,
    switchScope,
    handleFilterFree,
    handleManageEnabledOrder,
    resetFilters,
    openDetailDrawer,
    openAdminModelManage,
    handleToggleModel,
    handleUseModel,
    handleMoveChatOrder,
    handleResetDefaultPreferences,
    handleToggleCompare,
    removeCompareModel,
  }
}
