<template>
  <div class="diff-review-shell">
    <div class="diff-toolbar">
      <div class="diff-meta" :title="diff.relativePath">
        <span :class="['ft-tag', 'mono-num', fileType.cls]">{{ fileType.label }}</span>
        <span class="diff-file">{{ shortFileName }}</span>
        <span v-if="dirPath" class="diff-dir">{{ dirPath }}</span>
        <span v-if="effectiveMode === 'git-commit' && commitShortHash" class="diff-commit-tag mono-num">
          {{ commitShortHash }}
        </span>
      </div>
      <div class="diff-actions">
        <span class="diff-stat-add mono-num">+{{ diff.additions }}</span>
        <span class="diff-stat-del mono-num">-{{ diff.deletions }}</span>
        <template v-if="effectiveMode === 'git-commit'">
          <span class="diff-readonly-tag">只读</span>
          <button type="button" class="diff-ghost-btn" @click="emit('close-preview')">
            返回工作区
          </button>
        </template>
        <template v-else-if="effectiveMode === 'git-working'">
          <button
            type="button"
            class="diff-ghost-btn accept"
            @click="isStaged ? emit('unstage-file') : emit('stage-file')"
          >
            {{ isStaged ? '取消暂存' : '暂存' }}
          </button>
          <button type="button" class="diff-ghost-btn revert" @click="emit('discard-file')">
            丢弃
          </button>
        </template>
        <template v-else>
          <button type="button" class="diff-ghost-btn accept" @click="emit('accept-file')">
            采纳
          </button>
          <button type="button" class="diff-ghost-btn revert" @click="emit('revert-file')">
            还原
          </button>
        </template>
      </div>
    </div>

    <div ref="hostRef" class="diff-cm-host" />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { unifiedMergeView } from '@codemirror/merge'
import { Compartment, EditorState } from '@codemirror/state'
import { EditorView, keymap, lineNumbers } from '@codemirror/view'
import type { FileDiffRecord } from '../../../../../electron/ipc/protocol'
import { useAppearanceStore } from '@/stores/appearance'
import {
  createJumpHighlightExtension,
  revealEditorLocation,
  type CodeMirrorRevealRequest,
} from './codemirror-reveal'
import {
  buildEditorThemeExtension,
  resolveLanguageExtension,
} from './codemirror-theme'

export interface DiffReviewContentInput {
  relativePath: string
  beforeContent: string
  additions: number
  deletions: number
  updatedAt?: number
}

const props = defineProps<{
  diff: FileDiffRecord | DiffReviewContentInput
  currentContent: string
  revealTarget?: CodeMirrorRevealRequest | null
  diffMode?: 'checkpoint' | 'git-working' | 'git-commit'
  readonly?: boolean
  commitShortHash?: string
  isStaged?: boolean
}>()

const emit = defineEmits<{
  'update:content': [value: string]
  'accept-file': []
  'revert-file': []
  'stage-file': []
  'unstage-file': []
  'discard-file': []
  'close-preview': []
  save: []
}>()

const appearanceStore = useAppearanceStore()

const effectiveMode = computed(() => props.diffMode || 'checkpoint')
const isReadonlyView = computed(
  () => Boolean(props.readonly) || effectiveMode.value === 'git-commit',
)

const shortFileName = computed(
  () => props.diff.relativePath.split('/').pop() || props.diff.relativePath,
)

const dirPath = computed(() => {
  const parts = props.diff.relativePath.split('/')
  return parts.length > 1 ? parts.slice(0, -1).join('/') : ''
})

const fileType = computed(() => {
  const lower = props.diff.relativePath.toLowerCase()
  if (lower.endsWith('.ts') || lower.endsWith('.tsx')) return { label: 'TS', cls: 'ft-ts' }
  if (lower.endsWith('.vue')) return { label: 'VUE', cls: 'ft-vue' }
  if (lower.endsWith('.json')) return { label: '{}', cls: 'ft-json' }
  if (lower.endsWith('.css') || lower.endsWith('.scss')) return { label: 'CSS', cls: 'ft-css' }
  if (lower.endsWith('.md')) return { label: 'MD', cls: 'ft-md' }
  return { label: '·', cls: 'ft-other' }
})

const hostRef = ref<HTMLElement | null>(null)
const themeCompartment = new Compartment()
let view: EditorView | null = null
let cancelPendingReveal: (() => void) | null = null
let lastAppliedRevealSeq = 0

const applyRevealIfNeeded = (target?: CodeMirrorRevealRequest | null) => {
  if (!view || !target || target.seq === lastAppliedRevealSeq) return
  lastAppliedRevealSeq = target.seq
  cancelPendingReveal?.()
  cancelPendingReveal = revealEditorLocation(view, target)
}

const mountMergeView = () => {
  if (!hostRef.value) return
  view?.destroy()

  const state = EditorState.create({
    doc: props.currentContent,
    extensions: [
      lineNumbers(),
      createJumpHighlightExtension(),
      ...(isReadonlyView.value
        ? [EditorState.readOnly.of(true), EditorView.editable.of(false)]
        : [
            history(),
            keymap.of([
              {
                key: 'Mod-s',
                preventDefault: true,
                run: () => {
                  emit('save')
                  return true
                },
              },
              ...defaultKeymap,
              ...historyKeymap,
            ]),
          ]),
      resolveLanguageExtension(props.diff.relativePath),
      themeCompartment.of(
        buildEditorThemeExtension(appearanceStore.isDark, appearanceStore.codeFontSize),
      ),
      EditorState.phrases.of({
        Accept: '采纳块',
        Reject: '还原',
        '$ unchanged lines': '已折叠 $ 行未改动代码',
        '$ more lines': '展开其余 $ 行',
      }),
      EditorView.lineWrapping,
      unifiedMergeView({
        original: props.diff.beforeContent,
        highlightChanges: true,
        gutter: false,
        mergeControls: !isReadonlyView.value,
        collapseUnchanged: { margin: 3, minSize: 4 },
      }),
      ...(isReadonlyView.value
        ? []
        : [
            EditorView.updateListener.of((update) => {
              if (update.docChanged) {
                emit('update:content', update.state.doc.toString())
              }
            }),
          ]),
    ],
  })

  view = new EditorView({
    state,
    parent: hostRef.value,
  })
  applyRevealIfNeeded(props.revealTarget)
}

watch(
  () => [
    props.diff.relativePath,
    props.diff.beforeContent,
    props.diff.updatedAt,
    props.diffMode,
    props.readonly,
    props.commitShortHash,
  ],
  () => {
    mountMergeView()
  },
)

watch(
  () => props.revealTarget?.seq,
  () => {
    applyRevealIfNeeded(props.revealTarget)
  },
)

watch(
  () => [appearanceStore.isDark, appearanceStore.codeFontSize] as const,
  ([isDark, fontSize]) => {
    if (!view) return
    view.dispatch({
      effects: themeCompartment.reconfigure(buildEditorThemeExtension(isDark, fontSize)),
    })
  },
)

onMounted(() => {
  mountMergeView()
})

onBeforeUnmount(() => {
  cancelPendingReveal?.()
  cancelPendingReveal = null
  view?.destroy()
  view = null
})
</script>

<style scoped>
.diff-review-shell {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.diff-toolbar {
  height: 30px;
  padding: 0 12px;
  background: var(--erj-stage-bg);
  border-bottom: 1px solid var(--erj-border-hairline);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-shrink: 0;
}

.diff-commit-tag {
  padding: 1px 6px;
  border-radius: 4px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-secondary);
  font-size: 10.5px;
  flex-shrink: 0;
}

.diff-readonly-tag {
  font-size: 10.5px;
  color: var(--erj-ink-subtle);
  padding: 0 4px;
}

.diff-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  flex: 1;
  overflow: hidden;
}

.ft-tag {
  font-size: 9.5px;
  font-weight: 700;
  flex-shrink: 0;
}

.ft-ts {
  color: #3b82f6;
}

.ft-vue {
  color: #10b981;
}

.ft-json {
  color: #f59e0b;
}

.ft-css {
  color: #38bdf8;
}

.ft-md,
.ft-other {
  color: var(--erj-ink-muted);
}

.diff-file {
  font-size: 12px;
  font-weight: 500;
  color: var(--erj-ink-primary);
  white-space: nowrap;
  flex-shrink: 0;
}

.diff-dir {
  font-size: 11px;
  color: var(--erj-ink-subtle);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.diff-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.diff-stat-add {
  font-size: 11px;
  color: var(--erj-mint);
  white-space: nowrap;
}

.diff-stat-del {
  font-size: 11px;
  color: var(--erj-coral);
  white-space: nowrap;
  margin-right: 4px;
}

.diff-ghost-btn {
  height: 22px;
  padding: 0 7px;
  border: none;
  border-radius: 5px;
  background: transparent;
  font-size: 11px;
  font-weight: 500;
  color: var(--erj-ink-muted);
  cursor: pointer;
  white-space: nowrap;
}

.diff-ghost-btn:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.diff-ghost-btn.revert:hover {
  color: var(--erj-coral);
}

.diff-cm-host {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.diff-cm-host :deep(.cm-editor) {
  height: 100%;
}
</style>
