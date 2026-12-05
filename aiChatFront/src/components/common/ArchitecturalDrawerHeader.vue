<template>
  <header class="arch-drawer-header">
    <div class="arch-header-top">
      <div class="arch-header-titles">
        <div v-if="badge || metaTag || $slots.meta" class="arch-eyebrow-row">
          <span v-if="badge" class="arch-mono-badge">{{ badge }}</span>
          <span v-if="metaTag" class="arch-meta-pill">{{ metaTag }}</span>
          <slot name="meta" />
        </div>
        <h2 class="arch-title" :title="title">{{ title }}</h2>
        <p v-if="subtitle" class="arch-subtitle" :title="subtitle">{{ subtitle }}</p>
      </div>

      <div class="arch-header-controls">
        <slot name="actions" />
        <button
          type="button"
          class="arch-close-btn"
          :aria-label="closeAriaLabel"
          @click="emit('close')"
        >
          <CloseOutlined />
        </button>
      </div>
    </div>

    <div v-if="$slots.bottom" class="arch-header-bottom">
      <slot name="bottom" />
    </div>
  </header>
</template>

<script setup lang="ts">
import { CloseOutlined } from '@ant-design/icons-vue'

defineOptions({
  name: 'ArchitecturalDrawerHeader',
})

withDefaults(
  defineProps<{
    badge?: string
    metaTag?: string
    title: string
    subtitle?: string
    closeAriaLabel?: string
  }>(),
  {
    badge: '',
    metaTag: '',
    subtitle: '',
    closeAriaLabel: '关闭抽屉',
  },
)

const emit = defineEmits<{
  close: []
}>()
</script>

<style scoped lang="scss">
.arch-drawer-header {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 16px 20px 14px;
  background: var(--erj-surface, #ffffff);
  border-bottom: 1px solid var(--erj-border, #e2e8f0);
  flex-shrink: 0;
  font-family: var(--erj-font-body);
}

.arch-header-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.arch-header-titles {
  flex: 1;
  min-width: 0;
}

.arch-eyebrow-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 5px;
}

.arch-mono-badge {
  font-family: var(--erj-font-mono);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--erj-accent, #2563eb);
  background: var(--erj-accent-soft, #eff6ff);
  border: 1px solid var(--erj-accent-border, #dbeafe);
  padding: 1px 7px;
  border-radius: 4px;
  line-height: 16px;
}

.arch-meta-pill {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 10.5px;
  font-weight: 600;
  color: var(--erj-ink-muted, #64748b);
  background: var(--erj-surface-subtle, #f1f5f9);
  border: 1px solid var(--erj-border, #e2e8f0);
  padding: 1px 7px;
  border-radius: 999px;
  line-height: 16px;
}

.arch-title {
  margin: 0;
  font-family: var(--erj-font-display);
  font-size: 16px;
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1.3;
  color: var(--erj-ink-primary, #0f172a);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.arch-subtitle {
  margin: 4px 0 0;
  font-size: 12px;
  line-height: 1.45;
  color: var(--erj-ink-muted, #64748b);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.arch-header-controls {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.arch-close-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: var(--erj-radius-sm, 6px);
  border: 1px solid var(--erj-border, #e2e8f0);
  background: var(--erj-surface, #ffffff);
  color: var(--erj-ink-muted, #64748b);
  font-size: 12px;
  cursor: pointer;
  transition: all 0.15s ease;

  &:hover {
    color: var(--erj-ink-primary, #0f172a);
    border-color: var(--erj-border-strong, #cbd5e1);
    background: var(--erj-canvas, #f8fafc);
  }
}

.arch-header-bottom {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
</style>
