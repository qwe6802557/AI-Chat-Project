<template>
  <article class="plan-card" :class="`plan-${plan.status}`">
    <div class="plan-head">
      <div class="plan-head-left">
        <Compass :size="13.5" :stroke-width="1.6" class="plan-icon" />
        <span class="plan-title">{{ plan.summary }}</span>
      </div>
      <span class="plan-meta mono-num">
        {{ plan.steps.length }} 步
        <template v-if="plan.targetFiles.length > 0">
          · {{ plan.targetFiles.length }} 文件
        </template>
      </span>
    </div>

    <ol class="plan-steps">
      <li
        v-for="(stepText, idx) in plan.steps"
        :key="`${idx}-${stepText}`"
        class="plan-step-row"
      >
        <span class="step-idx mono-num">{{ String(idx + 1).padStart(2, '0') }}</span>
        <span class="step-text">{{ stepText }}</span>
      </li>
    </ol>

    <div v-if="plan.targetFiles.length > 0" class="plan-files">
      <button
        v-for="file in plan.targetFiles"
        :key="file"
        type="button"
        class="file-pill mono-num"
        :title="`打开 ${file}`"
        @click="emit('open-file', file)"
      >
        <FileCode2 :size="11" :stroke-width="1.55" />
        <span>{{ shortFileName(file) }}</span>
      </button>
    </div>

    <div v-if="plan.verificationCommand" class="plan-verify mono-num" :title="plan.verificationCommand">
      <Terminal :size="11" :stroke-width="1.55" class="verify-icon" />
      <span class="verify-cmd">{{ plan.verificationCommand }}</span>
    </div>

    <div class="plan-footer">
      <div class="executor-row">
        <span class="exec-label">执行模型</span>
        <ErjPopover
          v-if="plan.status === 'pending' && modelOptions.length > 0"
          placement="top-start"
          :min-width="196"
          :max-height="260"
        >
          <template #trigger>
            <button type="button" class="exec-model-btn mono-num">
              <span>{{ activeExecutorLabel }}</span>
              <ChevronDown :size="11" :stroke-width="1.5" />
            </button>
          </template>
          <button
            v-for="m in modelOptions"
            :key="m.value"
            type="button"
            :class="['erj-pop-item', { 'is-active': effectiveExecutorId === m.value }]"
            role="menuitem"
            @click="selectedExecutorId = m.value"
          >
            <span class="erj-pop-row erj-pop-row-full">
              <span class="erj-pop-title">{{ m.label }}</span>
              <Check
                v-if="effectiveExecutorId === m.value"
                :size="12.5"
                :stroke-width="1.5"
                class="erj-pop-check"
              />
            </span>
          </button>
        </ErjPopover>
        <span v-else class="exec-model-static mono-num">{{ activeExecutorLabel }}</span>
      </div>

      <div class="plan-actions">
        <template v-if="plan.status === 'pending'">
          <button
            type="button"
            class="plan-btn ghost"
            :disabled="disabled"
            @click="emit('revise', plan)"
          >
            补充修订
          </button>
          <button
            type="button"
            class="plan-btn primary"
            :disabled="disabled"
            @click="emit('approve', selectedExecutorId || undefined)"
          >
            批准并执行
          </button>
        </template>
        <span v-else-if="plan.status === 'executing'" class="plan-state-text">
          已转入 Agent 执行中...
        </span>
        <span v-else class="plan-state-text done">
          <Check :size="12" :stroke-width="1.8" />
          <span>已执行完成</span>
        </span>
      </div>
    </div>
  </article>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { Check, ChevronDown, Compass, FileCode2, Terminal } from 'lucide-vue-next'
import ErjPopover from '@/components/ErjPopover.vue'
import type { ProposedExecutionPlan } from '../../../../../electron/ipc/protocol'

export interface PlanModelOption {
  label: string
  value: string
}

const props = withDefaults(
  defineProps<{
    plan: ProposedExecutionPlan
    executorModelId?: string
    modelOptions?: PlanModelOption[]
    disabled?: boolean
  }>(),
  {
    executorModelId: '',
    modelOptions: () => [],
    disabled: false,
  },
)

const emit = defineEmits<{
  approve: [executorModelId?: string]
  revise: [plan: ProposedExecutionPlan]
  'open-file': [relativePath: string]
}>()

const selectedExecutorId = ref('')

const effectiveExecutorId = computed(
  () => selectedExecutorId.value || props.executorModelId,
)

const activeExecutorLabel = computed(() => {
  const hit = props.modelOptions.find((m) => m.value === effectiveExecutorId.value)
  return hit?.label || effectiveExecutorId.value || '默认模型'
})

const shortFileName = (relPath: string): string => {
  const parts = relPath.replace(/\\/g, '/').split('/')
  return parts.length > 2 ? `${parts[parts.length - 2]}/${parts[parts.length - 1]}` : relPath
}
</script>

<style scoped>
.plan-card {
  position: relative;
  overflow: hidden;
  margin-top: 2px;
  padding: 11px 14px 10px 15px;
  border-radius: var(--erj-radius-md);
  background: var(--erj-bg-elevated);
  border: 1px solid var(--erj-border-default);
  box-shadow: var(--erj-shadow-subtle);
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.plan-card::before {
  content: '';
  position: absolute;
  inset: 0 auto 0 0;
  width: 3px;
  background: var(--erj-accent);
}

.plan-card.plan-completed::before {
  background: var(--erj-mint);
}

.plan-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.plan-head-left {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.plan-icon {
  color: var(--erj-accent);
  flex-shrink: 0;
}

.plan-title {
  font-size: var(--erj-font-size-sm, 12.5px);
  font-weight: 600;
  color: var(--erj-ink-primary);
  line-height: 1.4;
}

.plan-meta {
  font-size: 11px;
  color: var(--erj-ink-subtle);
  white-space: nowrap;
  flex-shrink: 0;
}

.plan-steps {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.plan-step-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-size: var(--erj-font-size-sm, 12.5px);
  line-height: 1.5;
  color: var(--erj-ink-secondary);
}

.step-idx {
  font-size: 11px;
  color: var(--erj-ink-subtle);
  padding-top: 2px;
  flex-shrink: 0;
}

.step-text {
  min-width: 0;
  overflow-wrap: break-word;
}

.plan-files {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.file-pill {
  height: 22px;
  padding: 0 7px;
  border-radius: 6px;
  border: 1px solid var(--erj-border-hairline);
  background: var(--erj-surface-code);
  color: var(--erj-ink-secondary);
  font-size: 11px;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  transition: border-color 0.14s ease, color 0.14s ease;
}

.file-pill:hover {
  border-color: var(--erj-border);
  color: var(--erj-ink-primary);
}

.plan-verify {
  padding: 5px 8px;
  border-radius: 6px;
  background: var(--erj-surface-code);
  border: 1px solid var(--erj-border-hairline);
  color: var(--erj-ink-muted);
  font-size: 11px;
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.verify-icon {
  flex-shrink: 0;
}

.verify-cmd {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.plan-footer {
  padding-top: 7px;
  border-top: 1px solid var(--erj-border-hairline);
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 10px;
}

.executor-row {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.exec-label {
  font-size: 11px;
  color: var(--erj-ink-subtle);
  white-space: nowrap;
}

.exec-model-btn,
.exec-model-static {
  height: 22px;
  padding: 0 7px;
  border-radius: 6px;
  font-size: 11px;
  color: var(--erj-ink-secondary);
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}

.exec-model-btn {
  border: 1px solid var(--erj-border-hairline);
  background: transparent;
  cursor: pointer;
  max-width: 156px;
  overflow: hidden;
}

.exec-model-btn > span {
  overflow: hidden;
  text-overflow: ellipsis;
}

.exec-model-btn:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.plan-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.plan-btn {
  height: 24px;
  padding: 0 10px;
  border-radius: 6px;
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: transform 0.12s ease, opacity 0.12s ease, background-color 0.12s ease;
}

.plan-btn:active:not(:disabled) {
  transform: translateY(1px);
}

.plan-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.plan-btn.ghost {
  border: 1px solid var(--erj-border);
  background: transparent;
  color: var(--erj-ink-secondary);
}

.plan-btn.ghost:hover:not(:disabled) {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.plan-btn.primary {
  border: none;
  background: var(--erj-accent);
  color: var(--erj-on-accent);
}

.plan-btn.primary:hover:not(:disabled) {
  background: var(--erj-accent-hover);
}

.plan-state-text {
  font-size: 11.5px;
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.plan-state-text.done {
  color: var(--erj-mint);
}
</style>
