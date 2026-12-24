<template>
  <div
    v-if="timeline && timeline.length > 0"
    :class="['swarm-timeline-card', { expanded: isExpanded, running: isActiveFlow }]"
  >
    <button
      type="button"
      class="timeline-header"
      :aria-expanded="isExpanded"
      @click="toggleExpand"
    >
      <div class="header-left">
        <span :class="['timeline-badge-icon', { 'is-active': isActiveFlow }]">
          <LoadingOutlined v-if="isActiveFlow" spin />
          <BranchesOutlined v-else />
        </span>
        <span class="timeline-title">多智能体协同编排</span>
        <span class="event-count-badge">{{ timeline.length }} 节点</span>
        <span v-if="!isExpanded && summaryDurationLabel" class="summary-duration-pill">
          {{ summaryDurationLabel }}
        </span>
      </div>

      <div class="header-right">
        <span :class="['summary-status-text', summaryStatusClass]">
          {{ isActiveFlow ? '协同执行中' : isAnyFailed ? '部分异常' : '已就绪' }}
        </span>
        <DownOutlined :class="['expand-icon', { rotated: isExpanded }]" />
      </div>
    </button>

    <transition
      name="collapse"
      @before-enter="onCollapseBeforeEnter"
      @enter="onCollapseEnter"
      @after-enter="onCollapseAfterEnter"
      @enter-cancelled="resetCollapseStyles"
      @before-leave="onCollapseBeforeLeave"
      @leave="onCollapseLeave"
      @after-leave="onCollapseAfterLeave"
      @leave-cancelled="resetCollapseStyles"
    >
      <div v-if="isExpanded" class="timeline-body">
        <div class="timeline-track">
          <div
            v-for="(event, idx) in timeline"
            :key="event.id || idx"
            :class="['timeline-node', `status-${event.status}`, `type-${event.type}`]"
          >
            <!-- 节点导轨与状态指示 -->
            <div class="node-rail">
              <span class="node-bullet">
                <LoadingOutlined v-if="event.status === 'running'" spin class="bullet-spinner" />
                <CheckCircleFilled v-else-if="event.status === 'completed'" class="bullet-icon completed" />
                <CloseCircleFilled v-else-if="event.status === 'failed'" class="bullet-icon failed" />
                <span v-else class="bullet-dot" />
              </span>
              <div v-if="idx < timeline.length - 1" class="node-line" />
            </div>

            <!-- 节点内容卡片 -->
            <div class="node-content">
              <div class="node-meta">
                <span class="agent-routing">
                  <span class="agent-pill from">{{ event.fromAgent }}</span>
                  <ArrowRightOutlined class="route-arrow" />
                  <span class="agent-pill to">{{ event.toAgent }}</span>
                </span>

                <div class="telemetry-tags">
                  <span v-if="event.modelId" class="telemetry-pill model">
                    {{ event.modelId }}
                  </span>
                  <span v-if="event.durationMs !== undefined && event.durationMs !== null" class="telemetry-pill duration">
                    {{ event.durationMs }}ms
                  </span>
                  <span :class="['status-pill', event.status]">
                    {{ getStatusText(event.status) }}
                  </span>
                </div>
              </div>

              <!-- 任务目标描述 -->
              <div v-if="event.task" class="node-task">
                {{ event.task }}
              </div>

              <!-- 局部执行产出摘要 -->
              <div v-if="event.outputSnippet" class="node-output-box">
                <pre class="monospace-snippet"><code>{{ event.outputSnippet }}</code></pre>
              </div>
            </div>
          </div>
        </div>
      </div>
    </transition>
  </div>
</template>

<script setup lang="ts">
import {
  ArrowRightOutlined,
  BranchesOutlined,
  CheckCircleFilled,
  CloseCircleFilled,
  DownOutlined,
  LoadingOutlined,
} from '@ant-design/icons-vue'
import {
  useAgentCollaborationTimeline,
  type AgentCollaborationTimelineProps,
} from './AgentCollaborationTimeline'

defineOptions({
  name: 'AgentCollaborationTimeline',
})

const props = withDefaults(defineProps<AgentCollaborationTimelineProps>(), {
  streaming: false,
  defaultExpanded: true,
  autoCollapseOnComplete: false,
})

const {
  isActiveFlow,
  isAnyFailed,
  summaryDurationLabel,
  summaryStatusClass,
  isExpanded,
  toggleExpand,
  resetCollapseStyles,
  onCollapseBeforeEnter,
  onCollapseEnter,
  onCollapseAfterEnter,
  onCollapseBeforeLeave,
  onCollapseLeave,
  onCollapseAfterLeave,
  getStatusText,
} = useAgentCollaborationTimeline(props)
</script>

<style scoped lang="scss" src="./AgentCollaborationTimeline.scss"></style>
