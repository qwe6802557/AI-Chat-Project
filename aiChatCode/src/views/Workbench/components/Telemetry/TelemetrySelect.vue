<template>
  <button
    ref="triggerRef"
    type="button"
    :class="[
      'tsel-trigger',
      `is-${variant}`,
      { 'is-open': isOpen, 'is-disabled': disabled },
    ]"
    :style="triggerStyle"
    :disabled="disabled"
    :aria-label="ariaLabel"
    :aria-expanded="isOpen"
    aria-haspopup="listbox"
    @click="toggle"
    @keydown="handleTriggerKeydown"
  >
    <span class="tsel-trigger-label" :title="selectedOption?.title || selectedLabel">
      {{ selectedLabel }}
    </span>
    <ChevronDown :size="13" :stroke-width="1.8" :class="['tsel-chevron', { 'is-open': isOpen }]" />
  </button>

  <Teleport to="body">
    <Transition name="erj-tsel-fade">
      <div
        v-if="isOpen"
        ref="panelRef"
        data-telemetry-select-panel="true"
        role="listbox"
        :aria-label="ariaLabel"
        :aria-activedescendant="activeOptionId"
        :class="['tsel-panel', { 'is-top': coords.flipTop }]"
        :style="panelStyle"
      >
        <button
          v-for="(opt, idx) in options"
          :id="optionDomId(idx)"
          :key="opt.value"
          type="button"
          role="option"
          :aria-selected="opt.value === modelValue"
          :class="[
            'tsel-option',
            {
              'is-selected': opt.value === modelValue,
              'is-active': idx === activeIndex,
            },
          ]"
          :title="opt.title || opt.label"
          @mouseenter="activeIndex = idx"
          @click="selectOption(opt.value)"
        >
          <span class="tsel-option-label">{{ opt.label }}</span>
          <Check
            v-if="opt.value === modelValue"
            :size="13.5"
            :stroke-width="2"
            class="tsel-check-icon"
          />
        </button>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue'
import { Check, ChevronDown } from 'lucide-vue-next'

export interface TelemetrySelectOption {
  value: string
  label: string
  title?: string
}

const VIEWPORT_PADDING = 10
const PANEL_GAP = 6

const props = withDefaults(
  defineProps<{
    modelValue: string
    options: TelemetrySelectOption[]
    variant?: 'pill' | 'field'
    ariaLabel?: string
    placeholder?: string
    minMenuWidth?: number
    maxMenuWidth?: number
    maxHeight?: number
    maxWidth?: string
    disabled?: boolean
  }>(),
  {
    variant: 'pill',
    ariaLabel: undefined,
    placeholder: '请选择',
    minMenuWidth: 148,
    maxMenuWidth: 268,
    maxHeight: 288,
    maxWidth: undefined,
    disabled: false,
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
  change: [value: string]
}>()

const instanceUid = useId()
const isOpen = ref(false)
const activeIndex = ref(-1)
const optionDomId = (idx: number) => `tsel-opt-${instanceUid}-${idx}`
const activeOptionId = computed(() =>
  isOpen.value && activeIndex.value >= 0 ? optionDomId(activeIndex.value) : undefined,
)
const triggerRef = ref<HTMLButtonElement | null>(null)
const panelRef = ref<HTMLElement | null>(null)
const coords = ref<{ left: number; top?: number; bottom?: number; width: number; flipTop: boolean }>({
  left: 10,
  top: 48,
  width: 160,
  flipTop: false,
})

const selectedOption = computed(() =>
  props.options.find((item) => item.value === props.modelValue) || null,
)
const selectedLabel = computed(() => selectedOption.value?.label || props.placeholder)

const triggerStyle = computed(() => {
  if (!props.maxWidth) return {}
  return { maxWidth: props.maxWidth }
})

const panelStyle = computed(() => {
  const style: Record<string, string> = {
    left: `${coords.value.left}px`,
    minWidth: `${coords.value.width}px`,
    maxWidth: `${props.maxMenuWidth}px`,
    maxHeight: `${props.maxHeight}px`,
  }
  if (coords.value.flipTop && coords.value.bottom !== undefined) {
    style.bottom = `${coords.value.bottom}px`
  } else if (coords.value.top !== undefined) {
    style.top = `${coords.value.top}px`
  }
  return style
})

const syncPosition = () => {
  const trigger = triggerRef.value
  if (!trigger || typeof window === 'undefined') return
  const rect = trigger.getBoundingClientRect()
  const desiredWidth = Math.max(props.minMenuWidth, Math.round(rect.width))
  const measuredWidth = Math.min(props.maxMenuWidth, Math.max(desiredWidth, panelRef.value?.offsetWidth || desiredWidth))

  const spaceBelow = window.innerHeight - rect.bottom - PANEL_GAP - VIEWPORT_PADDING
  const spaceAbove = rect.top - PANEL_GAP - VIEWPORT_PADDING
  const estimatedHeight = Math.min(props.maxHeight, props.options.length * 33 + 12)
  const flipTop = spaceBelow < Math.min(estimatedHeight, 180) && spaceAbove > spaceBelow

  const maxLeft = Math.max(VIEWPORT_PADDING, window.innerWidth - measuredWidth - VIEWPORT_PADDING)
  const clampedLeft = Math.min(Math.max(VIEWPORT_PADDING, Math.round(rect.left)), maxLeft)

  if (flipTop) {
    coords.value = {
      left: clampedLeft,
      bottom: Math.max(VIEWPORT_PADDING, Math.round(window.innerHeight - rect.top + PANEL_GAP)),
      width: desiredWidth,
      flipTop: true,
    }
    return
  }

  coords.value = {
    left: clampedLeft,
    top: Math.max(VIEWPORT_PADDING, Math.round(rect.bottom + PANEL_GAP)),
    width: desiredWidth,
    flipTop: false,
  }
}

const close = () => {
  isOpen.value = false
}

const scrollActiveOptionIntoView = async () => {
  await nextTick()
  const activeEl = panelRef.value?.querySelector<HTMLElement>('.tsel-option.is-active')
  if (activeEl && typeof activeEl.scrollIntoView === 'function') {
    activeEl.scrollIntoView({ block: 'nearest' })
  }
}

const openMenu = async () => {
  if (props.disabled || props.options.length === 0) return
  const selectedIdx = props.options.findIndex((item) => item.value === props.modelValue)
  activeIndex.value = selectedIdx >= 0 ? selectedIdx : 0
  isOpen.value = true
  syncPosition()
  await nextTick()
  syncPosition()
  const targetEl =
    panelRef.value?.querySelector<HTMLElement>('.tsel-option.is-selected') ||
    panelRef.value?.querySelector<HTMLElement>('.tsel-option.is-active')
  if (targetEl && typeof targetEl.scrollIntoView === 'function') {
    targetEl.scrollIntoView({ block: 'nearest' })
  }
}

const toggle = () => {
  if (isOpen.value) close()
  else void openMenu()
}

const selectOption = (value: string) => {
  close()
  triggerRef.value?.focus()
  if (value !== props.modelValue) {
    emit('update:modelValue', value)
    emit('change', value)
  }
}

const handleTriggerKeydown = (e: KeyboardEvent) => {
  if (props.disabled) return
  if (!isOpen.value && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ')) {
    e.preventDefault()
    void openMenu()
    return
  }
  if (!isOpen.value) return
  if (e.key === 'Tab') {
    close()
    return
  }
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    activeIndex.value = (activeIndex.value + 1) % props.options.length
    void scrollActiveOptionIntoView()
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    activeIndex.value = (activeIndex.value - 1 + props.options.length) % props.options.length
    void scrollActiveOptionIntoView()
  } else if (e.key === 'Home') {
    e.preventDefault()
    activeIndex.value = 0
    void scrollActiveOptionIntoView()
  } else if (e.key === 'End') {
    e.preventDefault()
    activeIndex.value = props.options.length - 1
    void scrollActiveOptionIntoView()
  } else if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault()
    const target = props.options[activeIndex.value]
    if (target) selectOption(target.value)
  }
}

const handlePointerDown = (e: PointerEvent) => {
  if (!isOpen.value) return
  const target = e.target as Node | null
  if (!target) return
  if (triggerRef.value?.contains(target) || panelRef.value?.contains(target)) return
  close()
}

const handleKeydown = (e: KeyboardEvent) => {
  if (!isOpen.value) return
  if (e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    close()
    triggerRef.value?.focus()
  }
}

const handleScrollOrResize = (e: Event) => {
  if (!isOpen.value) return
  if (e.type === 'scroll' && panelRef.value?.contains(e.target as Node | null)) return
  const rect = triggerRef.value?.getBoundingClientRect()
  if (!rect || rect.bottom < 0 || rect.top > window.innerHeight) {
    close()
    return
  }
  syncPosition()
}

watch(isOpen, (visible) => {
  if (visible) {
    window.addEventListener('pointerdown', handlePointerDown, true)
    window.addEventListener('keydown', handleKeydown, true)
    window.addEventListener('resize', handleScrollOrResize)
    window.addEventListener('scroll', handleScrollOrResize, true)
  } else {
    window.removeEventListener('pointerdown', handlePointerDown, true)
    window.removeEventListener('keydown', handleKeydown, true)
    window.removeEventListener('resize', handleScrollOrResize)
    window.removeEventListener('scroll', handleScrollOrResize, true)
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('pointerdown', handlePointerDown, true)
  window.removeEventListener('keydown', handleKeydown, true)
  window.removeEventListener('resize', handleScrollOrResize)
  window.removeEventListener('scroll', handleScrollOrResize, true)
})
</script>

<style scoped>
.tsel-trigger {
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
  color: var(--erj-ink-primary);
  font-family: var(--erj-font-body);
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
  user-select: none;
  transition:
    border-color 0.14s var(--erj-ease-fast),
    background-color 0.14s var(--erj-ease-fast),
    box-shadow 0.14s var(--erj-ease-fast);
}

.tsel-trigger.is-pill {
  height: 30px;
  padding: 0 11px 0 13px;
  border-radius: var(--erj-radius-full);
  border: 1px solid var(--erj-border-default);
  background: var(--erj-bg-elevated);
}

:root[data-theme='dark'] .tsel-trigger.is-pill {
  border-color: rgba(255, 255, 255, 0.11);
  background: rgba(255, 255, 255, 0.035);
}

.tsel-trigger.is-field {
  width: 100%;
  height: 29px;
  padding: 0 9px;
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-border-default);
  background: var(--erj-bg-elevated);
}

.tsel-trigger:hover:not(:disabled) {
  border-color: var(--erj-border-strong);
  background: var(--erj-bg-hover);
}

:root[data-theme='dark'] .tsel-trigger.is-pill:hover:not(:disabled),
:root[data-theme='dark'] .tsel-trigger.is-pill.is-open {
  border-color: rgba(255, 255, 255, 0.22);
  background: rgba(255, 255, 255, 0.065);
}

.tsel-trigger.is-open {
  border-color: var(--erj-border-strong);
}

.tsel-trigger:focus-visible {
  outline: none;
  border-color: var(--erj-accent-border);
  box-shadow: 0 0 0 2px var(--erj-focus-ring);
}

.tsel-trigger.is-disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.tsel-trigger-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tsel-chevron {
  color: var(--erj-ink-muted);
  flex-shrink: 0;
  transition: transform 0.16s var(--erj-ease-fast), color 0.14s var(--erj-ease-fast);
}

.tsel-chevron.is-open {
  transform: rotate(180deg);
  color: var(--erj-ink-primary);
}
</style>

<style>
.tsel-panel {
  position: fixed;
  z-index: 1260;
  box-sizing: border-box;
  padding: 5px;
  overflow-y: auto;
  border-radius: 10px;
  border: 1px solid var(--erj-border-strong);
  background: var(--erj-bg-elevated);
  box-shadow: var(--erj-shadow-popover);
  display: flex;
  flex-direction: column;
  gap: 2px;
  transform-origin: top left;
}

:root[data-theme='dark'] .tsel-panel {
  border-color: rgba(255, 255, 255, 0.14);
  background: #141318;
  box-shadow:
    0 12px 32px -6px rgba(0, 0, 0, 0.72),
    0 4px 12px rgba(0, 0, 0, 0.45),
    inset 0 1px 0 rgba(255, 255, 255, 0.06);
}

.tsel-panel.is-top {
  transform-origin: bottom left;
}

.tsel-option {
  box-sizing: border-box;
  width: 100%;
  min-height: 31px;
  padding: 6px 10px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--erj-ink-secondary);
  font-family: var(--erj-font-body);
  font-size: 12.5px;
  line-height: 1.3;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  text-align: left;
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color 0.11s var(--erj-ease-fast), color 0.11s var(--erj-ease-fast);
}

.tsel-option:hover,
.tsel-option.is-active {
  background: var(--erj-bg-hover);
  color: var(--erj-ink-primary);
}

.tsel-option.is-selected {
  color: var(--erj-ink-primary);
  font-weight: 500;
}

.tsel-option-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tsel-check-icon {
  color: var(--erj-ink-primary);
  flex-shrink: 0;
}

/* 与工具观测主浮层一致的柔和淡入/淡出过渡（仅 transform + opacity） */
.erj-tsel-fade-enter-active {
  transition: opacity 0.15s var(--erj-ease-fast), transform 0.15s var(--erj-ease-fast);
}

.erj-tsel-fade-leave-active {
  transition: opacity 0.13s var(--erj-ease-fast), transform 0.13s var(--erj-ease-fast);
}

.erj-tsel-fade-enter-from,
.erj-tsel-fade-leave-to {
  opacity: 0;
  transform: translateY(-4px) scale(0.985);
}

.tsel-panel.is-top.erj-tsel-fade-enter-from,
.tsel-panel.is-top.erj-tsel-fade-leave-to {
  transform: translateY(4px) scale(0.985);
}
</style>
