<template>
  <div v-if="gitSummary.isGitRepo" :class="['git-sync-toolbar', { 'is-compact': compact }]">
    <span
      :class="['branch-chip', 'mono-num', { 'is-worktree': gitSummary.isWorktree }]"
      :title="branchTooltip"
    >
      <FolderGit2 v-if="gitSummary.isWorktree" :size="11.5" :stroke-width="1.65" />
      <GitBranch v-else :size="11.5" :stroke-width="1.65" />
      <span class="branch-name">{{ gitSummary.branch || 'HEAD' }}</span>
      <span v-if="gitSummary.isWorktree" class="wt-tag">WT</span>
    </span>

    <span
      v-if="hasSyncCounts"
      class="sync-counts mono-num"
      :title="`领先远端 ${aheadCount} 个提交 / 落后远端 ${behindCount} 个提交`"
    >
      <span v-if="aheadCount > 0" class="ahead">↑{{ aheadCount }}</span>
      <span v-if="behindCount > 0" class="behind">↓{{ behindCount }}</span>
    </span>

    <div v-if="!(compact && !gitSummary.hasRemote)" class="sync-btn-group">
      <button
        type="button"
        class="sync-icon-btn"
        :disabled="isBusy || !gitSummary.hasRemote"
        :title="gitSummary.hasRemote ? '从远端同步引用 (git fetch --prune)' : '未配置远程仓库'"
        @click="emit('fetch')"
      >
        <RefreshCw
          :size="12"
          :stroke-width="1.5"
          :class="{ 'erj-pulse-icon': syncAction === 'fetch' }"
        />
      </button>

      <button
        type="button"
        class="sync-icon-btn"
        :disabled="isBusy || !gitSummary.hasRemote"
        :title="
          gitSummary.hasRemote
            ? '快速前移拉取 (git pull --ff-only)'
            : '未配置远程仓库'
        "
        @click="emit('pull')"
      >
        <ArrowDownToLine
          :size="12"
          :stroke-width="1.5"
          :class="{ 'erj-pulse-icon': syncAction === 'pull' }"
        />
      </button>

      <button
        type="button"
        class="sync-icon-btn"
        :disabled="isBusy || !gitSummary.hasRemote"
        :title="
          gitSummary.hasRemote
            ? gitSummary.upstream
              ? '安全推送当前分支 (git push)'
              : '推送并绑定上游分支 (git push -u)'
            : '未配置远程仓库'
        "
        @click="emit('push')"
      >
        <ArrowUpFromLine
          :size="12"
          :stroke-width="1.5"
          :class="{ 'erj-pulse-icon': syncAction === 'push' }"
        />
      </button>
    </div>

    <template v-if="gitSummary.isWorktree">
      <button
        type="button"
        class="wt-merge-btn"
        title="将隔离 Worktree 分支回流合并至基线分支"
        @click="emit('open-worktree-merge')"
      >
        <GitMerge :size="11.5" :stroke-width="1.65" />
        <span>合并回流</span>
      </button>
      <button
        type="button"
        class="wt-back-btn"
        title="返回主仓库工作区"
        @click="emit('exit-worktree')"
      >
        主仓
      </button>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  FolderGit2,
  GitBranch,
  GitMerge,
  RefreshCw,
} from 'lucide-vue-next'
import type { WorkspaceGitSummary } from '../../../../../electron/ipc/protocol'

const props = defineProps<{
  gitSummary: WorkspaceGitSummary
  syncAction: '' | 'fetch' | 'pull' | 'push'
  workspaceRoot: string
  compact?: boolean
}>()

const emit = defineEmits<{
  fetch: []
  pull: []
  push: []
  'open-worktree-merge': []
  'exit-worktree': []
}>()

const isBusy = computed(() => props.syncAction !== '')
const aheadCount = computed(() => props.gitSummary.ahead ?? 0)
const behindCount = computed(() => props.gitSummary.behind ?? 0)
const hasSyncCounts = computed(() => aheadCount.value > 0 || behindCount.value > 0)

const branchTooltip = computed(() => {
  if (props.gitSummary.isWorktree) {
    return `隔离 Worktree 分支：${props.gitSummary.branch}\n目录：${props.workspaceRoot}`
  }
  const upstreamPart = props.gitSummary.upstream ? ` → ${props.gitSummary.upstream}` : ''
  return `当前分支：${props.gitSummary.branch || 'HEAD'}${upstreamPart}`
})
</script>

<style scoped>
.git-sync-toolbar {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
}

.branch-chip {
  height: 22px;
  max-width: 132px;
  padding: 0 7px;
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-border-subtle);
  background: var(--erj-bg-well);
  color: var(--erj-ink-secondary);
  font-size: 11px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.git-sync-toolbar.is-compact .branch-chip {
  max-width: 96px;
}

.branch-chip.is-worktree {
  border-color: var(--erj-accent-border, var(--erj-accent));
  background: var(--erj-accent-soft, rgba(47, 113, 227, 0.12));
  color: var(--erj-accent);
}

.branch-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.wt-tag {
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.02em;
  opacity: 0.85;
}

.sync-counts {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  padding: 0 2px;
  flex-shrink: 0;
}

.sync-counts .ahead {
  color: var(--erj-accent);
  font-weight: 600;
}

.sync-counts .behind {
  color: var(--erj-amber);
  font-weight: 600;
}

.sync-btn-group {
  display: inline-flex;
  align-items: center;
  border: 1px solid var(--erj-border-default);
  border-radius: var(--erj-radius-sm);
  overflow: hidden;
  flex-shrink: 0;
}

.sync-icon-btn {
  width: 24px;
  height: 22px;
  padding: 0;
  border: none;
  border-right: 1px solid var(--erj-border-hairline);
  background: transparent;
  color: var(--erj-ink-secondary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background-color 0.12s ease, color 0.12s ease;
}

.sync-icon-btn:last-child {
  border-right: none;
}

.sync-icon-btn:hover:not(:disabled) {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.sync-icon-btn:disabled {
  color: var(--erj-ink-muted);
  opacity: 0.56;
  cursor: not-allowed;
}

.wt-merge-btn {
  height: 22px;
  padding: 0 8px;
  border: 1px solid var(--erj-accent-border);
  border-radius: var(--erj-radius-sm);
  background: var(--erj-accent-soft);
  color: var(--erj-link-ink);
  font-size: 11px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
  white-space: nowrap;
  flex-shrink: 0;
}

.wt-merge-btn:hover {
  background: var(--erj-accent);
  border-color: var(--erj-accent);
  color: var(--erj-on-accent);
}

.wt-back-btn {
  height: 22px;
  padding: 0 6px;
  border: 1px solid var(--erj-border-hairline);
  border-radius: 5px;
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 11px;
  cursor: pointer;
  white-space: nowrap;
  flex-shrink: 0;
}

.wt-back-btn:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.spin {
  animation: git-sync-spin 0.85s linear infinite;
}

@keyframes git-sync-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
