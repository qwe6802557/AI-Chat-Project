<template>
  <div :class="['tool-scenario-strip', { 'is-compact': compact }]">
    <span class="scenario-label">{{ compact ? '快捷组合' : '常用场景一键装配' }}</span>
    <div class="scenario-pills">
      <button
        v-for="preset in presets"
        :key="preset.id"
        type="button"
        :data-scenario-id="preset.id"
        :class="['scenario-pill', { 'is-active': isSuiteActive(preset.toolIds) }]"
        :disabled="disabled"
        :title="preset.description"
        @click="emit('toggle-suite', preset.toolIds, preset)"
      >
        <CheckOutlined v-if="isSuiteActive(preset.toolIds)" class="pill-check-icon" />
        <span>{{ compact ? preset.compactLabel : preset.modalLabel }}</span>
      </button>

      <button
        v-if="showReset"
        type="button"
        data-scenario-action="reset-default"
        class="scenario-pill is-ghost"
        :disabled="disabled"
        title="恢复默认推荐组合（深度联网、代码解释器、数学计算器）"
        @click="emit('reset-default')"
      >
        恢复默认推荐
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { CheckOutlined } from '@ant-design/icons-vue'
import {
  TOOL_SCENARIO_PRESETS,
  type ToolScenarioPreset,
} from './toolCatalogConfig'

defineOptions({
  name: 'ToolScenarioStrip',
})

const props = withDefaults(
  defineProps<{
    enabledToolIds: string[]
    compact?: boolean
    showReset?: boolean
    disabled?: boolean
  }>(),
  {
    compact: false,
    showReset: false,
    disabled: false,
  },
)

const emit = defineEmits<{
  'toggle-suite': [toolIds: readonly string[], preset: ToolScenarioPreset]
  'reset-default': []
}>()

const presets = TOOL_SCENARIO_PRESETS

const isSuiteActive = (toolIds: readonly string[]): boolean => {
  return toolIds.length > 0 && toolIds.every((id) => props.enabledToolIds.includes(id))
}
</script>

<style scoped lang="scss">
.tool-scenario-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 12px;
  border-radius: 10px;
  background: var(--erj-canvas, #f8fafc);
  border: 1px solid var(--erj-border, #e2e8f0);

  &.is-compact {
    padding: 6px 9px;
    gap: 8px;
    border-radius: 9px;

    .scenario-label {
      font-size: 11px;
    }

    .scenario-pill {
      height: 24px;
      padding: 0 9px;
      font-size: 11px;
    }
  }
}

.scenario-label {
  font-size: 12px;
  font-weight: 500;
  color: var(--erj-ink-muted, #64748b);
  white-space: nowrap;
  flex-shrink: 0;
}

.scenario-pills {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.scenario-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid var(--erj-border, #e2e8f0);
  background: var(--erj-surface, #ffffff);
  color: var(--erj-ink-secondary, #1e293b);
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: border-color 0.14s ease, background-color 0.14s ease, color 0.14s ease;

  &:hover:not(:disabled) {
    border-color: #93c5fd;
    background: #f8fbff;
    color: var(--erj-accent, #2563eb);
  }

  &.is-active {
    border-color: var(--erj-accent, #2563eb);
    background: var(--erj-accent-soft, #eff6ff);
    color: #1d4ed8;
    font-weight: 600;
  }

  &.is-ghost {
    background: transparent;
    border-color: transparent;
    color: var(--erj-ink-muted, #64748b);

    &:hover:not(:disabled) {
      background: #e2e8f0;
      border-color: transparent;
      color: var(--erj-ink-primary, #0f172a);
    }
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
}

.pill-check-icon {
  font-size: 10px;
}
</style>
