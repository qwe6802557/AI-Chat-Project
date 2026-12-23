<template>
  <div class="git-changes-sidebar">
    <div v-if="filterOpen || fileFilter" class="side-filter-box">
      <Search :size="11.5" :stroke-width="1.55" class="filter-icon" />
      <input
        :value="fileFilter"
        type="text"
        class="side-filter-input"
        placeholder="过滤文件..."
        @input="emit('update:fileFilter', ($event.target as HTMLInputElement).value)"
      />
    </div>

    <div class="changes-scroll">
      <div v-if="filteredStaged.length > 0" class="change-group">
        <div class="group-head">
          <span class="group-title">
            <span>已暂存更改</span>
            <span class="group-count mono-num">{{ filteredStaged.length }}</span>
          </span>
          <button
            type="button"
            class="group-act-btn"
            title="全部取消暂存"
            @click="emit('stage', filteredStaged, false)"
          >
            全部撤回
          </button>
        </div>

        <div v-for="relPath in filteredStaged" :key="`staged-${relPath}`" class="git-file-block">
          <div
            :class="['git-file-row', { active: activePath === relPath }]"
            :title="relPath"
            @click="emit('open-file', relPath, 'staged')"
          >
            <span :class="['ft-tag', 'mono-num', fileTypeBadge(relPath).cls]">
              {{ fileTypeBadge(relPath).label }}
            </span>
            <span class="file-label-wrap">
              <span class="file-short">{{ shortName(relPath) }}</span>
              <span v-if="parentDir(relPath)" class="file-dir">{{ parentDir(relPath) }}</span>
            </span>
            <span v-if="formatStat(relPath)" class="file-delta mono-num">
              <span v-if="statOf(relPath).additions > 0" class="add">+{{ statOf(relPath).additions }}</span>
              <span v-if="statOf(relPath).deletions > 0" class="del">-{{ statOf(relPath).deletions }}</span>
            </span>
            <button
              type="button"
              class="file-act-btn"
              title="取消暂存"
              @click.stop="emit('stage', [relPath], false)"
            >
              <Minus :size="11" :stroke-width="1.7" />
            </button>
            <span :class="['git-letter', 'mono-num', `gl-${statusOf(relPath)}`]">
              {{ statusOf(relPath) }}
            </span>
          </div>
        </div>
      </div>

      <div class="change-group">
        <div class="group-head">
          <span class="group-title">
            <span>更改</span>
            <span v-if="filteredUnstaged.length > 0" class="group-count mono-num">
              {{ filteredUnstaged.length }}
            </span>
          </span>
          <button
            v-if="filteredUnstaged.length > 0"
            type="button"
            class="group-act-btn"
            title="全部暂存"
            @click="emit('stage', filteredUnstaged, true)"
          >
            全部暂存
          </button>
        </div>

        <div v-for="relPath in filteredUnstaged" :key="`unstaged-${relPath}`" class="git-file-block">
          <div
            :class="['git-file-row', { active: activePath === relPath }]"
            :title="relPath"
            @click="emit('open-file', relPath, 'unstaged')"
          >
            <span :class="['ft-tag', 'mono-num', fileTypeBadge(relPath).cls]">
              {{ fileTypeBadge(relPath).label }}
            </span>
            <span class="file-label-wrap">
              <span class="file-short">{{ shortName(relPath) }}</span>
              <span v-if="parentDir(relPath)" class="file-dir">{{ parentDir(relPath) }}</span>
            </span>
            <span v-if="formatStat(relPath)" class="file-delta mono-num">
              <span v-if="statOf(relPath).additions > 0" class="add">+{{ statOf(relPath).additions }}</span>
              <span v-if="statOf(relPath).deletions > 0" class="del">-{{ statOf(relPath).deletions }}</span>
            </span>
            <button
              type="button"
              class="file-act-btn danger"
              title="丢弃未提交修改"
              @click.stop="requestDiscard(relPath)"
            >
              <RotateCcw :size="10.5" :stroke-width="1.7" />
            </button>
            <button
              type="button"
              class="file-act-btn"
              title="暂存此文件"
              @click.stop="emit('stage', [relPath], true)"
            >
              <Plus :size="11" :stroke-width="1.7" />
            </button>
            <span :class="['git-letter', 'mono-num', `gl-${statusOf(relPath)}`]">
              {{ statusOf(relPath) }}
            </span>
          </div>

          <div v-if="confirmDiscardPath === relPath" class="discard-confirm-strip">
            <span class="discard-tip">
              {{ statusOf(relPath) === 'U' ? '将永久删除未跟踪文件' : '还原至 HEAD 版本' }}
            </span>
            <div class="discard-acts">
              <button
                type="button"
                class="discard-btn danger"
                @click.stop="confirmDiscard(relPath)"
              >
                确认丢弃
              </button>
              <button
                type="button"
                class="discard-btn"
                @click.stop="confirmDiscardPath = ''"
              >
                取消
              </button>
            </div>
          </div>
        </div>

        <div
          v-if="filteredUnstaged.length === 0 && filteredStaged.length === 0"
          class="group-empty"
        >
          {{ fileFilter ? '无匹配变更文件' : '工作区干净' }}
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { Minus, Plus, RotateCcw, Search } from 'lucide-vue-next'
import type { GitDiffScope, GitFileLineStats } from '../../../../../electron/ipc/protocol'

const props = defineProps<{
  stagedPaths: string[]
  unstagedPaths: string[]
  fileStatuses: Record<string, string>
  fileStats?: Record<string, GitFileLineStats>
  activePath: string
  filterOpen: boolean
  fileFilter: string
}>()

const emit = defineEmits<{
  'update:fileFilter': [value: string]
  'open-file': [relativePath: string, scope: GitDiffScope]
  stage: [paths: string[], stage: boolean]
  discard: [paths: string[]]
}>()

const confirmDiscardPath = ref('')

const filteredStaged = computed(() => {
  const q = props.fileFilter.trim().toLowerCase()
  return q
    ? props.stagedPaths.filter((p) => p.toLowerCase().includes(q))
    : [...props.stagedPaths]
})

const filteredUnstaged = computed(() => {
  const q = props.fileFilter.trim().toLowerCase()
  return q
    ? props.unstagedPaths.filter((p) => p.toLowerCase().includes(q))
    : [...props.unstagedPaths]
})

const statusOf = (relPath: string): string => props.fileStatuses[relPath] || 'M'

const statOf = (relPath: string): GitFileLineStats =>
  props.fileStats?.[relPath] || { additions: 0, deletions: 0 }

const formatStat = (relPath: string): boolean => {
  const st = statOf(relPath)
  return st.additions > 0 || st.deletions > 0
}

const shortName = (relPath: string) => relPath.split('/').pop() || relPath

const parentDir = (relPath: string): string => {
  const parts = relPath.split('/')
  if (parts.length <= 1) return ''
  return parts.slice(0, -1).slice(-2).join('/')
}

const fileTypeBadge = (relPath: string): { label: string; cls: string } => {
  const lower = relPath.toLowerCase()
  if (lower.endsWith('.ts') || lower.endsWith('.tsx')) return { label: 'TS', cls: 'ft-ts' }
  if (lower.endsWith('.vue')) return { label: 'VUE', cls: 'ft-vue' }
  if (lower.endsWith('.json')) return { label: '{}', cls: 'ft-json' }
  if (lower.endsWith('.css') || lower.endsWith('.scss')) return { label: 'CSS', cls: 'ft-css' }
  if (lower.endsWith('.md')) return { label: 'MD', cls: 'ft-md' }
  if (lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.cjs')) {
    return { label: 'JS', cls: 'ft-js' }
  }
  return { label: '·', cls: 'ft-other' }
}

const requestDiscard = (relPath: string) => {
  confirmDiscardPath.value = confirmDiscardPath.value === relPath ? '' : relPath
}

const confirmDiscard = (relPath: string) => {
  confirmDiscardPath.value = ''
  emit('discard', [relPath])
}
</script>

<style scoped>
.git-changes-sidebar {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.side-filter-box {
  margin: 6px 8px 2px;
  padding: 0 7px;
  height: 26px;
  border-radius: 6px;
  border: 1px solid var(--erj-border);
  background: var(--erj-stage-bg);
  display: flex;
  align-items: center;
  gap: 5px;
}

.filter-icon {
  color: var(--erj-ink-subtle);
  flex-shrink: 0;
}

.side-filter-input {
  flex: 1;
  min-width: 0;
  border: none;
  background: transparent;
  color: var(--erj-ink-primary);
  font-size: 11.5px;
  outline: none;
}

.changes-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 4px 0 12px;
}

.change-group {
  margin-bottom: 6px;
}

.group-head {
  height: 26px;
  padding: 0 10px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
  font-weight: 600;
  color: var(--erj-ink-subtle);
  white-space: nowrap;
}

.group-title {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  white-space: nowrap;
}

.group-count {
  font-size: 10.5px;
  color: var(--erj-ink-muted);
}

.group-act-btn {
  border: none;
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 11px;
  padding: 1px 5px;
  border-radius: 4px;
  cursor: pointer;
  white-space: nowrap;
  flex-shrink: 0;
}

.group-act-btn:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.git-file-row {
  height: 28px;
  padding: 0 8px 0 9px;
  display: flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  color: var(--erj-ink-secondary);
  font-size: 11.5px;
  transition: background-color 0.12s ease;
}

.git-file-row:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.git-file-row.active {
  background: var(--erj-pill-active);
  color: var(--erj-ink-primary);
}

.ft-tag {
  font-size: 10px;
  font-weight: 700;
  min-width: 17px;
  text-align: center;
  flex-shrink: 0;
}

.ft-ts { color: var(--erj-link-ink); }
.ft-vue { color: var(--erj-mint); }
.ft-json { color: var(--erj-amber); }
.ft-css { color: #0284c7; }
.ft-md { color: var(--erj-ink-muted); }
.ft-js { color: #b45309; }
.ft-other { color: var(--erj-ink-subtle); }

.file-label-wrap {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: baseline;
  gap: 4px;
  overflow: hidden;
}

.file-short {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.file-dir {
  display: none;
}

.file-delta {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 10px;
  flex-shrink: 0;
}

.file-delta .add {
  color: var(--erj-mint);
}

.file-delta .del {
  color: var(--erj-coral);
}

.file-act-btn {
  width: 18px;
  height: 18px;
  padding: 0;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  opacity: 0;
  flex-shrink: 0;
}

.git-file-row:hover .file-act-btn,
.git-file-row.active .file-act-btn {
  opacity: 1;
}

.file-act-btn:hover {
  background: var(--erj-border);
  color: var(--erj-ink-primary);
}

.file-act-btn.danger:hover {
  color: var(--erj-coral);
}

.git-letter {
  font-size: 10.5px;
  font-weight: 700;
  width: 12px;
  text-align: center;
  flex-shrink: 0;
}

.gl-M { color: var(--erj-amber); }
.gl-A, .gl-U { color: var(--erj-mint); }
.gl-D { color: var(--erj-coral); }
.gl-R { color: var(--erj-accent); }

.discard-confirm-strip {
  padding: 5px 10px;
  background: var(--erj-surface-subtle);
  border-top: 1px solid var(--erj-border-hairline);
  border-bottom: 1px solid var(--erj-border-hairline);
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.discard-tip {
  font-size: 11px;
  color: var(--erj-coral);
}

.discard-acts {
  display: flex;
  align-items: center;
  gap: 6px;
}

.discard-btn {
  height: 21px;
  padding: 0 7px;
  border-radius: 4px;
  border: 1px solid var(--erj-border);
  background: var(--erj-stage-bg);
  color: var(--erj-ink-secondary);
  font-size: 10.5px;
  cursor: pointer;
}

.discard-btn.danger {
  border-color: var(--erj-coral);
  background: var(--erj-coral);
  color: #ffffff;
}

.group-empty {
  padding: 18px 12px;
  text-align: center;
  font-size: 11.5px;
  color: var(--erj-ink-subtle);
}
</style>
