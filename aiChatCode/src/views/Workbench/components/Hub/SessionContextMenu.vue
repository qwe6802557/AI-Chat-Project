<template>
  <Teleport to="body">
    <Transition name="session-ctx-fade">
      <div
        v-if="open && session"
        ref="menuRef"
        class="session-ctx-menu"
        role="menu"
        aria-label="会话上下文菜单"
        :style="menuStyle"
        @contextmenu.prevent
      >
      <button type="button" class="ctx-item" role="menuitem" @click="trigger('rename')">
        <Pencil :size="14" :stroke-width="1.6" class="ctx-icon" />
        <span class="ctx-label">重命名</span>
      </button>

      <button type="button" class="ctx-item" role="menuitem" @click="trigger('toggle-pin')">
        <PinOff v-if="session.pinned" :size="14" :stroke-width="1.6" class="ctx-icon" />
        <Pin v-else :size="14" :stroke-width="1.6" class="ctx-icon" />
        <span class="ctx-label">{{ session.pinned ? '取消置顶当前会话' : '置顶当前会话' }}</span>
        <span class="ctx-shortcut mono-num">Alt+Shift+P</span>
      </button>

      <button
        v-if="hasProject"
        type="button"
        class="ctx-item"
        role="menuitem"
        @click="trigger('toggle-pin-project')"
      >
        <PinOff v-if="projectPinned" :size="14" :stroke-width="1.6" class="ctx-icon" />
        <Pin v-else :size="14" :stroke-width="1.6" class="ctx-icon" />
        <span class="ctx-label">{{ projectPinned ? '取消置顶整个项目' : '置顶整个项目' }}</span>
      </button>

      <button type="button" class="ctx-item" role="menuitem" @click="trigger('toggle-unread')">
        <MessageSquareDot v-if="!session.unread" :size="14" :stroke-width="1.6" class="ctx-icon" />
        <MessageSquare v-else :size="14" :stroke-width="1.6" class="ctx-icon" />
        <span class="ctx-label">{{ session.unread ? '标为已读' : '标为未读' }}</span>
      </button>

      <div class="ctx-divider" role="separator" />

      <div
        class="ctx-sub-host"
        @mouseenter="openSubmenu('copy', $event)"
        @mouseleave="scheduleCloseSubmenu"
      >
        <button
          type="button"
          :class="['ctx-item', { 'is-open': activeSubmenu === 'copy' }]"
          role="menuitem"
          aria-haspopup="menu"
          :aria-expanded="activeSubmenu === 'copy'"
          @click="openSubmenu('copy', $event)"
        >
          <Copy :size="14" :stroke-width="1.6" class="ctx-icon" />
          <span class="ctx-label">复制</span>
          <ChevronRight :size="13" :stroke-width="1.6" class="ctx-caret" />
        </button>

        <Transition name="session-ctx-fade">
          <div
            v-if="activeSubmenu === 'copy'"
            data-submenu="copy"
            :class="['session-ctx-submenu', { 'is-flip-left': submenuFlipLeft }]"
            role="menu"
            :style="submenuStyle"
            @mouseenter="cancelCloseSubmenu"
            @mouseleave="scheduleCloseSubmenu"
          >
            <button type="button" class="ctx-item" role="menuitem" @click="trigger('copy-title')">
              <span class="ctx-label">复制会话标题</span>
            </button>
            <button type="button" class="ctx-item" role="menuitem" @click="trigger('copy-id')">
              <span class="ctx-label">复制会话 ID</span>
            </button>
            <button
              type="button"
              class="ctx-item"
              role="menuitem"
              @click="trigger('copy-last-reply')"
            >
              <span class="ctx-label">复制最后一条回复</span>
            </button>
            <button
              type="button"
              class="ctx-item"
              role="menuitem"
              @click="trigger('copy-markdown')"
            >
              <span class="ctx-label">复制完整对话 (Markdown)</span>
            </button>
          </div>
        </Transition>
      </div>

      <div
        class="ctx-sub-host"
        @mouseenter="openSubmenu('fork', $event)"
        @mouseleave="scheduleCloseSubmenu"
      >
        <button
          type="button"
          :class="['ctx-item', { 'is-open': activeSubmenu === 'fork' }]"
          role="menuitem"
          aria-haspopup="menu"
          :aria-expanded="activeSubmenu === 'fork'"
          @click="openSubmenu('fork', $event)"
        >
          <GitFork :size="14" :stroke-width="1.6" class="ctx-icon" />
          <span class="ctx-label">分支</span>
          <ChevronRight :size="13" :stroke-width="1.6" class="ctx-caret" />
        </button>

        <Transition name="session-ctx-fade">
          <div
            v-if="activeSubmenu === 'fork'"
            data-submenu="fork"
            :class="['session-ctx-submenu', { 'is-flip-left': submenuFlipLeft }]"
            role="menu"
            :style="submenuStyle"
            @mouseenter="cancelCloseSubmenu"
            @mouseleave="scheduleCloseSubmenu"
          >
            <button type="button" class="ctx-item" role="menuitem" @click="trigger('fork-session')">
              <span class="ctx-label">创建分支会话</span>
            </button>
            <button
              v-if="canForkWorktree"
              type="button"
              class="ctx-item"
              role="menuitem"
              @click="trigger('fork-worktree')"
            >
              <span class="ctx-label">在 Worktree 隔离分支中继续</span>
            </button>
          </div>
        </Transition>
      </div>

      <button type="button" class="ctx-item" role="menuitem" @click="trigger('export-markdown')">
        <Download :size="14" :stroke-width="1.6" class="ctx-icon" />
        <span class="ctx-label">导出 Markdown</span>
      </button>

      <button type="button" class="ctx-item" role="menuitem" @click="trigger('copy-path')">
        <Files :size="14" :stroke-width="1.6" class="ctx-icon" />
        <span class="ctx-label">复制对话路径</span>
      </button>

      <div
        class="ctx-sub-host"
        @mouseenter="openSubmenu('split', $event)"
        @mouseleave="scheduleCloseSubmenu"
      >
        <button
          type="button"
          :class="['ctx-item', { 'is-open': activeSubmenu === 'split' }]"
          role="menuitem"
          aria-haspopup="menu"
          :aria-expanded="activeSubmenu === 'split'"
          @click="openSubmenu('split', $event)"
        >
          <Columns2 :size="14" :stroke-width="1.6" class="ctx-icon" />
          <span class="ctx-label">拆分视图</span>
          <ChevronRight :size="13" :stroke-width="1.6" class="ctx-caret" />
        </button>

        <Transition name="session-ctx-fade">
          <div
            v-if="activeSubmenu === 'split'"
            data-submenu="split"
            :class="['session-ctx-submenu', { 'is-flip-left': submenuFlipLeft }]"
            role="menu"
            :style="submenuStyle"
            @mouseenter="cancelCloseSubmenu"
            @mouseleave="scheduleCloseSubmenu"
          >
            <button type="button" class="ctx-item" role="menuitem" @click="trigger('split-right')">
              <span class="ctx-label">向右拆分</span>
              <span class="ctx-shortcut mono-num">Ctrl+D</span>
            </button>
            <button type="button" class="ctx-item" role="menuitem" @click="trigger('split-down')">
              <span class="ctx-label">向下拆分</span>
              <span class="ctx-shortcut mono-num">Ctrl+Shift+D</span>
            </button>
            <button
              type="button"
              class="ctx-item"
              role="menuitem"
              @click="trigger('replace-with-new')"
            >
              <span class="ctx-label">替换为新会话</span>
            </button>
          </div>
        </Transition>
      </div>

      <div class="ctx-divider" role="separator" />

      <button type="button" class="ctx-item" role="menuitem" @click="trigger('toggle-archive')">
        <ArchiveRestore v-if="session.archived" :size="14" :stroke-width="1.6" class="ctx-icon" />
        <Archive v-else :size="14" :stroke-width="1.6" class="ctx-icon" />
        <span class="ctx-label">{{ session.archived ? '取消归档' : '归档' }}</span>
        <span class="ctx-shortcut mono-num">Ctrl+Alt+A</span>
      </button>

      <button type="button" class="ctx-item is-danger" role="menuitem" @click="trigger('delete')">
        <Trash2 :size="14" :stroke-width="1.6" class="ctx-icon" />
        <span class="ctx-label">删除</span>
      </button>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import {
  Archive,
  ArchiveRestore,
  ChevronRight,
  Columns2,
  Copy,
  Download,
  Files,
  GitFork,
  MessageSquare,
  MessageSquareDot,
  Pencil,
  Pin,
  PinOff,
  Trash2,
} from 'lucide-vue-next'
import type { LocalSessionSummary } from '../../../../../electron/ipc/protocol'

export type SessionContextAction =
  | 'rename'
  | 'toggle-pin'
  | 'toggle-pin-project'
  | 'toggle-unread'
  | 'copy-title'
  | 'copy-id'
  | 'copy-last-reply'
  | 'copy-markdown'
  | 'fork-session'
  | 'fork-worktree'
  | 'export-markdown'
  | 'copy-path'
  | 'split-right'
  | 'split-down'
  | 'replace-with-new'
  | 'toggle-archive'
  | 'delete'

type SubmenuKind = 'copy' | 'fork' | 'split'

const props = withDefaults(
  defineProps<{
    open: boolean
    x: number
    y: number
    session: LocalSessionSummary | null
    projectPinned?: boolean
    canForkWorktree?: boolean
    triggerEl?: HTMLElement | null
  }>(),
  {
    projectPinned: false,
    canForkWorktree: false,
  },
)

const emit = defineEmits<{
  close: []
  action: [action: SessionContextAction, session: LocalSessionSummary]
}>()

const menuRef = ref<HTMLElement | null>(null)
const activeSubmenu = ref<SubmenuKind | null>(null)
const submenuTopPx = ref(-6)
const submenuGapPx = ref(9)
const submenuFlipLeft = ref(false)
const clampedX = ref(0)
const clampedY = ref(0)
let closeSubmenuTimer: ReturnType<typeof setTimeout> | null = null

const hasProject = computed(() => Boolean(props.session?.workspaceRoot?.trim()))

const menuStyle = computed(() => ({
  left: `${clampedX.value}px`,
  top: `${clampedY.value}px`,
}))

const submenuStyle = computed(() => ({
  top: `${submenuTopPx.value}px`,
  ...(submenuFlipLeft.value
    ? { right: `calc(100% + ${submenuGapPx.value}px)` }
    : { left: `calc(100% + ${submenuGapPx.value}px)` }),
}))

const cancelCloseSubmenu = () => {
  if (closeSubmenuTimer) {
    clearTimeout(closeSubmenuTimer)
    closeSubmenuTimer = null
  }
}

const scheduleCloseSubmenu = () => {
  cancelCloseSubmenu()
  closeSubmenuTimer = setTimeout(() => {
    activeSubmenu.value = null
  }, 130)
}

const SUBMENU_PADDING_TOP = 6
const SUBMENU_EDGE_GAP = 3
const VIEWPORT_MARGIN = 8

const openSubmenu = async (kind: SubmenuKind, event: MouseEvent) => {
  cancelCloseSubmenu()
  const triggerEl = event.currentTarget as HTMLElement | null
  const hostEl = (triggerEl?.closest('.ctx-sub-host') as HTMLElement | null) || triggerEl
  const menuEl = menuRef.value
  activeSubmenu.value = kind
  // 先以当前行齐平为初始位置（补偿子菜单 5px 内边距与 1px 边框），再按真实尺寸做视口贴边收敛
  submenuTopPx.value = -SUBMENU_PADDING_TOP
  if (!hostEl || !menuEl || typeof window === 'undefined') return

  await nextTick()
  if (activeSubmenu.value !== kind) return
  // 按 data-submenu 精确查找，避免子菜单交叉淡出期间拿到退场节点
  const subEl = menuEl.querySelector<HTMLElement>(`.session-ctx-submenu[data-submenu="${kind}"]`)
  if (!subEl) return

  const hostRect = hostEl.getBoundingClientRect()
  const menuRect = menuEl.getBoundingClientRect()
  const subRect = subEl.getBoundingClientRect()

  const rightSpace = window.innerWidth - menuRect.right - VIEWPORT_MARGIN
  const leftSpace = menuRect.left - VIEWPORT_MARGIN
  const flipLeft = rightSpace < subRect.width + SUBMENU_EDGE_GAP && leftSpace > rightSpace
  submenuFlipLeft.value = flipLeft

  // 补偿一级菜单内边距与边框，确保子菜单紧贴一级菜单外侧且保持极窄缝隙
  submenuGapPx.value = flipLeft
    ? Math.max(0, Math.round(hostRect.left - menuRect.left)) + SUBMENU_EDGE_GAP
    : Math.max(0, Math.round(menuRect.right - hostRect.right)) + SUBMENU_EDGE_GAP

  // top 相对于 .ctx-sub-host 计算，避免重复叠加 hostRect.top - menuRect.top 导致向下漂移
  const desiredTop = hostRect.top - SUBMENU_PADDING_TOP
  const maxViewportTop = Math.max(VIEWPORT_MARGIN, window.innerHeight - subRect.height - VIEWPORT_MARGIN)
  const clampedViewportTop = Math.max(VIEWPORT_MARGIN, Math.min(desiredTop, maxViewportTop))
  submenuTopPx.value = Math.round(clampedViewportTop - hostRect.top)
}

const adjustMenuPosition = async () => {
  clampedX.value = props.x
  clampedY.value = props.y
  await nextTick()
  const el = menuRef.value
  if (!el || typeof window === 'undefined') return
  const rect = el.getBoundingClientRect()
  const margin = 8
  const nextX = Math.max(margin, Math.min(props.x, window.innerWidth - rect.width - margin))
  const nextY = Math.max(margin, Math.min(props.y, window.innerHeight - rect.height - margin))
  clampedX.value = nextX
  clampedY.value = nextY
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
    cancelCloseSubmenu()
    activeSubmenu.value = null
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
  cancelCloseSubmenu()
  detachListeners()
})

const trigger = (action: SessionContextAction) => {
  if (!props.session) return
  emit('action', action, props.session)
  emit('close')
}
</script>

<style scoped>
.session-ctx-menu,
.session-ctx-submenu {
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

.session-ctx-submenu {
  position: absolute;
  min-width: 212px;
  z-index: 1610;
}

/* 跨过一级与二级菜单间的窄缝隙保持悬停态，避免鼠标缓慢横移时误关子菜单 */
.session-ctx-submenu::before {
  content: '';
  position: absolute;
  top: -4px;
  bottom: -4px;
  left: -14px;
  width: 14px;
}

.session-ctx-submenu.is-flip-left::before {
  left: auto;
  right: -14px;
}

.ctx-sub-host {
  position: relative;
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

.ctx-item:hover,
.ctx-item.is-open {
  background: var(--erj-bg-active);
}

.ctx-icon {
  color: var(--erj-ink-muted);
  flex-shrink: 0;
}

.ctx-item:hover .ctx-icon,
.ctx-item.is-open .ctx-icon {
  color: var(--erj-ink-primary);
}

.ctx-label {
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ctx-shortcut {
  font-size: 11px;
  color: var(--erj-ink-subtle);
  flex-shrink: 0;
  margin-left: 12px;
}

.ctx-caret {
  color: var(--erj-ink-subtle);
  flex-shrink: 0;
}

.ctx-divider {
  height: 1px;
  margin: 4px 6px;
  background: var(--erj-border-subtle);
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

.session-ctx-fade-enter-active,
.session-ctx-fade-leave-active {
  transition: opacity 0.16s var(--erj-ease-fast), transform 0.16s var(--erj-ease-fast);
  transform-origin: top left;
}

.session-ctx-submenu.is-flip-left.session-ctx-fade-enter-active,
.session-ctx-submenu.is-flip-left.session-ctx-fade-leave-active {
  transform-origin: top right;
}

.session-ctx-fade-leave-active {
  pointer-events: none;
}

.session-ctx-fade-enter-from,
.session-ctx-fade-leave-to {
  opacity: 0;
  transform: translateY(-4px) scale(0.98);
}
</style>
