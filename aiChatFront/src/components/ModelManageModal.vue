<template>
  <a-modal
    :open="open"
    width="1180px"
    :centered="true"
    :footer="null"
    destroy-on-close
    wrap-class-name="erj-ceramic-modal erj-model-manage-modal"
    :mask-style="modalMaskStyle"
    @update:open="emit('update:open', $event)"
  >
    <template #title>
      <div class="console-modal-title">
        <SlidersHorizontal class="console-title-icon" :size="18" :stroke-width="1.8" />
        <span>AI 模型运行控制台</span>
        <span class="admin-scope-pill">管理员专属</span>
      </div>
    </template>

    <div class="model-manage-container">
      <div class="workbench-header-bar">
        <a-segmented
          v-model:value="activeTab"
          :options="tabOptions"
          size="middle"
          class="console-segmented"
        />
        <span class="workbench-caption">
          {{
            activeTab === 'models'
              ? '管理模型广场上架显示、多模态能力与实时测速（下架后前台广场与所有用户列表均隐藏）'
              : '动态接入 OpenAI 兼容接口并同步上游模型'
          }}
        </span>
      </div>

      <template v-if="activeTab === 'models'">
        <div class="toolbar">
          <div class="filter-group">
            <a-radio-group
              v-model:value="selectedCategory"
              button-style="solid"
              size="small"
              class="category-filter-pills"
            >
              <a-radio-button value="all">全部 ({{ modelList.length }})</a-radio-button>
              <a-radio-button value="chat">对话 ({{ chatCount }})</a-radio-button>
              <a-radio-button value="image">图像 ({{ imageCount }})</a-radio-button>
              <a-radio-button value="video">视频 ({{ videoCount }})</a-radio-button>
              <a-radio-button value="voice">语音 ({{ voiceCount }})</a-radio-button>
            </a-radio-group>
          </div>

          <div class="action-group">
            <a-input
              v-model:value="searchKeyword"
              placeholder="搜索模型名称或标识..."
              class="console-search-input"
              allow-clear
            >
              <template #prefix>
                <Search class="search-prefix-icon" :size="14" :stroke-width="1.75" />
              </template>
            </a-input>

            <a-button
              size="small"
              class="ceramic-tool-btn"
              @click="openCreateModelModal"
            >
              <template #icon><Plus :size="14" :stroke-width="1.8" /></template>
              新增模型
            </a-button>

            <a-button
              type="primary"
              size="small"
              class="cobalt-primary-btn"
              :loading="batchTesting"
              @click="handleBatchTest"
            >
              <template #icon><Zap :size="14" :stroke-width="1.8" /></template>
              {{ batchTesting ? `批量测速中 (${testedCount}/${filteredModels.length})...` : '一键全测所有模型' }}
            </a-button>

            <a-button
              size="small"
              class="ceramic-tool-btn"
              :loading="loading"
              @click="fetchModels"
            >
              <template #icon><RefreshCw :size="13" :stroke-width="1.8" /></template>
              刷新列表
            </a-button>
          </div>
        </div>

        <a-table
          :data-source="filteredModels"
          :columns="columns"
          :loading="loading"
          row-key="id"
          size="middle"
          class="console-ceramic-table"
          :scroll="{ y: 472 }"
          :pagination="{ pageSize: 7, showTotal: (total: number) => `共 ${total} 个模型` }"
        >
          <template #bodyCell="{ column, record }">
            <template v-if="column.key === 'modelName'">
              <div class="model-name-cell">
                <div class="model-title-line">
                  <span class="model-display-name">{{ record.modelName }}</span>
                  <span v-if="record.isDefault" class="erj-pill erj-pill-mint default-badge">
                    <Star :size="11" :stroke-width="2" fill="currentColor" /> 默认
                  </span>
                </div>
                <code class="model-id-code">{{ record.modelId }}</code>
                <span
                  v-if="record.upstreamModelId && record.upstreamModelId !== record.modelId"
                  class="upstream-map-hint"
                >
                  上游: {{ record.upstreamModelId }}
                </span>
              </div>
            </template>

            <template v-else-if="column.key === 'provider'">
              <div class="provider-cell">
                <span
                  :class="[
                    'erj-pill',
                    record.provider?.adapterType === 'openai_compatible' ? 'erj-pill-accent' : 'erj-pill-slate',
                  ]"
                >
                  {{ record.provider?.name || '未知供应商' }}
                </span>
                <span v-if="record.provider && !record.provider.isActive" class="inactive-provider-note">
                  供应商已停用
                </span>
              </div>
            </template>

            <template v-else-if="column.key === 'category'">
              <span class="erj-pill erj-pill-slate">
                {{
                  record.category === 'image'
                    ? '图像生成'
                    : record.category === 'video'
                      ? '视频生成'
                      : record.category === 'voice'
                        ? '语音交互'
                        : '对话补全'
                }}
              </span>
            </template>

            <template v-else-if="column.key === 'supportsReasoning'">
              <a-switch
                v-if="isDynamicChatModel(record)"
                size="small"
                :checked="Boolean(record.supportsReasoning)"
                :loading="updatingIds.has(record.id)"
                @change="(checked: boolean | string | number) => handleToggleReasoning(record, Boolean(checked))"
              />
              <span
                v-else-if="record.reasoningCapability && record.reasoningCapability !== 'none'"
                class="erj-pill erj-pill-mint reasoning-readonly-tag"
              >
                <CheckCircle2 :size="12" :stroke-width="2" />
                内置支持
              </span>
              <span v-else class="untested-text">-</span>
            </template>

            <template v-else-if="column.key === 'supportsVision'">
              <a-switch
                v-if="isVisionCapable(record)"
                size="small"
                :checked="Boolean(record.supportsVision)"
                :loading="updatingIds.has(record.id)"
                @change="(checked: boolean | string | number) => handleToggleVision(record, Boolean(checked))"
              />
              <span
                v-else
                class="untested-text"
                :title="record.visionUnsupportedReason || '当前模型不支持视觉图像输入'"
              >-</span>
            </template>

            <template v-else-if="column.key === 'isActive'">
              <a-switch
                :checked="record.isActive"
                :loading="updatingIds.has(record.id)"
                checked-children="上架"
                un-checked-children="下架"
                @change="(checked: boolean | string | number) => handleToggleActive(record, Boolean(checked))"
              />
            </template>

            <template v-else-if="column.key === 'speed'">
              <div class="speed-cell">
                <template v-if="testingIds.has(record.id)">
                  <a-spin size="small" />
                  <span class="testing-hint">测速中...</span>
                </template>
                <template v-else-if="latencyMap[record.id]">
                  <a-tag
                    :color="getLatencyTagColor(latencyMap[record.id])"
                    :class="['latency-tag', `latency-${getLatencyTier(latencyMap[record.id])}`]"
                  >
                    <Zap v-if="getLatencyTier(latencyMap[record.id]) === 'fast'" :size="11" :stroke-width="2.1" />
                    {{ formatLatencyTag(latencyMap[record.id]) }}
                  </a-tag>
                </template>
                <template v-else>
                  <span class="untested-text">-</span>
                </template>
              </div>
            </template>

            <template v-else-if="column.key === 'actions'">
              <div class="action-cell">
                <a-button
                  v-if="!record.isDefault"
                  type="link"
                  size="small"
                  :loading="settingDefaultId === record.id"
                  class="set-default-btn"
                  @click="handleSetDefault(record)"
                >
                  设为默认
                </a-button>
                <span v-else class="erj-pill erj-pill-mint current-default-tag">
                  当前默认
                </span>
                <span class="action-sep" aria-hidden="true">·</span>

                <a-button
                  type="link"
                  size="small"
                  :loading="testingIds.has(record.id)"
                  :disabled="batchTesting"
                  @click="handleTestSingle(record)"
                >
                  测试
                </a-button>

                <template v-if="latencyMap[record.id]">
                  <span class="action-sep" aria-hidden="true">·</span>
                  <a-button
                    type="link"
                    size="small"
                    @click="handleViewDetail(record)"
                  >
                    详情
                  </a-button>
                </template>

                <span class="action-sep" aria-hidden="true">·</span>
                <a-button
                  type="link"
                  size="small"
                  @click="openEditModelModal(record)"
                >
                  编辑
                </a-button>

                <span class="action-sep" aria-hidden="true">·</span>
                <a-popconfirm
                  title="确认删除该模型？"
                  ok-text="删除"
                  cancel-text="取消"
                  @confirm="handleDeleteModel(record)"
                >
                  <a-button type="link" size="small" danger>删除</a-button>
                </a-popconfirm>
              </div>
            </template>
          </template>
        </a-table>
      </template>

      <ProviderManagePanel
        v-else
        ref="providerPanelRef"
        @providers-changed="fetchModels"
        @models-imported="fetchModels"
      />
    </div>

    <ModelLatencyDetailModal
      v-model:open="showDetailModal"
      :detail="currentDetail"
    />

    <ModelFormModal
      v-model:open="showModelFormModal"
      :providers="providerList"
      :editing-model="editingModel"
      @saved="fetchModels"
    />
  </a-modal>
</template>

<script setup lang="ts">
import { ref, computed, watch, reactive } from 'vue'
import { message } from 'ant-design-vue'
import {
  CheckCircle2,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Star,
  Zap,
} from 'lucide-vue-next'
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
import ModelLatencyDetailModal from './ModelLatencyDetailModal.vue'
import ProviderManagePanel from './ProviderManagePanel.vue'
import ModelFormModal from './ModelFormModal.vue'

const props = defineProps<{
  open: boolean
}>()

const emit = defineEmits<{
  (e: 'update:open', val: boolean): void
}>()

const tabOptions = [
  { label: '模型管理', value: 'models' },
  { label: '供应商管理', value: 'providers' },
]

const modalMaskStyle = {
  backgroundColor: 'rgba(241, 245, 249, 0.56)',
  backdropFilter: 'blur(8px)',
  WebkitBackdropFilter: 'blur(8px)',
}

const activeTab = ref<'models' | 'providers'>('models')

const columns = [
  {
    title: '模型名称 / ID',
    dataIndex: 'modelName',
    key: 'modelName',
    ellipsis: true,
  },
  {
    title: '供应商',
    key: 'provider',
    width: 125,
  },
  {
    title: '类型',
    key: 'category',
    width: 96,
  },
  {
    title: '思考',
    key: 'supportsReasoning',
    width: 108,
    align: 'center' as const,
  },
  {
    title: '视觉',
    key: 'supportsVision',
    width: 70,
    align: 'center' as const,
  },
  {
    title: '广场上架',
    key: 'isActive',
    width: 96,
    align: 'center' as const,
  },
  {
    title: '响应速度',
    key: 'speed',
    width: 108,
    align: 'center' as const,
  },
  {
    title: '操作',
    key: 'actions',
    width: 245,
    align: 'center' as const,
  },
]

const loading = ref(false)
const modelList = ref<BackendAiModel[]>([])
const providerList = ref<AdminAiProvider[]>([])
const selectedCategory = ref<'all' | 'chat' | 'image' | 'video' | 'voice'>('all')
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
const providerPanelRef = ref<{ fetchProviders: () => Promise<void> } | null>(null)

const sortModelList = () => {
  modelList.value.sort((a, b) => {
    if (a.isDefault && !b.isDefault) return -1
    if (!a.isDefault && b.isDefault) return 1
    const sortA = a.sortOrder ?? 999
    const sortB = b.sortOrder ?? 999
    if (sortA !== sortB) return sortA - sortB
    return (a.modelName || a.modelId).localeCompare(b.modelName || b.modelId, 'zh-CN')
  })
}

const chatCount = computed(() => modelList.value.filter(m => (m.category || 'chat') === 'chat').length)
const imageCount = computed(() => modelList.value.filter(m => m.category === 'image').length)
const videoCount = computed(() => modelList.value.filter(m => m.category === 'video').length)
const voiceCount = computed(() => modelList.value.filter(m => m.category === 'voice').length)

const filteredModels = computed(() => {
  return modelList.value.filter(m => {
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
  })
})

const getErrorMessage = (err: unknown, fallback: string): string => {
  return (err instanceof Error && err.message) ? err.message : fallback
}

const fetchModels = async () => {
  loading.value = true
  try {
    const res = await getAllModels(true, true)
    if (res && res.code === 0 && Array.isArray(res.data)) {
      modelList.value = res.data
      sortModelList()
    } else {
      message.error(res?.message || '获取模型列表失败')
    }
  } catch (err: unknown) {
    message.error(getErrorMessage(err, '获取模型列表网络异常'))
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

const isDynamicChatModel = (record: BackendAiModel): boolean => {
  return (
    (record.category || 'chat') === 'chat' &&
    record.provider?.adapterType === 'openai_compatible'
  )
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
    message.error(getErrorMessage(err, '修改思考能力接口异常'))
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
    message.error(getErrorMessage(err, '修改状态接口异常'))
  } finally {
    updatingIds.delete(record.id)
  }
}

const isVisionCapable = (record: BackendAiModel): boolean => {
  if ((record.category || 'chat') !== 'chat') return false
  if (record.visionCapability) {
    return record.visionCapability === 'supported'
  }
  return Boolean(record.supportsVision)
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
    message.error(getErrorMessage(err, '修改视觉能力接口异常'))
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
      modelList.value.forEach(m => {
        if ((m.category || 'chat') === category) {
          m.isDefault = (m.id === record.id)
          if (m.id === record.id) {
            m.isActive = true
            m.sortOrder = 0
          }
        }
      })
      sortModelList()
      window.dispatchEvent(new CustomEvent('aichat:models-updated'))
    } else {
      message.error(res?.message || '设置默认模型失败')
    }
  } catch (err: unknown) {
    message.error(getErrorMessage(err, '设置默认模型接口异常'))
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
    message.error(getErrorMessage(err, '测速请求异常'))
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

const formatLatencyTag = (result?: ModelLatencyResult): string => {
  if (!result) return ''
  if (result.status === 'timeout') return '超时 15s'
  if (result.status === 'error') return `错误 ${result.httpStatus || ''}`
  if (result.totalTimeMs < 1000) return `${result.totalTimeMs}ms`
  return `${(result.totalTimeMs / 1000).toFixed(2)}s`
}

/** 按响应时延阈值分级着色：<300ms 翠绿，300-500ms 琥珀，>500ms 或异常红 */
const getLatencyTier = (result?: ModelLatencyResult): 'fast' | 'medium' | 'slow' => {
  if (!result || result.status === 'timeout' || result.status === 'error') return 'slow'
  if (result.totalTimeMs > 500) return 'slow'
  if (result.status === 'slow' || result.totalTimeMs >= 300) return 'medium'
  return 'fast'
}

const getLatencyTagColor = (result?: ModelLatencyResult): string => {
  if (!result) return 'default'
  const tier = getLatencyTier(result)
  if (tier === 'fast') return 'success'
  if (tier === 'medium') return 'warning'
  return 'error'
}

watch(
  () => props.open,
  (val) => {
    if (val) {
      fetchModels()
      if (activeTab.value === 'providers') {
        providerPanelRef.value?.fetchProviders()
      }
    }
  },
  { immediate: true },
)
</script>

<style scoped>
.console-modal-title {
  display: inline-flex;
  align-items: center;
  gap: 10px;
}

.console-title-icon {
  color: var(--erj-accent);
}

.admin-scope-pill {
  display: inline-flex;
  align-items: center;
  padding: 1px 9px;
  border-radius: var(--erj-radius-full);
  background: var(--erj-accent-soft);
  border: 1px solid var(--erj-accent-border);
  color: var(--erj-accent-hover);
  font-size: 11px;
  font-weight: 600;
  line-height: 18px;
}

.model-manage-container {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-height: 460px;
  font-family: var(--erj-font-body);
}

.workbench-header-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 12px;
  border-bottom: 1px solid #eef2f7;
}

.console-segmented {
  background: #f1f5f9;
  border-radius: 9px;
  padding: 2px;
}

.workbench-caption {
  font-size: 12px;
  color: var(--erj-ink-muted);
}

.toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  padding: 2px 0;
}

.filter-group {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.category-filter-pills {
  display: inline-flex;
  gap: 6px;
}

.category-filter-pills :deep(.ant-radio-button-wrapper) {
  height: 30px;
  line-height: 28px;
  padding: 0 12px;
  border-radius: 999px !important;
  border: 1px solid #e2e8f0 !important;
  background: #ffffff;
  color: var(--erj-ink-secondary);
  font-size: 12.5px;
  font-weight: 500;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
  transition: all 0.16s ease;
}

.category-filter-pills :deep(.ant-radio-button-wrapper::before) {
  display: none !important;
}

.category-filter-pills :deep(.ant-radio-button-wrapper:hover) {
  border-color: #cbd5e1 !important;
  color: var(--erj-ink-primary);
}

.category-filter-pills :deep(.ant-radio-button-wrapper-checked) {
  background: #0f172a !important;
  border-color: #0f172a !important;
  color: #ffffff !important;
  box-shadow: 0 2px 6px rgba(15, 23, 42, 0.16);
}

.action-group {
  display: flex;
  align-items: center;
  gap: 8px;
}

.console-search-input {
  width: 218px;
  height: 30px;
  border-radius: 8px;
  border-color: #e2e8f0;
  background: #ffffff;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
}

.console-search-input :deep(.ant-input) {
  font-size: 12.5px;
}

.search-prefix-icon {
  color: var(--erj-ink-subtle);
}

.ceramic-tool-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 30px;
  border-radius: 8px;
  border-color: #e2e8f0;
  background: #ffffff;
  color: var(--erj-ink-primary);
  box-shadow: var(--erj-shadow-ceramic-btn);
}

.ceramic-tool-btn:hover {
  border-color: #cbd5e1 !important;
  color: var(--erj-accent) !important;
}

.cobalt-primary-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 30px;
  border-radius: 8px;
  border: none;
  background: linear-gradient(180deg, #3b82f6 0%, #2563eb 100%);
  box-shadow: var(--erj-shadow-cta);
}

.cobalt-primary-btn:hover {
  background: linear-gradient(180deg, #2563eb 0%, #1d4ed8 100%) !important;
}

.console-ceramic-table :deep(.ant-table) {
  background: transparent;
}

.console-ceramic-table :deep(.ant-table-body) {
  overflow-y: auto !important;
}

.console-ceramic-table :deep(.ant-table-thead > tr > th) {
  background: #f8fafc;
  color: var(--erj-ink-muted);
  font-size: 12px;
  font-weight: 600;
  border-bottom: 1px solid #e6eaf2;
  padding: 11px 14px;
}

.console-ceramic-table :deep(.ant-table-thead > tr > th::before) {
  display: none !important;
}

.console-ceramic-table :deep(.ant-table-tbody > tr > td) {
  border-bottom: 1px solid #f1f5f9;
  padding: 8px 14px;
  background: #ffffff;
}

.console-ceramic-table :deep(.ant-table-pagination.ant-pagination) {
  display: flex;
  align-items: center;
  width: 100%;
  margin: 14px 0 0 !important;
}

.console-ceramic-table :deep(.ant-pagination-total-text) {
  margin-right: auto;
  color: var(--erj-ink-muted);
  font-size: 12.5px;
  font-variant-numeric: tabular-nums;
}

.console-ceramic-table :deep(.ant-table-tbody > tr:hover > td) {
  background: #f8fafc;
}

.model-title-line {
  display: flex;
  align-items: center;
  gap: 6px;
}

.erj-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  font-weight: 500;
  line-height: 18px;
  padding: 0 8px;
  border-radius: var(--erj-radius-full);
  border: 1px solid var(--erj-border);
}

.erj-pill-accent {
  background: var(--erj-accent-soft);
  color: var(--erj-accent-hover);
  border-color: var(--erj-accent-border);
}

.erj-pill-mint {
  background: var(--erj-mint-soft);
  color: var(--erj-mint-ink);
  border-color: #a7f3d0;
}

.erj-pill-slate {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-secondary);
  border-color: var(--erj-border);
}

.default-badge {
  font-size: 11px;
  padding: 0 6px;
}

.current-default-tag {
  font-size: 11.5px;
  padding: 1px 8px;
}

.set-default-btn {
  padding: 0 4px;
}

.model-name-cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.model-display-name {
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.model-id-code {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 11px;
  color: var(--erj-ink-muted);
}

.upstream-map-hint {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 11px;
  color: var(--erj-accent);
}

.provider-cell {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
}

.inactive-provider-note {
  font-size: 11px;
  color: var(--erj-error);
}

.reasoning-readonly-tag {
  font-size: 11px;
  margin: 0;
  white-space: nowrap;
  flex-shrink: 0;
}

.speed-cell {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
}

.testing-hint {
  font-size: 12px;
  color: var(--erj-ink-muted);
  margin-left: 4px;
}

.untested-text {
  color: var(--erj-ink-subtle);
  font-size: 14px;
}

.latency-tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 11.5px;
  font-weight: 600;
  border-radius: 999px;
  padding: 0 9px;
  margin-inline-end: 0;
}

.latency-fast {
  background: #ecfdf5 !important;
  border-color: #a7f3d0 !important;
  color: #047857 !important;
}

.latency-medium {
  background: #fffbeb !important;
  border-color: #fde68a !important;
  color: #b45309 !important;
}

.latency-slow {
  background: #fef2f2 !important;
  border-color: #fecaca !important;
  color: #dc2626 !important;
}

.action-cell {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 2px;
  flex-wrap: nowrap;
}

.action-cell :deep(.ant-btn-link) {
  padding: 0 4px;
  height: 22px;
  font-size: 12.5px;
}

.action-sep {
  color: #94a3b8;
  font-size: 12px;
  user-select: none;
}
</style>
