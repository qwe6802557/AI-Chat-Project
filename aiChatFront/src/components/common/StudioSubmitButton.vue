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
    <Loader2 v-else-if="isNonStopLoading" class="btn-icon is-spinning" :size="16" :stroke-width="1.9" />
    <ArrowUp v-else class="btn-icon" :size="16" :stroke-width="2" />
  </button>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { ArrowUp, Loader2 } from 'lucide-vue-next'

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
  border: 1px solid transparent;
  background: linear-gradient(180deg, rgba(59, 130, 246, 0.46) 0%, rgba(37, 99, 235, 0.5) 100%);
  color: #ffffff;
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
    background: linear-gradient(180deg, #3b82f6 0%, #2563eb 100%);
    border-color: transparent;
    color: var(--erj-surface, #ffffff);
    cursor: pointer;
    box-shadow: var(--erj-shadow-cta, 0 2px 8px rgba(37, 99, 235, 0.28));

    &:hover:not(:disabled) {
      background: linear-gradient(180deg, #2563eb 0%, #1d4ed8 100%);
      box-shadow: var(--erj-shadow-cta-hover, 0 4px 12px rgba(37, 99, 235, 0.36));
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
  flex-shrink: 0;
}

.is-spinning {
  animation: studio-submit-spin 1s linear infinite;
}

@keyframes studio-submit-spin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}
</style>
