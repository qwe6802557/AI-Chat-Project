<template>
  <div class="workflow-workbench-layout">
    <div class="workflow-main-container">
      <header class="workflow-subbar">
        <div class="subbar-left-group">
          <span class="studio-mono-badge">DAG &amp; TRACE</span>
          <div class="header-tab-switcher" role="tablist" aria-label="编排与观测视图">
            <button
              type="button"
              role="tab"
              :aria-selected="activeTab === 'canvas'"
              :class="['view-tab-btn', { active: activeTab === 'canvas' }]"
              @click="switchTab('canvas')"
            >
              <PartitionOutlined />
              <span>DAG 编排画板</span>
            </button>
            <button
              type="button"
              role="tab"
              :aria-selected="activeTab === 'traces'"
              :class="['view-tab-btn', { active: activeTab === 'traces' }]"
              @click="switchTab('traces')"
            >
              <LineChartOutlined />
              <span>Trace 观测中心</span>
            </button>
          </div>
        </div>

        <span class="subbar-telemetry-note">
          可视化 DAG 多智能体拓扑编排 · 全链路 Trace Span 耗时与积分归因分析
        </span>
      </header>

      <div class="workflow-body-host">
        <WorkflowCanvasPanel
          v-if="activeTab === 'canvas'"
          :initial-workflow-id="targetWorkflowId"
          @open-trace="handleJumpToTrace"
        />
        <TraceObservabilityPanel
          v-else
          :initial-trace-id="targetTraceId"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { PartitionOutlined, LineChartOutlined } from '@ant-design/icons-vue'
import WorkflowCanvasPanel from './components/WorkflowCanvasPanel.vue'
import TraceObservabilityPanel from './components/TraceObservabilityPanel.vue'

defineOptions({
  name: 'WorkflowStudioPage',
})

const route = useRoute()
const router = useRouter()

const activeTab = ref<'canvas' | 'traces'>(
  route.query.tab === 'traces' ? 'traces' : 'canvas',
)
const targetTraceId = ref<string | undefined>(
  typeof route.query.traceId === 'string' ? route.query.traceId : undefined,
)
const targetWorkflowId = ref<string | undefined>(
  typeof route.query.workflowId === 'string' ? route.query.workflowId : undefined,
)

const switchTab = (tab: 'canvas' | 'traces') => {
  activeTab.value = tab
  void router.replace({
    path: '/workflow',
    query: tab === 'traces' && targetTraceId.value
      ? { tab: 'traces', traceId: targetTraceId.value }
      : { tab },
  })
}

const handleJumpToTrace = (traceId: string) => {
  targetTraceId.value = traceId
  activeTab.value = 'traces'
  void router.replace({
    path: '/workflow',
    query: { tab: 'traces', traceId },
  })
}

watch(
  () => route.query,
  (q) => {
    if (q.tab === 'traces' || q.traceId) {
      activeTab.value = 'traces'
      if (typeof q.traceId === 'string') {
        targetTraceId.value = q.traceId
      }
    } else if (q.tab === 'canvas' || q.workflowId) {
      activeTab.value = 'canvas'
      if (typeof q.workflowId === 'string') {
        targetWorkflowId.value = q.workflowId
      }
    }
  },
)
</script>

<style scoped>
.workflow-workbench-layout {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  background-color: var(--erj-canvas);
  color: var(--erj-ink-secondary);
  font-family: var(--erj-font-body);
}

.workflow-main-container {
  flex: 1;
  max-width: 1520px;
  width: 100%;
  margin: 0 auto;
  padding: 14px 24px 22px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-height: 0;
}

.workflow-subbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
  padding: 8px 14px;
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  border-radius: var(--erj-radius-lg);
  flex-wrap: wrap;
}

.subbar-left-group {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.studio-mono-badge {
  font-family: var(--erj-font-mono);
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: var(--erj-accent);
  background: var(--erj-accent-soft);
  border: 1px solid var(--erj-accent-border);
  padding: 3px 8px;
  border-radius: var(--erj-radius-sm);
  line-height: 16px;
}

.header-tab-switcher {
  display: inline-flex;
  align-items: center;
  background: var(--erj-surface-subtle);
  padding: 3px;
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-border);
  gap: 2px;
}

.view-tab-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 14px;
  border-radius: var(--erj-radius-sm);
  border: none;
  background: transparent;
  font-size: 13px;
  font-weight: 500;
  color: var(--erj-ink-muted);
  cursor: pointer;
  transition: all 0.16s var(--erj-ease-spring);
}

.view-tab-btn:hover {
  color: var(--erj-ink-primary);
}

.view-tab-btn.active {
  background: var(--erj-surface);
  color: var(--erj-accent);
  font-weight: 600;
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.06);
}

.subbar-telemetry-note {
  font-size: 12px;
  color: var(--erj-ink-muted);
}

.workflow-body-host {
  flex: 1;
  min-height: 540px;
  display: flex;
  flex-direction: column;
}

@media (max-width: 768px) {
  .workflow-main-container {
    padding: 12px 12px 20px;
  }

  .subbar-telemetry-note {
    display: none;
  }
}
</style>
