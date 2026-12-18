<template>
  <span :class="['erj-brand-logo', `size-${size}`, { 'is-compact': compact }]">
    <span class="brand-glyph" aria-hidden="true">
      <img :src="brandLogoUrl" alt="" class="brand-logo-img" />
    </span>
    <span v-if="showText" class="brand-copy">
      <span class="brand-name-row">
        <span class="brand-wordmark">ERJ Code</span>
        <span v-if="badge" class="brand-badge mono-num">{{ badge }}</span>
      </span>
      <span v-if="subtitle" class="brand-subtitle">{{ subtitle }}</span>
    </span>
  </span>
</template>

<script setup lang="ts">
import brandLogoUrl from '@/assets/logo.png'

withDefaults(
  defineProps<{
    size?: 'sm' | 'md'
    badge?: string
    subtitle?: string
    showText?: boolean
    compact?: boolean
  }>(),
  {
    size: 'sm',
    badge: '',
    subtitle: '',
    showText: true,
    compact: false,
  },
)
</script>

<style scoped>
.erj-brand-logo {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  user-select: none;
}

.brand-glyph {
  width: 24px;
  height: 24px;
  border-radius: var(--erj-radius-sm);
  overflow: hidden;
  background: #14171D;
  border: 1px solid var(--erj-border-default);
  box-shadow: var(--erj-shadow-subtle);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.is-compact .brand-glyph {
  width: 20px;
  height: 20px;
  border-radius: var(--erj-radius-xs);
  border-color: var(--erj-border-subtle);
  box-shadow: none;
}

.brand-logo-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.brand-copy {
  display: inline-flex;
  flex-direction: column;
  gap: 2px;
}

.brand-name-row {
  display: inline-flex;
  align-items: center;
  gap: 7px;
}

.brand-wordmark {
  font-family: var(--erj-font-display);
  font-size: 14.5px;
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1.1;
  color: var(--erj-ink-primary);
  white-space: nowrap;
}

.brand-badge {
  font-size: 10.5px;
  font-weight: 500;
  padding: 2px 8px;
  border-radius: 9999px;
  background: var(--erj-surface);
  color: var(--erj-link-ink);
  border: 1px solid var(--erj-accent-border);
  white-space: nowrap;
}

.brand-subtitle {
  font-size: 11px;
  color: var(--erj-ink-muted);
  white-space: nowrap;
}

.size-md {
  gap: 10px;
}

.size-md .brand-glyph {
  width: 34px;
  height: 34px;
  border-radius: var(--erj-radius-md);
}

.size-md .brand-wordmark {
  font-size: 18px;
}
</style>
