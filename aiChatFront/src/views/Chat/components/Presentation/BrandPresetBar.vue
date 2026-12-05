<template>
  <div class="brand-preset-bar">
    <div class="preset-bar-head">
      <div class="preset-head-left">
        <span class="preset-bar-title">企业品牌方案</span>
        <span class="preset-count">{{ presets.length }}/{{ maxPresets }}</span>
      </div>
      <div class="preset-head-actions">
        <button
          v-if="dirty && activePreset"
          type="button"
          class="preset-link-btn is-accent"
          :disabled="disabled || loading"
          title="将当前修改覆盖保存到所选方案"
          @click="emit('update-active', activePreset)"
        >
          更新方案
        </button>
        <button
          v-if="presets.length < maxPresets"
          type="button"
          class="preset-link-btn"
          :disabled="disabled || loading"
          title="将当前主题、主色、Logo 与署名另存为品牌方案"
          @click="emit('save-current')"
        >
          <PlusOutlined />
          <span>存为方案</span>
        </button>
        <button
          type="button"
          class="preset-link-btn"
          :disabled="disabled"
          title="打开企业品牌方案库进行新建、编辑或预览"
          @click="emit('manage')"
        >
          <AppstoreOutlined />
          <span>管理</span>
        </button>
      </div>
    </div>

    <div v-if="presets.length > 0" class="preset-pills-track" role="listbox" aria-label="企业品牌方案快切">
      <button
        v-for="preset in presets"
        :key="preset.id"
        type="button"
        role="option"
        :aria-selected="activePresetId === preset.id"
        :data-preset-id="preset.id"
        :class="['preset-pill', { 'is-active': activePresetId === preset.id }]"
        :disabled="disabled || loading"
        :title="buildPresetTooltip(preset)"
        @click="emit('select', preset)"
      >
        <span
          class="preset-pill-dot"
          :style="{ backgroundColor: resolvePresetAccent(preset) }"
        />
        <span class="preset-pill-name">{{ preset.name }}</span>
        <StarFilled v-if="preset.isDefault" class="preset-default-star" />
      </button>
    </div>

    <button
      v-else
      type="button"
      class="preset-empty-cta"
      :disabled="disabled || loading"
      @click="emit('save-current')"
    >
      <PlusOutlined class="empty-cta-icon" />
      <span>将当前主题、主色与 Logo 存为品牌方案，下次一键切换</span>
    </button>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { AppstoreOutlined, PlusOutlined, StarFilled } from '@ant-design/icons-vue'
import { getPresentationThemeOption, normalizeAccentHex } from '@/constants/presentationThemes'
import type { BrandPresetItem } from '@/interface/presentation'

defineOptions({
  name: 'BrandPresetBar',
})

const props = withDefaults(
  defineProps<{
    presets: BrandPresetItem[]
    maxPresets?: number
    activePresetId?: string | null
    dirty?: boolean
    loading?: boolean
    disabled?: boolean
  }>(),
  {
    maxPresets: 8,
    activePresetId: null,
    dirty: false,
    loading: false,
    disabled: false,
  },
)

const emit = defineEmits<{
  select: [preset: BrandPresetItem]
  'save-current': []
  'update-active': [preset: BrandPresetItem]
  manage: []
}>()

const activePreset = computed(
  () => props.presets.find((item) => item.id === props.activePresetId) || null,
)

const resolvePresetAccent = (preset: BrandPresetItem): string => {
  const custom = normalizeAccentHex(preset.customAccentHex)
  if (custom) return custom
  return getPresentationThemeOption(preset.theme).accent
}

const buildPresetTooltip = (preset: BrandPresetItem): string => {
  const themeLabel = getPresentationThemeOption(preset.theme).label
  const parts = [preset.name, themeLabel]
  if (preset.brandName) parts.push(preset.brandName)
  if (preset.logo) parts.push('含专属 Logo')
  if (preset.isDefault) parts.push('默认方案')
  return parts.join(' · ')
}
</script>

<style scoped lang="scss">
.brand-preset-bar {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 9px;
  border-radius: 9px;
  background: #f8fafc;
  border: 1px solid var(--erj-border, #e2e8f0);
}

.preset-bar-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.preset-head-left {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}

.preset-bar-title {
  font-size: 11.5px;
  font-weight: 700;
  color: var(--erj-ink-primary, #0f172a);
}

.preset-count {
  font-size: 10.5px;
  font-weight: 600;
  color: var(--erj-ink-muted, #64748b);
  padding: 0 5px;
  border-radius: 999px;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  line-height: 16px;
}

.preset-head-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.preset-link-btn {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  border: none;
  background: transparent;
  padding: 1px 4px;
  border-radius: 5px;
  font-size: 11px;
  font-weight: 500;
  color: var(--erj-ink-muted, #64748b);
  cursor: pointer;
  transition: color 0.14s ease, background-color 0.14s ease;

  &:hover:not(:disabled) {
    color: var(--erj-accent, #2563eb);
    background: #eff6ff;
  }

  &.is-accent {
    color: var(--erj-accent, #2563eb);
    font-weight: 600;
  }

  &:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
}

.preset-pills-track {
  display: flex;
  align-items: center;
  gap: 6px;
  overflow-x: auto;
  padding-bottom: 1px;
  scrollbar-width: none;

  &::-webkit-scrollbar {
    display: none;
  }
}

.preset-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  max-width: 146px;
  padding: 0 9px;
  border-radius: 999px;
  border: 1px solid #e2e8f0;
  background: #ffffff;
  color: var(--erj-ink-primary, #0f172a);
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  flex-shrink: 0;
  transition: border-color 0.14s ease, background-color 0.14s ease, color 0.14s ease;

  &:hover:not(:disabled) {
    border-color: #93c5fd;
    background: #f8fbff;
  }

  &.is-active {
    border-color: var(--erj-accent, #2563eb);
    background: var(--erj-accent-soft, #eff6ff);
    color: #1d4ed8;
    font-weight: 600;
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
}

.preset-pill-dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  flex-shrink: 0;
  box-shadow: 0 0 0 1px rgba(15, 23, 42, 0.12);
}

.preset-pill-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.preset-default-star {
  font-size: 10px;
  color: #d97706;
  flex-shrink: 0;
}

.preset-empty-cta {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-height: 28px;
  padding: 4px 8px;
  border-radius: 7px;
  border: 1px dashed #cbd5e1;
  background: #ffffff;
  color: var(--erj-ink-muted, #64748b);
  font-size: 11px;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.14s ease, color 0.14s ease, background-color 0.14s ease;

  &:hover:not(:disabled) {
    border-color: var(--erj-accent, #2563eb);
    color: var(--erj-accent, #2563eb);
    background: #eff6ff;
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
}

.empty-cta-icon {
  font-size: 11px;
  flex-shrink: 0;
}
</style>
