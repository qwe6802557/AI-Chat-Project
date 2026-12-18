<template>
  <div v-if="content" class="reasoning-trace" :class="`status-${status}`">
    <button type="button" class="trace-trigger" @click="expanded = !expanded">
      <span v-if="status === 'thinking'" class="erj-breathe-dot" aria-hidden="true" />
      <span class="trace-label">{{ statusLabel }}</span>
      <ChevronRight :size="13" :stroke-width="1.5" :class="['chevron', { rotated: expanded }]" />
    </button>
    <div v-if="expanded" class="trace-body">{{ content }}</div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ChevronRight } from 'lucide-vue-next'
import { useAppearanceStore } from '@/stores/appearance'

const props = withDefaults(
  defineProps<{
    content?: string
    status?: 'thinking' | 'done' | 'stopped'
  }>(),
  {
    content: '',
    status: 'done',
  },
)

const appearanceStore = useAppearanceStore()
const expanded = ref(
  props.status === 'thinking' || appearanceStore.sessionDetailMode === 'detailed',
)

watch(
  () => appearanceStore.sessionDetailMode,
  (mode) => {
    expanded.value = mode === 'detailed' || props.status === 'thinking'
  },
)

const statusLabel = computed(() => {
  if (props.status === 'thinking') return '思考中...'
  if (props.status === 'stopped') return '思考已中断'
  return '思考过程'
})
</script>

<style scoped>
.reasoning-trace {
  display: flex;
  flex-direction: column;
}

.trace-trigger {
  height: 24px;
  padding: 0 2px;
  border: none;
  background: transparent;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: var(--erj-font-size-sm, 12.5px);
  font-weight: 400;
  color: var(--erj-ink-muted);
  cursor: pointer;
  width: fit-content;
  transition: color 0.14s ease;
}

.trace-trigger:hover {
  color: var(--erj-ink-primary);
}

.status-thinking .trace-label {
  color: var(--erj-accent);
}

.chevron {
  color: var(--erj-ink-subtle);
  transition: transform 0.15s ease;
}

.chevron.rotated {
  transform: rotate(90deg);
}

.trace-body {
  margin: 4px 0 6px 4px;
  padding: 2px 0 2px 12px;
  border-left: 1.5px solid var(--erj-border-default);
  font-family: var(--erj-font-body);
  font-size: var(--erj-font-size-sm, 12.5px);
  line-height: 1.65;
  color: var(--erj-ink-muted);
  white-space: pre-wrap;
  overflow-wrap: break-word;
}
</style>
