<template>
  <div
    :data-tool-card="tool.id"
    :class="['plugin-tool-card', { 'is-active': enabled }]"
    role="button"
    tabindex="0"
    :aria-pressed="enabled"
    @click="emit('toggle', tool.id)"
    @keydown.enter.prevent="emit('toggle', tool.id)"
    @keydown.space.prevent="emit('toggle', tool.id)"
  >
    <div class="card-top-row">
      <div class="card-identity">
        <div class="card-icon-box">
          <component :is="iconComponent" class="card-icon" />
        </div>
        <span class="card-title">{{ tool.title }}</span>
      </div>

      <div class="card-switch-wrap" @click.stop>
        <a-switch
          :checked="enabled"
          size="small"
          :aria-label="`切换 ${tool.title}`"
          @change="() => emit('toggle', tool.id)"
        />
      </div>
    </div>

    <p class="card-desc">{{ profile.cardDesc || tool.description }}</p>

    <div class="card-footer-row">
      <div class="card-meta-tags">
        <span class="meta-pill is-category">{{ categoryLabel }}</span>
        <span :class="['meta-pill', profile.isMetered ? 'is-metered' : 'is-free']">
          {{ profile.centerCostLabel }}
        </span>
      </div>

      <span v-if="enabled" class="mounted-indicator">
        <i class="mounted-dot" aria-hidden="true" />
        <span>已挂载</span>
      </span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { ToolMetadata } from '@/interface/tools'
import {
  getToolCategoryLabel,
  getToolDisplayProfile,
  getToolIconComponent,
} from './toolCatalogConfig'

defineOptions({
  name: 'PluginToolCard',
})

const props = defineProps<{
  tool: ToolMetadata
  enabled: boolean
}>()

const emit = defineEmits<{
  toggle: [toolId: string]
}>()

const iconComponent = computed(() => getToolIconComponent(props.tool.icon))
const categoryLabel = computed(() => getToolCategoryLabel(props.tool.category))
const profile = computed(() => getToolDisplayProfile(props.tool))
</script>

<style scoped lang="scss">
.plugin-tool-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 13px;
  border-radius: 12px;
  background: var(--erj-surface, #ffffff);
  border: 1px solid var(--erj-border, #e2e8f0);
  cursor: pointer;
  user-select: none;
  transition: border-color 0.16s ease, background-color 0.16s ease, box-shadow 0.16s ease;

  &:hover {
    border-color: #cbd5e1;
    background: #fcfdff;
  }

  &:focus-visible {
    outline: 2px solid var(--erj-accent, #2563eb);
    outline-offset: 1px;
  }

  &.is-active {
    background: #f8fbff;
    border-color: #bfdbfe;
    box-shadow: 0 2px 10px -4px rgba(37, 99, 235, 0.12);

    .card-icon-box {
      background: var(--erj-accent-soft, #eff6ff);
      color: var(--erj-accent, #2563eb);
      border-color: #dbeafe;
    }

    .card-title {
      color: #0f172a;
    }
  }
}

.card-top-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.card-identity {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
}

.card-icon-box {
  width: 32px;
  height: 32px;
  border-radius: 8px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--erj-surface-subtle, #f1f5f9);
  border: 1px solid transparent;
  color: #475569;
  flex-shrink: 0;
  transition: background-color 0.16s ease, color 0.16s ease, border-color 0.16s ease;
}

.card-icon {
  font-size: 15px;
}

.card-title {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--erj-ink-primary, #0f172a);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.card-switch-wrap {
  flex-shrink: 0;
}

.card-desc {
  margin: 0;
  font-size: 12px;
  color: var(--erj-ink-muted, #64748b);
  line-height: 1.5;
  min-height: 36px;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.card-footer-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: auto;
  padding-top: 2px;
}

.card-meta-tags {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  flex-wrap: wrap;
}

.meta-pill {
  font-size: 10.5px;
  line-height: 17px;
  padding: 0 6px;
  border-radius: 5px;
  white-space: nowrap;

  &.is-category {
    background: var(--erj-surface-subtle, #f1f5f9);
    color: #475569;
    font-weight: 500;
  }

  &.is-free {
    background: #ffffff;
    border: 1px solid #e2e8f0;
    color: #64748b;
  }

  &.is-metered {
    font-family: var(--erj-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
    background: #ffffff;
    border: 1px solid #dbeafe;
    color: #1d4ed8;
    font-weight: 500;
  }
}

.mounted-indicator {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  font-weight: 600;
  color: #059669;
  white-space: nowrap;
  flex-shrink: 0;
}

.mounted-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: #10b981;
}
</style>
