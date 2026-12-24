import { computed, reactive, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import {
  deleteModel,
  getAdminProviders,
  getAllModels,
  setDefaultModel,
  testModelLatency,
  updateModel,
} from '@/api/model'
import type {
  AdminAiProvider,
  BackendAiModel,
  ModelLatencyResult,
} from '@/interface/model'
import {
  getModelManageErrorMessage,
  isDynamicChatModel,
  isVisionCapable,
  sortModelsByPriority,
  type ModelManageCategory,
  type ModelManageModalProps,
  type ModelManageTab,
  type ProviderManagePanelExpose,
} from './ModelManageModal.types'

/**
 * 管理员 AI 模型运行控制台状态、能力开关、默认切换与批量测速逻辑
 */
export function useModelManageModal(props: ModelManageModalProps) {
  const activeTab = ref<ModelManageTab>('models')
  const loading = ref(false)
  const modelList = ref<BackendAiModel[]>([])
  const providerList = ref<AdminAiProvider[]>([])
  const selectedCategory = ref<ModelManageCategory>('all')
  const searchKeyword = ref('')

  const updatingIds = reactive(new Set<string>())
  const testingIds = reactive(new Set<string>())
  const latencyMap = reactive<Record<string, ModelLatencyResult>>({})

  const batchTesting = ref(false)
  const settingDefaultId = ref<string | null>(null)
  const testedCount = ref(0)

  const showDetailModal = ref(false)
  const currentDetail = ref<ModelLatencyResult | null>(null)
  const showModelFormModal = ref(false)
  const editingModel = ref<BackendAiModel | null>(null)
  const providerPanelRef = ref<ProviderManagePanelExpose | null>(null)

  const tabOptions = computed(() => [
    { label: `模型管理 (${modelList.value.length})`, value: 'models' },
    {
      label:
        providerList.value.length > 0
          ? `供应商管理 (${providerList.value.length})`
          : '供应商管理',
      value: 'providers',
    },
  ])

  const chatCount = computed(
    () => modelList.value.filter((m) => (m.category || 'chat') === 'chat').length,
  )
  const imageCount = computed(() => modelList.value.filter((m) => m.category === 'image').length)
  const videoCount = computed(() => modelList.value.filter((m) => m.category === 'video').length)
  const voiceCount = computed(() => modelList.value.filter((m) => m.category === 'voice').length)

  const filteredModels = computed(() =>
    modelList.value.filter((m) => {
      if (selectedCategory.value !== 'all') {
        const cat = m.category || 'chat'
        if (cat !== selectedCategory.value) return false
      }
      if (searchKeyword.value.trim()) {
        const kw = searchKeyword.value.trim().toLowerCase()
        const matchName = m.modelName?.toLowerCase().includes(kw)
        const matchId = m.modelId?.toLowerCase().includes(kw)
        const matchUpstream = m.upstreamModelId?.toLowerCase().includes(kw)
        const matchProvider = m.provider?.name?.toLowerCase().includes(kw)
        if (!matchName && !matchId && !matchUpstream && !matchProvider) return false
      }
      return true
    }),
  )

  const fetchModels = async () => {
    loading.value = true
    try {
      const res = await getAllModels(true, true)
      if (res && res.code === 0 && Array.isArray(res.data)) {
        modelList.value = res.data
        sortModelsByPriority(modelList.value)
      } else {
        message.error(res?.message || '获取模型列表失败')
      }
    } catch (err: unknown) {
      message.error(getModelManageErrorMessage(err, '获取模型列表网络异常'))
    } finally {
      loading.value = false
    }
  }

  const ensureProvidersLoaded = async (): Promise<boolean> => {
    try {
      const res = await getAdminProviders()
      if (res && res.code === 0 && Array.isArray(res.data)) {
        providerList.value = res.data
        return true
      }
      return false
    } catch {
      return false
    }
  }

  const openCreateModelModal = async () => {
    const loaded = await ensureProvidersLoaded()
    if (!loaded && providerList.value.length === 0) return
    editingModel.value = null
    showModelFormModal.value = true
  }

  const openEditModelModal = async (record: BackendAiModel) => {
    await ensureProvidersLoaded()
    editingModel.value = record
    showModelFormModal.value = true
  }

  const handleToggleReasoning = async (record: BackendAiModel, nextReasoning: boolean) => {
    if (!isDynamicChatModel(record)) return
    updatingIds.add(record.id)
    const previous = Boolean(record.supportsReasoning)
    record.supportsReasoning = nextReasoning

    try {
      const res = await updateModel(record.id, { supportsReasoning: nextReasoning })
      if (res && res.code === 0) {
        message.success(`已${nextReasoning ? '开启' : '关闭'}思考过程展示: ${record.modelName}`)
        window.dispatchEvent(new CustomEvent('aichat:models-updated'))
      } else {
        record.supportsReasoning = previous
        message.error(res?.message || '修改思考能力失败')
      }
    } catch (err: unknown) {
      record.supportsReasoning = previous
      message.error(getModelManageErrorMessage(err, '修改思考能力接口异常'))
    } finally {
      updatingIds.delete(record.id)
    }
  }

  const handleToggleActive = async (record: BackendAiModel, newActive: boolean) => {
    updatingIds.add(record.id)
    const previousStatus = record.isActive
    record.isActive = newActive

    try {
      const res = await updateModel(record.id, { isActive: newActive })
      if (res && res.code === 0) {
        message.success(`已${newActive ? '启用' : '停用'}模型: ${record.modelName}`)
        window.dispatchEvent(new CustomEvent('aichat:models-updated'))
      } else {
        record.isActive = previousStatus
        message.error(res?.message || '修改状态失败')
      }
    } catch (err: unknown) {
      record.isActive = previousStatus
      message.error(getModelManageErrorMessage(err, '修改状态接口异常'))
    } finally {
      updatingIds.delete(record.id)
    }
  }

  const handleToggleVision = async (record: BackendAiModel, nextVision: boolean) => {
    if (!isVisionCapable(record)) return
    updatingIds.add(record.id)
    const previousVision = Boolean(record.supportsVision)
    record.supportsVision = nextVision

    try {
      const res = await updateModel(record.id, { supportsVision: nextVision })
      if (res && res.code === 0) {
        message.success(`已${nextVision ? '开启' : '关闭'}视觉理解: ${record.modelName}`)
        window.dispatchEvent(new CustomEvent('aichat:models-updated'))
      } else {
        record.supportsVision = previousVision
        message.error(res?.message || '修改视觉能力失败')
      }
    } catch (err: unknown) {
      record.supportsVision = previousVision
      message.error(getModelManageErrorMessage(err, '修改视觉能力接口异常'))
    } finally {
      updatingIds.delete(record.id)
    }
  }

  const handleSetDefault = async (record: BackendAiModel) => {
    settingDefaultId.value = record.id
    try {
      const res = await setDefaultModel(record.id)
      if (res && res.code === 0) {
        message.success(`已将 ${record.modelName} 设为系统默认模型`)
        const category = record.category || 'chat'
        modelList.value.forEach((m) => {
          if ((m.category || 'chat') === category) {
            m.isDefault = m.id === record.id
            if (m.id === record.id) {
              m.isActive = true
              m.sortOrder = 0
            }
          }
        })
        sortModelsByPriority(modelList.value)
        window.dispatchEvent(new CustomEvent('aichat:models-updated'))
      } else {
        message.error(res?.message || '设置默认模型失败')
      }
    } catch (err: unknown) {
      message.error(getModelManageErrorMessage(err, '设置默认模型接口异常'))
    } finally {
      settingDefaultId.value = null
    }
  }

  const handleDeleteModel = async (record: BackendAiModel) => {
    try {
      const res = await deleteModel(record.id)
      if (res && res.code === 0) {
        message.success(`已删除模型: ${record.modelName}`)
        modelList.value = modelList.value.filter((item) => item.id !== record.id)
        window.dispatchEvent(new CustomEvent('aichat:models-updated'))
      }
    } catch {
      // 全局请求拦截器已负责错误提示
    }
  }

  const handleTestSingle = async (record: BackendAiModel) => {
    testingIds.add(record.id)
    try {
      const res = await testModelLatency(record.id)
      if (res && res.code === 0 && res.data) {
        latencyMap[record.id] = res.data
      } else {
        message.warning(res?.message || '测速未返回有效数据')
      }
    } catch (err: unknown) {
      message.error(getModelManageErrorMessage(err, '测速请求异常'))
    } finally {
      testingIds.delete(record.id)
    }
  }

  const handleBatchTest = async () => {
    if (batchTesting.value) return
    const targets = filteredModels.value
    if (targets.length === 0) {
      message.info('当前视图中无可用模型进行测速')
      return
    }

    batchTesting.value = true
    testedCount.value = 0

    for (const model of targets) {
      testingIds.add(model.id)
      try {
        const res = await testModelLatency(model.id)
        if (res && res.code === 0 && res.data) {
          latencyMap[model.id] = res.data
        }
      } catch {
        // 批量探测单项超时或异常时继续后续节点
      } finally {
        testingIds.delete(model.id)
        testedCount.value++
      }
    }

    batchTesting.value = false
    message.success(`批量测速完成，共测试 ${targets.length} 个模型`)
  }

  const handleViewDetail = (record: BackendAiModel) => {
    const detail = latencyMap[record.id]
    if (detail) {
      currentDetail.value = detail
      showDetailModal.value = true
    }
  }

  watch(
    () => props.open,
    (val) => {
      if (val) {
        void fetchModels()
        void ensureProvidersLoaded()
        if (activeTab.value === 'providers') {
          void providerPanelRef.value?.fetchProviders()
        }
      }
    },
    { immediate: true },
  )

  return {
    activeTab,
    tabOptions,
    loading,
    modelList,
    providerList,
    selectedCategory,
    searchKeyword,
    updatingIds,
    testingIds,
    latencyMap,
    batchTesting,
    settingDefaultId,
    testedCount,
    showDetailModal,
    currentDetail,
    showModelFormModal,
    editingModel,
    providerPanelRef,
    chatCount,
    imageCount,
    videoCount,
    voiceCount,
    filteredModels,
    fetchModels,
    openCreateModelModal,
    openEditModelModal,
    handleToggleReasoning,
    handleToggleActive,
    handleToggleVision,
    handleSetDefault,
    handleDeleteModel,
    handleTestSingle,
    handleBatchTest,
    handleViewDetail,
  }
}
