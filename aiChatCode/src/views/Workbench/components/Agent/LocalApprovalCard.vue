<template>
  <article :class="['approval-card', `risk-${riskLevel}`]">
    <div class="approval-head">
      <div class="head-left">
        <ShieldAlert :size="15" :stroke-width="1.7" class="shield-icon" />
        <span class="head-title">{{ step.title }} · 需人工授权</span>
        <span :class="['risk-pill', 'mono-num', `pill-${riskLevel}`]">
          {{ riskLevel.toUpperCase() }} RISK
        </span>
      </div>
      <span class="policy-tag">HITL 安全拦截</span>
    </div>

    <p class="approval-reason">
      {{ step.riskReason || '检测到该本地工具操作涉及系统命令或文件变更，请核对参数后裁决。' }}
    </p>

    <div class="code-well">
      <div class="well-label mono-num">{{ step.name }}</div>
      <pre class="well-pre mono-num">{{ previewText }}</pre>
    </div>

    <label v-if="step.name === 'run_command'" class="trust-checkbox">
      <input v-model="trustReadonly" type="checkbox" />
      <span>本会话自动信任只读测试/检查类命令（如 npm test / tsc --noEmit）</span>
    </label>

    <div class="approval-actions">
      <button
        type="button"
        class="action-btn approve"
        :disabled="submitting"
        @click="handleDecide('approved')"
      >
        <Check :size="14" :stroke-width="1.8" />
        <span>放行执行</span>
      </button>
      <button
        type="button"
        class="action-btn reject"
        :disabled="submitting"
        @click="handleDecide('rejected')"
      >
        <X :size="14" :stroke-width="1.8" />
        <span>终止调用</span>
      </button>
    </div>
  </article>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { Check, ShieldAlert, X } from 'lucide-vue-next'
import type { LocalToolStep } from '../../../../../electron/ipc/protocol'

const props = defineProps<{
  step: LocalToolStep
  submitting?: boolean
}>()

const emit = defineEmits<{
  decide: [decision: 'approved' | 'rejected', trustReadonly: boolean]
}>()

const trustReadonly = ref(false)

const riskLevel = computed(() => props.step.riskLevel || 'high')

const previewText = computed(() => {
  if (props.step.name === 'run_command' && typeof props.step.args.command === 'string') {
    return props.step.args.command
  }
  try {
    return JSON.stringify(props.step.args, null, 2)
  } catch {
    return String(props.step.args)
  }
})

const handleDecide = (decision: 'approved' | 'rejected') => {
  emit('decide', decision, trustReadonly.value)
}
</script>

<style scoped>
.approval-card {
  padding: 11px 13px;
  border-radius: 11px;
  background: var(--erj-bento-card-bg);
  border: 1px solid var(--erj-border);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.approval-card.risk-medium {
  border-color: var(--erj-border);
}

.approval-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 8px;
}

.head-left {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.shield-icon {
  color: var(--erj-coral);
}

.risk-medium .shield-icon {
  color: var(--erj-amber);
}

.head-title {
  font-size: 12.5px;
  font-weight: 700;
  color: var(--erj-ink-primary);
}

.risk-pill {
  font-size: 10px;
  font-weight: 600;
  padding: 0 5px;
  border-radius: 4px;
}

.pill-high,
.pill-critical {
  background: transparent;
  color: var(--erj-coral);
}

.pill-medium {
  background: transparent;
  color: var(--erj-amber);
}

.policy-tag {
  font-size: 10.5px;
  color: var(--erj-ink-muted);
}

.approval-reason {
  margin: 0;
  font-size: 12px;
  color: var(--erj-ink-secondary);
  line-height: 1.5;
}

.code-well {
  border-radius: 8px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface-code);
  overflow: hidden;
}

.well-label {
  padding: 4px 10px;
  font-size: 10.5px;
  color: var(--erj-ink-muted);
  border-bottom: 1px solid var(--erj-border-hairline);
}

.well-pre {
  margin: 0;
  padding: 8px 10px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--erj-ink-primary);
  white-space: pre-wrap;
  overflow-wrap: break-word;
  word-break: normal;
  max-height: 120px;
  overflow-y: auto;
}

.trust-checkbox {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: var(--erj-ink-muted);
  cursor: pointer;
}

.approval-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.action-btn {
  height: 28px;
  padding: 0 11px;
  border-radius: 7px;
  font-size: 12px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
}

.action-btn.approve {
  border: none;
  background: var(--erj-accent);
  color: #ffffff;
}

.action-btn.reject {
  border: 1px solid var(--erj-border);
  background: transparent;
  color: var(--erj-ink-secondary);
}

.action-btn.reject:hover {
  color: var(--erj-coral);
  border-color: var(--erj-coral-border);
}

.action-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
</style>
