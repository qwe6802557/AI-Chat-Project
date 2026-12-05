<template>
  <article
    :class="['tool-card', 'is-pending-approval', `risk-surface-${riskLevel}`, { 'is-expanded': expanded }]"
    :data-approval-id="tool.approvalId || tool.id"
    :data-risk-level="riskLevel"
  >
    <div class="tool-card-header" role="button" tabindex="0" @click="toggleExpanded" @keydown.enter.prevent="toggleExpanded">
      <div class="header-left">
        <span class="tool-icon-badge">
          <component :is="toolIcon" class="tool-icon" />
        </span>
        <span class="tool-name">{{ toolTitle }}</span>
        <span class="status-badge badge-approval">
          <SafetyCertificateOutlined class="status-icon" />
          <span>待审批确认</span>
        </span>
        <span :class="['risk-level-tag', `risk-${riskLevel}`]">
          {{ riskLevel.toUpperCase() }} RISK
        </span>
      </div>

      <div class="header-right">
        <span v-if="shortApprovalRef" class="approval-ref-code" :title="tool.approvalId">
          #{{ shortApprovalRef }}
        </span>
        <DownOutlined :class="['expand-icon', { rotated: expanded }]" />
      </div>
    </div>

    <transition name="expand">
      <div v-if="expanded" class="tool-card-body">
        <div class="approval-panel">
          <!-- 风险说明导语块（浅色画廊高可读语义卡，彻底移除暗黑底拼接） -->
          <div :class="['approval-info', `risk-callout-${riskLevel}`]">
            <div class="approval-meta">
              <SafetyCertificateOutlined class="approval-icon" />
              <span class="approval-title">高危操作授权确认</span>
              <span class="approval-policy-pill">HITL 安全拦截</span>
            </div>
            <p class="approval-desc">
              {{
                tool.riskReason ||
                '检测到该工具调用可能涉及底层命令执行或系统资源访问，需操作者核准后方可执行。'
              }}
            </p>
          </div>

          <!-- 待执行参数 / 源码审查井（浅灰建筑画廊 #F8FAFC 代码井） -->
          <div v-if="hasArgs" class="section-block approval-args-block">
            <div class="section-title">待执行参数审查</div>
            <template v-if="codeArgPreview">
              <div class="code-arg-card">
                <div class="code-arg-header">
                  <span class="code-arg-lang">{{ codeArgPreview.language }}</span>
                  <button
                    type="button"
                    class="code-copy-btn"
                    @click.stop="emit('copy-code', codeArgPreview.code)"
                  >
                    <CheckOutlined v-if="copied" />
                    <CopyOutlined v-else />
                    <span>{{ copied ? '已复制' : '复制代码' }}</span>
                  </button>
                </div>
                <pre class="code-block code-arg-pre"><code>{{ codeArgPreview.code }}</code></pre>
              </div>
              <pre
                v-if="codeArgPreview.extraArgs"
                class="code-block extra-args-block"
              ><code>{{ formatJson(codeArgPreview.extraArgs) }}</code></pre>
            </template>
            <pre v-else class="code-block"><code>{{ formatJson(rawArgs) }}</code></pre>
          </div>

          <!-- 底部裁决动作区 -->
          <div class="approval-actions">
            <div class="action-buttons-group">
              <button
                type="button"
                class="stitch-btn stitch-btn-approve"
                :disabled="Boolean(decidingAction)"
                @click.stop="emit('decide', 'approved')"
              >
                <LoadingOutlined v-if="decidingAction === 'approved'" spin />
                <CheckOutlined v-else />
                <span>放行执行</span>
              </button>
              <button
                type="button"
                class="stitch-btn stitch-btn-reject"
                :disabled="Boolean(decidingAction)"
                @click.stop="emit('decide', 'rejected')"
              >
                <LoadingOutlined v-if="decidingAction === 'rejected'" spin />
                <CloseOutlined v-else />
                <span>终止调用</span>
              </button>
            </div>
            <span class="approval-audit-note">裁决即时生效 · 全链路写入 Trace</span>
          </div>
        </div>
      </div>
    </transition>
  </article>
</template>

<script setup lang="ts">
import { computed, ref, type Component } from 'vue'
import {
  CheckOutlined,
  CloseOutlined,
  CopyOutlined,
  DownOutlined,
  LoadingOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons-vue'
import type { ToolCallItem } from '@/interface/chat'

export interface ApprovalCodeArgPreview {
  language: string
  code: string
  extraArgs: Record<string, unknown> | null
}

defineOptions({
  name: 'ToolApprovalCard',
})

const props = withDefaults(
  defineProps<{
    tool: ToolCallItem
    toolTitle: string
    toolIcon: Component
    codeArgPreview?: ApprovalCodeArgPreview | null
    rawArgs?: unknown
    hasArgs?: boolean
    copied?: boolean
    decidingAction?: 'approved' | 'rejected' | null
  }>(),
  {
    codeArgPreview: null,
    rawArgs: null,
    hasArgs: false,
    copied: false,
    decidingAction: null,
  },
)

const emit = defineEmits<{
  decide: [decision: 'approved' | 'rejected']
  'copy-code': [code: string]
}>()

const expanded = ref(true)

const toggleExpanded = () => {
  expanded.value = !expanded.value
}

const riskLevel = computed<'high' | 'medium' | 'low'>(() => {
  const level = (props.tool.riskLevel || 'high').toLowerCase()
  if (level === 'medium' || level === 'low') return level
  return 'high'
})

const shortApprovalRef = computed(() => {
  const id = (props.tool.approvalId || '').trim()
  if (!id) return ''
  return id.length > 10 ? id.slice(-8) : id
})

const formatJson = (val: unknown): string => {
  if (typeof val === 'string') return val
  try {
    return JSON.stringify(val, null, 2)
  } catch {
    return String(val)
  }
}
</script>

<style scoped lang="scss">
.tool-card.is-pending-approval {
  position: relative;
  border-radius: var(--erj-radius-lg, 12px);
  background: var(--erj-surface, #ffffff);
  border: 1px solid #fecaca;
  border-left: 3px solid var(--erj-coral, #ef4444);
  box-shadow: 0 4px 16px -6px rgba(239, 68, 68, 0.14);
  overflow: hidden;
  transition: border-color 0.16s ease, box-shadow 0.16s ease;
  font-family: var(--erj-font-body);

  &.risk-surface-medium {
    border-color: #fde68a;
    border-left-color: var(--erj-amber, #d97706);
    box-shadow: 0 4px 16px -6px rgba(217, 119, 6, 0.14);
  }

  &.risk-surface-low {
    border-color: var(--erj-accent-border, #bfdbfe);
    border-left-color: var(--erj-accent, #2563eb);
    box-shadow: 0 4px 16px -6px rgba(37, 99, 235, 0.12);
  }
}

.tool-card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 14px;
  background: #fef2f2;
  cursor: pointer;
  user-select: none;
  transition: background-color 0.15s ease;

  &:hover {
    background: #fee2e2;
  }

  .risk-surface-medium & {
    background: #fffbeb;

    &:hover {
      background: #fef3c7;
    }
  }

  .risk-surface-low & {
    background: var(--erj-accent-soft, #eff6ff);

    &:hover {
      background: #dbeafe;
    }
  }
}

.header-left {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  min-width: 0;
}

.tool-icon-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: 6px;
  background: var(--erj-surface, #ffffff);
  border: 1px solid #fecaca;
  color: #dc2626;
  font-size: 13px;
  flex-shrink: 0;

  .risk-surface-medium & {
    border-color: #fde68a;
    color: #b45309;
  }

  .risk-surface-low & {
    border-color: var(--erj-accent-border, #bfdbfe);
    color: var(--erj-accent, #2563eb);
  }
}

.tool-name {
  font-family: var(--erj-font-mono);
  font-size: 12.5px;
  font-weight: 700;
  color: var(--erj-ink-primary, #0f172a);
}

.status-badge.badge-approval {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 999px;
  color: #b91c1c;
  background: var(--erj-surface, #ffffff);
  border: 1px solid #fca5a5;

  .risk-surface-medium & {
    color: #b45309;
    border-color: #fcd34d;
  }

  .risk-surface-low & {
    color: var(--erj-accent, #2563eb);
    border-color: #93c5fd;
  }

  .status-icon {
    font-size: 11px;
  }
}

.risk-level-tag {
  font-family: var(--erj-font-mono);
  font-size: 10px;
  font-weight: 700;
  padding: 2px 7px;
  border-radius: 4px;
  letter-spacing: 0.05em;

  &.risk-high {
    background: #fee2e2;
    color: #b91c1c;
    border: 1px solid #fca5a5;
  }

  &.risk-medium {
    background: #fef3c7;
    color: #b45309;
    border: 1px solid #fcd34d;
  }

  &.risk-low {
    background: #dbeafe;
    color: #1d4ed8;
    border: 1px solid #93c5fd;
  }
}

.header-right {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.approval-ref-code {
  font-family: var(--erj-font-mono);
  font-size: 10.5px;
  color: var(--erj-ink-muted, #64748b);
  background: var(--erj-surface, #ffffff);
  border: 1px solid var(--erj-border, #e2e8f0);
  padding: 1px 6px;
  border-radius: 4px;
}

.expand-icon {
  font-size: 10px;
  color: var(--erj-ink-muted, #64748b);
  transition: transform 0.2s ease;

  &.rotated {
    transform: rotate(180deg);
  }
}

.tool-card-body {
  padding: 14px;
  border-top: 1px solid var(--erj-border, #e2e8f0);
  background: var(--erj-surface, #ffffff);
}

.approval-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.approval-info {
  padding: 10px 12px;
  border-radius: var(--erj-radius-md, 8px);
  background: var(--erj-canvas, #f8fafc);
  border: 1px solid var(--erj-border, #e2e8f0);

  &.risk-callout-high {
    background: #fffafa;
    border-color: #fee2e2;
  }

  &.risk-callout-medium {
    background: #fffdf5;
    border-color: #fef3c7;
  }

  .approval-meta {
    display: flex;
    align-items: center;
    gap: 7px;
    margin-bottom: 5px;
    flex-wrap: wrap;
  }

  .approval-icon {
    font-size: 14px;
    color: #dc2626;

    .risk-callout-medium & {
      color: #d97706;
    }

    .risk-callout-low & {
      color: var(--erj-accent, #2563eb);
    }
  }

  .approval-title {
    font-family: var(--erj-font-display);
    font-size: 13px;
    font-weight: 700;
    color: var(--erj-ink-primary, #0f172a);
    letter-spacing: -0.01em;
  }

  .approval-policy-pill {
    font-family: var(--erj-font-mono);
    font-size: 10px;
    font-weight: 600;
    color: var(--erj-ink-muted, #64748b);
    background: var(--erj-surface, #ffffff);
    border: 1px solid var(--erj-border, #e2e8f0);
    padding: 1px 6px;
    border-radius: 4px;
  }

  .approval-desc {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.55;
    color: var(--erj-ink-secondary, #334155);
  }
}

.section-block {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.section-title {
  font-size: 11px;
  font-weight: 600;
  color: var(--erj-ink-muted, #64748b);
  text-transform: uppercase;
  letter-spacing: 0.05em;
}

.code-arg-card {
  border-radius: var(--erj-radius-md, 8px);
  overflow: hidden;
  border: 1px solid var(--erj-border, #e2e8f0);
  background: var(--erj-canvas, #f8fafc);

  .code-arg-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 6px 10px;
    background: var(--erj-surface-subtle, #f1f5f9);
    border-bottom: 1px solid var(--erj-border, #e2e8f0);

    .code-arg-lang {
      font-family: var(--erj-font-mono);
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.05em;
      color: var(--erj-ink-secondary, #334155);
    }

    .code-copy-btn {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 8px;
      border-radius: 4px;
      border: 1px solid var(--erj-border, #e2e8f0);
      background: var(--erj-surface, #ffffff);
      color: var(--erj-ink-secondary, #334155);
      font-size: 11px;
      cursor: pointer;
      transition: all 0.15s ease;

      &:hover {
        border-color: var(--erj-accent-border, #bfdbfe);
        color: var(--erj-accent, #2563eb);
        background: var(--erj-accent-soft, #eff6ff);
      }
    }
  }

  .code-arg-pre {
    border: none;
    border-radius: 0;
    white-space: pre;
    word-break: normal;
    overflow-x: auto;
  }
}

.extra-args-block {
  margin-top: 2px;
}

.code-block {
  margin: 0;
  padding: 10px 12px;
  background: var(--erj-canvas, #f8fafc);
  color: var(--erj-ink-primary, #0f172a);
  border: 1px solid var(--erj-border, #e2e8f0);
  border-radius: var(--erj-radius-md, 8px);
  font-family: var(--erj-font-mono);
  font-size: 11.5px;
  line-height: 1.55;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 220px;
  scrollbar-width: thin;
  scrollbar-color: #cbd5e1 transparent;

  &::-webkit-scrollbar {
    width: 4px;
    height: 4px;
  }

  &::-webkit-scrollbar-thumb {
    background: #cbd5e1;
    border-radius: 999px;
  }
}

.approval-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding-top: 12px;
  border-top: 1px solid var(--erj-border, #e2e8f0);
}

.action-buttons-group {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.approval-audit-note {
  font-family: var(--erj-font-mono);
  font-size: 10.5px;
  color: var(--erj-ink-subtle, #94a3b8);
}

.stitch-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 14px;
  border-radius: var(--erj-radius-sm, 6px);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  border: 1px solid transparent;
  transition: all 0.15s ease;
  user-select: none;

  &:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  &.stitch-btn-approve {
    background: var(--erj-accent, #2563eb);
    border-color: var(--erj-accent, #2563eb);
    color: var(--erj-surface, #ffffff);

    &:hover:not(:disabled) {
      background: var(--erj-accent-hover, #1d4ed8);
      border-color: var(--erj-accent-hover, #1d4ed8);
    }
  }

  &.stitch-btn-reject {
    background: var(--erj-surface, #ffffff);
    color: #dc2626;
    border-color: #fecaca;

    &:hover:not(:disabled) {
      background: #fef2f2;
      border-color: #f87171;
      color: #b91c1c;
    }
  }
}

.expand-enter-active,
.expand-leave-active {
  transition: all 0.2s ease-out;
  max-height: 600px;
  opacity: 1;
  overflow: hidden;
}

.expand-enter-from,
.expand-leave-to {
  max-height: 0;
  opacity: 0;
  padding-top: 0;
  padding-bottom: 0;
  overflow: hidden;
}
</style>
