<template>
  <div class="visual-mode-block">
    <div class="visual-mode-row">
      <div class="label-col">
        <span class="option-label">AI 配图档位</span>
        <span class="option-sub-tag">统一 30 积分</span>
      </div>
      <div class="mode-segmented" role="radiogroup" aria-label="AI 配图档位">
        <button
          v-for="opt in VISUAL_MODE_OPTIONS"
          :key="opt.id"
          type="button"
          role="radio"
          :aria-checked="modelValue === opt.id"
          :data-visual-mode="opt.id"
          :class="['mode-btn', { 'is-active': modelValue === opt.id }]"
          :disabled="disabled"
          @click="handleSelect(opt.id)"
        >
          <span>{{ opt.label }}</span>
        </button>
      </div>
    </div>
    <p class="visual-mode-desc">{{ activeOption.description }}</p>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { PresentationVisualMode } from '@/interface/presentation'

interface VisualModeOption {
  id: PresentationVisualMode
  label: string
  description: string
}

const VISUAL_MODE_OPTIONS: VisualModeOption[] = [
  {
    id: 'none',
    label: '纯矢量',
    description: '纯几何矢量与原生图表排版，零生图耗时，适合纯数据速览',
  },
  {
    id: 'editorial',
    label: '精装',
    description: '封面与核心图文页生成 2~3 张定制配图，数据与表格页保持纯净',
  },
  {
    id: 'showcase',
    label: '画报',
    description: '封面、图文聚焦页与章节氛围底图全覆盖（最多 4 张），更具沉浸感',
  },
]

defineOptions({
  name: 'VisualModeSelector',
})

const props = withDefaults(
  defineProps<{
    modelValue: PresentationVisualMode
    disabled?: boolean
  }>(),
  {
    modelValue: 'editorial',
    disabled: false,
  },
)

const emit = defineEmits<{
  (e: 'update:modelValue', value: PresentationVisualMode): void
}>()

const activeOption = computed(
  () =>
    VISUAL_MODE_OPTIONS.find((item) => item.id === props.modelValue) ||
    VISUAL_MODE_OPTIONS[1]!,
)

const handleSelect = (mode: PresentationVisualMode) => {
  if (props.disabled || mode === props.modelValue) return
  emit('update:modelValue', mode)
}
</script>

<style scoped lang="scss">
.visual-mode-block {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.visual-mode-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.label-col {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.option-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--erj-ink-primary, #0f172a);
}

.option-sub-tag {
  font-size: 10px;
  font-weight: 500;
  color: var(--erj-ink-muted, #64748b);
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--erj-surface-subtle, #f1f5f9);
}

.mode-segmented {
  display: inline-flex;
  padding: 2px;
  border-radius: 7px;
  background: var(--erj-surface-subtle, #f1f5f9);
  border: 1px solid var(--erj-border, #e2e8f0);
}

.mode-btn {
  height: 24px;
  padding: 0 9px;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--erj-ink-secondary, #475569);
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  transition: transform 0.14s ease, color 0.14s ease, background-color 0.14s ease;

  &:hover:not(:disabled):not(.is-active) {
    color: var(--erj-ink-primary, #0f172a);
  }

  &.is-active {
    background: var(--erj-surface, #ffffff);
    color: var(--erj-accent, #2563eb);
    font-weight: 600;
    box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
  }

  &:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
}

.visual-mode-desc {
  margin: 0;
  font-size: 10.5px;
  line-height: 1.45;
  color: var(--erj-ink-muted, #64748b);
}
</style>
