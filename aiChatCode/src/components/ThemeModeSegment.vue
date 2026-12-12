<template>
  <div
    :class="['theme-segment', `tip-${tooltipPlacement}`, { 'is-ghost': ghost }]"
    role="radiogroup"
    aria-label="界面主题切换"
  >
    <button
      v-for="item in THEME_OPTIONS"
      :key="item.value"
      type="button"
      role="radio"
      :aria-checked="appearanceStore.themePreference === item.value"
      :aria-label="item.label"
      :class="['theme-seg-btn', { active: appearanceStore.themePreference === item.value }]"
      @click="appearanceStore.setThemePreference(item.value)"
    >
      <component :is="item.icon" :size="13" :stroke-width="1.65" />
      <span class="seg-tooltip">{{ item.label }}</span>
    </button>
  </div>
</template>

<script setup lang="ts">
import { Monitor, Moon, Sun } from 'lucide-vue-next'
import { type ThemePreference, useAppearanceStore } from '@/stores/appearance'

withDefaults(
  defineProps<{
    tooltipPlacement?: 'top' | 'bottom'
    ghost?: boolean
  }>(),
  {
    tooltipPlacement: 'top',
    ghost: false,
  },
)

const appearanceStore = useAppearanceStore()

const THEME_OPTIONS: Array<{
  value: ThemePreference
  label: string
  icon: typeof Monitor
}> = [
  { value: 'system', label: '跟随系统', icon: Monitor },
  { value: 'light', label: '浅色', icon: Sun },
  { value: 'dark', label: '深色', icon: Moon },
]
</script>

<style scoped>
.theme-segment {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: 9999px;
  background: var(--erj-surface-subtle);
  border: 1px solid var(--erj-border);
  flex-shrink: 0;
}

.theme-segment.is-ghost {
  background: transparent;
  border-color: transparent;
  padding: 0;
  gap: 1px;
}

.theme-segment.is-ghost .theme-seg-btn {
  width: 24px;
  height: 24px;
  border-radius: 6px;
}

.theme-segment.is-ghost .theme-seg-btn.active {
  background: var(--erj-pill-active);
  box-shadow: none;
}

.theme-seg-btn {
  position: relative;
  width: 26px;
  height: 22px;
  border: none;
  border-radius: 9999px;
  background: transparent;
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease;
}

.theme-seg-btn:hover {
  color: var(--erj-ink-primary);
}

.theme-seg-btn.active {
  background: var(--erj-surface);
  color: var(--erj-ink-primary);
  box-shadow: var(--erj-shadow-subtle);
}

:root[data-theme='dark'] .theme-seg-btn.active {
  background: var(--erj-pill-active);
  color: #ffffff;
}

.seg-tooltip {
  position: absolute;
  bottom: calc(100% + 7px);
  left: 50%;
  transform: translateX(-50%) translateY(2px);
  padding: 3px 8px;
  border-radius: 7px;
  background: var(--erj-ink-primary);
  color: var(--erj-stage-bg);
  font-size: 11px;
  font-weight: 500;
  white-space: nowrap;
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.14s ease, transform 0.14s ease;
  z-index: 40;
}

:root[data-theme='dark'] .seg-tooltip {
  background: #232326;
  color: #ffffff;
  border: 1px solid #323238;
}

.theme-seg-btn:hover .seg-tooltip,
.theme-seg-btn:focus-visible .seg-tooltip {
  opacity: 1;
  transform: translateX(-50%) translateY(0);
}

.tip-bottom .seg-tooltip {
  bottom: auto;
  top: calc(100% + 7px);
  transform: translateX(-50%) translateY(-2px);
}

.tip-bottom .theme-seg-btn:hover .seg-tooltip,
.tip-bottom .theme-seg-btn:focus-visible .seg-tooltip {
  transform: translateX(-50%) translateY(0);
}
</style>
