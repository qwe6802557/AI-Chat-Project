<template>
  <Teleport to="body">
    <Transition name="project-ctx-fade">
      <div
        v-if="open && project"
        ref="menuRef"
        class="project-ctx-menu"
        role="menu"
        aria-label="项目操作菜单"
        :style="menuStyle"
        @contextmenu.prevent
      >
      <button type="button" class="ctx-item" role="menuitem" @click="trigger('toggle-pin')">
        <PinOff v-if="project.pinned" :size="14" :stroke-width="1.6" class="ctx-icon" />
        <Pin v-else :size="14" :stroke-width="1.6" class="ctx-icon" />
        <span class="ctx-label">{{ project.pinned ? '取消置顶项目' : '置顶项目' }}</span>
      </button>

      <button type="button" class="ctx-item" role="menuitem" @click="trigger('copy-name')">
        <Copy :size="14" :stroke-width="1.6" class="ctx-icon" />
        <span class="ctx-label">复制项目名称</span>
      </button>

      <button type="button" class="ctx-item" role="menuitem" @click="trigger('settings')">
        <Settings :size="14" :stroke-width="1.6" class="ctx-icon" />
        <span class="ctx-label">项目设置</span>
      </button>

      <button
        v-if="!project.isRemote"
        type="button"
        class="ctx-item"
        role="menuitem"
        @click="trigger('reveal-in-folder')"
      >
        <FolderOpen :size="14" :stroke-width="1.6" class="ctx-icon" />
        <span class="ctx-label">在文件资源管理器中显示</span>
      </button>

      <button type="button" class="ctx-item is-danger" role="menuitem" @click="trigger('remove')">
        <Trash2 :size="14" :stroke-width="1.6" class="ctx-icon" />
        <span class="ctx-label">删除项目</span>
      </button>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { Copy, FolderOpen, Pin, PinOff, Settings, Trash2 } from 'lucide-vue-next'

export interface ProjectMenuTarget {
  workspaceRoot: string
  projectName: string
  pinned: boolean
  isRemote: boolean
}

export type ProjectContextAction =
  | 'toggle-pin'
  | 'copy-name'
  | 'settings'
  | 'reveal-in-folder'
  | 'remove'

const VIEWPORT_MARGIN = 8

const props = defineProps<{
  open: boolean
  x: number
  y: number
  project: ProjectMenuTarget | null
  triggerEl?: HTMLElement | null
}>()

const emit = defineEmits<{
  close: []
  action: [action: ProjectContextAction, project: ProjectMenuTarget]
}>()

const menuRef = ref<HTMLElement | null>(null)
const clampedX = ref(0)
const clampedY = ref(0)

const menuStyle = computed(() => ({
  left: `${clampedX.value}px`,
  top: `${clampedY.value}px`,
}))

const adjustMenuPosition = async () => {
  clampedX.value = props.x
  clampedY.value = props.y
  await nextTick()
  const el = menuRef.value
  if (!el || typeof window === 'undefined') return
  const rect = el.getBoundingClientRect()
  clampedX.value = Math.max(
    VIEWPORT_MARGIN,
    Math.min(props.x, window.innerWidth - rect.width - VIEWPORT_MARGIN),
  )
  clampedY.value = Math.max(
    VIEWPORT_MARGIN,
    Math.min(props.y, window.innerHeight - rect.height - VIEWPORT_MARGIN),
  )
}

const handleGlobalPointerDown = (event: PointerEvent) => {
  const target = event.target as Node | null
  // 排除当前触发按钮，避免 pointerdown 先关闭后被 click 重新打开
  if (target && (menuRef.value?.contains(target) || props.triggerEl?.contains(target))) return
  emit('close')
}

const handleGlobalKeydown = (event: KeyboardEvent) => {
  if (event.key === 'Escape') {
    event.preventDefault()
    emit('close')
  }
}

const handleWindowDismiss = () => {
  emit('close')
}

const detachListeners = () => {
  if (typeof window === 'undefined') return
  window.removeEventListener('pointerdown', handleGlobalPointerDown, true)
  window.removeEventListener('keydown', handleGlobalKeydown, true)
  window.removeEventListener('resize', handleWindowDismiss)
  window.removeEventListener('blur', handleWindowDismiss)
}

watch(
  () => [props.open, props.x, props.y] as const,
  ([isOpen]) => {
    if (isOpen) {
      void adjustMenuPosition()
      if (typeof window !== 'undefined') {
        window.addEventListener('pointerdown', handleGlobalPointerDown, true)
        window.addEventListener('keydown', handleGlobalKeydown, true)
        window.addEventListener('resize', handleWindowDismiss)
        window.addEventListener('blur', handleWindowDismiss)
      }
    } else {
      detachListeners()
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  detachListeners()
})

const trigger = (action: ProjectContextAction) => {
  if (!props.project) return
  emit('action', action, props.project)
  emit('close')
}
</script>

<style scoped>
.project-ctx-menu {
  position: fixed;
  z-index: 1600;
  min-width: 224px;
  padding: 5px;
  border-radius: var(--erj-radius-md);
  background: var(--erj-bg-elevated);
  border: 1px solid var(--erj-border-default);
  box-shadow: var(--erj-shadow-popover);
  display: flex;
  flex-direction: column;
  gap: 1px;
  user-select: none;
}

.ctx-item {
  width: 100%;
  min-height: 30px;
  padding: 0 9px;
  border: none;
  border-radius: var(--erj-radius-sm);
  background: transparent;
  color: var(--erj-ink-primary);
  font-family: var(--erj-font-body);
  font-size: 13px;
  font-weight: 450;
  text-align: left;
  display: flex;
  align-items: center;
  gap: 9px;
  cursor: pointer;
  transition: background-color 0.1s var(--erj-ease-fast), color 0.1s var(--erj-ease-fast);
}

.ctx-item:hover {
  background: var(--erj-bg-active);
}

.ctx-icon {
  color: var(--erj-ink-muted);
  flex-shrink: 0;
}

.ctx-item:hover .ctx-icon {
  color: var(--erj-ink-primary);
}

.ctx-label {
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ctx-item.is-danger {
  color: var(--erj-coral);
}

.ctx-item.is-danger .ctx-icon {
  color: var(--erj-coral);
}

.ctx-item.is-danger:hover {
  background: var(--erj-coral-soft);
}

.project-ctx-fade-enter-active,
.project-ctx-fade-leave-active {
  transition: opacity 0.16s var(--erj-ease-fast), transform 0.16s var(--erj-ease-fast);
  transform-origin: top left;
}

.project-ctx-fade-leave-active {
  pointer-events: none;
}

.project-ctx-fade-enter-from,
.project-ctx-fade-leave-to {
  opacity: 0;
  transform: translateY(-4px) scale(0.98);
}
</style>
