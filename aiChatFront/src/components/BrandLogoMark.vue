<template>
  <span :class="['brand-logo-mark', `size-${size}`]">
    <span class="brand-glyph" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
        <rect x="4" y="4" width="6" height="6" rx="1.5" />
        <rect x="14" y="4" width="6" height="6" rx="1.5" />
        <rect x="9" y="14" width="6" height="6" rx="1.5" />
        <path d="M10 7h4M7 10l3 4M17 10l-3 4" />
      </svg>
    </span>
    <span v-if="showWordmark" class="brand-wordmark">ERJ Chat</span>
  </span>
</template>

<script setup lang="ts">
// ERJ Chat 全局统一线性几何节点标识组件
defineOptions({
  name: 'BrandLogoMark',
})

withDefaults(
  defineProps<{
    size?: 'sm' | 'md'
    showWordmark?: boolean
  }>(),
  {
    size: 'md',
    showWordmark: true,
  },
)
</script>

<style scoped lang="scss">
.brand-logo-mark {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  user-select: none;
  color: var(--erj-ink-primary);

  .brand-glyph {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 30px;
    height: 30px;
    border-radius: var(--erj-radius-md);
    background: var(--erj-accent-soft);
    border: 1px solid var(--erj-accent-border);
    color: var(--erj-accent);
    flex-shrink: 0;

    svg {
      width: 17px;
      height: 17px;
    }
  }

  .brand-wordmark {
    font-family: var(--erj-font-display);
    font-size: 16px;
    font-weight: 600;
    letter-spacing: -0.02em;
    line-height: 1;
    color: var(--erj-ink-primary);
    white-space: nowrap;
  }

  &.size-sm {
    gap: 8px;

    .brand-glyph {
      width: 28px;
      height: 28px;
      border-radius: 7px;

      svg {
        width: 16px;
        height: 16px;
      }
    }

    .brand-wordmark {
      font-size: 15px;
    }
  }
}
</style>
