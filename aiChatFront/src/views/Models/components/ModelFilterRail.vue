<template>
  <aside class="filter-rail" aria-label="模型多维筛选栏">
    <!-- 1. 个人启用状态 -->
    <div v-if="scope === 'all'" class="filter-section">
      <div class="section-heading">启用状态</div>
      <div class="radio-stack">
        <button
          v-for="item in enabledOptions"
          :key="item.value"
          type="button"
          :class="['rail-row', { active: enabledFilter === item.value }]"
          @click="emit('update:enabledFilter', item.value)"
        >
          <span class="row-label">{{ item.label }}</span>
          <span class="row-count">{{ item.count }}</span>
        </button>
      </div>
    </div>

    <!-- 2. 模态分类 -->
    <div class="filter-section">
      <div class="section-heading">模态分类</div>
      <div class="radio-stack is-two-col">
        <button
          v-for="item in categoryOptions"
          :key="item.value"
          type="button"
          :class="['rail-row', { active: category === item.value }]"
          @click="emit('update:category', item.value)"
        >
          <span class="row-label">{{ item.label }}</span>
          <span class="row-count">{{ item.count }}</span>
        </button>
      </div>
    </div>

    <!-- 3. 核心能力 -->
    <div class="filter-section">
      <div class="section-heading">核心能力</div>
      <div class="capability-chip-list">
        <button
          v-for="cap in PLAZA_CAPABILITY_OPTIONS"
          :key="cap.key"
          type="button"
          :class="['cap-toggle-chip', { active: capabilities.includes(cap.key) }]"
          @click="toggleCapability(cap.key)"
        >
          <span>{{ cap.label }}</span>
        </button>
      </div>
    </div>

    <!-- 4. 模型原厂 -->
    <div class="filter-section">
      <div class="section-heading-row">
        <span class="section-heading">模型原厂</span>
        <button
          v-if="vendors.length > 0"
          type="button"
          class="mini-clear-btn"
          @click="emit('update:vendors', [])"
        >
          清空
        </button>
      </div>
      <div class="vendor-list">
        <label
          v-for="item in visibleVendorItems"
          :key="item.vendor"
          :class="['vendor-check-row', { checked: vendors.includes(item.vendor) }]"
        >
          <input
            type="checkbox"
            class="vendor-checkbox"
            :checked="vendors.includes(item.vendor)"
            @change="toggleVendor(item.vendor)"
          />
          <span class="vendor-name">{{ item.vendor }}</span>
          <span class="row-count">{{ item.count }}</span>
        </label>
      </div>
      <button
        v-if="vendorCounts.length > 8"
        type="button"
        class="expand-vendors-btn"
        @click="showAllVendors = !showAllVendors"
      >
        {{ showAllVendors ? '收起部分原厂' : `展开全部 ${vendorCounts.length} 家原厂` }}
      </button>
    </div>

    <!-- 底部操作区 -->
    <div class="rail-footer-actions">
      <button
        v-if="hasActiveFilters"
        type="button"
        class="rail-secondary-btn"
        @click="emit('reset-filters')"
      >
        重置筛选条件
      </button>
      <button
        type="button"
        class="rail-reset-default-btn"
        :disabled="saving"
        @click="emit('reset-default-preferences')"
      >
        恢复默认 6 款对话模型
      </button>
    </div>
  </aside>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  PLAZA_CAPABILITY_OPTIONS,
  PLAZA_CATEGORY_LABELS,
  type PlazaCapabilityKey,
  type PlazaCategoryFilter,
  type PlazaEnabledFilter,
  type PlazaScope,
} from '../utils/modelPlazaFilter'

defineOptions({
  name: 'ModelFilterRail',
})

const props = defineProps<{
  scope: PlazaScope
  enabledFilter: PlazaEnabledFilter
  category: PlazaCategoryFilter
  capabilities: PlazaCapabilityKey[]
  vendors: string[]
  totalCount: number
  enabledTotalCount: number
  disabledTotalCount: number
  categoryCounts: Record<PlazaCategoryFilter, number>
  vendorCounts: Array<{ vendor: string; count: number }>
  hasActiveFilters: boolean
  saving?: boolean
}>()

const emit = defineEmits<{
  'update:enabledFilter': [value: PlazaEnabledFilter]
  'update:category': [value: PlazaCategoryFilter]
  'update:capabilities': [value: PlazaCapabilityKey[]]
  'update:vendors': [value: string[]]
  'reset-filters': []
  'reset-default-preferences': []
}>()

const showAllVendors = ref(false)

const enabledOptions = computed<Array<{ value: PlazaEnabledFilter; label: string; count: number }>>(
  () => [
    { value: 'all', label: '全部模型', count: props.totalCount },
    { value: 'enabled', label: '我已开启', count: props.enabledTotalCount },
    { value: 'disabled', label: '尚未开启', count: props.disabledTotalCount },
  ],
)

const categoryOptions = computed<
  Array<{ value: PlazaCategoryFilter; label: string; count: number }>
>(() =>
  (['all', 'chat', 'image', 'video', 'voice'] as PlazaCategoryFilter[]).map((key) => ({
    value: key,
    label: PLAZA_CATEGORY_LABELS[key],
    count: props.categoryCounts[key] ?? 0,
  })),
)

const visibleVendorItems = computed(() =>
  showAllVendors.value ? props.vendorCounts : props.vendorCounts.slice(0, 8),
)

const toggleCapability = (key: PlazaCapabilityKey) => {
  const next = props.capabilities.includes(key)
    ? props.capabilities.filter((item) => item !== key)
    : [...props.capabilities, key]
  emit('update:capabilities', next)
}

const toggleVendor = (vendor: string) => {
  const next = props.vendors.includes(vendor)
    ? props.vendors.filter((item) => item !== vendor)
    : [...props.vendors, vendor]
  emit('update:vendors', next)
}
</script>

<style scoped lang="scss">
.filter-rail {
  width: 212px;
  flex-shrink: 0;
  position: sticky;
  top: 16px;
  align-self: flex-start;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px;
  box-sizing: border-box;
  background: #ffffff;
  border: 1px solid #dfe1e3;
  border-radius: 12px;
  box-shadow: 0 2px 10px rgba(15, 23, 42, 0.025);
}

.filter-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.section-heading-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.section-heading {
  font-size: 12.5px;
  font-weight: 700;
  color: var(--erj-ink-primary);
}

.mini-clear-btn {
  border: none;
  background: transparent;
  color: var(--erj-accent);
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  padding: 0;

  &:hover {
    text-decoration: underline;
  }
}

.radio-stack {
  display: flex;
  flex-direction: column;
  gap: 2px;

  &.is-two-col {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 4px;

    .rail-row {
      padding: 4px 6px;
      gap: 3px;
      font-size: 11.5px;
    }
  }
}

.rail-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  width: 100%;
  padding: 5px 8px;
  box-sizing: border-box;
  border-radius: 7px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--erj-ink-secondary);
  font-size: 12px;
  font-weight: 500;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease, border-color 0.14s ease;

  &:hover {
    background: var(--erj-canvas);
    color: var(--erj-ink-primary);
  }

  &.active {
    background: var(--erj-accent-soft);
    border-color: var(--erj-accent-border);
    color: var(--erj-accent);
    font-weight: 600;

    .row-count {
      color: var(--erj-accent);
    }
  }
}

.row-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.row-count {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 11px;
  color: var(--erj-ink-subtle);
  flex-shrink: 0;
}

.capability-chip-list {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px;
}

.cap-toggle-chip {
  height: 25px;
  padding: 0 6px;
  border-radius: 6px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--erj-ink-secondary);
  font-size: 11.5px;
  font-weight: 500;
  text-align: left;
  cursor: pointer;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  transition: all 0.14s ease;

  &:hover:not(.active) {
    background: var(--erj-canvas);
    color: var(--erj-ink-primary);
  }

  &.active {
    border-color: var(--erj-accent-border);
    background: var(--erj-accent-soft);
    color: var(--erj-accent-hover);
    font-weight: 600;
  }
}

.vendor-list {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 2px 4px;
}

.vendor-check-row {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 3px 4px;
  border-radius: 6px;
  font-size: 11.5px;
  color: var(--erj-ink-secondary);
  cursor: pointer;
  min-width: 0;
  transition: background-color 0.14s ease;

  &:hover {
    background: var(--erj-canvas);
  }

  &.checked {
    color: var(--erj-ink-primary);
    font-weight: 600;
  }
}

.vendor-checkbox {
  width: 12px;
  height: 12px;
  accent-color: var(--erj-accent);
  cursor: pointer;
  flex-shrink: 0;
}

.vendor-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.expand-vendors-btn {
  border: none;
  background: transparent;
  color: var(--erj-accent);
  font-size: 12px;
  font-weight: 500;
  text-align: left;
  padding: 2px 6px;
  cursor: pointer;

  &:hover {
    text-decoration: underline;
  }
}

.rail-footer-actions {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 12px;
  border-top: 1px solid var(--erj-border);
}

.rail-secondary-btn,
.rail-reset-default-btn {
  width: 100%;
  height: 32px;
  padding: 0 10px;
  border-radius: var(--erj-radius-md);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.15s ease;
}

.rail-secondary-btn {
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  color: var(--erj-ink-secondary);

  &:hover {
    border-color: var(--erj-border-strong);
    color: var(--erj-ink-primary);
  }
}

.rail-reset-default-btn {
  border: 1px dashed var(--erj-accent-border);
  background: var(--erj-accent-soft);
  color: var(--erj-accent);

  &:hover:not(:disabled) {
    border-color: var(--erj-accent);
  }

  &:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
}

@media (max-width: 1024px) {
  .filter-rail {
    position: static;
    width: 100%;
  }
}
</style>
