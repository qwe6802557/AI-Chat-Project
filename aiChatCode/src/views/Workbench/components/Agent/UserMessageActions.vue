<template>
  <div class="user-msg-actions" :class="{ 'is-pinned': pinned }">
    <span class="user-msg-age mono-num">{{ ageLabel }}</span>

    <button
      type="button"
      class="user-act-btn"
      :disabled="!hasCopyText"
      aria-label="复制"
      @click="handleCopy"
    >
      <Check v-if="copied" :size="13.5" :stroke-width="1.8" class="is-copied" />
      <Copy v-else :size="13.5" :stroke-width="1.6" />
      <span class="user-act-tooltip">{{ copied ? '已复制' : '复制' }}</span>
    </button>

    <template v-if="allowMutations">
      <button
        type="button"
        class="user-act-btn"
        :disabled="busy"
        aria-label="撤回至此处"
        @click="emit('rewind')"
      >
        <Undo2 :size="13.5" :stroke-width="1.6" />
        <span class="user-act-tooltip">撤回至此处</span>
      </button>

      <button
        type="button"
        class="user-act-btn"
        :disabled="busy"
        aria-label="编辑消息"
        @click="emit('edit')"
      >
        <Pencil :size="13.5" :stroke-width="1.6" />
        <span class="user-act-tooltip">编辑消息</span>
      </button>
    </template>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { Check, Copy, Pencil, Undo2 } from 'lucide-vue-next'

withDefaults(
  defineProps<{
    ageLabel: string
    hasCopyText?: boolean
    allowMutations?: boolean
    busy?: boolean
    pinned?: boolean
  }>(),
  {
    hasCopyText: true,
    allowMutations: true,
    busy: false,
    pinned: false,
  },
)

const emit = defineEmits<{
  copy: []
  rewind: []
  edit: []
}>()

const copied = ref(false)
let copiedTimer: ReturnType<typeof setTimeout> | null = null

const handleCopy = () => {
  emit('copy')
  copied.value = true
  if (copiedTimer) clearTimeout(copiedTimer)
  copiedTimer = setTimeout(() => {
    copied.value = false
    copiedTimer = null
  }, 1500)
}

onBeforeUnmount(() => {
  if (copiedTimer) {
    clearTimeout(copiedTimer)
    copiedTimer = null
  }
})
</script>

<style scoped>
.user-msg-actions {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 2px;
  height: 26px;
  padding-right: 2px;
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.12s var(--erj-ease-fast);
}

.user-msg-actions.is-pinned {
  opacity: 1;
  pointer-events: auto;
}

.user-msg-age {
  margin-right: 6px;
  font-size: 12px;
  color: var(--erj-ink-subtle);
  user-select: none;
}

.user-act-btn {
  position: relative;
  width: 24px;
  height: 24px;
  padding: 0;
  border: none;
  border-radius: var(--erj-radius-pill);
  background: transparent;
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background-color 0.11s var(--erj-ease-fast), color 0.11s var(--erj-ease-fast);
}

.user-act-btn:hover:not(:disabled) {
  background: var(--erj-bg-active);
  color: var(--erj-ink-primary);
}

.user-act-btn:disabled {
  opacity: 0.36;
  cursor: not-allowed;
}

.is-copied {
  color: var(--erj-mint);
}

/* 与 ThemeModeSegment 保持同一套纯 CSS Tooltip 视觉体系，对齐胶囊形态 */
.user-act-tooltip {
  position: absolute;
  bottom: calc(100% + 6px);
  left: 50%;
  transform: translateX(-50%) translateY(2px);
  padding: 3px 9px;
  border-radius: var(--erj-radius-pill);
  background: var(--erj-bg-elevated);
  color: var(--erj-ink-primary);
  border: 1px solid var(--erj-border-strong);
  box-shadow: var(--erj-shadow-popover);
  font-size: 11px;
  font-weight: 500;
  line-height: 1.35;
  white-space: nowrap;
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.11s var(--erj-ease-fast), transform 0.11s var(--erj-ease-fast);
  z-index: 40;
}

.user-act-btn:hover:not(:disabled) .user-act-tooltip,
.user-act-btn:focus-visible:not(:disabled) .user-act-tooltip {
  opacity: 1;
  transform: translateX(-50%) translateY(0);
}
</style>
