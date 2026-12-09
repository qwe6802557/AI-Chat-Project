<template>
  <button
    type="button"
    :class="[
      'submit-btn',
      `shape-${shape}`,
      {
        active: isActiveState,
        'stop-mode': isStopMode,
        'stop-btn': isStopMode,
        loading: isNonStopLoading,
      },
    ]"
    :disabled="isButtonDisabled"
    :title="title"
    :aria-label="ariaLabel || title"
    @click="emit('click')"
  >
    <span v-if="isStopMode" class="stop-square-icon" aria-hidden="true" />
    <LoadingOutlined v-else-if="isNonStopLoading" class="btn-icon" />
    <ArrowUpOutlined v-else class="btn-icon" />
  </button>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { ArrowUpOutlined, LoadingOutlined } from '@ant-design/icons-vue'

defineOptions({
  name: 'StudioSubmitButton',
})

const props = withDefaults(
  defineProps<{
    active: boolean
    loading?: boolean
    disabled?: boolean
    title?: string
    ariaLabel?: string
    /** 加载中是否切换为可点击的停止方块态（Image/Voice 支持中止，Video 仅展示加载态） */
    supportsStop?: boolean
    /** 按钮几何形态：square 对应 #06/#07 圆角方钮，circle 对应 #08 圆形按钮 */
    shape?: 'square' | 'circle'
  }>(),
  {
    loading: false,
    disabled: undefined,
    title: '',
    ariaLabel: '',
    supportsStop: true,
    shape: 'square',
  },
)

const emit = defineEmits<{
  click: []
}>()

const isStopMode = computed(() => Boolean(props.loading && props.supportsStop))
const isNonStopLoading = computed(() => Boolean(props.loading && !props.supportsStop))
const isActiveState = computed(() =>
  props.supportsStop ? Boolean(props.active || props.loading) : Boolean(props.active && !props.loading),
)
const isButtonDisabled = computed(() => {
  if (props.disabled !== undefined) return props.disabled
  return props.supportsStop ? !props.active && !props.loading : !props.active || props.loading
})
</script>

<style scoped lang="scss">
.submit-btn {
  width: 34px;
  height: 34px;
  border-radius: 8px;
  border: 1px solid var(--erj-border, #dce3ec);
  background: var(--erj-surface-subtle, #f1f5f9);
  color: var(--erj-ink-subtle, #94a3b8);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: not-allowed;
  flex-shrink: 0;
  transition:
    background-color 0.2s var(--erj-ease-spring),
    border-color 0.2s var(--erj-ease-spring),
    color 0.2s var(--erj-ease-spring),
    transform 0.2s var(--erj-ease-spring),
    box-shadow 0.2s var(--erj-ease-spring);

  &.shape-circle {
    border-radius: 50%;
  }

  &.active {
    background: var(--erj-accent, #2563eb);
    border-color: transparent;
    color: var(--erj-surface, #ffffff);
    cursor: pointer;
    box-shadow: var(--erj-shadow-cta, 0 2px 8px rgba(37, 99, 235, 0.24));

    &:hover:not(:disabled) {
      background: var(--erj-accent-hover, #1d4ed8);
      box-shadow: var(--erj-shadow-cta-hover, 0 4px 12px rgba(37, 99, 235, 0.32));
      transform: translateY(-1px);
    }

    &:active:not(:disabled) {
      transform: scale(0.96);
    }
  }

  &.loading {
    background: var(--erj-accent-soft, #eff6ff);
    border-color: var(--erj-accent-border, #dbeafe);
    color: var(--erj-accent, #2563eb);
    cursor: wait;
  }

  &.stop-mode {
    background: var(--erj-ink-primary, #0f172a);
    border-color: transparent;
    color: var(--erj-surface, #ffffff);
    cursor: pointer;
    box-shadow: 0 2px 8px rgba(15, 23, 42, 0.2);

    &:hover:not(:disabled) {
      background: var(--erj-error, #ef4444);
      box-shadow: 0 2px 12px rgba(239, 68, 68, 0.35);
      transform: scale(1.04);
    }

    &:active:not(:disabled) {
      transform: scale(0.96);
    }
  }

  &:disabled {
    cursor: not-allowed;
  }
}

.stop-square-icon {
  display: inline-block;
  width: 10px;
  height: 10px;
  background: var(--erj-surface, #ffffff);
  border-radius: 2px;
}

.btn-icon {
  font-size: 16px;
}
</style>
