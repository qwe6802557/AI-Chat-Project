<template>
  <a-tooltip title="打开记忆工坊 (查看长期核心画像与情境记忆)" placement="top">
    <button
      type="button"
      class="memory-vault-trigger"
      :class="{ disabled }"
      :disabled="disabled"
      aria-label="打开记忆工坊"
      @click="handleClick"
    >
      <ReadOutlined class="vault-icon" />
      <span class="vault-label">记忆工坊</span>
    </button>
  </a-tooltip>
</template>

<script setup lang="ts">
/**
 * 记忆工坊快速呼出芯片按钮
 */
import { ReadOutlined } from '@ant-design/icons-vue'

defineOptions({
  name: 'MemoryVaultTrigger',
})

interface Props {
  disabled?: boolean
}

const props = withDefaults(defineProps<Props>(), {
  disabled: false,
})

const emit = defineEmits<{
  open: []
}>()

const handleClick = () => {
  if (props.disabled) return
  emit('open')
}
</script>

<style scoped lang="scss">
.memory-vault-trigger {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 9px;
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  border-radius: var(--erj-radius-sm);
  color: var(--erj-ink-secondary);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.2s var(--erj-ease-spring);
  white-space: nowrap;
  flex-shrink: 0;
  user-select: none;

  &:hover:not(.disabled) {
    background: var(--erj-surface-subtle);
    border-color: var(--erj-border-strong);
    color: var(--erj-ink-primary);
    box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
  }

  &:active:not(.disabled) {
    background: var(--erj-border);
    transform: translateY(0.5px);
  }

  &.disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .vault-icon {
    font-size: 13px;
    color: var(--erj-ink-muted);
  }

  .vault-label {
    letter-spacing: -0.01em;
  }
}
</style>
