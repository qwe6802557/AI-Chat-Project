<template>
  <div v-if="visible" class="window-controls" role="group" aria-label="窗口控制">
    <span v-if="showDivider" class="window-controls-divider" aria-hidden="true" />

    <button
      type="button"
      class="win-ctrl-btn"
      title="最小化"
      aria-label="最小化窗口"
      @click="handleMinimize"
    >
      <svg width="11" height="11" viewBox="0 0 11 11" fill="none" aria-hidden="true">
        <path d="M1.5 5.5H9.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" />
      </svg>
    </button>

    <button
      type="button"
      class="win-ctrl-btn"
      :title="isMaximized ? '向下还原' : '最大化'"
      :aria-label="isMaximized ? '还原窗口' : '最大化窗口'"
      @click="handleToggleMaximize"
    >
      <svg
        v-if="isMaximized"
        width="11"
        height="11"
        viewBox="0 0 11 11"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M3.5 3.5V2.2C3.5 1.81 3.81 1.5 4.2 1.5H8.8C9.19 1.5 9.5 1.81 9.5 2.2V6.8C9.5 7.19 9.19 7.5 8.8 7.5H7.5"
          stroke="currentColor"
          stroke-width="1.15"
          stroke-linecap="round"
        />
        <rect
          x="1.5"
          y="3.5"
          width="6"
          height="6"
          rx="0.9"
          stroke="currentColor"
          stroke-width="1.15"
        />
      </svg>
      <svg v-else width="11" height="11" viewBox="0 0 11 11" fill="none" aria-hidden="true">
        <rect
          x="1.75"
          y="1.75"
          width="7.5"
          height="7.5"
          rx="1"
          stroke="currentColor"
          stroke-width="1.15"
        />
      </svg>
    </button>

    <button
      type="button"
      class="win-ctrl-btn is-close"
      title="关闭"
      aria-label="关闭窗口"
      @click="handleClose"
    >
      <svg width="11" height="11" viewBox="0 0 11 11" fill="none" aria-hidden="true">
        <path
          d="M2.2 2.2L8.8 8.8M8.8 2.2L2.2 8.8"
          stroke="currentColor"
          stroke-width="1.2"
          stroke-linecap="round"
        />
      </svg>
    </button>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

withDefaults(
  defineProps<{
    showDivider?: boolean
  }>(),
  {
    showDivider: true,
  },
)

const isMaximized = ref(false)
let unsubscribeMaximized: (() => void) | null = null

const visible = computed(() => {
  if (typeof window === 'undefined') return false
  const api = window.erjCodeAPI
  return Boolean(api?.windowMinimize && api.platform !== 'darwin')
})

const handleMinimize = () => {
  void window.erjCodeAPI?.windowMinimize?.()
}

const handleToggleMaximize = async () => {
  const next = await window.erjCodeAPI?.windowToggleMaximize?.()
  if (typeof next === 'boolean') {
    isMaximized.value = next
  }
}

const handleClose = () => {
  void window.erjCodeAPI?.windowClose?.()
}

onMounted(async () => {
  if (!visible.value) return
  const api = window.erjCodeAPI
  if (api?.windowIsMaximized) {
    isMaximized.value = await api.windowIsMaximized().catch(() => false)
  }
  if (api?.onWindowMaximizedChange) {
    unsubscribeMaximized = api.onWindowMaximizedChange((maximized) => {
      isMaximized.value = maximized
    })
  }
})

onBeforeUnmount(() => {
  unsubscribeMaximized?.()
  unsubscribeMaximized = null
})
</script>

<style scoped>
.window-controls {
  display: inline-flex;
  align-items: center;
  height: 100%;
  flex-shrink: 0;
  -webkit-app-region: no-drag;
}

.window-controls-divider {
  width: 1px;
  height: 14px;
  margin: 0 4px 0 6px;
  background: var(--erj-border-subtle);
  flex-shrink: 0;
}

.win-ctrl-btn {
  width: 38px;
  height: 100%;
  min-height: 36px;
  border: none;
  border-radius: 0;
  background: transparent;
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background-color 0.12s ease, color 0.12s ease;
  -webkit-app-region: no-drag;
}

.win-ctrl-btn:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.win-ctrl-btn.is-close:hover {
  background: #e81123;
  color: #ffffff;
}
</style>
