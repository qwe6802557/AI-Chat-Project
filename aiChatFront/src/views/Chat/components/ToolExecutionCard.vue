<template>
  <div
    v-if="shouldRender"
    :class="['tool-execution-container', { 'is-embedded': embedded }]"
  >
    <!-- 高危审批工具独立置顶展开，绝不折叠进聚合胶囊（由独立浅色建筑风组件承载） -->
    <template v-if="!embedded">
      <ToolApprovalCard
        v-for="tool in pendingApprovalTools"
        :key="tool.id"
        :tool="tool"
        :tool-title="getToolTitle(tool)"
        :tool-icon="getToolIcon(tool.name)"
        :code-arg-preview="getCodeArgPreview(tool)"
        :raw-args="getArgs(tool)"
        :has-args="hasArgs(tool)"
        :copied="copiedToolId === tool.id"
        :deciding-action="tool.approvalId ? decidingMap[tool.approvalId] || null : null"
        @decide="(decision) => handleDecision(tool, decision)"
        @copy-code="(code) => handleCopyCode(tool.id, code)"
      />
    </template>

    <!-- 嵌入模式：直接渲染极简步骤时间轴，由 ChatReasoningPanel 统一收纳承载 -->
    <ToolStepTimeline
      v-if="embedded && regularTools.length > 0"
      :tools="regularTools"
      :expanded-map="stepExpandedMap"
      :copied-tool-id="copiedToolId"
      :get-tool-icon="getToolIcon"
      :get-code-arg-preview="getCodeArgPreview"
      :has-args="hasArgs"
      embedded
      @toggle-step="toggleStepExpand"
      @copy-code="handleCopyCode"
    />

    <!-- 常规工具调用 N 合 1 聚合胶囊（无深度思考时独立展示，始终全宽对齐正文气泡） -->
    <div
      v-else-if="!onlyPendingApprovals && regularTools.length > 0"
      :class="[
        'tool-group-panel',
        {
          expanded: groupExpanded,
          running: isGroupRunning,
          'has-issue': !isGroupRunning && hasGroupIssue,
        },
      ]"
    >
      <button
        type="button"
        class="tool-group-toggle"
        :aria-expanded="groupExpanded"
        @click="toggleGroup"
      >
        <span class="tool-group-heading">
          <span
            class="tool-group-badge"
            :class="{
              'is-running': isGroupRunning,
              'is-issue': !isGroupRunning && hasGroupIssue,
            }"
          >
            <LoadingOutlined v-if="isGroupRunning" spin />
            <ExclamationCircleFilled v-else-if="hasGroupIssue" />
            <component :is="groupPrimaryIcon" v-else />
          </span>
          <span :class="['tool-group-label', { 'is-shimmer': isGroupRunning }]">
            {{ groupSummaryLabel }}
          </span>
          <span v-if="groupProgressText" class="tool-group-meta">{{ groupProgressText }}</span>
          <span v-else-if="groupDurationText" class="tool-group-meta">{{ groupDurationText }}</span>
        </span>
        <RightOutlined :class="['tool-group-chevron', { rotated: groupExpanded }]" />
      </button>

      <div :class="['tool-group-collapse', { open: groupExpanded }]">
        <div class="tool-group-collapse-inner">
          <ToolStepTimeline
            v-if="hasMountedTimeline"
            :tools="regularTools"
            :expanded-map="stepExpandedMap"
            :copied-tool-id="copiedToolId"
            :get-tool-icon="getToolIcon"
            :get-code-arg-preview="getCodeArgPreview"
            :has-args="hasArgs"
            @toggle-step="toggleStepExpand"
            @copy-code="handleCopyCode"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import {
  CodeOutlined,
  GlobalOutlined,
  CalculatorOutlined,
  CloudOutlined,
  ClockCircleOutlined,
  LinkOutlined,
  TableOutlined,
  BarChartOutlined,
  FilePptOutlined,
  RightOutlined,
  AppstoreOutlined,
  LoadingOutlined,
  ExclamationCircleFilled,
} from '@ant-design/icons-vue'
import { message } from 'ant-design-vue'
import { decideApproval } from '@/api/chat'
import type { ToolCallItem } from '@/interface/chat'
import {
  getToolArgs,
  getToolTitle,
  partitionToolCalls,
  summarizeRegularToolCalls,
} from '../utils/toolCallSummary'
import ToolApprovalCard, { type ApprovalCodeArgPreview } from './Tools/ToolApprovalCard.vue'
import ToolStepTimeline from './Tools/ToolStepTimeline.vue'

defineOptions({
  name: 'ToolExecutionCard',
})

const props = withDefaults(
  defineProps<{
    toolCalls?: ToolCallItem[] | null
    /** 仅渲染置顶高危审批卡（常规工具交由 ChatReasoningPanel 统一收纳） */
    onlyPendingApprovals?: boolean
    /** 嵌入模式：去掉外层胶囊容器，仅渲染极简步骤时间轴 */
    embedded?: boolean
  }>(),
  {
    onlyPendingApprovals: false,
    embedded: false,
  },
)

const groupExpanded = ref(false)
const hasMountedTimeline = ref(false)
const stepExpandedMap = ref<Record<string, boolean>>({})
const decidingMap = ref<Record<string, 'approved' | 'rejected'>>({})
const copiedToolId = ref<string | null>(null)
let copyResetTimer: ReturnType<typeof setTimeout> | null = null

const partitionedTools = computed(() => partitionToolCalls(props.toolCalls))
const pendingApprovalTools = computed(() => partitionedTools.value.pendingApprovalTools)
const regularTools = computed(() => partitionedTools.value.regularTools)

const shouldRender = computed(() => {
  if (props.embedded) return regularTools.value.length > 0
  if (props.onlyPendingApprovals) return pendingApprovalTools.value.length > 0
  return pendingApprovalTools.value.length > 0 || regularTools.value.length > 0
})

const groupSummary = computed(() => summarizeRegularToolCalls(regularTools.value))
const isGroupRunning = computed(() => groupSummary.value.isRunning)
const hasGroupIssue = computed(() => groupSummary.value.hasIssue)
const groupDurationText = computed(() => groupSummary.value.durationText)
const groupProgressText = computed(() => groupSummary.value.progressText)
const groupSummaryLabel = computed(() => groupSummary.value.label)

const getArgs = getToolArgs

const getToolIcon = (name: string) => {
  switch (name) {
    case 'code_interpreter':
      return CodeOutlined
    case 'web_search':
    case 'web_search_v2':
      return GlobalOutlined
    case 'calculator':
      return CalculatorOutlined
    case 'weather':
      return CloudOutlined
    case 'clock_calendar':
      return ClockCircleOutlined
    case 'url_fetcher':
      return LinkOutlined
    case 'inspect_spreadsheets':
      return TableOutlined
    case 'query_spreadsheets':
      return BarChartOutlined
    case 'generate_presentation':
      return FilePptOutlined
    default:
      return AppstoreOutlined
  }
}

const groupPrimaryIcon = computed(() => {
  const primary = groupSummary.value.primaryToolName
  return primary ? getToolIcon(primary) : AppstoreOutlined
})

const toggleGroup = () => {
  const next = !groupExpanded.value
  groupExpanded.value = next
  if (next) {
    hasMountedTimeline.value = true
    // 仅有单条常规工具时，点开一级胶囊直接展开详情，避免二次点击
    if (regularTools.value.length === 1) {
      stepExpandedMap.value[regularTools.value[0]!.id] = true
    }
  }
}

const toggleStepExpand = (id: string) => {
  stepExpandedMap.value[id] = !stepExpandedMap.value[id]
}

/**
 * 提取代码执行类工具的多行源码入参，避免 JSON.stringify 将换行符转义为字面量 \n 导致不可读
 */
const getCodeArgPreview = (tool: ToolCallItem): ApprovalCodeArgPreview | null => {
  const args = getArgs(tool)
  if (!args || typeof args !== 'object' || Array.isArray(args)) return null
  const record = args as Record<string, unknown>
  if (typeof record.code !== 'string' || !record.code.trim()) return null

  const language =
    typeof record.language === 'string' && record.language.trim()
      ? record.language.trim().toUpperCase()
      : 'CODE'
  const extraEntries = Object.entries(record).filter(
    ([key]) => key !== 'code' && key !== 'language',
  )
  return {
    language,
    code: record.code,
    extraArgs: extraEntries.length > 0 ? Object.fromEntries(extraEntries) : null,
  }
}

const handleCopyCode = async (toolId: string, code: string) => {
  try {
    await navigator.clipboard.writeText(code)
    copiedToolId.value = toolId
    if (copyResetTimer) {
      clearTimeout(copyResetTimer)
    }
    copyResetTimer = setTimeout(() => {
      if (copiedToolId.value === toolId) {
        copiedToolId.value = null
      }
      copyResetTimer = null
    }, 1800)
  } catch {
    message.error('复制代码失败')
  }
}

onBeforeUnmount(() => {
  if (copyResetTimer) {
    clearTimeout(copyResetTimer)
    copyResetTimer = null
  }
})

const isDeciding = (approvalId?: string, action?: 'approved' | 'rejected'): boolean => {
  if (!approvalId) return false
  if (!action) return Boolean(decidingMap.value[approvalId])
  return decidingMap.value[approvalId] === action
}

const handleDecision = async (tool: ToolCallItem, decision: 'approved' | 'rejected') => {
  if (!tool.approvalId || isDeciding(tool.approvalId)) return
  decidingMap.value[tool.approvalId] = decision

  try {
    await decideApproval(tool.approvalId, { decision })
    if (decision === 'approved') {
      tool.status = 'executing'
      message.success('已批准执行该工具')
    } else {
      tool.status = 'rejected'
      tool.result = { status: 'error', error: '操作者已终止执行此高危操作' }
      message.info('已终止该高危工具调用')
    }
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : '审批裁决提交失败'
    message.error(errMsg)
  } finally {
    delete decidingMap.value[tool.approvalId]
  }
}

const hasArgs = (tool: ToolCallItem): boolean => {
  const args = getArgs(tool)
  if (!args) return false
  if (typeof args === 'object') {
    return Object.keys(args).length > 0
  }
  return true
}
</script>

<style scoped lang="scss">
.tool-execution-container {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 8px;
  width: 100%;

  &.is-embedded {
    margin-bottom: 0;
    gap: 0;
  }
}

/* 常规工具 N 合 1 聚合胶囊（对齐 ChatReasoningPanel 视觉体系，始终全宽对齐正文气泡） */
.tool-group-panel {
  width: 100%;
  max-width: 100%;
  box-sizing: border-box;
  border-radius: 10px;
  background: var(--erj-surface-subtle);
  border: 1px solid var(--erj-border);
  overflow: hidden;
  transition:
    background 0.2s ease,
    border-color 0.2s ease,
    border-radius 0.2s ease,
    box-shadow 0.2s ease;

  &:not(.expanded):hover {
    background: #f1f5f9;
    border-color: var(--erj-border-strong);
  }

  &.expanded {
    border-radius: var(--erj-radius-md);
    background: var(--erj-surface);
    box-shadow: 0 2px 10px rgba(15, 23, 42, 0.03);
  }

  &.running {
    border-color: var(--erj-accent-border);
    background: rgba(239, 246, 255, 0.55);
  }

  &.has-issue {
    border-color: #fecaca;
    background: rgba(254, 242, 242, 0.65);

    &.expanded {
      background: var(--erj-surface);
    }
  }
}

.tool-group-toggle {
  width: 100%;
  min-height: 32px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 0 10px 0 8px;
  border: none;
  background: transparent;
  cursor: pointer;
  text-align: left;
}

.tool-group-heading {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.tool-group-badge {
  width: 20px;
  height: 20px;
  border-radius: 999px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: rgba(15, 23, 42, 0.06);
  color: var(--erj-ink-secondary);
  flex-shrink: 0;
  transition: all 0.25s ease;

  :deep(.anticon) {
    font-size: 11px;
  }

  &.is-running {
    background: var(--erj-accent-soft);
    color: var(--erj-accent);
    animation: tool-pulse 2s ease-in-out infinite;
  }

  &.is-issue {
    background: var(--erj-coral-soft);
    color: var(--erj-error);
  }
}

@keyframes tool-pulse {
  0%,
  100% {
    box-shadow: 0 0 0 0 rgba(37, 99, 235, 0.2);
  }
  50% {
    box-shadow: 0 0 0 4px rgba(37, 99, 235, 0.12);
  }
}

.tool-group-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--erj-ink-primary);
  line-height: 20px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;

  &.is-shimmer {
    background: linear-gradient(
      90deg,
      var(--erj-ink-primary) 0%,
      var(--erj-accent) 45%,
      var(--erj-ink-primary) 90%
    );
    background-size: 200% auto;
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
    animation: label-shimmer 2.2s linear infinite;
  }
}

@keyframes label-shimmer {
  0% {
    background-position: 200% center;
  }
  100% {
    background-position: 0% center;
  }
}

.tool-group-meta {
  font-family: var(--erj-font-mono);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--erj-ink-muted);
  white-space: nowrap;
  flex-shrink: 0;
}

.tool-group-chevron {
  font-size: 10px;
  color: var(--erj-ink-subtle);
  flex-shrink: 0;
  transition: transform 0.2s ease;

  &.rotated {
    transform: rotate(90deg);
  }
}

.tool-group-collapse {
  display: grid;
  grid-template-rows: 0fr;
  transition: grid-template-rows 0.22s ease;

  &.open {
    grid-template-rows: 1fr;
  }
}

.tool-group-collapse-inner {
  overflow: hidden;
}
</style>
