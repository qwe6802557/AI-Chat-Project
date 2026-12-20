<template>
  <span :class="['plugin-tile', `size-${size}`, `tone-${tone}`]" aria-hidden="true">
    <component :is="iconComponent" :size="iconPx" :stroke-width="1.6" />
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import {
  BookOpen,
  Brain,
  Database,
  FolderOpen,
  GitBranch,
  Globe,
  Presentation,
  Server,
  ShieldCheck,
  Sparkles,
  Webhook,
  Wrench,
} from 'lucide-vue-next'
import type { PluginCatalogEntry } from '@/stores/plugins'

const props = withDefaults(
  defineProps<{
    icon: PluginCatalogEntry['icon']
    size?: 'sm' | 'md' | 'lg'
  }>(),
  { size: 'md' },
)

const iconComponent = computed(() => {
  const map = {
    presentation: Presentation,
    database: Database,
    brain: Brain,
    book: BookOpen,
    globe: Globe,
    folder: FolderOpen,
    git: GitBranch,
    server: Server,
    sparkles: Sparkles,
    shield: ShieldCheck,
    webhook: Webhook,
    wrench: Wrench,
  }
  return map[props.icon] || Wrench
})

const tone = computed(() => {
  if (props.icon === 'presentation') return 'accent'
  if (props.icon === 'database' || props.icon === 'brain') return 'info'
  if (props.icon === 'shield' || props.icon === 'webhook') return 'muted'
  return 'neutral'
})

const iconPx = computed(() => {
  if (props.size === 'sm') return 15
  if (props.size === 'lg') return 22
  return 18
})
</script>

<style scoped>
.plugin-tile {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-border-default);
  background: var(--erj-bg-elevated);
  color: var(--erj-ink-primary);
  flex-shrink: 0;
}

.size-sm {
  width: 28px;
  height: 28px;
  border-radius: var(--erj-radius-sm);
}

.size-md {
  width: 36px;
  height: 36px;
}

.size-lg {
  width: 46px;
  height: 46px;
  border-radius: 10px;
}

.tone-accent {
  background: var(--erj-accent-soft);
  border-color: var(--erj-accent-border);
  color: var(--erj-link-ink);
}

.tone-info {
  background: var(--erj-bg-well);
  border-color: var(--erj-border-default);
  color: var(--erj-ink-primary);
}

.tone-muted {
  background: var(--erj-bg-well);
  border-color: var(--erj-border-subtle);
  color: var(--erj-ink-secondary);
}
</style>
