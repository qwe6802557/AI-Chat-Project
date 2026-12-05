<template>
  <div
    :class="['doc-badge', `is-${variant}`, `size-${size}`]"
    :data-badge-variant="variant"
  >
    {{ label }}
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import {
  getAttachmentBadgeLabel,
  getAttachmentBadgeVariant,
} from '@/hooks/useFileUpload'

defineOptions({
  name: 'AttachmentFileBadge',
})

const props = withDefaults(
  defineProps<{
    name: string
    type?: string
    size?: 'sm' | 'md' | 'lg'
  }>(),
  {
    type: undefined,
    size: 'md',
  },
)

const label = computed(() => getAttachmentBadgeLabel(props.name, props.type))
const variant = computed(() => getAttachmentBadgeVariant(props.name, props.type))
</script>

<style scoped lang="scss">
.doc-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  font-family: var(--erj-font-mono);
  font-weight: 700;
  letter-spacing: 0.03em;
  user-select: none;
  background: var(--erj-surface-subtle, #f1f5f9);
  color: var(--erj-ink-primary, #0f172a);
  border: 1px solid var(--erj-border, #e2e8f0);

  &.size-sm {
    width: 34px;
    height: 34px;
    border-radius: 8px;
    font-size: 9.5px;
  }

  &.size-md {
    width: 36px;
    height: 36px;
    border-radius: 8px;
    font-size: 10px;
  }

  &.size-lg {
    width: 42px;
    height: 42px;
    border-radius: 10px;
    font-size: 11px;
  }

  &.is-pdf {
    background: var(--erj-coral-soft, #fef2f2);
    color: #dc2626;
    border-color: #fecaca;
  }

  &.is-word {
    background: var(--erj-accent-soft, #eff6ff);
    color: #1d4ed8;
    border-color: var(--erj-accent-border, #dbeafe);
  }

  &.is-data {
    background: var(--erj-mint-soft, #ecfdf5);
    color: var(--erj-mint-ink, #047857);
    border-color: #a7f3d0;
  }

  &.is-code {
    background: var(--erj-surface-subtle, #f1f5f9);
    color: var(--erj-ink-primary, #0f172a);
    border-color: var(--erj-border, #e2e8f0);
  }
}
</style>
