<template>
  <div class="subagent-detail">
    <div class="sub-meta-row mono-num">
      <span :class="['sub-mode-pill', subagent.mode]">
        {{ subagent.mode === 'worker' ? '隔离写' : '只读探索' }}
      </span>
      <span class="sub-role">{{ subagent.role }}</span>
      <span class="sub-step-stat">
        {{ subagent.currentStep }}/{{ subagent.maxSteps }} 步
      </span>
      <span v-if="subagent.usage?.totalTokens" class="sub-tokens">
        {{ subagent.usage.totalTokens.toLocaleString('en-US') }} tok
      </span>
    </div>

    <div class="sub-task-line" :title="subagent.task">
      {{ subagent.task }}
    </div>

    <div v-if="subagent.worktreeBranch" class="sub-wt-bar mono-num">
      <GitBranch :size="11.5" :stroke-width="1.65" class="wt-icon" />
      <span class="wt-branch-text">{{ subagent.worktreeBranch }}</span>
      <span v-if="subagent.changedFiles && subagent.changedFiles.length > 0" class="wt-files-count">
        {{ subagent.changedFiles.length }} 文件改动
      </span>
      <button
        v-if="subagent.worktreePath"
        type="button"
        class="wt-jump-btn"
        @click.stop="emit('open-worktree', subagent.worktreePath, subagent.worktreeBranch)"
      >
        <span>进入审阅</span>
        <ArrowUpRight :size="11" :stroke-width="1.7" />
      </button>
    </div>

    <ul v-if="subagent.childSteps.length > 0" class="child-step-list">
      <li
        v-for="child in subagent.childSteps"
        :key="child.id"
        class="child-step-row"
      >
        <span :class="['child-dot', `st-${child.status}`]" />
        <span class="child-title">{{ child.title }}</span>
        <span v-if="child.summary" class="child-summary mono-num" :title="child.summary">
          {{ child.summary }}
        </span>
        <span v-if="child.durationMs !== undefined" class="child-ms mono-num">
          {{ child.durationMs }}ms
        </span>
      </li>
    </ul>

    <div v-if="subagent.error" class="sub-error-line">
      {{ subagent.error }}
    </div>
  </div>
</template>

<script setup lang="ts">
import { ArrowUpRight, GitBranch } from 'lucide-vue-next'
import type { SubagentExecutionSnapshot } from '../../../../../electron/ipc/protocol'

defineProps<{
  subagent: SubagentExecutionSnapshot
}>()

const emit = defineEmits<{
  'open-worktree': [worktreePath: string, branch: string]
}>()
</script>

<style scoped>
.subagent-detail {
  margin: 4px 0 4px 10px;
  padding: 6px 0 6px 12px;
  border-left: 1px solid var(--erj-border);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.sub-meta-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 11px;
  color: var(--erj-ink-muted);
}

.sub-mode-pill {
  padding: 0 5px;
  height: 17px;
  line-height: 15px;
  border-radius: 4px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-secondary);
  font-size: 10.5px;
  font-weight: 600;
}

.sub-mode-pill.worker {
  border-color: var(--erj-accent);
  color: var(--erj-accent);
}

.sub-role {
  font-family: var(--erj-font-body);
  font-weight: 500;
  color: var(--erj-ink-primary);
}

.sub-step-stat,
.sub-tokens {
  color: var(--erj-ink-subtle);
}

.sub-task-line {
  font-size: 12px;
  line-height: 1.45;
  color: var(--erj-ink-secondary);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.sub-wt-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 8px;
  border-radius: 6px;
  border: 1px solid var(--erj-border-hairline);
  background: var(--erj-surface-subtle);
  font-size: 11px;
  color: var(--erj-ink-secondary);
}

.wt-icon {
  color: var(--erj-accent);
  flex-shrink: 0;
}

.wt-branch-text {
  color: var(--erj-ink-primary);
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.wt-files-count {
  color: var(--erj-mint);
  flex-shrink: 0;
}

.wt-jump-btn {
  margin-left: auto;
  height: 20px;
  padding: 0 6px;
  border: 1px solid var(--erj-border);
  border-radius: 4px;
  background: var(--erj-stage-bg);
  color: var(--erj-accent);
  font-size: 10.5px;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  cursor: pointer;
  flex-shrink: 0;
}

.wt-jump-btn:hover {
  border-color: var(--erj-accent);
}

.child-step-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.child-step-row {
  min-height: 22px;
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: var(--erj-ink-secondary);
}

.child-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--erj-ink-subtle);
  flex-shrink: 0;
}

.child-dot.st-executing,
.child-dot.st-calling {
  background: var(--erj-accent);
}

.child-dot.st-success {
  background: var(--erj-mint);
}

.child-dot.st-error,
.child-dot.st-rejected {
  background: var(--erj-coral);
}

.child-title {
  white-space: nowrap;
  flex-shrink: 0;
}

.child-summary {
  flex: 1;
  min-width: 0;
  color: var(--erj-ink-muted);
  font-size: 11px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.child-ms {
  font-size: 10.5px;
  color: var(--erj-ink-subtle);
  flex-shrink: 0;
}

.sub-error-line {
  font-size: 11.5px;
  color: var(--erj-coral);
  line-height: 1.4;
}
</style>
