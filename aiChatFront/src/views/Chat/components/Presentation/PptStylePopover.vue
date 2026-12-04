<template>
  <div class="ppt-style-capsule">
    <a-popover
      v-model:open="isOpen"
      trigger="click"
      placement="topLeft"
      overlay-class-name="ppt-style-popover-overlay"
      :overlay-inner-style="{ padding: '12px 14px', width: '376px' }"
    >
      <template #content>
        <div class="ppt-popover-body">
          <div class="popover-head">
            <div class="head-left">
              <BgColorsOutlined class="head-icon" />
              <span class="head-title">PPT 视觉风格定制</span>
            </div>
            <button type="button" class="reset-link" @click="handleReset">
              重置默认
            </button>
          </div>

          <ThemeSwatchGrid
            :model-value="styleStore.theme"
            :custom-accent-hex="styleStore.customAccentHex"
            :disabled="disabled"
            @update:model-value="styleStore.setTheme"
            @update:custom-accent-hex="styleStore.setCustomAccentHex"
          />

          <div class="option-section">
            <VisualModeSelector
              :model-value="styleStore.visualMode"
              :disabled="disabled"
              @update:model-value="styleStore.setVisualMode"
            />

            <div class="option-row">
              <span class="option-label">信息密度</span>
              <div class="density-group">
                <button
                  type="button"
                  :class="['density-btn', { 'is-active': styleStore.density === 'executive' }]"
                  :disabled="disabled"
                  @click="styleStore.setDensity('executive')"
                >
                  高管精简
                </button>
                <button
                  type="button"
                  :class="['density-btn', { 'is-active': styleStore.density === 'detailed' }]"
                  :disabled="disabled"
                  @click="styleStore.setDensity('detailed')"
                >
                  深度研报
                </button>
              </div>
            </div>

            <div class="option-row">
              <div class="notes-label-col">
                <span class="option-label">附带逐页演讲词</span>
                <span class="option-hint">写入 .pptx 备注并在放映器提词器展示</span>
              </div>
              <a-switch
                :checked="styleStore.includeSpeakerNotes"
                size="small"
                :disabled="disabled"
                @change="handleNotesToggle"
              />
            </div>
          </div>

          <div class="popover-tip">
            在对话中直接指定风格时，将优先遵循您的文字描述
          </div>
        </div>
      </template>

      <a-tooltip
        :title="`当前 PPT 风格：${styleStore.activeThemeOption.label} · ${styleStore.visualModeLabel}${styleStore.includeSpeakerNotes ? ' · 含演讲词' : ''}`"
        placement="top"
        :open="isOpen ? false : undefined"
      >
        <button
          type="button"
          :class="['ppt-style-trigger', { open: isOpen, disabled }]"
          :disabled="disabled"
          aria-label="PPT 视觉风格"
        >
          <span
            class="trigger-color-dot"
            :style="{ backgroundColor: styleStore.effectiveAccentColor }"
          />
          <span class="trigger-label">PPT 风格</span>
          <span class="trigger-theme-badge">{{ styleStore.activeThemeOption.shortLabel }}</span>
          <DownOutlined :class="['arrow-down', { rotated: isOpen }]" />
        </button>
      </a-tooltip>
    </a-popover>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { BgColorsOutlined, DownOutlined } from '@ant-design/icons-vue'
import { getActivePinia } from 'pinia'
import { PRESENTATION_THEME_OPTIONS } from '@/constants/presentationThemes'
import { usePresentationStyleStore } from '@/stores/presentationStyle'
import ThemeSwatchGrid from './ThemeSwatchGrid.vue'
import VisualModeSelector from './VisualModeSelector.vue'

defineOptions({
  name: 'PptStylePopover',
})

defineProps<{
  disabled?: boolean
}>()

const isOpen = ref(false)

const styleStore = getActivePinia()
  ? usePresentationStyleStore()
  : ({
      theme: 'editorial_cobalt',
      customAccentHex: '',
      density: 'executive',
      includeSpeakerNotes: false,
      visualMode: 'editorial',
      visualModeLabel: '精装配图',
      activeThemeOption: PRESENTATION_THEME_OPTIONS[0]!,
      effectiveAccentColor: '#2563EB',
      setTheme: () => {},
      setCustomAccentHex: () => {},
      setDensity: () => {},
      setIncludeSpeakerNotes: () => {},
      setVisualMode: () => {},
      reset: () => {},
    } as any)

const handleNotesToggle = (checked: boolean | string | number) => {
  styleStore.setIncludeSpeakerNotes(Boolean(checked))
}

const handleReset = () => {
  styleStore.reset()
}
</script>

<style scoped lang="scss">
.ppt-style-capsule {
  display: inline-flex;
  align-items: center;
}

.ppt-style-trigger {
  height: 30px;
  padding: 0 9px;
  border-radius: 999px;
  border: 1px solid var(--erj-border, #e2e8f0);
  background: var(--erj-surface, #ffffff);
  color: var(--erj-ink-primary, #0f172a);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.16s ease;
  white-space: nowrap;

  &:hover:not(:disabled),
  &.open {
    border-color: var(--erj-accent, #2563eb);
    background: var(--erj-accent-soft, #eff6ff);
  }

  &.disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
}

.trigger-color-dot {
  width: 9px;
  height: 9px;
  border-radius: 999px;
  flex-shrink: 0;
  box-shadow: 0 0 0 1px rgba(15, 23, 42, 0.14);
}

.trigger-theme-badge {
  font-size: 11px;
  font-weight: 600;
  color: var(--erj-accent, #2563eb);
  padding: 0 5px;
  border-radius: 999px;
  background: var(--erj-accent-soft, #eff6ff);
}

.arrow-down {
  font-size: 10px;
  color: var(--erj-ink-muted, #64748b);
  transition: transform 0.18s ease;

  &.rotated {
    transform: rotate(180deg);
  }
}

.ppt-popover-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.popover-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.head-left {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.head-icon {
  color: var(--erj-accent, #2563eb);
  font-size: 14px;
}

.head-title {
  font-size: 13px;
  font-weight: 700;
  color: var(--erj-ink-primary, #0f172a);
}

.reset-link {
  border: none;
  background: transparent;
  color: var(--erj-ink-muted, #64748b);
  font-size: 11.5px;
  cursor: pointer;

  &:hover {
    color: var(--erj-accent, #2563eb);
  }
}

.option-section {
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding-top: 8px;
  border-top: 1px solid var(--erj-border, #e2e8f0);
}

.option-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.option-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--erj-ink-primary, #0f172a);
}

.notes-label-col {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.option-hint {
  font-size: 10.5px;
  color: var(--erj-ink-muted, #64748b);
}

.density-group {
  display: inline-flex;
  padding: 2px;
  border-radius: 7px;
  background: var(--erj-surface-subtle, #f1f5f9);
  border: 1px solid var(--erj-border, #e2e8f0);
}

.density-btn {
  height: 24px;
  padding: 0 10px;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--erj-ink-secondary, #475569);
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.14s ease;

  &.is-active {
    background: var(--erj-surface, #ffffff);
    color: var(--erj-accent, #2563eb);
    font-weight: 600;
    box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
  }
}

.popover-tip {
  font-size: 10.5px;
  color: var(--erj-ink-muted, #64748b);
  padding-top: 6px;
  border-top: 1px dashed var(--erj-border, #e2e8f0);
}
</style>
