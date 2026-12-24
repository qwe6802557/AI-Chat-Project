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

    <template #content>
      <div class="model-popover-panel">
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
import {
  CheckOutlined,
  DownOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons-vue'
import CompactSearchInput from '@/components/common/CompactSearchInput.vue'
import {
  useModelSelectorPopover,
  type ModelSelectorPopoverProps,
} from './ModelSelectorPopover'

defineOptions({
  name: 'ModelSelectorPopover',
})

const props = withDefaults(defineProps<ModelSelectorPopoverProps>(), {
  disabled: false,
  loading: false,
})

const emit = defineEmits<{
  'update:selectedModel': [modelId: string]
  'manage-models': []
}>()

const {
  popoverOpen,
  searchQuery,
  capabilityFilter,
  geminiModelOptions,
  otherModelOptions,
  hasGeminiModels,
  activeCategory,
  categoryBaseModels,
  capabilityTabs,
  filteredModels,
  selectedModelOption,
  selectedCreditHint,
  currentDisplayLabel,
  formatOptionCostTag,
  resetFilters,
  switchCategory,
  selectModel,
  goToModelPlaza,
} = useModelSelectorPopover(
  props,
  (modelId) => emit('update:selectedModel', modelId),
  () => emit('manage-models'),
)
</script>

<style scoped lang="scss" src="./ModelSelectorPopover.scss"></style>
