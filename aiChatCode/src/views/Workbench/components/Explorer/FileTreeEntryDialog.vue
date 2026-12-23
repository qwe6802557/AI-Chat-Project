<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="entry-dialog-mask"
      role="dialog"
      aria-modal="true"
      :aria-label="title"
      @mousedown.self="emit('cancel')"
    >
      <div class="entry-dialog-card">
        <div class="dialog-title">{{ title }}</div>
        <div v-if="description" class="dialog-desc mono-num">{{ description }}</div>

        <input
          v-if="mode !== 'delete'"
          ref="inputRef"
          v-model="draftValue"
          type="text"
          class="dialog-input mono-num"
          :placeholder="placeholder"
          @keydown.enter.prevent="submit"
          @keydown.esc.prevent="emit('cancel')"
        />

        <div class="dialog-actions">
          <button type="button" class="dialog-btn" :disabled="submitting" @click="emit('cancel')">
            取消
          </button>
          <button
            type="button"
            class="dialog-btn"
            :class="mode === 'delete' ? 'is-danger' : 'is-primary'"
            :disabled="submitting || (mode !== 'delete' && !draftValue.trim())"
            @click="submit"
          >
            {{ submitting ? '处理中...' : confirmLabel }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'

export type FileTreeDialogMode = 'new-file' | 'new-folder' | 'rename' | 'delete'

const props = defineProps<{
  open: boolean
  mode: FileTreeDialogMode
  title: string
  description?: string
  placeholder?: string
  confirmLabel: string
  initialValue?: string
  submitting?: boolean
}>()

const emit = defineEmits<{
  cancel: []
  confirm: [value: string]
}>()

const inputRef = ref<HTMLInputElement | null>(null)
const draftValue = ref('')

const handleWindowKeydown = (event: KeyboardEvent) => {
  if (!props.open) return
  if (event.key === 'Escape') {
    event.preventDefault()
    emit('cancel')
  } else if (event.key === 'Enter' && props.mode === 'delete') {
    event.preventDefault()
    submit()
  }
}

watch(
  () => [props.open, props.initialValue, props.mode] as const,
  async ([isOpen, initial]) => {
    if (!isOpen) {
      window.removeEventListener('keydown', handleWindowKeydown, true)
      return
    }
    draftValue.value = initial || ''
    window.addEventListener('keydown', handleWindowKeydown, true)
    await nextTick()
    if (props.mode !== 'delete' && inputRef.value) {
      inputRef.value.focus()
      if (props.mode === 'rename') {
        const dotIdx = draftValue.value.lastIndexOf('.')
        inputRef.value.setSelectionRange(0, dotIdx > 0 ? dotIdx : draftValue.value.length)
      }
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleWindowKeydown, true)
})

const submit = () => {
  if (props.submitting) return
  if (props.mode !== 'delete' && !draftValue.value.trim()) return
  emit('confirm', draftValue.value.trim())
}
</script>

<style scoped>
.entry-dialog-mask {
  position: fixed;
  inset: 0;
  z-index: 1650;
  background: var(--erj-modal-backdrop);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
}

.entry-dialog-card {
  width: min(400px, 100%);
  padding: 16px 18px;
  border-radius: var(--erj-radius-lg);
  background: var(--erj-bg-elevated);
  border: 1px solid var(--erj-border-default);
  box-shadow: var(--erj-shadow-popover);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.dialog-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.dialog-desc {
  font-size: 12px;
  color: var(--erj-ink-muted);
  word-break: break-all;
  line-height: 1.5;
}

.dialog-input {
  width: 100%;
  height: 34px;
  padding: 0 10px;
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-border-default);
  background: var(--erj-surface-code);
  color: var(--erj-ink-primary);
  font-size: 12.5px;
  outline: none;
  transition: border-color 0.14s ease;
}

.dialog-input:focus {
  border-color: var(--erj-accent);
}

.dialog-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 4px;
}

.dialog-btn {
  height: 30px;
  padding: 0 14px;
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-border-default);
  background: var(--erj-surface);
  color: var(--erj-ink-primary);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 0.12s ease, border-color 0.12s ease;
}

.dialog-btn:hover:not(:disabled) {
  background: var(--erj-bg-active);
}

.dialog-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.dialog-btn.is-primary {
  background: var(--erj-cta-bg);
  border-color: var(--erj-cta-bg);
  color: var(--erj-cta-ink);
}

.dialog-btn.is-primary:hover:not(:disabled) {
  background: var(--erj-cta-hover);
  border-color: var(--erj-cta-hover);
}

.dialog-btn.is-danger {
  background: var(--erj-coral);
  border-color: var(--erj-coral);
  color: var(--erj-on-accent);
}

.dialog-btn.is-danger:hover:not(:disabled) {
  filter: brightness(1.06);
}
</style>
