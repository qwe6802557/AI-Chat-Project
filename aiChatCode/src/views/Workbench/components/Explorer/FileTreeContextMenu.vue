<template>
  <Teleport to="body">
    <Transition name="tree-ctx-fade">
      <div
        v-if="open"
        ref="menuRef"
        class="tree-ctx-menu"
        role="menu"
        aria-label="文件树操作菜单"
        :style="menuStyle"
        @contextmenu.prevent
      >
        <button type="button" class="ctx-item" role="menuitem" @click="trigger('new-file')">
          <FilePlus :size="14" :stroke-width="1.6" class="ctx-icon" />
          <span class="ctx-label">新建文件</span>
        </button>

        <button type="button" class="ctx-item" role="menuitem" @click="trigger('new-folder')">
          <FolderPlus :size="14" :stroke-width="1.6" class="ctx-icon" />
          <span class="ctx-label">新建文件夹</span>
        </button>

        <template v-if="node">
          <div class="ctx-divider" role="separator" />

          <button type="button" class="ctx-item" role="menuitem" @click="trigger('rename')">
            <Pencil :size="14" :stroke-width="1.6" class="ctx-icon" />
            <span class="ctx-label">重命名</span>
          </button>

          <button type="button" class="ctx-item" role="menuitem" @click="trigger('copy-path')">
            <Copy :size="14" :stroke-width="1.6" class="ctx-icon" />
            <span class="ctx-label">复制相对路径</span>
          </button>

          <button
            v-if="!isRemote"
            type="button"
            class="ctx-item"
            role="menuitem"
            @click="trigger('reveal-in-folder')"
          >
            <FolderOpen :size="14" :stroke-width="1.6" class="ctx-icon" />
            <span class="ctx-label">在文件资源管理器中显示</span>
          </button>

          <div class="ctx-divider" role="separator" />

          <button
            type="button"
            class="ctx-item is-danger"
            role="menuitem"
            @click="trigger('delete')"
          >
            <Trash2 :size="14" :stroke-width="1.6" class="ctx-icon" />
            <span class="ctx-label">删除{{ node.type === 'directory' ? '文件夹' : '文件' }}</span>
          </button>
        </template>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { Copy, FilePlus, FolderOpen, FolderPlus, Pencil, Trash2 } from 'lucide-vue-next'
import type { WorkspaceTreeNode } from '../../../../../electron/ipc/protocol'

export type FileTreeContextAction =
  | 'new-file'
  | 'new-folder'
  | 'rename'
  | 'copy-path'
  | 'reveal-in-folder'
  | 'delete'

const VIEWPORT_MARGIN = 8

const props = defineProps<{
  open: boolean
  x: number
  y: number
  node: WorkspaceTreeNode | null
  isRemote: boolean
}>()

const emit = defineEmits<{
  close: []
  action: [action: FileTreeContextAction, node: WorkspaceTreeNode | null]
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
  if (target && menuRef.value?.contains(target)) return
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

const trigger = (action: FileTreeContextAction) => {
  emit('action', action, props.node)
  emit('close')
}
</script>

<style scoped>
.tree-ctx-menu {
  position: fixed;
  z-index: 1600;
  min-width: 212px;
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

.ctx-divider {
  height: 1px;
  margin: 4px 6px;
  background: var(--erj-border-subtle);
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

.tree-ctx-fade-enter-active {
  transition: opacity 0.14s var(--erj-ease-fast), transform 0.14s var(--erj-ease-fast);
  transform-origin: top left;
}

.tree-ctx-fade-leave-active {
  transition: opacity 0.06s var(--erj-ease-fast);
  pointer-events: none;
}

.tree-ctx-fade-enter-from,
.tree-ctx-fade-leave-to {
  opacity: 0;
  transform: translateY(-4px) scale(0.98);
}
</style>
