<template>
  <div class="tree-node-wrap">
    <button
      type="button"
      class="tree-row"
      :class="{
        active: node.type === 'file' && activePath === node.relativePath,
      }"
      :style="{ paddingLeft: `${6 + depth * 12}px` }"
      @click="handleClick"
      @contextmenu.prevent.stop="(e) => emit('context-menu', { event: e, node })"
    >
      <span class="chevron-slot">
        <template v-if="node.type === 'directory' && hasExpandableChildren">
          <ChevronDown v-if="expanded" :size="13" :stroke-width="1.6" />
          <ChevronRight v-else :size="13" :stroke-width="1.6" />
        </template>
      </span>
      <Folder v-if="node.type === 'directory'" :size="14" :stroke-width="1.5" class="dir-icon" />
      <FileCode2 v-else :size="14" :stroke-width="1.5" class="file-icon" />
      <span class="node-name" :title="node.relativePath">{{ node.name }}</span>
      <span
        v-if="gitBadge"
        :class="['git-badge', 'mono-num', `badge-${gitBadge.toLowerCase()}`]"
      >
        {{ gitBadge }}
      </span>
    </button>

    <div v-if="node.type === 'directory' && expanded && node.children?.length">
      <FileTreeNode
        v-for="child in node.children"
        :key="child.relativePath"
        :node="child"
        :depth="depth + 1"
        :active-path="activePath"
        :git-statuses="gitStatuses"
        @select-file="(p) => emit('select-file', p)"
        @context-menu="(payload) => emit('context-menu', payload)"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ChevronDown, ChevronRight, FileCode2, Folder } from 'lucide-vue-next'
import type { WorkspaceTreeNode } from '../../../../../electron/ipc/protocol'
import { useWorkspaceStore } from '@/stores/workspace'

defineOptions({ name: 'FileTreeNode' })

const props = defineProps<{
  node: WorkspaceTreeNode
  depth: number
  activePath: string
  gitStatuses: Record<string, string>
}>()

const emit = defineEmits<{
  'select-file': [relativePath: string]
  'context-menu': [payload: { event: MouseEvent; node: WorkspaceTreeNode }]
}>()

const workspaceStore = useWorkspaceStore()

const hasExpandableChildren = computed(
  () =>
    props.node.type === 'directory' &&
    (Boolean(props.node.children?.length) || props.node.hasChildren !== false),
)

const containsActivePath = (active: string): boolean => {
  if (props.node.type !== 'directory' || !active) return false
  return active === props.node.relativePath || active.startsWith(`${props.node.relativePath}/`)
}

const expanded = ref(props.depth === 0 || containsActivePath(props.activePath))

const ensureChildrenLoaded = () => {
  if (
    props.node.type === 'directory' &&
    props.node.children === undefined &&
    props.node.hasChildren !== false
  ) {
    void workspaceStore.expandDirectoryNode(props.node.relativePath).catch(() => undefined)
  }
}

watch(
  () => props.activePath,
  (nextPath) => {
    if (containsActivePath(nextPath)) {
      expanded.value = true
      ensureChildrenLoaded()
    }
  },
  { immediate: true },
)

const gitBadge = computed(() => props.gitStatuses[props.node.relativePath] || '')

const handleClick = () => {
  if (props.node.type === 'directory') {
    expanded.value = !expanded.value
    if (expanded.value) {
      ensureChildrenLoaded()
    }
  } else {
    emit('select-file', props.node.relativePath)
  }
}
</script>

<style scoped>
.tree-row {
  width: 100%;
  height: 27px;
  padding-right: 8px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--erj-ink-secondary);
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}

.tree-row:hover {
  background: var(--erj-surface-subtle);
}

.tree-row.active {
  background: var(--erj-pill-active);
  color: var(--erj-ink-primary);
  font-weight: 600;
}

.chevron-slot {
  width: 14px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--erj-ink-subtle);
  flex-shrink: 0;
}

.dir-icon {
  color: var(--erj-ink-muted);
  flex-shrink: 0;
}

.file-icon {
  color: var(--erj-ink-subtle);
  flex-shrink: 0;
}

.node-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.git-badge {
  font-size: 10px;
  font-weight: 600;
  padding: 0 4px;
  border-radius: 4px;
}

.badge-m {
  color: var(--erj-amber);
  background: var(--erj-amber-soft);
}

.badge-a,
.badge-u {
  color: var(--erj-mint-ink);
  background: var(--erj-mint-soft);
}

.badge-d {
  color: var(--erj-coral);
  background: var(--erj-coral-soft);
}
</style>
