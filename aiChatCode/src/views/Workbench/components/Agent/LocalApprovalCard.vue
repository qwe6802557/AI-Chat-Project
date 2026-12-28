<template>
  <article class="approval-card">
    <div class="approval-head">
      <div class="head-left">
        <span class="approval-dot" aria-hidden="true" />
        <component
          :is="toolIcon"
          :size="13"
          :stroke-width="1.55"
          class="cmd-icon"
        />
        <span class="head-title">{{ step.title }}</span>
        <span v-if="isMcpTool && step.serverName" class="mcp-tag mono-num" :title="`MCP · ${step.serverName}/${step.originalToolName || step.name}`">
          MCP · {{ step.serverName }}/{{ step.originalToolName || step.name }}
        </span>
      </div>

      <div class="approval-actions">
        <button
          type="button"
          class="action-btn reject"
          :disabled="submitting"
          @click="handleDecide('rejected')"
        >
          拒绝
        </button>
        <button
          v-if="step.suggestedAllowRule"
          type="button"
          class="action-btn always"
          :disabled="submitting"
          :title="`允许本次并将规则写入 .erj/permissions.local.json：${step.suggestedAllowRule}`"
          @click="handleAlwaysAllow"
        >
          始终允许 {{ shortSuggestedRuleLabel }}
        </button>
        <button
          type="button"
          class="action-btn approve"
          :disabled="submitting"
          @click="handleDecide('approved')"
        >
          {{ approveLabel }}
        </button>
      </div>
    </div>

    <pre class="well-pre mono-num">{{ previewText }}</pre>

    <label v-if="step.name === 'run_command'" class="trust-checkbox">
      <input v-model="trustReadonly" type="checkbox" />
      <span>本会话自动允许只读检查命令（如 npm test / tsc --noEmit）</span>
    </label>

    <label
      v-else-if="isMcpTool && step.mcpReadOnlyHint && step.serverId"
      class="trust-checkbox"
    >
      <input v-model="trustMcpReadonly" type="checkbox" />
      <span>本会话自动允许 MCP 服务「{{ step.serverName }}」的只读工具</span>
    </label>
  </article>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { FilePenLine, Plug, Terminal } from 'lucide-vue-next'
import type { LocalToolStep } from '../../../../../electron/ipc/protocol'

const props = defineProps<{
  step: LocalToolStep
  submitting?: boolean
}>()

const emit = defineEmits<{
  decide: [
    decision: 'approved' | 'rejected',
    trustReadonly: boolean,
    trustMcpServerId?: string,
    alwaysAllowRule?: string,
  ]
}>()

const trustReadonly = ref(false)
const trustMcpReadonly = ref(false)

watch(
  () => props.step.id,
  () => {
    trustReadonly.value = false
    trustMcpReadonly.value = false
  },
)

const isMcpTool = computed(
  () => props.step.source === 'mcp' || props.step.name.startsWith('mcp__'),
)

const isFileWriteTool = computed(
  () => props.step.name === 'edit_file' || props.step.name === 'write_file',
)

const toolIcon = computed(() => {
  if (isMcpTool.value) return Plug
  if (isFileWriteTool.value) return FilePenLine
  return Terminal
})

const approveLabel = computed(() => {
  if (isFileWriteTool.value) return '允许写入'
  if (isMcpTool.value) return props.step.suggestedAllowRule ? '仅本次允许' : '允许调用'
  return props.step.suggestedAllowRule ? '仅本次允许' : '允许运行'
})

const shortSuggestedRuleLabel = computed(() => {
  const rule = props.step.suggestedAllowRule?.trim() || ''
  if (!rule) return ''
  const match = rule.match(/^[a-z_]+\((.+)\)$/i)
  const inner = (match?.[1] || rule).replace(/^https?:\/\//i, '')
  return inner.length > 22 ? `${inner.slice(0, 21)}…` : inner
})

const handleAlwaysAllow = () => {
  const rule = props.step.suggestedAllowRule?.trim()
  if (!rule) return
  emit('decide', 'approved', false, undefined, rule)
}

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
  if (decision !== 'approved') {
    emit('decide', decision, false)
    return
  }
  if (isMcpTool.value && trustMcpReadonly.value && props.step.serverId) {
    emit('decide', decision, false, props.step.serverId)
    return
  }
  emit('decide', decision, trustReadonly.value)
}
</script>

<style scoped>
.approval-card {
  border-radius: var(--erj-radius-md);
  background: var(--erj-bg-elevated);
  border: 1px solid var(--erj-border-default);
  box-shadow: var(--erj-shadow-subtle);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.approval-head {
  padding: 9px 13px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.head-left {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.approval-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--erj-amber);
  flex-shrink: 0;
}

.cmd-icon {
  color: var(--erj-ink-muted);
  flex-shrink: 0;
}

.head-title {
  font-size: var(--erj-font-size-sm, 12.5px);
  font-weight: 500;
  color: var(--erj-ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mcp-tag {
  font-size: 10.5px;
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-muted);
  white-space: nowrap;
  max-width: 150px;
  overflow: hidden;
  text-overflow: ellipsis;
  flex-shrink: 1;
}

.well-pre {
  margin: 0;
  padding: 8px 13px;
  border-radius: 0;
  border-top: 1px solid var(--erj-border-subtle);
  border-bottom: 1px solid var(--erj-border-subtle);
  border-left: none;
  border-right: none;
  background: var(--erj-bg-well);
  font-size: calc(var(--erj-code-font-size, 14px) - 1.5px);
  line-height: 1.5;
  color: var(--erj-ink-secondary);
  white-space: pre-wrap;
  overflow-wrap: break-word;
  word-break: normal;
  max-height: 108px;
  overflow-y: auto;
}

.well-pre:last-child {
  border-bottom: none;
}

.trust-checkbox {
  padding: 8px 13px 9px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: var(--erj-ink-subtle);
  cursor: pointer;
}

.approval-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.action-btn {
  height: 24px;
  padding: 0 9px;
  border-radius: 6px;
  font-size: 11.5px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  white-space: nowrap;
}

.action-btn.approve {
  border: none;
  background: var(--erj-cta-bg);
  color: var(--erj-cta-ink);
}

.action-btn.approve:hover:not(:disabled) {
  background: var(--erj-cta-hover);
}

.action-btn.always {
  border: 1px solid var(--erj-accent);
  background: var(--erj-surface-subtle);
  color: var(--erj-accent);
  max-width: 190px;
  overflow: hidden;
  text-overflow: ellipsis;
}

.action-btn.always:hover:not(:disabled) {
  background: var(--erj-accent);
  color: #ffffff;
}

.action-btn.reject {
  border: 1px solid var(--erj-border);
  background: transparent;
  color: var(--erj-ink-muted);
}

.action-btn.reject:hover:not(:disabled) {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.action-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
</style>
