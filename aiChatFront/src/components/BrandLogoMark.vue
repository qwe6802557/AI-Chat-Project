<template>
  <span :class="['brand-logo-mark', `size-${size}`]">
    <span class="brand-glyph" :aria-hidden="showWordmark ? 'true' : undefined">
      <svg
        viewBox="0 0 28 28"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        class="brand-node-svg"
        :role="showWordmark ? undefined : 'img'"
        :aria-label="showWordmark ? undefined : 'ERJ Chat'"
      >
        <path
          d="M11.5 6.5L6.5 18.5L16.5 21.5L22.5 11.5L11.5 6.5Z"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linejoin="round"
        />
        <path
          d="M11.5 6.5L16.5 21.5M6.5 18.5L22.5 11.5"
          stroke="currentColor"
          stroke-width="1.3"
          stroke-opacity="0.55"
        />
        <circle cx="11.5" cy="6.5" r="2.3" fill="var(--erj-surface)" stroke="var(--erj-accent)" stroke-width="1.6" />
        <circle cx="22.5" cy="11.5" r="2.1" fill="var(--erj-surface)" stroke="currentColor" stroke-width="1.5" />
        <circle cx="6.5" cy="18.5" r="2.1" fill="var(--erj-surface)" stroke="currentColor" stroke-width="1.5" />
        <circle cx="16.5" cy="21.5" r="2.3" fill="var(--erj-accent)" />
        <circle cx="14.2" cy="14.2" r="1.7" fill="currentColor" />
      </svg>
    </span>
    <span v-if="showWordmark" class="brand-wordmark">ERJ Chat</span>
  </span>
</template>

<script setup lang="ts">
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
  gap: 9px;
  user-select: none;
  color: var(--erj-ink-primary);

  .brand-glyph {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    flex-shrink: 0;

    .brand-node-svg {
      width: 100%;
      height: 100%;
      display: block;
    }
  }

  .brand-wordmark {
    font-family: var(--erj-font-display);
    font-size: 16.5px;
    font-weight: 700;
    letter-spacing: -0.025em;
    line-height: 1;
    color: var(--erj-ink-primary);
    white-space: nowrap;
  }

  &.size-sm {
    gap: 8px;

    .brand-glyph {
      width: 24px;
      height: 24px;
    }

    .brand-wordmark {
      font-size: 15.5px;
    }
  }
}
</style>
