<template>
  <section class="wt-conflict-card" role="alert" aria-label="Worktree 合并冲突引导">
    <header class="conflict-head">
      <AlertTriangle :size="15" :stroke-width="1.75" class="head-icon" />
      <div class="head-copy">
        <div class="head-title-row">
          <h4 class="conflict-title">检测到 {{ conflict.files.length }} 个文件合并冲突</h4>
          <span v-if="conflict.isRemote" class="env-badge mono-num">SSH 远端</span>
        </div>
        <p class="conflict-sub">
          {{
            conflict.abortedCleanly
              ? `主仓库已自动回滚并保持洁净。请先在隔离分支 ${conflict.sourceBranch} 中同步基线 ${conflict.targetBranch} 并解决冲突，再重新合并。`
              : `合并已中止。请检查主仓库状态并在 ${conflict.sourceBranch} 中同步 ${conflict.targetBranch} 后重试。`
          }}
        </p>
      </div>
    </header>

    <div class="conflict-files-box">
      <div class="box-caption">
        <span>冲突文件清单（点击定位至编辑器）</span>
        <span class="file-count mono-num">{{ conflict.files.length }}</span>
      </div>
      <div class="files-scroll">
        <button
          v-for="filePath in conflict.files"
          :key="filePath"
          type="button"
          class="file-row"
          :title="`在编辑器中打开 ${filePath}`"
          @click="emit('open-file', filePath)"
        >
          <FileWarning :size="13" :stroke-width="1.65" class="file-icon" />
          <span class="file-name mono-num">{{ extractFileName(filePath) }}</span>
          <span v-if="extractDirPath(filePath)" class="file-dir mono-num">
            {{ extractDirPath(filePath) }}
          </span>
          <span class="file-open-hint">打开</span>
        </button>
      </div>
    </div>

    <div class="cmd-well mono-num">
      <code>{{ syncCommand }}</code>
      <button type="button" class="copy-btn" title="复制基线同步命令" @click="copyCommand">
        <Copy :size="12" :stroke-width="1.65" />
        <span>复制</span>
      </button>
    </div>

    <footer class="conflict-actions">
      <button type="button" class="act-ghost" @click="emit('open-terminal')">
        <SquareTerminal :size="13" :stroke-width="1.65" />
        <span>打开 Worktree 终端</span>
      </button>
      <button
        type="button"
        class="act-primary"
        :disabled="agentBusy"
        :title="agentBusy ? '当前会话正在执行任务，请等待完成后派发' : '由 Agent 在当前隔离分支同步基线并解决冲突'"
        @click="emit('delegate-agent', conflict)"
      >
        <Sparkles :size="13" :stroke-width="1.65" />
        <span>{{ agentBusy ? 'Agent 执行中...' : '交给 Agent 同步基线解冲突' }}</span>
      </button>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { message } from 'ant-design-vue'
import { AlertTriangle, Copy, FileWarning, Sparkles, SquareTerminal } from 'lucide-vue-next'
import type { GitWorktreeMergeConflict } from '../../../../../electron/ipc/protocol'

const props = defineProps<{
  conflict: GitWorktreeMergeConflict
  agentBusy?: boolean
}>()

const emit = defineEmits<{
  'open-file': [relativePath: string]
  'open-terminal': []
  'delegate-agent': [conflict: GitWorktreeMergeConflict]
}>()

const syncCommand = computed(() => `git merge ${props.conflict.targetBranch}`)

const extractFileName = (rawPath: string): string => {
  const normalized = rawPath.replace(/\\/g, '/')
  const idx = normalized.lastIndexOf('/')
  return idx === -1 ? normalized : normalized.slice(idx + 1)
}

const extractDirPath = (rawPath: string): string => {
  const normalized = rawPath.replace(/\\/g, '/')
  const idx = normalized.lastIndexOf('/')
  return idx <= 0 ? '' : normalized.slice(0, idx)
}

const copyCommand = async () => {
  try {
    await navigator.clipboard.writeText(syncCommand.value)
    message.success('已复制同步基线命令')
  } catch {
    message.warning('复制失败，请手动选中命令复制')
  }
}
</script>

<style scoped>
.wt-conflict-card {
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-amber-border);
  border-left: 3px solid var(--erj-amber);
  background: var(--erj-amber-soft);
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.conflict-head {
  display: flex;
  align-items: flex-start;
  gap: 9px;
}

.head-icon {
  flex-shrink: 0;
  margin-top: 2px;
  color: var(--erj-amber);
}

.head-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.head-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.conflict-title {
  margin: 0;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.env-badge {
  height: 18px;
  padding: 0 6px;
  border-radius: 4px;
  border: 1px solid var(--erj-amber-border);
  background: var(--erj-surface);
  color: var(--erj-amber-ink);
  font-size: 10.5px;
  display: inline-flex;
  align-items: center;
}

.conflict-sub {
  margin: 0;
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--erj-ink-secondary);
}

.conflict-files-box {
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  overflow: hidden;
}

.box-caption {
  height: 26px;
  padding: 0 10px;
  border-bottom: 1px solid var(--erj-border-hairline);
  background: var(--erj-surface-code);
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11px;
  color: var(--erj-ink-muted);
}

.file-count {
  color: var(--erj-ink-secondary);
  font-weight: 600;
}

.files-scroll {
  max-height: 124px;
  overflow-y: auto;
  padding: 3px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.file-row {
  width: 100%;
  height: 26px;
  padding: 0 7px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--erj-ink-primary);
  display: flex;
  align-items: center;
  gap: 7px;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.12s ease;
}

.file-row:hover {
  background: var(--erj-surface-subtle);
}

.file-icon {
  flex-shrink: 0;
  color: var(--erj-amber);
}

.file-name {
  flex-shrink: 0;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--erj-ink-primary);
}

.file-dir {
  flex: 1;
  min-width: 0;
  font-size: 11px;
  color: var(--erj-ink-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.file-open-hint {
  flex-shrink: 0;
  font-size: 11px;
  color: var(--erj-link-ink);
  opacity: 0;
  transition: opacity 0.12s ease;
}

.file-row:hover .file-open-hint {
  opacity: 1;
}

.cmd-well {
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-border);
  background: var(--erj-surface-code);
  padding: 6px 9px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 11.5px;
}

.cmd-well code {
  flex: 1;
  min-width: 0;
  font-family: var(--erj-font-mono);
  color: var(--erj-ink-primary);
  word-break: break-all;
  user-select: all;
}

.copy-btn {
  flex-shrink: 0;
  height: 22px;
  padding: 0 7px;
  border-radius: 4px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  color: var(--erj-ink-secondary);
  font-size: 11px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.copy-btn:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.conflict-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 8px;
}

.act-ghost,
.act-primary {
  height: 28px;
  padding: 0 11px;
  border-radius: var(--erj-radius-sm);
  font-size: 12px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  transition: background-color 0.14s ease, opacity 0.14s ease;
}

.act-ghost {
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  color: var(--erj-ink-secondary);
}

.act-ghost:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.act-primary {
  border: 1px solid transparent;
  background: var(--erj-accent);
  color: var(--erj-on-accent, #ffffff);
}

.act-primary:hover:not(:disabled) {
  background: var(--erj-accent-hover);
}

.act-primary:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
</style>
