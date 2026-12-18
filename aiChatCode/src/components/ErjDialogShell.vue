<template>
  <Teleport to="body">
    <Transition name="erj-dialog-fade">
      <div
        v-if="open"
        class="erj-dialog-backdrop"
        :class="{ 'is-top-aligned': align === 'top' }"
        role="dialog"
        aria-modal="true"
        :aria-label="ariaLabel || title"
        @click.self="closeOnBackdrop && emit('close')"
      >
        <div class="erj-dialog-card" :style="{ width: width, maxHeight: maxHeight }">
          <header v-if="$slots.header || title" class="erj-dialog-head">
            <slot name="header">
              <div class="erj-dialog-title-wrap">
                <h2 class="erj-dialog-title">{{ title }}</h2>
                <p v-if="subtitle" class="erj-dialog-subtitle">{{ subtitle }}</p>
              </div>
            </slot>
            <button
              v-if="showClose"
              type="button"
              class="erj-dialog-close"
              aria-label="关闭"
              @click="emit('close')"
            >
              <X :size="15" :stroke-width="1.5" />
            </button>
          </header>

          <div class="erj-dialog-body" :class="{ 'is-flush': flushBody }">
            <slot />
          </div>

          <footer v-if="$slots.footer" class="erj-dialog-foot">
            <slot name="footer" />
          </footer>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { onBeforeUnmount, watch } from 'vue'
import { X } from 'lucide-vue-next'

const props = withDefaults(
  defineProps<{
    open: boolean
    title?: string
    subtitle?: string
    ariaLabel?: string
    width?: string
    maxHeight?: string
    align?: 'center' | 'top'
    showClose?: boolean
    closeOnBackdrop?: boolean
    flushBody?: boolean
  }>(),
  {
    title: '',
    subtitle: '',
    ariaLabel: '',
    width: 'min(540px, calc(100vw - 32px))',
    maxHeight: 'min(84vh, 720px)',
    align: 'center',
    showClose: true,
    closeOnBackdrop: true,
    flushBody: false,
  },
)

const emit = defineEmits<{
  close: []
}>()

const onKeydown = (e: KeyboardEvent) => {
  if (props.open && e.key === 'Escape') {
    e.preventDefault()
    emit('close')
  }
}

watch(
  () => props.open,
  (visible) => {
    if (visible) window.addEventListener('keydown', onKeydown)
    else window.removeEventListener('keydown', onKeydown)
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
})
</script>

<style>
.erj-dialog-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1050;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px 16px;
  background: var(--erj-modal-backdrop);
  backdrop-filter: blur(4px);
}

.erj-dialog-backdrop.is-top-aligned {
  align-items: flex-start;
  padding-top: 13vh;
}

.erj-dialog-card {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-radius: var(--erj-radius-lg);
  background: var(--erj-bg-elevated);
  border: 1px solid var(--erj-border-strong);
  box-shadow: var(--erj-shadow-modal);
  color: var(--erj-ink-primary);
}

.erj-dialog-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px 12px;
  border-bottom: 1px solid var(--erj-border-subtle);
  flex-shrink: 0;
}

.erj-dialog-title-wrap {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.erj-dialog-title {
  margin: 0;
  font-family: var(--erj-font-display);
  font-size: 14.5px;
  font-weight: 600;
  letter-spacing: -0.015em;
  color: var(--erj-ink-primary);
}

.erj-dialog-subtitle {
  margin: 0;
  font-size: 12px;
  color: var(--erj-ink-muted);
}

.erj-dialog-close {
  width: 26px;
  height: 26px;
  border: none;
  border-radius: var(--erj-radius-sm);
  background: transparent;
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color 0.11s var(--erj-ease-fast), color 0.11s var(--erj-ease-fast);
}

.erj-dialog-close:hover {
  background: var(--erj-bg-hover);
  color: var(--erj-ink-primary);
}

.erj-dialog-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 14px 16px;
}

.erj-dialog-body.is-flush {
  padding: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.erj-dialog-foot {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  padding: 10px 16px;
  border-top: 1px solid var(--erj-border-subtle);
  background: var(--erj-bg-chrome);
  flex-shrink: 0;
}

.erj-dialog-fade-enter-active,
.erj-dialog-fade-leave-active {
  transition: opacity 0.14s var(--erj-ease-fast);
}

.erj-dialog-fade-enter-from,
.erj-dialog-fade-leave-to {
  opacity: 0;
}
</style>
