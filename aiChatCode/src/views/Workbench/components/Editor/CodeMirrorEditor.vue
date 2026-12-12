<template>
  <div ref="containerRef" class="cm-editor-host" />
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { Compartment, EditorState } from '@codemirror/state'
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter } from '@codemirror/view'
import { useAppearanceStore } from '@/stores/appearance'
import {
  buildEditorThemeExtension,
  resolveLanguageExtension,
} from './codemirror-theme'

const props = defineProps<{
  modelValue: string
  filePath: string
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string]
  save: []
}>()

const appearanceStore = useAppearanceStore()
const containerRef = ref<HTMLElement | null>(null)
const themeCompartment = new Compartment()
let view: EditorView | null = null
let suppressEmit = false

const createEditor = () => {
  if (!containerRef.value) return
  view?.destroy()

  const saveShortcut = keymap.of([
    {
      key: 'Mod-s',
      preventDefault: true,
      run: () => {
        emit('save')
        return true
      },
    },
  ])

  const state = EditorState.create({
    doc: props.modelValue,
    extensions: [
      lineNumbers(),
      highlightActiveLine(),
      highlightActiveLineGutter(),
      history(),
      saveShortcut,
      keymap.of([...defaultKeymap, ...historyKeymap]),
      resolveLanguageExtension(props.filePath),
      themeCompartment.of(
        buildEditorThemeExtension(appearanceStore.isDark, appearanceStore.codeFontSize),
      ),
      EditorView.updateListener.of((update) => {
        if (!suppressEmit && update.docChanged) {
          emit('update:modelValue', update.state.doc.toString())
        }
      }),
    ],
  })

  view = new EditorView({
    state,
    parent: containerRef.value,
  })
}

watch(
  () => props.filePath,
  () => {
    createEditor()
  },
)

watch(
  () => props.modelValue,
  (nextValue) => {
    if (!view) return
    const current = view.state.doc.toString()
    if (nextValue === current) return
    suppressEmit = true
    view.dispatch({
      changes: { from: 0, to: current.length, insert: nextValue },
    })
    suppressEmit = false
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
  createEditor()
})

onBeforeUnmount(() => {
  view?.destroy()
  view = null
})
</script>

<style scoped>
.cm-editor-host {
  width: 100%;
  height: 100%;
  overflow: hidden;
}
</style>
