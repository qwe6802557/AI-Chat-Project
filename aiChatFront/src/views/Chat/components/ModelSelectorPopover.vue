<template>
  <a-popover
    v-model:open="popoverOpen"
    trigger="click"
    placement="topLeft"
    :arrow-point-at-center="false"
    overlay-class-name="model-selector-popover-overlay"
    :overlay-inner-style="{
      padding: '0',
      width: '384px',
      borderRadius: '16px',
      overflow: 'hidden',
      border: '1px solid #e2e8f0',
      boxShadow: '0 20px 44px -14px rgba(15, 23, 42, 0.14)',
    }"
  >
    <!-- 外部触发状态胶囊 -->
    <div
      class="model-capsule-trigger"
      :class="{ active: popoverOpen, disabled }"
      role="button"
      tabindex="0"
    >
      <ThunderboltOutlined class="capsule-icon" />
      <span class="capsule-title">{{ currentDisplayLabel }}</span>
      <DownOutlined class="capsule-chevron" :class="{ rotate: popoverOpen }" />
    </div>

    <!-- Popover 浮层面板内容 -->
    <template #content>
      <div class="model-popover-panel">
        <!-- 顶栏：标题与计数 -->
        <div class="popover-header">
          <div class="header-left">
            <span class="header-title">选择对话模型</span>
            <span class="model-count-pill">
              {{ filteredModels.length }} / {{ categoryBaseModels.length }}
            </span>
          </div>
          <div class="header-right">
            <span v-if="selectedModelOption" class="header-credit-hint">
              {{ selectedCreditHint }}
            </span>
            <button
              type="button"
              class="header-manage-link"
              @click="goToModelPlaza"
            >
              管理
            </button>
          </div>
        </div>

        <!-- 仅当后端存在已启用的 Gemini 模型时展示顶部分类切换 Tab -->
        <div v-if="hasGeminiModels" class="category-segmented-wrap">
          <div class="category-segmented-container">
            <button
              type="button"
              class="segmented-pill"
              :class="{ active: activeCategory === 'gemini' }"
              @click="switchCategory('gemini')"
            >
              <span>Gemini 系列</span>
              <span class="seg-count">({{ geminiModelOptions.length }})</span>
            </button>
            <button
              type="button"
              class="segmented-pill"
              :class="{ active: activeCategory === 'other' }"
              @click="switchCategory('other')"
            >
              <span>其它模型</span>
              <span class="seg-count">({{ otherModelOptions.length }})</span>
            </button>
          </div>
        </div>

        <!-- 搜索与能力筛选区（多模型时自动展示） -->
        <div v-if="categoryBaseModels.length >= 5" class="model-filter-bar">
          <CompactSearchInput
            v-model="searchQuery"
            placeholder="搜索模型名称或 ID..."
            aria-label="搜索对话模型"
          />
          <div class="capability-pills" role="tablist" aria-label="按模型能力筛选">
            <button
              v-for="pill in capabilityTabs"
              :key="pill.key"
              type="button"
              role="tab"
              :aria-selected="capabilityFilter === pill.key"
              :data-model-filter="pill.key"
              :class="['cap-pill', { 'is-active': capabilityFilter === pill.key }]"
              @click="capabilityFilter = pill.key"
            >
              <span>{{ pill.label }}</span>
              <span class="cap-count">{{ pill.count }}</span>
            </button>
          </div>
        </div>

        <!-- 模型选项列表（4px 细滚动条，零横向溢出） -->
        <div class="panel-section">
          <div class="models-scroll-list">
            <button
              v-for="model in filteredModels"
              :key="model.value"
              type="button"
              :data-model-id="model.value"
              class="model-option-row"
              :class="{ selected: selectedModel === model.value }"
              @click="selectModel(model.value)"
            >
              <div class="row-main">
                <div class="row-title-line">
                  <span class="model-name" :title="model.label">{{ model.label }}</span>
                  <span v-if="model.supportsVision" class="capability-tag is-vision">视觉</span>
                  <span v-if="model.reasoningBadgeLabel" class="capability-tag is-reasoning">
                    {{ model.reasoningBadgeLabel }}
                  </span>
                </div>
                <span class="model-id-sub">{{ model.value }}</span>
              </div>
              <div class="row-right">
                <span
                  :class="['model-cost-tag', { 'is-free': (model.reserveCredits ?? 10) === 0 }]"
                >
                  {{ formatOptionCostTag(model) }}
                </span>
                <CheckOutlined v-if="selectedModel === model.value" class="selected-check" />
              </div>
            </button>

            <div v-if="filteredModels.length === 0" class="empty-filter-box">
              <span class="empty-text">
                {{
                  props.modelOptions.length === 0
                    ? '暂无已启用的对话模型'
                    : '未找到匹配的模型'
                }}
              </span>
              <button
                v-if="props.modelOptions.length === 0"
                type="button"
                class="empty-reset-link"
                @click="goToModelPlaza"
              >
                前往模型广场开启
              </button>
              <button
                v-else-if="searchQuery || capabilityFilter !== 'all'"
                type="button"
                class="empty-reset-link"
                @click="resetFilters"
              >
                重置筛选
              </button>
            </div>
          </div>
        </div>

        <!-- 底部轻量信息栏 -->
        <div class="popover-footer">
          <div class="footer-current-meta">
            <span class="footer-label">当前生效</span>
            <a-tooltip :title="selectedModel" placement="top">
              <code class="footer-model-id">{{ selectedModel }}</code>
            </a-tooltip>
          </div>
          <button
            type="button"
            class="footer-plaza-link"
            @click="goToModelPlaza"
          >
            更多模型
          </button>
        </div>
      </div>
    </template>
  </a-popover>
</template>

<script setup lang="ts">
import { computed, getCurrentInstance, ref, watch } from 'vue'
import {
  CheckOutlined,
  DownOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons-vue'
import CompactSearchInput from '@/components/common/CompactSearchInput.vue'

export interface ModelOptionItem {
  label: string
  value: string
  inputPrice?: number
  outputPrice?: number
  reserveCredits?: number
  billingMode?: string
  billingBadge?: string
  reasoningCapability?: string
  reasoningBadgeLabel?: string
  supportsVision?: boolean
}

type ModelCapabilityFilter = 'all' | 'reasoning' | 'vision' | 'free'

interface Props {
  selectedModel: string
  modelOptions: ModelOptionItem[]
  disabled?: boolean
  loading?: boolean
}

defineOptions({
  name: 'ModelSelectorPopover',
})

const props = withDefaults(defineProps<Props>(), {
  disabled: false,
  loading: false,
})

const emit = defineEmits<{
  'update:selectedModel': [modelId: string]
  'manage-models': []
}>()

const instance = getCurrentInstance()
const popoverOpen = ref(false)
const searchQuery = ref('')
const capabilityFilter = ref<ModelCapabilityFilter>('all')

/**
 * 判定模型 ID 是否归属通用 Gemini 系列
 */
const isGeminiModelId = (modelId: string): boolean => {
  return modelId.toLowerCase().startsWith('gemini-')
}

const geminiModelOptions = computed(() =>
  props.modelOptions.filter((m) => isGeminiModelId(m.value)),
)

const otherModelOptions = computed(() =>
  props.modelOptions.filter((m) => !isGeminiModelId(m.value)),
)

const hasGeminiModels = computed(() => geminiModelOptions.value.length > 0)
const isGeminiModel = computed(() => isGeminiModelId(props.selectedModel))

const activeCategory = ref<'gemini' | 'other'>(
  hasGeminiModels.value && isGeminiModel.value ? 'gemini' : 'other',
)

watch([hasGeminiModels, isGeminiModel], ([hasGemini, isGemini]) => {
  activeCategory.value = hasGemini && isGemini ? 'gemini' : 'other'
})

watch(popoverOpen, (opened) => {
  if (opened) {
    resetFilters()
  }
})

const categoryBaseModels = computed<ModelOptionItem[]>(() => {
  if (hasGeminiModels.value && activeCategory.value === 'gemini') {
    return geminiModelOptions.value
  }
  return otherModelOptions.value
})

const capabilityTabs = computed(() => {
  const base = categoryBaseModels.value
  const reasoningCount = base.filter((m) => Boolean(m.reasoningBadgeLabel)).length
  const visionCount = base.filter((m) => Boolean(m.supportsVision)).length
  const freeCount = base.filter((m) => (m.reserveCredits ?? 10) === 0).length
  const tabs: Array<{ key: ModelCapabilityFilter; label: string; count: number }> = [
    { key: 'all', label: '全部', count: base.length },
  ]
  if (reasoningCount > 0) {
    tabs.push({ key: 'reasoning', label: '深度思考', count: reasoningCount })
  }
  if (visionCount > 0) {
    tabs.push({ key: 'vision', label: '视觉理解', count: visionCount })
  }
  if (freeCount > 0) {
    tabs.push({ key: 'free', label: '0 积分', count: freeCount })
  }
  return tabs
})

const filteredModels = computed<ModelOptionItem[]>(() => {
  const kw = searchQuery.value.trim().toLowerCase()
  return categoryBaseModels.value.filter((model) => {
    if (capabilityFilter.value === 'reasoning' && !model.reasoningBadgeLabel) return false
    if (capabilityFilter.value === 'vision' && !model.supportsVision) return false
    if (capabilityFilter.value === 'free' && (model.reserveCredits ?? 10) !== 0) return false
    if (!kw) return true
    return (
      model.label.toLowerCase().includes(kw) ||
      model.value.toLowerCase().includes(kw)
    )
  })
})

const selectedModelOption = computed(() =>
  props.modelOptions.find((m) => m.value === props.selectedModel) || null,
)

const formatOptionCostTag = (model: ModelOptionItem): string => {
  const credits = model.reserveCredits ?? 10
  if (credits <= 0) return '0 积分'
  if (model.billingMode === 'token_usage_with_reserve' || model.billingBadge) {
    return `${credits} 积分起`
  }
  return `${credits} 积分`
}

const selectedCreditHint = computed(() => {
  const current = selectedModelOption.value
  if (!current) return ''
  if (current.billingBadge) return current.billingBadge
  const credits = current.reserveCredits ?? 10
  if (current.billingMode === 'token_usage_with_reserve') {
    return `${credits} 积分起`
  }
  return `${credits} 积分/次`
})

const currentDisplayLabel = computed(() => {
  return selectedModelOption.value?.label || props.selectedModel
})

const resetFilters = () => {
  searchQuery.value = ''
  capabilityFilter.value = 'all'
}

/**
 * 切换顶部模型分类 Tab，并自动对齐该分类下首个可用模型
 */
const switchCategory = (category: 'gemini' | 'other') => {
  if (category === 'gemini' && !hasGeminiModels.value) return
  activeCategory.value = category
  resetFilters()
  if (category === 'gemini') {
    if (!isGeminiModelId(props.selectedModel)) {
      const preferred = geminiModelOptions.value[0]?.value
      if (preferred) emit('update:selectedModel', preferred)
    }
  } else if (isGeminiModelId(props.selectedModel) && otherModelOptions.value[0]) {
    emit('update:selectedModel', otherModelOptions.value[0].value)
  }
}

const selectModel = (modelId: string) => {
  emit('update:selectedModel', modelId)
  popoverOpen.value = false
}

/**
 * 跳转到模型广场开启或排序更多模型（兼容无 router 注入的隔离单测）
 */
const goToModelPlaza = () => {
  popoverOpen.value = false
  emit('manage-models')
  const routerInstance = instance?.appContext.config.globalProperties.$router as
    | { push?: (path: string) => unknown }
    | undefined
  if (typeof routerInstance?.push === 'function') {
    void routerInstance.push('/models')
  }
}
</script>

<style scoped lang="scss">
.model-capsule-trigger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 10px;
  background-color: var(--erj-surface, #ffffff);
  border: 1px solid var(--erj-border, #e2e8f0);
  border-radius: 999px;
  font-size: 12px;
  font-weight: 500;
  color: var(--erj-ink-primary, #0f172a);
  cursor: pointer;
  user-select: none;
  transition: all 0.16s ease;

  &:hover:not(.disabled) {
    background-color: var(--erj-canvas, #f8fafc);
    border-color: #cbd5e1;
  }

  &.active {
    background-color: var(--erj-accent-soft, #eff6ff);
    border-color: var(--erj-accent, #2563eb);
    color: #1d4ed8;
    box-shadow: 0 0 0 2px rgba(37, 99, 235, 0.12);
  }

  &.disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  .capsule-icon {
    font-size: 11.5px;
    color: var(--erj-accent, #2563eb);
  }

  .capsule-title {
    max-width: 210px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .capsule-chevron {
    font-size: 9.5px;
    color: var(--erj-ink-muted, #64748b);
    transition: transform 0.18s ease;

    &.rotate {
      transform: rotate(180deg);
    }
  }
}

.model-popover-panel {
  width: 384px;
  max-width: calc(100vw - 24px);
  background: var(--erj-surface, #ffffff);
  color: var(--erj-ink-primary, #0f172a);
  display: flex;
  flex-direction: column;
}

.popover-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 12px 14px 8px;
}

.header-left {
  display: inline-flex;
  align-items: center;
  gap: 7px;
}

.header-title {
  font-size: 13.5px;
  font-weight: 700;
  color: var(--erj-ink-primary, #0f172a);
}

.model-count-pill {
  font-family: var(--erj-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-variant-numeric: tabular-nums;
  font-size: 10.5px;
  font-weight: 600;
  color: var(--erj-accent, #2563eb);
  background: var(--erj-accent-soft, #eff6ff);
  border: 1px solid #dbeafe;
  padding: 1px 7px;
  border-radius: 999px;
  line-height: 16px;
}

.header-right {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.header-credit-hint {
  font-family: var(--erj-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 11px;
  color: var(--erj-ink-muted, #64748b);
}

.header-manage-link {
  border: none;
  background: transparent;
  padding: 0;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--erj-accent, #2563eb);
  cursor: pointer;

  &:hover {
    text-decoration: underline;
  }
}

.category-segmented-wrap {
  padding: 0 12px 8px;
}

.category-segmented-container {
  display: flex;
  padding: 3px;
  gap: 3px;
  background: var(--erj-surface-subtle, #f1f5f9);
  border: 1px solid var(--erj-border, #e2e8f0);
  border-radius: 9px;
}

.segmented-pill {
  flex: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 26px;
  border: none;
  background: transparent;
  font-size: 12px;
  font-weight: 500;
  color: var(--erj-ink-muted, #64748b);
  border-radius: 6px;
  cursor: pointer;
  transition: all 0.14s ease;

  &.active {
    background: var(--erj-surface, #ffffff);
    color: var(--erj-ink-primary, #0f172a);
    font-weight: 600;
    box-shadow: 0 1px 3px rgba(15, 23, 42, 0.08);
  }
}

.seg-count {
  font-size: 11px;
  opacity: 0.72;
}

.model-filter-bar {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 0 12px 8px;
}

.capability-pills {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}

.cap-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 23px;
  padding: 0 8px;
  border-radius: 999px;
  border: 1px solid var(--erj-border, #e2e8f0);
  background: var(--erj-canvas, #f8fafc);
  color: var(--erj-ink-muted, #64748b);
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.14s ease;

  &:hover:not(.is-active) {
    border-color: #cbd5e1;
    color: var(--erj-ink-primary, #0f172a);
  }

  &.is-active {
    border-color: #93c5fd;
    background: var(--erj-accent-soft, #eff6ff);
    color: #1d4ed8;
    font-weight: 600;
  }
}

.cap-count {
  font-family: var(--erj-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 10px;
  opacity: 0.78;
}

.panel-section {
  padding: 2px 8px 8px;
}

.models-scroll-list {
  max-height: 292px;
  overflow-y: auto;
  overflow-x: hidden;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-right: 2px;
  scrollbar-width: thin;
  scrollbar-color: #cbd5e1 transparent;

  &::-webkit-scrollbar {
    width: 4px;
  }

  &::-webkit-scrollbar-track {
    background: transparent;
  }

  &::-webkit-scrollbar-thumb {
    background: rgba(148, 163, 184, 0.45);
    border-radius: 999px;
  }
}

.model-option-row {
  width: 100%;
  border: 1px solid transparent;
  background: transparent;
  text-align: left;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 7px 9px;
  border-radius: 9px;
  cursor: pointer;
  transition: background-color 0.14s ease, border-color 0.14s ease;

  &:hover {
    background: #f8fafc;
  }

  &.selected {
    background: #eff6ff;
    border-color: #bfdbfe;

    .model-name {
      color: #1d4ed8;
    }
  }
}

.row-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.row-title-line {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}

.model-name {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--erj-ink-primary, #0f172a);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.capability-tag {
  font-size: 10px;
  font-weight: 600;
  line-height: 15px;
  padding: 0 5px;
  border-radius: 4px;
  white-space: nowrap;
  flex-shrink: 0;

  &.is-vision {
    background: #ecfdf5;
    color: #047857;
    border: 1px solid #a7f3d0;
  }

  &.is-reasoning {
    background: #eff6ff;
    color: #1d4ed8;
    border: 1px solid #bfdbfe;
  }
}

.model-id-sub {
  font-family: var(--erj-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 10.5px;
  color: #94a3b8;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.row-right {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.model-cost-tag {
  font-family: var(--erj-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-variant-numeric: tabular-nums;
  font-size: 10.5px;
  font-weight: 500;
  color: var(--erj-ink-muted, #64748b);
  background: var(--erj-surface-subtle, #f1f5f9);
  padding: 1px 6px;
  border-radius: 5px;
  white-space: nowrap;

  &.is-free {
    background: #ecfdf5;
    color: #047857;
    font-weight: 600;
  }
}

.selected-check {
  font-size: 12px;
  color: var(--erj-accent, #2563eb);
}

.empty-filter-box {
  padding: 20px 12px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}

.empty-text {
  font-size: 12px;
  color: var(--erj-ink-muted, #64748b);
}

.empty-reset-link {
  border: none;
  background: transparent;
  color: var(--erj-accent, #2563eb);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;

  &:hover {
    text-decoration: underline;
  }
}

.popover-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 14px;
  border-top: 1px solid var(--erj-border, #e2e8f0);
  background: var(--erj-canvas, #f8fafc);
}

.footer-current-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1;
}

.footer-label {
  font-size: 11px;
  color: var(--erj-ink-muted, #64748b);
  flex-shrink: 0;
}

.footer-model-id {
  font-family: var(--erj-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 11px;
  color: var(--erj-ink-secondary, #1e293b);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.footer-plaza-link {
  border: none;
  background: transparent;
  padding: 0;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--erj-accent, #2563eb);
  cursor: pointer;
  flex-shrink: 0;

  &:hover {
    text-decoration: underline;
  }
}
</style>
