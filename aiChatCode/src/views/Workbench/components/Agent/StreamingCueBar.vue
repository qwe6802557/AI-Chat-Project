<template>
  <div class="streaming-cue" role="status" aria-live="polite">
    <span class="kinetic-bars" aria-hidden="true">
      <span class="k-bar" />
      <span class="k-bar" />
      <span class="k-bar" />
    </span>
    <span class="cue-text">{{ text }}</span>
    <span class="cue-elapsed mono-num">{{ formattedElapsed }}</span>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'

const props = defineProps<{
  text: string
  startedAt: number
}>()

const elapsedMs = ref(0)
let timer: ReturnType<typeof setInterval> | null = null

const syncElapsed = () => {
  elapsedMs.value = props.startedAt > 0 ? Math.max(0, Date.now() - props.startedAt) : 0
}

onMounted(() => {
  syncElapsed()
  timer = setInterval(syncElapsed, 150)
})

watch(() => props.startedAt, syncElapsed)

onBeforeUnmount(() => {
  if (timer) {
    clearInterval(timer)
    timer = null
  }
})

const formattedElapsed = computed(() => `${(elapsedMs.value / 1000).toFixed(1)}s`)
</script>

<style scoped>
.streaming-cue {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 2px 0;
  color: var(--erj-ink-muted);
  font-size: var(--erj-font-size-sm, 13px);
  contain: layout style;
}

/* 独立合成层隔离波浪动画，防止 Windows DirectWrite 邻近正文触发 ClearType 亚像素抖动 */
.kinetic-bars {
  display: inline-flex;
  align-items: center;
  gap: 2.5px;
  height: 12px;
  contain: layout style paint;
  transform: translateZ(0);
}

.k-bar {
  width: 2.5px;
  height: 11px;
  border-radius: 9999px;
  background: var(--erj-accent);
  transform-origin: center;
  will-change: transform, opacity;
  animation: erj-wave-pulse 1.05s var(--erj-ease-spring) infinite;
}

.k-bar:nth-child(2) {
  animation-delay: 0.16s;
}

.k-bar:nth-child(3) {
  animation-delay: 0.32s;
}

@keyframes erj-wave-pulse {
  0%,
  100% {
    transform: scaleY(0.38);
    opacity: 0.36;
  }
  50% {
    transform: scaleY(1);
    opacity: 1;
  }
}

.cue-text {
  color: var(--erj-ink-secondary);
  letter-spacing: -0.005em;
}

.cue-elapsed {
  font-size: 12px;
  color: var(--erj-ink-subtle);
}
</style>
