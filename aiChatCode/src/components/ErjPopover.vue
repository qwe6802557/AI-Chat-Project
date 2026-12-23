<template>
  <span
    ref="triggerWrapRef"
    :class="['erj-popover-trigger-wrap', { 'is-shrinkable': shrinkable }]"
    @click="handleTriggerClick"
  >
    <slot name="trigger" :open="isOpen" />
  </span>

  <Teleport to="body">
    <Transition name="erj-pop-fade">
      <div
        v-if="isOpen"
        ref="panelRef"
        :class="['erj-popover-panel', { 'is-plain': plain }]"
        :style="panelStyle"
        role="menu"
        @click="handlePanelClick"
      >
        <slot :close="close" />
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'

export type ErjPopoverPlacement =
  | 'top-start'
  | 'top-end'
  | 'bottom-start'
  | 'bottom-end'

const VIEWPORT_PADDING = 8
const OFFSET_GAP = 6

const props = withDefaults(
  defineProps<{
    open?: boolean
    placement?: ErjPopoverPlacement
    minWidth?: number
    maxWidth?: number
    maxHeight?: number
    closeOnSelect?: boolean
    disabled?: boolean
    plain?: boolean
    shrinkable?: boolean
  }>(),
  {
    open: undefined,
    placement: 'bottom-start',
    minWidth: 180,
    maxWidth: 320,
    maxHeight: 340,
    closeOnSelect: true,
    disabled: false,
    plain: false,
    shrinkable: false,
  },
)

const emit = defineEmits<{
  'update:open': [value: boolean]
}>()

const internalOpen = ref(false)
const isOpen = computed(() => (props.open !== undefined ? props.open : internalOpen.value))
const triggerWrapRef = ref<HTMLElement | null>(null)
const panelRef = ref<HTMLElement | null>(null)
const coords = ref<{ left: number; top?: number; bottom?: number }>({ left: 8, top: 44 })

const panelStyle = computed(() => {
  const style: Record<string, string> = {
    left: `${coords.value.left}px`,
    minWidth: `${props.minWidth}px`,
    maxWidth: `${props.maxWidth}px`,
    maxHeight: `${props.maxHeight}px`,
  }
  if (coords.value.bottom !== undefined) {
    style.bottom = `${coords.value.bottom}px`
  } else if (coords.value.top !== undefined) {
    style.top = `${coords.value.top}px`
  }
  return style
})

const computePosition = () => {
  const trigger = triggerWrapRef.value
  if (!trigger || typeof window === 'undefined') return
  const rect = trigger.getBoundingClientRect()
  const panelWidth = panelRef.value?.offsetWidth || props.minWidth
  const isTop = props.placement.startsWith('top')
  const isEnd = props.placement.endsWith('end')

  const rawLeft = isEnd ? rect.right - panelWidth : rect.left
  const maxLeft = Math.max(VIEWPORT_PADDING, window.innerWidth - panelWidth - VIEWPORT_PADDING)
  const clampedLeft = Math.min(Math.max(VIEWPORT_PADDING, rawLeft), maxLeft)

  if (isTop) {
    coords.value = {
      left: Math.round(clampedLeft),
      bottom: Math.max(VIEWPORT_PADDING, Math.round(window.innerHeight - rect.top + OFFSET_GAP)),
    }
    return
  }

  coords.value = {
    left: Math.round(clampedLeft),
    top: Math.max(VIEWPORT_PADDING, Math.round(rect.bottom + OFFSET_GAP)),
  }
}

const setOpen = (next: boolean) => {
  if (props.open === undefined) internalOpen.value = next
  emit('update:open', next)
}

const close = () => {
  if (!isOpen.value) return
  setOpen(false)
}

const toggle = async () => {
  if (props.disabled) return
  if (isOpen.value) {
    close()
    return
  }
  setOpen(true)
  computePosition()
  await nextTick()
  computePosition()
}

const handleTriggerClick = (e: MouseEvent) => {
  if (props.disabled) return
  e.stopPropagation()
  void toggle()
}

const handlePanelClick = (e: MouseEvent) => {
  if (!props.closeOnSelect) return
  const target = e.target as HTMLElement | null
  if (target?.closest('[data-pop-keep-open]')) return
  if (target?.closest('button, [role="menuitem"], [role="menuitemradio"]')) {
    close()
  }
}

const handleDocumentPointerDown = (e: PointerEvent) => {
  if (!isOpen.value) return
  const target = e.target as Node | null
  if (
    !target ||
    (!triggerWrapRef.value?.contains(target) && !panelRef.value?.contains(target))
  ) {
    close()
  }
}

const handleDocumentKeydown = (e: KeyboardEvent) => {
  if (isOpen.value && e.key === 'Escape') {
    e.preventDefault()
    close()
  }
}

const handleViewportChange = () => {
  if (isOpen.value) computePosition()
}

watch(isOpen, async (visible) => {
  if (visible) {
    computePosition()
    await nextTick()
    computePosition()
    window.addEventListener('pointerdown', handleDocumentPointerDown, true)
    window.addEventListener('keydown', handleDocumentKeydown)
    window.addEventListener('resize', handleViewportChange)
  } else {
    window.removeEventListener('pointerdown', handleDocumentPointerDown, true)
    window.removeEventListener('keydown', handleDocumentKeydown)
    window.removeEventListener('resize', handleViewportChange)
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('pointerdown', handleDocumentPointerDown, true)
  window.removeEventListener('keydown', handleDocumentKeydown)
  window.removeEventListener('resize', handleViewportChange)
})

defineExpose({ close, toggle })
</script>

<style scoped>
.erj-popover-trigger-wrap {
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  max-width: 100%;
}

.erj-popover-trigger-wrap.is-shrinkable {
  flex: 0 1 auto;
  min-width: 58px;
  overflow: hidden;
}
</style>

<style>
.erj-popover-panel {
  position: fixed;
  z-index: 1080;
  padding: 5px;
  overflow-y: auto;
  border-radius: var(--erj-radius-md);
  background: var(--erj-bg-elevated);
  border: 1px solid var(--erj-border-strong);
  box-shadow: var(--erj-shadow-popover);
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.erj-popover-panel.is-plain {
  padding: 0;
  border: none;
  background: transparent;
  box-shadow: none;
  overflow: visible;
}

.erj-pop-item {
  width: 100%;
  min-height: 30px;
  padding: 5px 8px;
  border: none;
  border-radius: var(--erj-radius-sm);
  background: transparent;
  color: var(--erj-ink-primary);
  font-family: var(--erj-font-body);
  font-size: 12.5px;
  line-height: 1.35;
  display: flex;
  align-items: center;
  gap: 8px;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.11s var(--erj-ease-fast);
}

.erj-pop-item:hover:not(:disabled) {
  background: var(--erj-bg-hover);
}

.erj-pop-item.is-active {
  background: var(--erj-bg-active);
}

.erj-pop-item.is-danger {
  color: var(--erj-coral);
}

.erj-pop-item.is-danger:hover:not(:disabled) {
  background: var(--erj-coral-soft);
}

.erj-pop-item:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.erj-pop-section-label {
  padding: 5px 8px 3px;
  font-size: 11px;
  font-weight: 500;
  color: var(--erj-ink-subtle);
  user-select: none;
}

.erj-pop-divider {
  height: 1px;
  margin: 4px 6px;
  background: var(--erj-border-subtle);
  flex-shrink: 0;
}

.erj-pop-fade-enter-active,
.erj-pop-fade-leave-active {
  transition: opacity 0.11s var(--erj-ease-fast), transform 0.11s var(--erj-ease-fast);
}

.erj-pop-fade-enter-from,
.erj-pop-fade-leave-to {
  opacity: 0;
  transform: translateY(3px);
}
</style>
