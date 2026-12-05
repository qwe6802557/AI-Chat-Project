<template>
  <div :class="['compact-search-box', `is-${size}`]">
    <SearchOutlined class="search-icon" />
    <input
      :value="modelValue"
      type="text"
      class="search-input"
      :placeholder="placeholder"
      :aria-label="ariaLabel || placeholder"
      :disabled="disabled"
      @input="handleInput"
      @keydown.esc.stop="handleClear"
    />
    <button
      v-if="modelValue"
      type="button"
      class="clear-btn"
      aria-label="清除搜索关键词"
      @click="handleClear"
    >
      <CloseCircleFilled />
    </button>
  </div>
</template>

<script setup lang="ts">
import { CloseCircleFilled, SearchOutlined } from '@ant-design/icons-vue'

defineOptions({
  name: 'CompactSearchInput',
})

withDefaults(
  defineProps<{
    modelValue: string
    placeholder?: string
    ariaLabel?: string
    size?: 'sm' | 'md'
    disabled?: boolean
  }>(),
  {
    placeholder: '搜索...',
    ariaLabel: '',
    size: 'sm',
    disabled: false,
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const handleInput = (event: Event) => {
  const val = (event.target as HTMLInputElement)?.value ?? ''
  emit('update:modelValue', val)
}

const handleClear = () => {
  emit('update:modelValue', '')
}
</script>

<style scoped lang="scss">
.compact-search-box {
  display: inline-flex;
  align-items: center;
  width: 100%;
  height: 30px;
  padding: 0 9px;
  gap: 6px;
  border-radius: 8px;
  background: var(--erj-canvas, #f8fafc);
  border: 1px solid var(--erj-border, #e2e8f0);
  transition: border-color 0.14s ease, background-color 0.14s ease, box-shadow 0.14s ease;

  &.is-md {
    height: 32px;
  }

  &:focus-within {
    border-color: var(--erj-accent, #2563eb);
    background: var(--erj-surface, #ffffff);
    box-shadow: 0 0 0 2px rgba(37, 99, 235, 0.1);
  }
}

.search-icon {
  font-size: 12px;
  color: #94a3b8;
  flex-shrink: 0;
}

.search-input {
  flex: 1;
  min-width: 0;
  border: none;
  background: transparent;
  outline: none;
  font-size: 12px;
  color: var(--erj-ink-primary, #0f172a);

  &::placeholder {
    color: #94a3b8;
  }
}

.clear-btn {
  border: none;
  background: transparent;
  padding: 0;
  color: #94a3b8;
  font-size: 12px;
  display: inline-flex;
  align-items: center;
  cursor: pointer;
  flex-shrink: 0;

  &:hover {
    color: #475569;
  }
}
</style>
