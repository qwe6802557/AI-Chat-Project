<template>
  <a-modal
    :open="open"
    width="min(1344px, calc(100vw - 80px))"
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
          <span>
            {{
              activeTab === 'models'
                ? '管理模型广场上架展示、多模态能力与实时测速'
                : '动态接入 OpenAI 兼容接口并同步上游模型'
            }}
          </span>
          <span
            v-if="activeTab === 'models'"
            class="caption-info-icon"
            title="下架后前台广场与所有用户列表均隐藏"
            aria-label="下架后前台广场与所有用户列表均隐藏"
          >
            <Info :size="13" :stroke-width="1.8" />
          </span>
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
              <span class="category-plain-text">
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
                size="small"
                :checked="record.isActive"
                :loading="updatingIds.has(record.id)"
                :title="record.isActive ? '已上架，点击下架' : '已下架，点击上架'"
                :aria-label="record.isActive ? '已上架，点击下架' : '已下架，点击上架'"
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
                <span v-else class="current-default-text">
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
import {
  CheckCircle2,
  Info,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Star,
  Zap,
} from 'lucide-vue-next'
import ModelLatencyDetailModal from '../ModelLatencyDetailModal.vue'
import ProviderManagePanel from '../ProviderManagePanel.vue'
import ModelFormModal from '../ModelFormModal.vue'
import {
  MODEL_MANAGE_COLUMNS as columns,
  MODEL_MANAGE_MODAL_MASK_STYLE as modalMaskStyle,
  formatLatencyTag,
  getLatencyTagColor,
  getLatencyTier,
  isDynamicChatModel,
  isVisionCapable,
  type ModelManageModalProps,
} from './ModelManageModal.types'
import { useModelManageModal } from './ModelManageModal'

defineOptions({
  name: 'ModelManageModal',
})

const props = defineProps<ModelManageModalProps>()

const emit = defineEmits<{
  (e: 'update:open', val: boolean): void
}>()

const {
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
} = useModelManageModal(props)
</script>

<style scoped lang="scss" src="./ModelManageModal.scss"></style>
