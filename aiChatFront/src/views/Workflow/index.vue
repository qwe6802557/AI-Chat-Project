<template>
  <div :class="['workflow-workbench-layout', `mode-${activeTab}`]">
    <div class="workflow-main-container">
      <header class="workflow-subbar">
        <div class="header-tab-switcher" role="tablist" aria-label="编排与观测视图">
          <button
            type="button"
            role="tab"
            :aria-selected="activeTab === 'canvas'"
            :class="['view-tab-btn', { active: activeTab === 'canvas' }]"
            @click="switchTab('canvas')"
          >
            <span>编排画布</span>
          </button>
          <span class="tab-divider" aria-hidden="true" />
          <button
            type="button"
            role="tab"
            :aria-selected="activeTab === 'traces'"
            :class="['view-tab-btn', { active: activeTab === 'traces' }]"
            @click="switchTab('traces')"
          >
            <span>链路观测 (Trace)</span>
          </button>
        </div>

        <span v-if="activeTab === 'canvas'" class="subbar-telemetry-note">
          智能编排 / 工作流编排
        </span>
      </header>

      <div :class="['workflow-body-host', `mode-${activeTab}`]">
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

.workflow-workbench-layout.mode-traces {
  background-color: #f5f7fb;
  background-image: radial-gradient(
    66% 38% at 50% 0%,
    rgba(165, 198, 255, 0.34) 0%,
    rgba(206, 224, 255, 0.14) 46%,
    rgba(245, 247, 251, 0) 76%
  );
  background-repeat: no-repeat;
}

.workflow-main-container {
  flex: 1;
  width: 100%;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.workflow-subbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
  height: 48px;
  padding: 0 24px;
  background: #ffffff;
  border-bottom: 1px solid #e5e7eb;
  flex-shrink: 0;
}

.header-tab-switcher {
  display: inline-flex;
  align-items: center;
  height: 100%;
  gap: 18px;
}

.workflow-workbench-layout.mode-traces .workflow-subbar {
  padding: 0 max(24px, calc((100% - 1520px) / 2));
}

.tab-divider {
  width: 1px;
  height: 14px;
  background: #cbd5e1;
}

.view-tab-btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  height: 100%;
  padding: 0 2px;
  border: none;
  background: transparent;
  font-size: 14px;
  font-weight: 500;
  color: var(--erj-ink-secondary);
  cursor: pointer;
  transition: color 0.16s ease;
}

.view-tab-btn:hover {
  color: var(--erj-ink-primary);
}

.view-tab-btn.active {
  color: var(--erj-accent);
  font-weight: 600;
}

.view-tab-btn.active::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 2.5px;
  background: var(--erj-accent);
  border-radius: 2px 2px 0 0;
}

.subbar-telemetry-note {
  font-size: 12px;
  color: var(--erj-ink-muted);
  font-family: var(--erj-font-mono);
}

.workflow-body-host {
  flex: 1;
  min-height: 540px;
  display: flex;
  flex-direction: column;
}

.workflow-body-host.mode-traces {
  width: 100%;
  max-width: 1520px;
  margin: 0 auto;
  padding: 20px 0 24px;
  box-sizing: border-box;
}

@media (max-width: 1568px) {
  .workflow-body-host.mode-traces {
    padding: 20px 24px 24px;
  }
}

@media (max-width: 768px) {
  .workflow-subbar,
  .workflow-workbench-layout.mode-traces .workflow-subbar {
    padding: 0 14px;
  }

  .workflow-body-host.mode-traces {
    padding: 14px 14px 24px;
  }

  .subbar-telemetry-note {
    display: none;
  }
}
</style>
