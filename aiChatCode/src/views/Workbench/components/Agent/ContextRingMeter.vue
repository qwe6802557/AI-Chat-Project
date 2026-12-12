<template>
  <button
    type="button"
    class="context-ring-inline mono-num"
    :class="{
      'is-warn': percent >= 70,
      'is-danger': percent >= 88,
      'is-clickable': percent > 0,
    }"
    :disabled="percent <= 0"
    :title="tooltipText"
    @click="emit('compact')"
  >
    <svg class="ring-svg" viewBox="0 0 20 20" aria-hidden="true">
      <circle class="ring-track" cx="10" cy="10" r="7.2" />
      <circle
        class="ring-fill"
        cx="10"
        cy="10"
        r="7.2"
        :stroke-dasharray="CIRCUMFERENCE"
        :stroke-dashoffset="dashOffset"
      />
    </svg>
    <span>{{ percent }}%</span>
  </button>
</template>

<script setup lang="ts">
import { computed } from 'vue'

const props = withDefaults(
  defineProps<{
    percent: number
    estimatedTokens?: number
    maxTokens?: number
  }>(),
  {
    estimatedTokens: 0,
    maxTokens: 128_000,
  },
)

const emit = defineEmits<{
  compact: []
}>()

const CIRCUMFERENCE = 2 * Math.PI * 7.2

const clamped = computed(() => Math.min(100, Math.max(0, props.percent)))

const dashOffset = computed(
  () => CIRCUMFERENCE * (1 - clamped.value / 100),
)

const tooltipText = computed(() => {
  const used = props.estimatedTokens.toLocaleString('en-US')
  const limit = Math.round(props.maxTokens / 1000)
  const hint = clamped.value > 0 ? ' · 点击或输入 /compact 压缩上下文' : ''
  return `上下文占用估算：${used} / ${limit}k tokens (${clamped.value}%)${hint}`
})
</script>

<style scoped>
.context-ring-inline {
  padding: 2px 4px;
  border: none;
  border-radius: 6px;
  background: transparent;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
}

.context-ring-inline.is-clickable {
  cursor: pointer;
}

.context-ring-inline.is-clickable:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.ring-svg {
  width: 13px;
  height: 13px;
  transform: rotate(-90deg);
  flex-shrink: 0;
}

.ring-track {
  fill: none;
  stroke: var(--erj-border-strong);
  stroke-width: 2.2;
  opacity: 0.55;
}

.ring-fill {
  fill: none;
  stroke: var(--erj-amber);
  stroke-width: 2.2;
  stroke-linecap: round;
  transition: stroke-dashoffset 0.28s var(--erj-ease-spring);
}

.context-ring-inline.is-warn .ring-fill {
  stroke: var(--erj-amber);
}

.context-ring-inline.is-danger .ring-fill {
  stroke: var(--erj-coral);
}
</style>
