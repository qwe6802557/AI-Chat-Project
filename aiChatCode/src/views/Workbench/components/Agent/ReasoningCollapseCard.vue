<template>
  <div v-if="content" class="reasoning-trace" :class="`status-${status}`">
    <button type="button" class="trace-trigger" @click="expanded = !expanded">
      <Brain :size="13" :stroke-width="1.5" class="trace-icon" />
      <span class="trace-label">{{ statusLabel }}</span>
      <ChevronRight :size="12" :stroke-width="1.6" :class="['chevron', { rotated: expanded }]" />
    </button>
    <div v-if="expanded" class="trace-body mono-num">{{ content }}</div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Brain, ChevronRight } from 'lucide-vue-next'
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
    if (mode === 'detailed') expanded.value = true
  },
)

const statusLabel = computed(() => {
  if (props.status === 'thinking') return '深度思考中...'
  if (props.status === 'stopped') return '思考已中断'
  return '已深度思考'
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
  font-size: 12px;
  font-weight: 400;
  color: var(--erj-ink-muted);
  cursor: pointer;
  width: fit-content;
  transition: color 0.14s ease;
}

.trace-trigger:hover {
  color: var(--erj-ink-primary);
}

.trace-icon {
  color: var(--erj-ink-subtle);
  flex-shrink: 0;
}

.status-thinking .trace-icon {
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
  margin: 4px 0 6px 6px;
  padding: 4px 0 4px 12px;
  border-left: 1px solid var(--erj-border);
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--erj-ink-muted);
  white-space: pre-wrap;
  max-height: 210px;
  overflow-y: auto;
}
</style>
