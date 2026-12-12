<template>
  <div class="diff-review-shell">
    <div class="diff-toolbar">
      <div class="diff-meta">
        <span class="diff-badge">Diff</span>
        <span class="diff-file mono-num" :title="diff.relativePath">{{ shortFileName }}</span>
        <span class="diff-stat-add mono-num">+{{ diff.additions }}</span>
        <span class="diff-stat-del mono-num">-{{ diff.deletions }}</span>
      </div>
      <div class="diff-actions">
        <button type="button" class="diff-btn accept" @click="emit('accept-file')">
          <Check :size="12.5" :stroke-width="1.7" />
          <span>接受变更</span>
        </button>
        <button type="button" class="diff-btn revert" @click="emit('revert-file')">
          <RotateCcw :size="12.5" :stroke-width="1.6" />
          <span>撤回</span>
        </button>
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
import { Check, RotateCcw } from 'lucide-vue-next'
import type { FileDiffRecord } from '../../../../../electron/ipc/protocol'
import { useAppearanceStore } from '@/stores/appearance'
import {
  buildEditorThemeExtension,
  resolveLanguageExtension,
} from './codemirror-theme'

const props = defineProps<{
  diff: FileDiffRecord
  currentContent: string
}>()

const emit = defineEmits<{
  'update:content': [value: string]
  'accept-file': []
  'revert-file': []
  save: []
}>()

const appearanceStore = useAppearanceStore()
const shortFileName = computed(
  () => props.diff.relativePath.split('/').pop() || props.diff.relativePath,
)
const hostRef = ref<HTMLElement | null>(null)
const themeCompartment = new Compartment()
let view: EditorView | null = null

const mountMergeView = () => {
  if (!hostRef.value) return
  view?.destroy()

  const state = EditorState.create({
    doc: props.currentContent,
    extensions: [
      lineNumbers(),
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
      unifiedMergeView({
        original: props.diff.beforeContent,
        highlightChanges: true,
        gutter: true,
        mergeControls: true,
        collapseUnchanged: { margin: 3, minSize: 4 },
      }),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) {
          emit('update:content', update.state.doc.toString())
        }
      }),
    ],
  })

  view = new EditorView({
    state,
    parent: hostRef.value,
  })
}

watch(
  () => [props.diff.relativePath, props.diff.updatedAt],
  () => {
    mountMergeView()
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
  height: 36px;
  padding: 0 12px;
  background: var(--erj-surface-code);
  border-bottom: 1px solid var(--erj-border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-shrink: 0;
}

.diff-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1;
  overflow: hidden;
}

.diff-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.diff-badge {
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 9999px;
  background: var(--erj-accent-soft);
  color: var(--erj-accent);
  border: 1px solid var(--erj-accent-border);
  white-space: nowrap;
  flex-shrink: 0;
}

.diff-file {
  font-size: 12px;
  color: var(--erj-ink-primary);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.diff-stat-add {
  font-size: 11px;
  font-weight: 600;
  color: var(--erj-diff-add-ink);
  white-space: nowrap;
  flex-shrink: 0;
}

.diff-stat-del {
  font-size: 11px;
  font-weight: 600;
  color: var(--erj-diff-del-ink);
  white-space: nowrap;
  flex-shrink: 0;
}

.diff-btn {
  height: 26px;
  padding: 0 10px;
  border-radius: 7px;
  font-size: 12px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
  flex-shrink: 0;
  cursor: pointer;
}

.diff-btn.accept {
  border: 1px solid var(--erj-diff-add-border);
  background: var(--erj-diff-add-bg);
  color: var(--erj-diff-add-ink);
}

.diff-btn.revert {
  border: 1px solid var(--erj-diff-del-border);
  background: var(--erj-surface);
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
