<template>
  <span :class="['brand-logo-mark', `size-${size}`]">
    <span class="brand-glyph" :aria-hidden="showWordmark ? 'true' : undefined">
      <img
        :src="brandLogoUrl"
        :alt="showWordmark ? '' : 'ERJ Chat'"
        class="brand-logo-img"
      />
    </span>
    <span v-if="showWordmark" class="brand-wordmark">ERJ Chat</span>
  </span>
</template>

<script setup lang="ts">
import brandLogoUrl from '@/assets/logo.png'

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
    background: transparent;
    overflow: hidden;
    flex-shrink: 0;

    .brand-logo-img {
      width: 100%;
      height: 100%;
      object-fit: contain;
      display: block;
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
      width: 26px;
      height: 26px;
      border-radius: 7px;
    }

    .brand-wordmark {
      font-size: 15px;
    }
  }
}
</style>
