<template>
  <article class="inline-diff-card">
    <header class="diff-card-head">
      <div class="head-left">
        <FileDiff :size="13" :stroke-width="1.7" class="head-icon" />
        <span class="file-path mono-num" :title="diff.relativePath">
          {{ diff.relativePath }}
        </span>
      </div>
      <div class="head-stats mono-num">
        <span class="stat-add">+{{ diff.additions }}</span>
        <span class="stat-del">-{{ diff.deletions }}</span>
      </div>
    </header>

    <div class="diff-preview-body mono-num">
      <div
        v-for="(line, idx) in previewLines"
        :key="idx"
        :class="['preview-line', `line-${line.type}`]"
      >
        <span class="line-sign">{{ line.sign }}</span>
        <span class="line-code">{{ line.text }}</span>
      </div>
    </div>

    <footer class="diff-card-foot">
      <button
        type="button"
        class="foot-btn revert"
        title="通过 Checkpoint 还原此文件改动"
        @click="handleRollback"
      >
        <RotateCcw :size="12" :stroke-width="1.7" />
        <span>回滚此文件</span>
      </button>

      <button
        type="button"
        class="foot-btn expand"
        @click="emit('open-diff', diff.relativePath)"
      >
        <span>展开分屏审查</span>
        <ChevronRight :size="13" :stroke-width="1.8" />
      </button>
    </footer>
  </article>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { message } from 'ant-design-vue'
import { diffLines } from 'diff'
import { ChevronRight, FileDiff, RotateCcw } from 'lucide-vue-next'
import type { FileDiffRecord } from '../../../../../electron/ipc/protocol'
import { useDiffReviewStore } from '@/stores/diffReview'

interface PreviewLine {
  type: 'add' | 'del' | 'ctx'
  sign: '+' | '-' | ' '
  text: string
}

const props = defineProps<{
  diff: FileDiffRecord
}>()

const emit = defineEmits<{
  'open-diff': [relativePath: string]
}>()

const diffStore = useDiffReviewStore()

const previewLines = computed<PreviewLine[]>(() => {
  const parts = diffLines(props.diff.beforeContent, props.diff.afterContent)
  const out: PreviewLine[] = []
  for (const part of parts) {
    const rawLines = part.value.replace(/\n$/, '').split(/\r?\n/)
    if (part.removed) {
      for (const text of rawLines.slice(0, 2)) {
        out.push({ type: 'del', sign: '-', text })
      }
    } else if (part.added) {
      for (const text of rawLines.slice(0, 4)) {
        out.push({ type: 'add', sign: '+', text })
      }
    } else if (out.length > 0 && out.length < 6 && rawLines[0]?.trim()) {
      out.push({ type: 'ctx', sign: ' ', text: rawLines[0] })
    }
    if (out.length >= 6) break
  }
  return out.slice(0, 6)
})

const handleRollback = async () => {
  try {
    await diffStore.revertFile(props.diff.relativePath, props.diff.turnId)
    message.success(`已通过 Checkpoint 还原 ${props.diff.relativePath}`)
  } catch (err) {
    message.error(err instanceof Error ? err.message : '回滚失败')
  }
}
</script>

<style scoped>
.inline-diff-card {
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-border-default);
  background: var(--erj-bg-elevated);
  overflow: hidden;
}

.diff-card-head {
  height: 30px;
  padding: 0 11px;
  border-bottom: 1px solid var(--erj-border-hairline);
  background: transparent;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.head-left {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.head-icon {
  color: var(--erj-accent);
  flex-shrink: 0;
}

.file-path {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--erj-ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.head-stats {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  font-weight: 600;
  flex-shrink: 0;
}

.stat-add {
  color: var(--erj-diff-add-ink);
}

.stat-del {
  color: var(--erj-diff-del-ink);
}

.diff-preview-body {
  padding: 6px 0;
  background: var(--erj-bg-well);
  font-size: calc(var(--erj-code-font-size, 14px) - 1.5px);
  line-height: 1.55;
  overflow-x: auto;
}

.preview-line {
  padding: 1px 12px;
  display: flex;
  align-items: baseline;
  gap: 8px;
  white-space: pre;
}

.preview-line.line-add {
  background: var(--erj-diff-add-bg);
  box-shadow: inset 3px 0 0 var(--erj-mint);
  color: var(--erj-ink-primary);
}

.preview-line.line-del {
  background: var(--erj-diff-del-bg);
  box-shadow: inset 3px 0 0 var(--erj-coral);
  color: var(--erj-ink-secondary);
}

.preview-line.line-ctx {
  color: var(--erj-ink-muted);
}

.line-sign {
  width: 10px;
  flex-shrink: 0;
  font-weight: 700;
}

.line-add .line-sign {
  color: var(--erj-mint);
}

.line-del .line-sign {
  color: var(--erj-coral);
}

.line-code {
  min-width: 0;
}

.diff-card-foot {
  padding: 6px 10px;
  border-top: 1px solid var(--erj-border-hairline);
  background: transparent;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.foot-btn {
  height: 24px;
  padding: 0 8px;
  border: none;
  border-radius: 6px;
  background: transparent;
  font-size: 11.5px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
}

.foot-btn.revert {
  color: var(--erj-ink-muted);
}

.foot-btn.revert:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-coral);
}

.foot-btn.expand {
  color: var(--erj-accent);
}

.foot-btn.expand:hover {
  background: var(--erj-surface-subtle);
}
</style>
