<template>
  <div class="theme-swatch-panel">
    <div class="swatch-grid">
      <button
        v-for="item in themeOptions"
        :key="item.id"
        type="button"
        :class="['swatch-card', { 'is-active': modelValue === item.id, 'is-disabled': disabled }]"
        :disabled="disabled"
        :data-theme-id="item.id"
        @click="selectTheme(item.id)"
      >
        <div class="swatch-preview" aria-hidden="true">
          <span class="swatch-half is-cover" :style="{ backgroundColor: item.coverBg }">
            <i class="swatch-accent-dot" :style="{ backgroundColor: item.coverAccent }" />
          </span>
          <span class="swatch-half is-canvas" :style="{ backgroundColor: item.canvasBg }">
            <i class="swatch-accent-bar" :style="{ backgroundColor: item.accent }" />
          </span>
        </div>
        <div class="swatch-meta">
          <div class="swatch-title-row">
            <span class="swatch-name">{{ item.label }}</span>
            <CheckOutlined v-if="modelValue === item.id" class="swatch-check" />
          </div>
          <span class="swatch-desc">{{ item.description }}</span>
        </div>
      </button>
    </div>

    <div class="accent-row">
      <div class="accent-label-wrap">
        <span class="accent-title">品牌主色</span>
        <span class="accent-sub">可选覆盖</span>
      </div>
      <div class="accent-controls">
        <button
          v-for="preset in brandPresets"
          :key="preset.hex"
          type="button"
          :class="['accent-dot-btn', { 'is-selected': normalizedCustomHex === preset.hex }]"
          :style="{ backgroundColor: preset.hex }"
          :title="`${preset.label} (${preset.hex})`"
          :disabled="disabled"
          @click="handleSelectPreset(preset.hex)"
        />
        <label class="color-picker-wrap" title="自定义品牌主色">
          <input
            type="color"
            class="native-color-input"
            :value="normalizedCustomHex || activeOption.accent"
            :disabled="disabled"
            @input="handleColorPickerInput"
          />
        </label>
        <input
          v-model="hexDraft"
          type="text"
          class="hex-input"
          maxlength="7"
          placeholder="#RRGGBB"
          aria-label="自定义品牌主色色值"
          :disabled="disabled"
          @blur="commitHexDraft"
          @keydown.enter.prevent="commitHexDraft"
        />
        <button
          v-if="normalizedCustomHex"
          type="button"
          class="clear-accent-btn"
          :disabled="disabled"
          @click="clearAccent"
        >
          恢复默认
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { CheckOutlined } from '@ant-design/icons-vue'
import {
  BRAND_ACCENT_PRESETS,
  getPresentationThemeOption,
  normalizeAccentHex,
  PRESENTATION_THEME_OPTIONS,
} from '@/constants/presentationThemes'
import type { PresentationThemeId } from '@/interface/presentation'

defineOptions({
  name: 'ThemeSwatchGrid',
})

const props = withDefaults(
  defineProps<{
    modelValue: PresentationThemeId
    customAccentHex?: string
    disabled?: boolean
  }>(),
  {
    customAccentHex: '',
    disabled: false,
  },
)

const emit = defineEmits<{
  'update:modelValue': [theme: PresentationThemeId]
  'update:customAccentHex': [hex: string]
}>()

const themeOptions = PRESENTATION_THEME_OPTIONS
const brandPresets = BRAND_ACCENT_PRESETS

const normalizedCustomHex = computed(() => normalizeAccentHex(props.customAccentHex))
const activeOption = computed(() => getPresentationThemeOption(props.modelValue))
const hexDraft = ref(normalizedCustomHex.value)

watch(normalizedCustomHex, (val) => {
  hexDraft.value = val
})

const selectTheme = (themeId: PresentationThemeId) => {
  if (props.disabled) return
  emit('update:modelValue', themeId)
}

const handleSelectPreset = (hex: string) => {
  if (props.disabled) return
  const next = normalizedCustomHex.value === hex ? '' : hex
  hexDraft.value = next
  emit('update:customAccentHex', next)
}

const handleColorPickerInput = (event: Event) => {
  const input = event.target as HTMLInputElement | null
  if (!input?.value) return
  const normalized = normalizeAccentHex(input.value)
  hexDraft.value = normalized
  emit('update:customAccentHex', normalized)
}

const commitHexDraft = () => {
  const trimmed = hexDraft.value.trim()
  if (!trimmed) {
    emit('update:customAccentHex', '')
    return
  }
  const normalized = normalizeAccentHex(trimmed)
  if (normalized) {
    hexDraft.value = normalized
    emit('update:customAccentHex', normalized)
  } else {
    hexDraft.value = normalizedCustomHex.value
  }
}

const clearAccent = () => {
  hexDraft.value = ''
  emit('update:customAccentHex', '')
}
</script>

<style scoped lang="scss">
.theme-swatch-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.swatch-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.swatch-card {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 7px 8px;
  border-radius: 9px;
  border: 1px solid var(--erj-border, #e2e8f0);
  background: var(--erj-surface, #ffffff);
  cursor: pointer;
  text-align: left;
  transition:
    border-color 0.16s ease,
    box-shadow 0.16s ease,
    transform 0.14s ease;

  &:hover:not(:disabled) {
    border-color: var(--erj-accent, #2563eb);
    transform: translateY(-1px);
  }

  &.is-active {
    border-color: var(--erj-accent, #2563eb);
    background: var(--erj-accent-soft, #eff6ff);
    box-shadow: 0 0 0 1px var(--erj-accent, #2563eb);
  }

  &.is-disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
}

.swatch-preview {
  width: 34px;
  height: 26px;
  border-radius: 6px;
  overflow: hidden;
  border: 1px solid rgba(15, 23, 42, 0.14);
  display: grid;
  grid-template-columns: 1fr 1fr;
  flex-shrink: 0;
}

.swatch-half {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
}

.swatch-accent-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  display: block;
}

.swatch-accent-bar {
  width: 10px;
  height: 3px;
  border-radius: 999px;
  display: block;
}

.swatch-meta {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.swatch-title-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
}

.swatch-name {
  font-size: 12px;
  font-weight: 600;
  color: var(--erj-ink-primary, #0f172a);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.swatch-check {
  font-size: 11px;
  color: var(--erj-accent, #2563eb);
  flex-shrink: 0;
}

.swatch-desc {
  font-size: 10.5px;
  color: var(--erj-ink-muted, #64748b);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.accent-row {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-top: 8px;
  border-top: 1px solid var(--erj-border, #e2e8f0);
}

.accent-label-wrap {
  display: flex;
  align-items: baseline;
  gap: 6px;
}

.accent-title {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--erj-ink-primary, #0f172a);
}

.accent-sub {
  font-size: 10.5px;
  color: var(--erj-ink-muted, #64748b);
}

.accent-controls {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.accent-dot-btn {
  width: 18px;
  height: 18px;
  border-radius: 999px;
  border: 2px solid transparent;
  cursor: pointer;
  padding: 0;
  transition: transform 0.14s ease, box-shadow 0.14s ease;

  &:hover:not(:disabled) {
    transform: scale(1.12);
  }

  &.is-selected {
    box-shadow: 0 0 0 2px #ffffff, 0 0 0 3.5px var(--erj-accent, #2563eb);
  }
}

.color-picker-wrap {
  width: 20px;
  height: 20px;
  border-radius: 6px;
  border: 1px solid var(--erj-border, #cbd5e1);
  overflow: hidden;
  display: inline-flex;
  cursor: pointer;
}

.native-color-input {
  width: 28px;
  height: 28px;
  margin: -4px;
  border: none;
  padding: 0;
  background: transparent;
  cursor: pointer;
}

.hex-input {
  width: 80px;
  height: 24px;
  padding: 0 7px;
  border-radius: 6px;
  border: 1px solid var(--erj-border, #cbd5e1);
  background: var(--erj-surface, #ffffff);
  color: var(--erj-ink-primary, #0f172a);
  font-family: var(--erj-font-mono, monospace);
  font-size: 11px;
  outline: none;

  &:focus {
    border-color: var(--erj-accent, #2563eb);
  }
}

.clear-accent-btn {
  height: 24px;
  padding: 0 7px;
  border-radius: 6px;
  border: 1px solid var(--erj-border, #cbd5e1);
  background: transparent;
  color: var(--erj-ink-secondary, #475569);
  font-size: 11px;
  cursor: pointer;

  &:hover:not(:disabled) {
    border-color: var(--erj-accent, #2563eb);
    color: var(--erj-accent, #2563eb);
  }
}
</style>
