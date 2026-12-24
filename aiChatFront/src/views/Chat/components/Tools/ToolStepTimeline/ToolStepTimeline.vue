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
import {
  CheckOutlined,
  CloseCircleFilled,
  CopyOutlined,
  DownOutlined,
  LoadingOutlined,
} from '@ant-design/icons-vue'
import { useToolStepTimeline, type ToolStepTimelineProps } from './ToolStepTimeline'

defineOptions({
  name: 'ToolStepTimeline',
})

const props = withDefaults(defineProps<ToolStepTimelineProps>(), {
  embedded: false,
})

const emit = defineEmits<{
  'toggle-step': [toolId: string]
  'copy-code': [toolId: string, code: string]
}>()

const {
  isStepExpanded,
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
  getErrorMessage,
  hasOutput,
  formatJson,
  formatOutput,
} = useToolStepTimeline(props)
</script>

<style scoped lang="scss" src="./ToolStepTimeline.scss"></style>
