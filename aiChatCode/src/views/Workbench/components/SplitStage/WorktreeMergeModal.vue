<template>
  <Teleport to="body">
    <div v-if="open" class="wt-modal-mask" @click.self="handleClose">
      <div class="wt-modal-card" role="dialog" aria-modal="true" aria-label="Worktree 回流合并">
        <header class="wt-modal-head">
          <div class="wt-modal-title-wrap">
            <GitMerge :size="15" :stroke-width="1.65" class="title-icon" />
            <span class="wt-modal-title">Worktree 回流合并</span>
          </div>
          <button type="button" class="wt-close-btn" title="关闭" @click="handleClose">
            <X :size="14" :stroke-width="1.65" />
          </button>
        </header>

        <div class="wt-modal-body">
          <div class="wt-route-row">
            <div class="wt-branch-box">
              <span class="field-caption">当前隔离分支</span>
              <span class="branch-pill mono-num">{{ sourceBranch }}</span>
            </div>
            <ArrowRight :size="14" :stroke-width="1.6" class="route-arrow" />
            <div class="wt-branch-box">
              <label class="field-caption" for="wt-target-branch">目标基线分支</label>
              <select
                id="wt-target-branch"
                v-model="selectedTargetBranch"
                class="wt-select mono-num"
              >
                <option v-for="b in candidateBranches" :key="b" :value="b">{{ b }}</option>
              </select>
            </div>
          </div>

          <div class="wt-field">
            <span class="field-caption">合并策略</span>
            <div class="strategy-grid">
              <button
                type="button"
                :class="['strategy-opt', { active: strategy === 'squash' }]"
                @click="strategy = 'squash'"
              >
                <span class="opt-title">Squash 合并（推荐）</span>
                <span class="opt-desc">将隔离分支全部更改压缩为一条整洁提交合入目标分支</span>
              </button>
              <button
                type="button"
                :class="['strategy-opt', { active: strategy === 'merge' }]"
                @click="strategy = 'merge'"
              >
                <span class="opt-title">普通 Merge</span>
                <span class="opt-desc">使用 --no-ff 保留隔离分支的完整提交历史</span>
              </button>
            </div>
          </div>

          <div class="wt-field">
            <label class="field-caption" for="wt-merge-msg">合并提交说明</label>
            <input
              id="wt-merge-msg"
              v-model="commitMessage"
              type="text"
              class="wt-input mono-num"
              placeholder="输入合并后的提交说明"
            />
          </div>

          <label class="wt-checkbox-row">
            <input v-model="cleanupAfterMerge" type="checkbox" />
            <span>合并成功后同步清理 Worktree 目录与临时分支（自动释放终端与监听句柄）</span>
          </label>

          <WorktreeConflictGuide
            v-if="conflictState"
            :conflict="conflictState"
            :agent-busy="agentBusy"
            @open-file="emit('open-conflict-file', $event)"
            @open-terminal="emit('open-terminal')"
            @delegate-agent="emit('delegate-agent', $event)"
          />

          <div v-else-if="errorText" class="wt-error-box">{{ errorText }}</div>
        </div>

        <footer class="wt-modal-foot">
          <div class="foot-left">
            <button
              v-if="!confirmRemoveOnly"
              type="button"
              class="wt-danger-ghost"
              :disabled="submitting"
              @click="confirmRemoveOnly = true"
            >
              仅删除此 Worktree
            </button>
            <div v-else class="remove-confirm-inline">
              <button
                type="button"
                class="wt-danger-solid"
                :disabled="submitting"
                @click="handleRemoveOnly"
              >
                确认删除（不合并）
              </button>
              <button
                type="button"
                class="wt-ghost-btn"
                :disabled="submitting"
                @click="confirmRemoveOnly = false"
              >
                取消
              </button>
            </div>
          </div>

          <div class="foot-right">
            <button
              type="button"
              class="wt-ghost-btn"
              :disabled="submitting"
              @click="handleClose"
            >
              取消
            </button>
            <button
              type="button"
              :class="conflictState ? 'wt-ghost-btn' : 'wt-primary-btn'"
              :disabled="submitting || !selectedTargetBranch"
              @click="handleMerge"
            >
              {{ submitting ? '处理中...' : conflictState ? '重新尝试合并' : '执行回流合并' }}
            </button>
          </div>
        </footer>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ArrowRight, GitMerge, X } from 'lucide-vue-next'
import type {
  GitWorktreeMergeConflict,
  GitWorktreeMergeStrategy,
} from '../../../../../electron/ipc/protocol'
import WorktreeConflictGuide from './WorktreeConflictGuide.vue'

const props = defineProps<{
  open: boolean
  worktreePath: string
  sourceBranch: string
  defaultTargetBranch?: string
  branches: string[]
  agentBusy?: boolean
}>()

const emit = defineEmits<{
  close: []
  merge: [
    payload: {
      worktreePath: string
      targetBranch: string
      strategy: GitWorktreeMergeStrategy
      commitMessage: string
      cleanupAfterMerge: boolean
    },
  ]
  'remove-only': [payload: { worktreePath: string }]
  'open-conflict-file': [relativePath: string]
  'open-terminal': []
  'delegate-agent': [conflict: GitWorktreeMergeConflict]
}>()

const strategy = ref<GitWorktreeMergeStrategy>('squash')
const selectedTargetBranch = ref('')
const commitMessage = ref('')
const cleanupAfterMerge = ref(true)
const confirmRemoveOnly = ref(false)
const submitting = ref(false)
const errorText = ref('')
const conflictState = ref<GitWorktreeMergeConflict | null>(null)

const candidateBranches = computed(() => {
  const filtered = props.branches.filter((b) => b && b !== props.sourceBranch)
  if (
    props.defaultTargetBranch &&
    props.defaultTargetBranch !== props.sourceBranch &&
    !filtered.includes(props.defaultTargetBranch)
  ) {
    return [props.defaultTargetBranch, ...filtered]
  }
  return filtered
})

watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) return
    errorText.value = ''
    conflictState.value = null
    confirmRemoveOnly.value = false
    submitting.value = false
    selectedTargetBranch.value =
      (props.defaultTargetBranch && props.defaultTargetBranch !== props.sourceBranch
        ? props.defaultTargetBranch
        : candidateBranches.value[0]) || ''
    commitMessage.value = `feat(worktree): 合并隔离分支 ${props.sourceBranch} 的变更`
  },
)

watch([selectedTargetBranch, strategy], () => {
  if (conflictState.value) {
    conflictState.value = null
  }
})

const setSubmitting = (busy: boolean, error = '') => {
  submitting.value = busy
  errorText.value = error
  if (busy || error) {
    conflictState.value = null
  }
}

const setConflict = (conflict: GitWorktreeMergeConflict | null) => {
  submitting.value = false
  errorText.value = ''
  conflictState.value = conflict
}

defineExpose({ setSubmitting, setConflict })

const handleClose = () => {
  if (submitting.value) return
  emit('close')
}

const handleMerge = () => {
  if (!selectedTargetBranch.value || submitting.value) return
  errorText.value = ''
  conflictState.value = null
  emit('merge', {
    worktreePath: props.worktreePath,
    targetBranch: selectedTargetBranch.value,
    strategy: strategy.value,
    commitMessage: commitMessage.value.trim(),
    cleanupAfterMerge: cleanupAfterMerge.value,
  })
}

const handleRemoveOnly = () => {
  if (submitting.value) return
  errorText.value = ''
  conflictState.value = null
  emit('remove-only', { worktreePath: props.worktreePath })
}
</script>

<style scoped>
.wt-modal-mask {
  position: fixed;
  inset: 0;
  z-index: 1200;
  background: var(--erj-modal-backdrop);
  backdrop-filter: blur(8px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
}

.wt-modal-card {
  width: 100%;
  max-width: 520px;
  max-height: min(88vh, 720px);
  border-radius: var(--erj-radius-lg);
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  box-shadow: var(--erj-shadow-modal);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.wt-modal-head {
  height: 44px;
  flex-shrink: 0;
  padding: 0 16px;
  border-bottom: 1px solid var(--erj-border-hairline);
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.wt-modal-title-wrap {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.title-icon {
  color: var(--erj-accent);
}

.wt-modal-title {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.wt-close-btn {
  width: 26px;
  height: 26px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.wt-close-btn:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.wt-modal-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.wt-route-row {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: end;
  gap: 10px;
}

.wt-branch-box {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
}

.route-arrow {
  color: var(--erj-ink-subtle);
  margin-bottom: 7px;
}

.field-caption {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--erj-ink-muted);
}

.branch-pill {
  height: 30px;
  padding: 0 10px;
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-accent-border);
  background: var(--erj-accent-soft);
  color: var(--erj-link-ink);
  font-size: 12px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.wt-select,
.wt-input {
  height: 30px;
  padding: 0 10px;
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-border);
  background: var(--erj-stage-bg);
  color: var(--erj-ink-primary);
  font-size: 12px;
  outline: none;
}

.wt-select:focus,
.wt-input:focus {
  border-color: var(--erj-accent);
}

.wt-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.strategy-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.strategy-opt {
  padding: 9px 10px;
  border-radius: 8px;
  border: 1px solid var(--erj-border-hairline);
  background: var(--erj-stage-bg);
  text-align: left;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 3px;
  transition: border-color 0.14s ease, background-color 0.14s ease;
}

.strategy-opt:hover {
  border-color: var(--erj-border-strong);
}

.strategy-opt.active {
  border-color: var(--erj-accent);
  background: var(--erj-surface-subtle);
}

.opt-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.opt-desc {
  font-size: 11px;
  line-height: 1.45;
  color: var(--erj-ink-muted);
}

.wt-checkbox-row {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 12px;
  color: var(--erj-ink-secondary);
  cursor: pointer;
}

.wt-error-box {
  padding: 8px 10px;
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-coral-border);
  border-left: 3px solid var(--erj-coral);
  background: var(--erj-coral-soft);
  color: var(--erj-diff-del-ink);
  font-size: 11.5px;
  line-height: 1.45;
}

.wt-modal-foot {
  flex-shrink: 0;
  padding: 12px 16px;
  border-top: 1px solid var(--erj-border-hairline);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.foot-left,
.foot-right,
.remove-confirm-inline {
  display: flex;
  align-items: center;
  gap: 7px;
}

.wt-ghost-btn,
.wt-danger-ghost {
  height: 28px;
  padding: 0 10px;
  border-radius: 6px;
  border: 1px solid var(--erj-border);
  background: transparent;
  color: var(--erj-ink-secondary);
  font-size: 12px;
  cursor: pointer;
}

.wt-ghost-btn:hover:not(:disabled) {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.wt-danger-ghost {
  border-color: transparent;
  color: var(--erj-coral);
}

.wt-danger-ghost:hover:not(:disabled) {
  background: var(--erj-coral-soft);
}

.wt-danger-solid {
  height: 28px;
  padding: 0 10px;
  border-radius: 6px;
  border: none;
  background: var(--erj-coral);
  color: var(--erj-on-accent, #ffffff);
  font-size: 12px;
  cursor: pointer;
}

.wt-primary-btn {
  height: 28px;
  padding: 0 14px;
  border-radius: 6px;
  border: none;
  background: var(--erj-accent);
  color: var(--erj-on-accent, #ffffff);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}

.wt-primary-btn:hover:not(:disabled) {
  background: var(--erj-accent-hover);
}

.wt-primary-btn:disabled,
.wt-danger-solid:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}
</style>
