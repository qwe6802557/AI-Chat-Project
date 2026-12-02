<template>
  <a-tooltip :title="tooltipContent" placement="top">
    <button
      type="button"
      :class="['web-search-toggle', { active: enabled, disabled }]"
      :disabled="disabled"
      :aria-pressed="enabled"
      aria-label="联网搜索"
      @click="handleToggle"
    >
      <GlobalOutlined class="search-icon" />
      <span class="toggle-label">联网搜索</span>
      <span v-if="enabled" class="active-indicator" />
    </button>
  </a-tooltip>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { GlobalOutlined } from '@ant-design/icons-vue'

defineOptions({
  name: 'WebSearchToggle',
})

const props = withDefaults(
  defineProps<{
    enabled: boolean
    disabled?: boolean
  }>(),
  {
    enabled: false,
    disabled: false,
  },
)

const emit = defineEmits<{
  'update:enabled': [value: boolean]
}>()

const tooltipContent = computed(() => {
  if (props.enabled) {
    return '已开启联网检索 (实时检索权威网页与事实信息，普惠包含)'
  }
  return '点击开启联网检索 (支持实时搜索新闻、资料与来源溯源)'
})

const handleToggle = () => {
  if (props.disabled) return
  emit('update:enabled', !props.enabled)
}
</script>

<style scoped lang="scss">
.web-search-toggle {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 9px;
  border-radius: var(--erj-radius-sm);
  font-size: 12px;
  font-weight: 500;
  color: var(--erj-ink-secondary);
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  cursor: pointer;
  user-select: none;
  white-space: nowrap;
  flex-shrink: 0;
  transition: all 0.2s var(--erj-ease-spring);

  &:hover:not(.disabled) {
    background: var(--erj-surface-subtle);
    color: var(--erj-ink-primary);
    border-color: var(--erj-border-strong);
  }

  &.active {
    background: var(--erj-accent-soft);
    border-color: var(--erj-accent-border);
    color: #1d4ed8;
    box-shadow: 0 1px 2px rgba(37, 99, 235, 0.08);

    .search-icon {
      color: var(--erj-accent);
    }
  }

  &.disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  .search-icon {
    font-size: 13px;
    color: var(--erj-ink-muted);
    transition: color 0.2s ease;
  }

  .toggle-label {
    line-height: 1;
  }

  .active-indicator {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--erj-accent);
    box-shadow: 0 0 6px rgba(37, 99, 235, 0.45);
  }
}
</style>
