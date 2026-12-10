<template>
  <!-- 微信官方双气泡矢量标 -->
  <svg
    v-if="name === 'wechat'"
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    class="brand-icon-svg"
    aria-hidden="true"
  >
    <path
      d="M9.1 3C4.88 3 1.5 5.88 1.5 9.45c0 2.02 1.07 3.82 2.75 5.01l-.7 2.55 2.79-1.39c.87.25 1.79.38 2.76.38.3 0 .59-.02.88-.05a6.03 6.03 0 0 1-.33-1.95c0-3.32 3.12-6 6.95-6 .32 0 .64.02.95.06C16.82 5.14 13.3 3 9.1 3Z"
      :fill="variant === 'mono' ? 'currentColor' : '#07C160'"
    />
    <circle cx="6.5" cy="8.2" r="1.05" :fill="variant === 'mono' ? '#FFFFFF' : '#FFFFFF'" />
    <circle cx="11.7" cy="8.2" r="1.05" :fill="variant === 'mono' ? '#FFFFFF' : '#FFFFFF'" />
    <path
      d="M16.55 9.2c-3.34 0-6.05 2.29-6.05 5.12 0 2.83 2.71 5.13 6.05 5.13.71 0 1.39-.1 2.02-.3l2.18 1.1-.55-2.02c1.42-.97 2.3-2.36 2.3-3.91 0-2.83-2.67-5.12-5.95-5.12Z"
      :fill="variant === 'mono' ? 'currentColor' : '#07C160'"
    />
    <circle cx="14.55" cy="13.55" r="0.88" fill="#FFFFFF" />
    <circle cx="18.55" cy="13.55" r="0.88" fill="#FFFFFF" />
  </svg>

  <!-- QQ 企鹅官方轮廓标（彩色态含标志性红围巾与黄喙） -->
  <svg
    v-else-if="name === 'qq'"
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    class="brand-icon-svg"
    aria-hidden="true"
  >
    <path
      d="M12 2.2c-3.55 0-5.95 2.52-6.15 6.42-.03.52-.03 1.03-.02 1.51-.84.9-1.88 2.4-2.07 4.2-.13 1.24.3 1.98.82 1.94.49-.04 1.04-.72 1.44-1.56.35.98.89 1.84 1.56 2.52-.97.37-1.68.92-1.68 1.52 0 .92 1.46 1.55 3.35 1.55 1.18 0 2.22-.27 2.75-.68.53.41 1.57.68 2.75.68 1.89 0 3.35-.63 3.35-1.55 0-.6-.71-1.15-1.68-1.52.67-.68 1.21-1.54 1.56-2.52.4.84.95 1.52 1.44 1.56.52.04.95-.7.82-1.94-.19-1.8-1.23-3.3-2.07-4.2.01-.48.01-.99-.02-1.51C17.95 4.72 15.55 2.2 12 2.2Z"
      :fill="variant === 'mono' ? 'currentColor' : '#111827'"
    />
    <ellipse cx="12" cy="14.5" rx="4.25" ry="4.4" fill="#FFFFFF" />
    <ellipse cx="10.2" cy="7.5" rx="0.95" ry="1.35" fill="#FFFFFF" />
    <ellipse cx="13.8" cy="7.5" rx="0.95" ry="1.35" fill="#FFFFFF" />
    <circle cx="10.35" cy="7.7" r="0.45" :fill="variant === 'mono' ? 'currentColor' : '#111827'" />
    <circle cx="13.65" cy="7.7" r="0.45" :fill="variant === 'mono' ? 'currentColor' : '#111827'" />
    <path
      d="M9.6 9.85c.78-.42 1.6-.6 2.4-.6s1.62.18 2.4.6c.22.12.22.42 0 .54-.76.4-1.58.66-2.4.66s-1.64-.26-2.4-.66c-.22-.12-.22-.42 0-.54Z"
      :fill="variant === 'mono' ? '#FFFFFF' : '#FAA00C'"
    />
    <path
      v-if="variant === 'color'"
      d="M7.35 11.2c1.45.7 3.05 1.05 4.65 1.05s3.2-.35 4.65-1.05l.28 1.22c-1.45.7-3.15 1.08-4.93 1.08-1.78 0-3.48-.38-4.93-1.08l.28-1.22Z"
      fill="#EB1923"
    />
    <path
      v-if="variant === 'color'"
      d="M14.2 12.6h1.55l.35 3.1c-.55.28-1.25.25-1.85-.05l-.05-3.05Z"
      fill="#EB1923"
    />
    <ellipse v-if="variant === 'color'" cx="9.1" cy="19.9" rx="2.35" ry="0.95" fill="#FAA00C" />
    <ellipse v-if="variant === 'color'" cx="14.9" cy="19.9" rx="2.35" ry="0.95" fill="#FAA00C" />
  </svg>

  <!-- 飞书蓝绿折翼矢量标 -->
  <svg
    v-else-if="name === 'feishu'"
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    class="brand-icon-svg"
    aria-hidden="true"
  >
    <path
      d="M4.2 3.2c-.35 0-.58.36-.42.68l3.52 7.12 6.85-4.08L4.95 3.28a1.4 1.4 0 0 0-.75-.08Z"
      :fill="variant === 'mono' ? 'currentColor' : '#00D6B9'"
    />
    <path
      d="M14.15 6.92 7.3 11l4.85 3.35 8.2-7.1a.45.45 0 0 0-.2-.78l-6 .45Z"
      :fill="variant === 'mono' ? 'currentColor' : '#3370FF'"
    />
    <path
      d="M7.3 11 4.1 19.65c-.15.4.24.78.63.61l9.5-4.2-2.08-1.71L7.3 11Z"
      :fill="variant === 'mono' ? 'currentColor' : '#1456F0'"
    />
  </svg>

  <!-- 钉钉羽翼闪电矢量标 -->
  <svg
    v-else-if="name === 'dingtalk'"
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    class="brand-icon-svg"
    aria-hidden="true"
  >
    <defs v-if="variant === 'color'">
      <linearGradient :id="dingGradId" x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#38BDF8" />
        <stop offset="55%" stop-color="#0089FF" />
        <stop offset="100%" stop-color="#0060DF" />
      </linearGradient>
    </defs>
    <path
      d="M19.8 5.2c-2.6-.7-6.8-1.7-10.3-2.5-.5-.1-.9.3-.8.8.4 1.8 1.5 3.6 3.5 4.9-2.8-.2-5.7-.9-7.9-1.6-.4-.1-.8.3-.7.7.6 2.1 2.2 4.1 4.9 4.9-1.4.2-2.8.2-3.9 0-.4-.1-.7.4-.5.7 1.3 2 3.7 3.3 6.8 3.2l-1.3 4.1c-.1.4.3.7.7.4l6.5-5.7c1.9-1.7 3.6-4.8 3.9-8.8.1-.5-.3-1-.9-1.1Z"
      :fill="variant === 'mono' ? 'currentColor' : `url(#${dingGradId})`"
    />
  </svg>

  <!-- 企业微信多色协同气泡标 -->
  <svg
    v-else
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    class="brand-icon-svg"
    aria-hidden="true"
  >
    <path
      d="M12 3C6.75 3 2.5 6.68 2.5 11.2c0 2.58 1.38 4.88 3.55 6.38l-.85 3.12 3.45-1.72c1.05.28 2.18.42 3.35.42 5.25 0 9.5-3.68 9.5-8.2S17.25 3 12 3Z"
      :stroke="variant === 'mono' ? 'currentColor' : '#2F7CF6'"
      stroke-width="1.75"
      stroke-linejoin="round"
      :fill="variant === 'mono' ? 'none' : '#EFF6FF'"
    />
    <circle cx="8.6" cy="9.6" r="1.45" :fill="variant === 'mono' ? 'currentColor' : '#2F7CF6'" />
    <circle cx="15.4" cy="9.6" r="1.45" :fill="variant === 'mono' ? 'currentColor' : '#29C76F'" />
    <circle cx="8.6" cy="13.6" r="1.3" :fill="variant === 'mono' ? 'currentColor' : '#F7B500'" />
    <circle cx="15.4" cy="13.6" r="1.3" :fill="variant === 'mono' ? 'currentColor' : '#00B4D8'" />
    <circle cx="12" cy="11.6" r="1.2" :fill="variant === 'mono' ? 'currentColor' : '#2563EB'" />
  </svg>
</template>

<script setup lang="ts">
import { useId } from 'vue'

export type BrandIconName = 'wechat' | 'qq' | 'feishu' | 'dingtalk' | 'wecom'

defineOptions({
  name: 'BrandIcon',
})

withDefaults(
  defineProps<{
    name: BrandIconName
    variant?: 'color' | 'mono'
    size?: number
  }>(),
  {
    variant: 'color',
    size: 18,
  },
)

const dingGradId = `brand-ding-${useId()}`
</script>

<style scoped>
.brand-icon-svg {
  display: block;
  flex-shrink: 0;
}
</style>
