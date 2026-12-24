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
          v-for="cap in capabilityOptions"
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
        恢复默认 7 款对话模型
      </button>
    </div>
  </aside>
</template>

<script setup lang="ts">
import type {
  PlazaCapabilityKey,
  PlazaCategoryFilter,
  PlazaEnabledFilter,
} from '../../utils/modelPlazaFilter'
import { useModelFilterRail, type ModelFilterRailProps } from './ModelFilterRail'

defineOptions({
  name: 'ModelFilterRail',
})

const props = defineProps<ModelFilterRailProps>()

const emit = defineEmits<{
  'update:enabledFilter': [value: PlazaEnabledFilter]
  'update:category': [value: PlazaCategoryFilter]
  'update:capabilities': [value: PlazaCapabilityKey[]]
  'update:vendors': [value: string[]]
  'reset-filters': []
  'reset-default-preferences': []
}>()

const {
  showAllVendors,
  enabledOptions,
  categoryOptions,
  visibleVendorItems,
  capabilityOptions,
  toggleCapability,
  toggleVendor,
} = useModelFilterRail(props, emit)
</script>

<style scoped lang="scss" src="./ModelFilterRail.scss"></style>
