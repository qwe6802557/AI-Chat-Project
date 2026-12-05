<template>
  <div :class="['tool-timeline', { 'is-embedded': embedded }]">
    <div
      v-for="tool in tools"
      :key="tool.id"
      :class="[
        'tool-step',
        `status-${getToolStatus(tool)}`,
        { 'is-step-expanded': isStepExpanded(tool.id) },
      ]"
    >
      <button
        type="button"
        class="tool-step-row"
        :aria-expanded="isStepExpanded(tool.id)"
        @click="emit('toggle-step', tool.id)"
      >
        <span class="step-left">
          <span class="step-dot">
            <LoadingOutlined v-if="isRunningTool(tool)" spin />
            <CloseCircleFilled v-else-if="isFailedTool(tool) || isRejectedTool(tool)" />
            <component :is="getToolIcon(tool.name)" v-else />
          </span>
          <span class="step-action">{{ getStepActionVerb(tool) }}</span>
          <span
            v-if="getToolArgSummary(tool)"
            class="step-summary"
            :title="getToolArgSummary(tool) || undefined"
          >
            {{ getToolArgSummary(tool) }}
          </span>
        </span>

        <span class="step-right">
          <span
            v-if="getToolStatus(tool) !== 'completed'"
            :class="['step-status-text', `is-${getToolStatus(tool)}`]"
          >
            {{ getToolStatusLabel(tool) }}
          </span>
          <span v-if="getToolDurationMs(tool) !== null" class="step-duration">
            {{ formatToolDuration(getToolDurationMs(tool)!) }}
          </span>
          <DownOutlined :class="['step-chevron', { rotated: isStepExpanded(tool.id) }]" />
        </span>
      </button>

      <!-- 三级渐进披露：点击具体步骤展开参数与输出 -->
      <div v-if="isStepExpanded(tool.id)" class="tool-step-detail">
        <div v-if="hasArgs(tool)" class="section-block">
          <div class="section-title">调用参数</div>
          <template v-if="getCodeArgPreview(tool)">
            <div class="code-arg-card">
              <div class="code-arg-header">
                <span class="code-arg-lang">{{ getCodeArgPreview(tool)!.language }}</span>
                <button
                  type="button"
                  class="code-copy-btn"
                  @click.stop="emit('copy-code', tool.id, getCodeArgPreview(tool)!.code)"
                >
                  <CheckOutlined v-if="copiedToolId === tool.id" />
                  <CopyOutlined v-else />
                  <span>{{ copiedToolId === tool.id ? '已复制' : '复制代码' }}</span>
                </button>
              </div>
              <pre class="code-block code-arg-pre"><code>{{ getCodeArgPreview(tool)!.code }}</code></pre>
            </div>
            <pre
              v-if="getCodeArgPreview(tool)!.extraArgs"
              class="code-block extra-args-block"
            ><code>{{ formatJson(getCodeArgPreview(tool)!.extraArgs) }}</code></pre>
          </template>
          <pre v-else class="code-block"><code>{{ formatJson(getToolArgs(tool)) }}</code></pre>
        </div>

        <div class="section-block">
          <div class="section-title">执行输出</div>
          <div v-if="isRunningTool(tool)" class="running-indicator">
            <LoadingOutlined spin />
            <span>正在等待外部工具执行返回...</span>
          </div>
          <div v-else-if="getErrorMessage(tool)" class="error-text">
            {{ getErrorMessage(tool) }}
          </div>
          <pre
            v-else-if="hasOutput(tool)"
            class="code-block output-block"
          ><code>{{ formatOutput(tool) }}</code></pre>
          <div v-else class="empty-output">(无返回值)</div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { Component } from 'vue'
import {
  CheckOutlined,
  CloseCircleFilled,
  CopyOutlined,
  DownOutlined,
  LoadingOutlined,
} from '@ant-design/icons-vue'
import type { ToolCallItem } from '@/interface/chat'
import {
  formatToolDuration,
  getStepActionVerb,
  getToolArgs,
  getToolArgSummary,
  getToolDurationMs,
  getToolStatus,
  getToolStatusLabel,
  isFailedTool,
  isRejectedTool,
  isRunningTool,
} from '../../utils/toolCallSummary'
import type { ApprovalCodeArgPreview } from './ToolApprovalCard.vue'

defineOptions({
  name: 'ToolStepTimeline',
})

const props = withDefaults(
  defineProps<{
    tools: ToolCallItem[]
    expandedMap: Record<string, boolean>
    copiedToolId: string | null
    getToolIcon: (name: string) => Component
    getCodeArgPreview: (tool: ToolCallItem) => ApprovalCodeArgPreview | null
    hasArgs: (tool: ToolCallItem) => boolean
    embedded?: boolean
  }>(),
  {
    embedded: false,
  },
)

const emit = defineEmits<{
  'toggle-step': [toolId: string]
  'copy-code': [toolId: string, code: string]
}>()

const isStepExpanded = (id: string): boolean => Boolean(props.expandedMap[id])

const getErrorMessage = (tool: ToolCallItem): string | null => {
  if (tool.result && typeof tool.result === 'object') {
    if (tool.result.error) return String(tool.result.error)
    if (tool.result.status === 'error' && tool.result.message) return String(tool.result.message)
  }
  if (isRejectedTool(tool)) {
    return '该操作未通过操作者安全核准，已被就地终止'
  }
  if (isFailedTool(tool)) {
    return '工具执行未成功返回结果'
  }
  return null
}

const hasOutput = (tool: ToolCallItem): boolean => {
  return tool.result !== undefined && tool.result !== null
}

const formatJson = (val: unknown): string => {
  if (typeof val === 'string') return val
  try {
    return JSON.stringify(val, null, 2)
  } catch {
    return String(val)
  }
}

const formatOutput = (tool: ToolCallItem): string => {
  const res = tool.result
  if (res && typeof res === 'object') {
    if (res.rawOutput) return String(res.rawOutput)
    if (res.output !== undefined) return formatJson(res.output)
  }
  return formatJson(res)
}
</script>

<style scoped lang="scss">
.tool-timeline {
  border-top: 1px solid var(--erj-border);
  padding: 6px 8px;
  display: flex;
  flex-direction: column;
  gap: 2px;

  &.is-embedded {
    border-top: none;
    padding: 0;
  }
}

.tool-step {
  position: relative;
  border-radius: 7px;
  transition: background-color 0.15s ease;

  &.is-step-expanded {
    background: var(--erj-surface-subtle);
  }
}

.tool-step-row {
  width: 100%;
  min-height: 30px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 4px 8px;
  border: none;
  border-radius: 7px;
  background: transparent;
  cursor: pointer;
  text-align: left;
  transition: background-color 0.15s ease;

  &:hover {
    background: #f1f5f9;
  }
}

.step-left {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  flex: 1;
}

.step-dot {
  width: 16px;
  height: 16px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  font-size: 12px;
  color: var(--erj-ink-muted);

  .status-calling &,
  .status-executing & {
    color: var(--erj-accent);
  }

  .status-failed & {
    color: var(--erj-error);
  }

  .status-rejected & {
    color: var(--erj-ink-subtle);
  }
}

.step-action {
  font-size: 12px;
  font-weight: 600;
  color: var(--erj-ink-primary);
  white-space: nowrap;
  flex-shrink: 0;
}

.step-summary {
  font-size: 12px;
  color: var(--erj-ink-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

.step-right {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.step-status-text {
  font-size: 11px;
  font-weight: 500;
  white-space: nowrap;

  &.is-calling,
  &.is-executing {
    color: var(--erj-accent);
  }

  &.is-failed {
    color: var(--erj-error);
  }

  &.is-rejected {
    color: var(--erj-ink-muted);
  }
}

.step-duration {
  font-family: var(--erj-font-mono);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--erj-ink-muted);
  white-space: nowrap;
}

.step-chevron {
  font-size: 9px;
  color: var(--erj-ink-subtle);
  transition: transform 0.18s ease;

  &.rotated {
    transform: rotate(180deg);
  }
}

/* 三级单步详情 */
.tool-step-detail {
  padding: 6px 10px 10px 30px;
}

/* 浅色建筑画廊 #F8FAFC 代码井 */
.section-block {
  margin-bottom: 8px;

  &:last-child {
    margin-bottom: 0;
  }

  .section-title {
    font-size: 11px;
    font-weight: 600;
    color: var(--erj-ink-muted);
    margin-bottom: 4px;
    text-transform: uppercase;
    letter-spacing: 0.5px;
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
      padding: 5px 10px;
      background: var(--erj-surface-subtle, #f1f5f9);
      border-bottom: 1px solid var(--erj-border, #e2e8f0);

      .code-arg-lang {
        font-family: var(--erj-font-mono);
        font-size: 10.5px;
        font-weight: 700;
        letter-spacing: 0.04em;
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
          background: var(--erj-accent-soft, #eff6ff);
          color: var(--erj-accent, #2563eb);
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
    margin-top: 6px;
  }

  .code-block {
    margin: 0;
    padding: 8px 10px;
    background: var(--erj-canvas, #f8fafc);
    color: var(--erj-ink-primary, #0f172a);
    border: 1px solid var(--erj-border, #e2e8f0);
    border-radius: var(--erj-radius-md, 8px);
    font-family: var(--erj-font-mono);
    font-size: 11.5px;
    line-height: 1.5;
    overflow: auto;
    white-space: pre-wrap;
    word-break: break-word;
    max-height: 240px;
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

  .running-indicator {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 10px;
    background: var(--erj-accent-soft);
    color: var(--erj-accent);
    border-radius: 6px;
    font-size: 12px;
  }

  .error-text {
    padding: 8px 10px;
    background: var(--erj-coral-soft);
    color: var(--erj-error);
    border-radius: 6px;
    font-size: 12px;
  }

  .empty-output {
    font-size: 11px;
    color: var(--erj-ink-subtle);
    font-style: italic;
    padding: 4px 0;
  }
}
</style>
