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
import {
  ExclamationCircleFilled,
  LoadingOutlined,
  RightOutlined,
} from '@ant-design/icons-vue'
import ToolApprovalCard from '../Tools/ToolApprovalCard'
import ToolStepTimeline from '../Tools/ToolStepTimeline'
import { useToolExecutionCard, type ToolExecutionCardProps } from './ToolExecutionCard'

defineOptions({
  name: 'ToolExecutionCard',
})

const props = withDefaults(defineProps<ToolExecutionCardProps>(), {
  onlyPendingApprovals: false,
  embedded: false,
})

const {
  groupExpanded,
  hasMountedTimeline,
  stepExpandedMap,
  decidingMap,
  copiedToolId,
  pendingApprovalTools,
  regularTools,
  shouldRender,
  isGroupRunning,
  hasGroupIssue,
  groupDurationText,
  groupProgressText,
  groupSummaryLabel,
  groupPrimaryIcon,
  getArgs,
  getToolTitle,
  getToolIcon,
  toggleGroup,
  toggleStepExpand,
  getCodeArgPreview,
  handleCopyCode,
  handleDecision,
  hasArgs,
} = useToolExecutionCard(props)
</script>

<style scoped lang="scss" src="./ToolExecutionCard.scss"></style>
