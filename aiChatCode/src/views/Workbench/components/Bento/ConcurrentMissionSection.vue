<template>
  <section v-if="missions.length > 0" class="rail-block concurrent-block">
    <div class="block-head">
      <span class="block-title">并发任务</span>
      <span class="block-count mono-num">{{ missions.length }}</span>
    </div>

    <div class="mission-list">
      <div
        v-for="item in missions"
        :key="item.sessionId"
        :class="['mission-row', { 'is-active': item.isActive }]"
        @click="emit('select-session', item.sessionId, item.workspaceRoot)"
      >
        <span :class="['mission-dot', dotClassOf(item)]" aria-hidden="true" />
        <div class="mission-main">
          <div class="mission-title" :title="item.title">{{ item.title }}</div>
          <div class="mission-meta mono-num">
            <span v-if="item.hasPendingApproval" class="meta-approval">
              待审批{{ item.pendingToolTitle ? ` · ${item.pendingToolTitle}` : '' }}
            </span>
            <span v-else-if="item.status === 'running'" class="meta-running">
              执行中 · 第 {{ Math.max(1, item.currentStepIndex) }} 步
            </span>
            <span v-else-if="item.unreadCompleted" class="meta-done">
              已完成
            </span>
            <span v-if="item.branch" class="meta-branch">{{ item.branch }}</span>
          </div>
        </div>

        <button
          v-if="item.status === 'running' || item.hasPendingApproval"
          type="button"
          class="mission-stop-btn"
          title="中止该后台任务"
          @click.stop="emit('stop-session', item.sessionId)"
        >
          <Square :size="10.5" :stroke-width="1.5" />
        </button>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { Square } from 'lucide-vue-next'
import type { ConcurrentSessionMissionItem } from '@/stores/agentTask'

defineProps<{
  missions: ConcurrentSessionMissionItem[]
}>()

const emit = defineEmits<{
  'select-session': [sessionId: string, workspaceRoot: string]
  'stop-session': [sessionId: string]
}>()

const dotClassOf = (item: ConcurrentSessionMissionItem): string => {
  if (item.hasPendingApproval) return 'approval'
  if (item.status === 'running') return 'running'
  if (item.unreadCompleted) return 'done'
  return 'idle'
}
</script>

<style scoped>
.concurrent-block {
  padding: 12px 12px 10px;
  border-bottom: 1px solid var(--erj-border-hairline);
}

.block-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 6px;
}

.block-title {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--erj-ink-subtle);
}

.block-count {
  font-size: 11px;
  color: var(--erj-ink-muted);
}

.mission-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.mission-row {
  min-height: 36px;
  padding: 5px 7px;
  border-radius: var(--erj-radius-sm);
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  transition: background-color 0.11s var(--erj-ease-fast);
}

.mission-row:hover {
  background: var(--erj-surface-subtle);
}

.mission-row.is-active {
  background: var(--erj-pill-active);
}

.mission-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex-shrink: 0;
}

.mission-dot.running {
  background: var(--erj-accent);
  animation: mission-pulse 1.5s ease-in-out infinite;
}

.mission-dot.approval {
  background: var(--erj-amber);
  animation: mission-pulse 1.2s ease-in-out infinite;
}

.mission-dot.done {
  background: var(--erj-mint);
}

.mission-dot.idle {
  background: var(--erj-ink-subtle);
}

.mission-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.mission-title {
  font-size: 12px;
  font-weight: 500;
  color: var(--erj-ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mission-meta {
  font-size: 10.5px;
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}

.meta-running {
  color: var(--erj-accent);
}

.meta-approval {
  color: var(--erj-amber);
  font-weight: 500;
}

.meta-done {
  color: var(--erj-mint);
}

.meta-branch {
  color: var(--erj-ink-subtle);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mission-stop-btn {
  width: 22px;
  height: 22px;
  padding: 0;
  border: none;
  border-radius: var(--erj-radius-xs);
  background: transparent;
  color: var(--erj-ink-subtle);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
}

.mission-stop-btn:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-coral);
}

@keyframes mission-pulse {
  0%,
  100% {
    opacity: 1;
    transform: scale(1);
  }
  50% {
    opacity: 0.45;
    transform: scale(0.84);
  }
}
</style>
