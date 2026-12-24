<template>
  <div
    :class="[
      'dag-node-card',
      `node-type-${type}`,
      `runtime-${runtimeStatus || 'idle'}`,
      { 'is-selected': selected },
    ]"
    :style="nodeThemeVars"
  >
    <Handle
      v-if="type !== 'start'"
      type="target"
      :position="Position.Left"
      class="dag-handle target-handle"
    />

    <div class="node-shell">
      <div class="node-top-ribbon" />

      <div class="node-cap-header">
        <div class="cap-left">
          <component :is="meta.icon" :size="13" :stroke-width="2" class="cap-icon" />
          <span class="cap-label">{{ meta.label }}</span>
        </div>
        <div v-if="runtimeStatus" class="cap-right">
          <span :class="['runtime-dot', runtimeStatus]" :title="statusLabel" />
        </div>
      </div>

      <div class="node-body">
        <div class="node-title" :title="data?.label || meta.defaultLabel">
          {{ data?.label || meta.defaultLabel }}
        </div>

        <div v-if="subtitleText" class="node-subtitle" :title="data?.description || subtitleText">
          {{ subtitleText }}
        </div>

        <div v-if="type === 'condition'" class="condition-branches-preview">
          <div
            v-for="rule in conditionRules"
            :key="rule.id"
            class="branch-row"
          >
            <span class="branch-pill">{{ rule.label || rule.id }}</span>
            <Handle
              :id="rule.id"
              type="source"
              :position="Position.Right"
              class="dag-handle branch-handle"
            />
          </div>
          <div class="branch-row is-else">
            <span class="branch-pill">默认 Else</span>
            <Handle
              id="else"
              type="source"
              :position="Position.Right"
              class="dag-handle branch-handle"
            />
          </div>
        </div>
      </div>

      <div class="node-footer-slot">
        <span class="output-var-pill">{{ outputVarName }}</span>
        <div v-if="durationMs !== undefined || errorText" class="node-telemetry-inline">
          <span v-if="durationMs !== undefined" class="telemetry-ms">{{ durationMs }} ms</span>
          <span v-if="errorText" class="telemetry-err" :title="errorText">执行异常</span>
        </div>
      </div>
    </div>

    <Handle
      v-if="type !== 'end' && type !== 'condition'"
      type="source"
      :position="Position.Right"
      class="dag-handle source-handle"
    />
  </div>
</template>

<script setup lang="ts">
import { Handle, Position } from '@vue-flow/core'
import { useDagNodeCard, type DagNodeCardProps } from './DagNodeCard'

defineOptions({
  name: 'DagNodeCard',
})

const props = defineProps<DagNodeCardProps>()

const {
  runtimeStatus,
  durationMs,
  errorText,
  statusLabel,
  meta,
  nodeThemeVars,
  outputVarName,
  conditionRules,
  subtitleText,
} = useDagNodeCard(props)
</script>

<style scoped lang="scss" src="./DagNodeCard.scss"></style>
