<template>
  <div
    ref="triggerWrapRef"
    class="context-meter-anchor"
    @mouseenter="openPopover"
    @mouseleave="scheduleClose"
    @focusin="openPopover"
    @focusout="scheduleClose"
  >
    <button
      type="button"
      class="context-ring-inline mono-num"
      :class="{
        'is-warn': clamped >= 70,
        'is-danger': clamped >= 88,
        'is-clickable': canCompact,
        'is-active': popoverVisible,
      }"
      aria-label="查看上下文窗口占用"
      :aria-expanded="popoverVisible"
      @click="handleTriggerClick"
    >
      <svg class="ring-svg" viewBox="0 0 20 20" aria-hidden="true">
        <circle class="ring-track" cx="10" cy="10" r="7.2" />
        <circle
          class="ring-fill"
          cx="10"
          cy="10"
          r="7.2"
          :stroke-dasharray="CIRCUMFERENCE"
          :stroke-dashoffset="dashOffset"
        />
      </svg>
      <span>{{ clamped }}%</span>
    </button>

    <Teleport to="body">
      <Transition name="erj-ctx-fade">
        <div
          v-if="popoverVisible"
          class="erj-ctx-popover"
          role="tooltip"
          :style="popoverStyle"
          @mouseenter="cancelClose"
          @mouseleave="scheduleClose"
        >
          <div class="erj-ctx-heading">
            <span>上下文窗口</span>
            <span class="erj-ctx-source-badge">
              {{ measured ? '实测' : '估算' }}
            </span>
          </div>

          <div class="erj-ctx-summary">
            <span class="erj-ctx-used mono-num">已使用 {{ clamped }}%</span>
            <span class="erj-ctx-ratio mono-num">
              {{ formatCompactTokens(totalUsedTokens) }} / {{ formatCompactTokens(maxTokens) }} tokens
            </span>
          </div>

          <div class="erj-ctx-bar" aria-hidden="true">
            <span
              v-if="instructionsBarPct > 0"
              class="erj-ctx-seg is-instructions"
              :style="{ width: `${instructionsBarPct}%` }"
            />
            <span
              v-if="conversationBarPct > 0"
              class="erj-ctx-seg is-conversation"
              :style="{ width: `${conversationBarPct}%` }"
            />
          </div>

          <div class="erj-ctx-rows">
            <div class="erj-ctx-row">
              <span class="erj-ctx-label">
                <span class="erj-ctx-dot is-instructions" aria-hidden="true" />
                <span>系统指令与工具</span>
              </span>
              <span class="erj-ctx-val mono-num">
                {{ formatCompactTokens(resolvedInstructionsTokens) }}
              </span>
            </div>

            <div class="erj-ctx-row">
              <span class="erj-ctx-label">
                <span class="erj-ctx-dot is-conversation" aria-hidden="true" />
                <span>会话</span>
              </span>
              <span class="erj-ctx-val mono-num">
                {{ formatCompactTokens(resolvedConversationTokens) }}
              </span>
            </div>

            <div class="erj-ctx-row">
              <span class="erj-ctx-label">
                <span class="erj-ctx-dot is-free" aria-hidden="true" />
                <span>剩余可用</span>
              </span>
              <span class="erj-ctx-val mono-num">
                {{ formatCompactTokens(freeTokens) }}
              </span>
            </div>

            <div v-if="cacheHitRate > 0" class="erj-ctx-row is-cache-row">
              <span class="erj-ctx-label">
                <span class="erj-ctx-dot is-cache" aria-hidden="true" />
                <span>前缀缓存命中</span>
              </span>
              <span class="erj-ctx-val mono-num">
                {{ cacheHitRate }}% ({{ formatCompactTokens(cachedPromptTokens) }})
              </span>
            </div>
          </div>

          <div v-if="canCompact" class="erj-ctx-footer">
            <button
              type="button"
              class="erj-ctx-compact-btn"
              @click="handleCompactClick"
            >
              压缩上下文 (/compact)
            </button>
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'

const POPOVER_WIDTH = 288
const VIEWPORT_PADDING = 12
const POPOVER_GAP = 10
const CLOSE_DELAY_MS = 120

const props = withDefaults(
  defineProps<{
    percent: number
    estimatedTokens?: number
    maxTokens?: number
    instructionsTokens?: number
    conversationTokens?: number
    cachedPromptTokens?: number
    cacheHitRate?: number
    measured?: boolean
    canCompact?: boolean
  }>(),
  {
    estimatedTokens: 0,
    maxTokens: 128_000,
    instructionsTokens: undefined,
    conversationTokens: undefined,
    cachedPromptTokens: 0,
    cacheHitRate: 0,
    measured: false,
    canCompact: false,
  },
)

const emit = defineEmits<{
  compact: []
}>()

const CIRCUMFERENCE = 2 * Math.PI * 7.2
const triggerWrapRef = ref<HTMLElement | null>(null)
const popoverVisible = ref(false)
const popoverCoords = ref<{ left: number; bottom: number }>({ left: 16, bottom: 64 })
let closeTimer: ReturnType<typeof setTimeout> | null = null

const clamped = computed(() => Math.min(100, Math.max(0, props.percent)))

const dashOffset = computed(() => CIRCUMFERENCE * (1 - clamped.value / 100))

const resolvedInstructionsTokens = computed(() =>
  Math.max(0, props.instructionsTokens ?? 0),
)

const resolvedConversationTokens = computed(() => {
  if (props.conversationTokens !== undefined) {
    return Math.max(0, props.conversationTokens)
  }
  return Math.max(0, props.estimatedTokens - resolvedInstructionsTokens.value)
})

const totalUsedTokens = computed(() => {
  if (props.instructionsTokens !== undefined || props.conversationTokens !== undefined) {
    return resolvedInstructionsTokens.value + resolvedConversationTokens.value
  }
  return Math.max(0, props.estimatedTokens)
})

const freeTokens = computed(() => Math.max(0, props.maxTokens - totalUsedTokens.value))

const instructionsBarPct = computed(() => {
  if (props.maxTokens <= 0 || resolvedInstructionsTokens.value <= 0) return 0
  return Math.min(100, (resolvedInstructionsTokens.value / props.maxTokens) * 100)
})

const conversationBarPct = computed(() => {
  if (props.maxTokens <= 0 || resolvedConversationTokens.value <= 0) return 0
  const remainPct = Math.max(0, 100 - instructionsBarPct.value)
  return Math.min(remainPct, (resolvedConversationTokens.value / props.maxTokens) * 100)
})

const popoverStyle = computed(() => ({
  left: `${popoverCoords.value.left}px`,
  bottom: `${popoverCoords.value.bottom}px`,
}))

/**
 * 将 Token 数量格式化为紧凑易读文本（如 506.5K / 512K / 1.2M）
 */
const formatCompactTokens = (tokens: number): string => {
  const safe = Math.max(0, Math.round(tokens))
  if (safe >= 1_000_000) {
    return `${(safe / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`
  }
  if (safe >= 1_000) {
    return `${(safe / 1_000).toFixed(1).replace(/\.0$/, '')}K`
  }
  return String(safe)
}

const updatePopoverPosition = () => {
  const el = triggerWrapRef.value
  if (!el || typeof window === 'undefined') return
  const rect = el.getBoundingClientRect()
  const maxLeft = Math.max(
    VIEWPORT_PADDING,
    window.innerWidth - POPOVER_WIDTH - VIEWPORT_PADDING,
  )
  const desiredLeft = rect.left - 12
  popoverCoords.value = {
    left: Math.min(Math.max(VIEWPORT_PADDING, desiredLeft), maxLeft),
    bottom: Math.max(VIEWPORT_PADDING, window.innerHeight - rect.top + POPOVER_GAP),
  }
}

const cancelClose = () => {
  if (closeTimer) {
    clearTimeout(closeTimer)
    closeTimer = null
  }
}

const openPopover = () => {
  cancelClose()
  updatePopoverPosition()
  popoverVisible.value = true
}

const scheduleClose = () => {
  cancelClose()
  closeTimer = setTimeout(() => {
    popoverVisible.value = false
    closeTimer = null
  }, CLOSE_DELAY_MS)
}

const handleTriggerClick = () => {
  if (popoverVisible.value) {
    cancelClose()
    popoverVisible.value = false
    return
  }
  openPopover()
}

const handleCompactClick = () => {
  popoverVisible.value = false
  emit('compact')
}

onBeforeUnmount(() => {
  cancelClose()
})
</script>

<style scoped>
.context-meter-anchor {
  position: relative;
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
}

.context-ring-inline {
  padding: 3px 6px;
  border: none;
  border-radius: 6px;
  background: transparent;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
  cursor: default;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.context-ring-inline.is-clickable {
  cursor: pointer;
}

.context-ring-inline:hover,
.context-ring-inline.is-active {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.ring-svg {
  width: 13px;
  height: 13px;
  transform: rotate(-90deg);
  flex-shrink: 0;
}

.ring-track {
  fill: none;
  stroke: var(--erj-border-strong);
  stroke-width: 2.2;
  opacity: 0.55;
}

.ring-fill {
  fill: none;
  stroke: var(--erj-accent);
  stroke-width: 2.2;
  stroke-linecap: round;
  transition: stroke-dashoffset 0.28s var(--erj-ease-spring);
}

.context-ring-inline.is-warn .ring-fill {
  stroke: var(--erj-amber);
}

.context-ring-inline.is-danger .ring-fill {
  stroke: var(--erj-coral);
}
</style>

<style>
.erj-ctx-popover {
  position: fixed;
  z-index: 1080;
  width: 284px;
  padding: 12px 14px;
  border-radius: var(--erj-radius-md);
  background: var(--erj-bg-elevated);
  border: 1px solid var(--erj-border-strong);
  box-shadow: var(--erj-shadow-popover);
  color: var(--erj-ink-primary);
  user-select: none;
  transform-origin: bottom left;
}

.erj-ctx-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 13px;
  font-weight: 500;
  color: var(--erj-ink-muted);
  margin-bottom: 10px;
  line-height: 1.3;
}

.erj-ctx-source-badge {
  font-size: 10.5px;
  font-weight: 500;
  padding: 1px 6px;
  border-radius: 9999px;
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-muted);
}

.erj-ctx-summary {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 10px;
}

.erj-ctx-used {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.erj-ctx-ratio {
  font-size: 12.5px;
  color: var(--erj-ink-muted);
  white-space: nowrap;
}

.erj-ctx-bar {
  height: 6px;
  width: 100%;
  border-radius: 9999px;
  background: var(--erj-surface-subtle);
  overflow: hidden;
  display: flex;
  margin-bottom: 14px;
}

.erj-ctx-seg {
  height: 100%;
  min-width: 3px;
  transition: width 0.24s var(--erj-ease-spring);
}

.erj-ctx-seg.is-instructions {
  background: var(--erj-accent);
}

.erj-ctx-seg.is-conversation {
  background: var(--erj-ink-muted);
}

.erj-ctx-rows {
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.erj-ctx-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 13px;
  line-height: 1.35;
}

.erj-ctx-label {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  color: var(--erj-ink-primary);
  font-weight: 500;
}

.erj-ctx-dot {
  width: 8px;
  height: 8px;
  border-radius: 9999px;
  flex-shrink: 0;
}

.erj-ctx-dot.is-instructions {
  background: var(--erj-accent);
}

.erj-ctx-dot.is-conversation {
  background: var(--erj-ink-muted);
}

.erj-ctx-dot.is-free {
  background: transparent;
  border: 1.5px solid var(--erj-ink-subtle);
}

.erj-ctx-dot.is-cache {
  background: var(--erj-sage, #3d8b6c);
}

.erj-ctx-row.is-cache-row {
  padding-top: 6px;
  border-top: 1px dashed var(--erj-border-hairline);
}

.erj-ctx-val {
  color: var(--erj-ink-primary);
  font-weight: 600;
}

.erj-ctx-footer {
  margin-top: 12px;
  padding-top: 10px;
  border-top: 1px solid var(--erj-border-hairline);
}

.erj-ctx-compact-btn {
  width: 100%;
  height: 28px;
  border: 1px solid var(--erj-border-default);
  border-radius: var(--erj-radius-sm);
  background: var(--erj-bg-well);
  color: var(--erj-ink-secondary);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition:
    background-color 0.11s var(--erj-ease-fast),
    color 0.11s var(--erj-ease-fast),
    border-color 0.11s var(--erj-ease-fast);
}

.erj-ctx-compact-btn:hover {
  background: var(--erj-pill-active);
  border-color: var(--erj-border-strong);
  color: var(--erj-ink-primary);
}

.erj-ctx-fade-enter-active {
  transition:
    opacity 0.18s var(--erj-ease-spring),
    transform 0.18s var(--erj-ease-spring);
}

.erj-ctx-fade-leave-active {
  transition:
    opacity 0.14s ease,
    transform 0.14s ease;
}

.erj-ctx-fade-enter-from {
  opacity: 0;
  transform: translateY(6px) scale(0.985);
}

.erj-ctx-fade-leave-to {
  opacity: 0;
  transform: translateY(4px) scale(0.99);
}
</style>
