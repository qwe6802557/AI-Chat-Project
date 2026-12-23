<template>
  <div class="file-tree-panel">
    <div class="tree-toolbar">
      <div class="search-box">
        <Search :size="13" :stroke-width="1.5" class="search-icon" />
        <input
          v-model="keyword"
          type="text"
          class="filter-input"
          placeholder="筛选文件名..."
        />
      </div>
      <button
        type="button"
        class="refresh-btn"
        title="刷新目录树"
        @click="workspaceStore.refreshTree()"
      >
        <RefreshCw :size="13" :stroke-width="1.5" />
      </button>
    </div>

    <div v-if="!workspaceStore.workspaceRoot" class="empty-workspace">
      <FolderOpen :size="24" :stroke-width="1.4" class="empty-icon" />
      <p class="empty-text">选择本地仓库目录后即可浏览源码并启用 Agent 编码能力</p>
      <button type="button" class="open-dir-btn" @click="handleOpenFolder">
        选择项目目录
      </button>
    </div>

    <div v-else class="tree-scroll" @contextmenu.prevent="openRootContextMenu">
      <template v-if="keyword.trim()">
        <button
          v-for="filePath in matchedFiles"
          :key="filePath"
          type="button"
          class="flat-file-item mono-num"
          :class="{ active: workspaceStore.activeTabPath === filePath }"
          :title="filePath"
          @click="handleSelectFile(filePath)"
          @contextmenu.prevent.stop="(e) => openFlatFileContextMenu(e, filePath)"
        >
          {{ filePath }}
        </button>
        <div v-if="matchedFiles.length === 0" class="no-match">无匹配文件</div>
      </template>

      <template v-else>
        <FileTreeNode
          v-for="node in workspaceStore.fileTree"
          :key="node.relativePath"
          :node="node"
          :depth="0"
          :active-path="workspaceStore.activeTabPath"
          :git-statuses="workspaceStore.gitSummary.fileStatuses"
          @select-file="handleSelectFile"
          @context-menu="openNodeContextMenu"
        />
      </template>
    </div>

    <FileTreeContextMenu
      :open="menuOpen"
      :x="menuX"
      :y="menuY"
      :node="menuNode"
      :is-remote="workspaceStore.isRemoteWorkspace"
      @close="menuOpen = false"
      @action="handleMenuAction"
    />

    <FileTreeEntryDialog
      :open="dialogOpen"
      :mode="dialogMode"
      :title="dialogTitle"
      :description="dialogDesc"
      :placeholder="dialogPlaceholder"
      :confirm-label="dialogConfirmLabel"
      :initial-value="dialogInitialValue"
      :submitting="dialogSubmitting"
      @cancel="dialogOpen = false"
      @confirm="handleDialogConfirm"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { message } from 'ant-design-vue'
import { FolderOpen, RefreshCw, Search } from 'lucide-vue-next'
import type { WorkspaceTreeNode } from '../../../../../electron/ipc/protocol'
import { useAgentTaskStore } from '@/stores/agentTask'
import { useDiffReviewStore } from '@/stores/diffReview'
import { useWorkbenchLayoutStore } from '@/stores/workbenchLayout'
import { useWorkspaceStore } from '@/stores/workspace'
import FileTreeContextMenu, { type FileTreeContextAction } from './FileTreeContextMenu.vue'
import FileTreeEntryDialog, { type FileTreeDialogMode } from './FileTreeEntryDialog.vue'
import FileTreeNode from './FileTreeNode.vue'

const workspaceStore = useWorkspaceStore()
const diffReviewStore = useDiffReviewStore()
const agentStore = useAgentTaskStore()
const layoutStore = useWorkbenchLayoutStore()

const keyword = ref('')
const menuOpen = ref(false)
const menuX = ref(0)
const menuY = ref(0)
const menuNode = ref<WorkspaceTreeNode | null>(null)

const dialogOpen = ref(false)
const dialogMode = ref<FileTreeDialogMode>('new-file')
const dialogTargetNode = ref<WorkspaceTreeNode | null>(null)
const dialogParentRel = ref('')
const dialogSubmitting = ref(false)

const dialogTitle = computed(() => {
  if (dialogMode.value === 'new-file') return '新建文件'
  if (dialogMode.value === 'new-folder') return '新建文件夹'
  if (dialogMode.value === 'rename') return '重命名'
  return dialogTargetNode.value?.type === 'directory' ? '删除文件夹' : '删除文件'
})

const dialogDesc = computed(() => {
  if (dialogMode.value === 'delete') {
    const target = dialogTargetNode.value
    if (!target) return ''
    return target.type === 'directory'
      ? `确定永久删除目录「${target.relativePath}」及其全部子内容？`
      : `确定永久删除文件「${target.relativePath}」？`
  }
  if (dialogMode.value === 'rename') {
    return dialogTargetNode.value?.relativePath || ''
  }
  return dialogParentRel.value ? `父目录：${dialogParentRel.value}` : '父目录：工作区根目录'
})

const dialogPlaceholder = computed(() => {
  if (dialogMode.value === 'new-file') return '例如 src/utils/helper.ts'
  if (dialogMode.value === 'new-folder') return '例如 src/components'
  return '输入新名称'
})

const dialogConfirmLabel = computed(() => {
  if (dialogMode.value === 'delete') return '确认删除'
  if (dialogMode.value === 'rename') return '确认重命名'
  return '创建'
})

const dialogInitialValue = computed(() => {
  if (dialogMode.value === 'rename') return dialogTargetNode.value?.name || ''
  return ''
})

const parentDirOf = (relPath: string): string => {
  const clean = relPath.replace(/\\/g, '/')
  const idx = clean.lastIndexOf('/')
  return idx >= 0 ? clean.slice(0, idx) : ''
}

const openRootContextMenu = (event: MouseEvent) => {
  menuNode.value = null
  menuX.value = event.clientX
  menuY.value = event.clientY
  menuOpen.value = true
}

const openNodeContextMenu = (payload: { event: MouseEvent; node: WorkspaceTreeNode }) => {
  menuNode.value = payload.node
  menuX.value = payload.event.clientX
  menuY.value = payload.event.clientY
  menuOpen.value = true
}

const openFlatFileContextMenu = (event: MouseEvent, filePath: string) => {
  const name = filePath.split('/').pop() || filePath
  menuNode.value = {
    name,
    path: `${workspaceStore.workspaceRoot}/${filePath}`,
    relativePath: filePath,
    type: 'file',
  }
  menuX.value = event.clientX
  menuY.value = event.clientY
  menuOpen.value = true
}

const copyRelativePath = async (relPath: string) => {
  try {
    await navigator.clipboard.writeText(relPath)
    message.success('已复制相对路径')
  } catch {
    message.error('复制路径失败')
  }
}

const handleMenuAction = async (
  action: FileTreeContextAction,
  node: WorkspaceTreeNode | null,
) => {
  if (action === 'copy-path' && node) {
    await copyRelativePath(node.relativePath)
    return
  }
  if (action === 'reveal-in-folder' && node) {
    try {
      await workspaceStore.revealEntryInExplorer(node.relativePath)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '打开资源管理器失败')
    }
    return
  }
  if (action === 'copy-path' || action === 'reveal-in-folder') {
    return
  }
  dialogTargetNode.value = node
  dialogParentRel.value = node
    ? node.type === 'directory'
      ? node.relativePath
      : parentDirOf(node.relativePath)
    : ''
  dialogMode.value = action
  dialogOpen.value = true
}

const handleDialogConfirm = async (rawValue: string) => {
  if (dialogSubmitting.value) return
  dialogSubmitting.value = true
  try {
    if (dialogMode.value === 'new-file' || dialogMode.value === 'new-folder') {
      const normalized = rawValue.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
      const targetRel = dialogParentRel.value ? `${dialogParentRel.value}/${normalized}` : normalized
      const entryType = dialogMode.value === 'new-file' ? 'file' : 'directory'
      await workspaceStore.createEntry(entryType, targetRel)
      if (entryType === 'file') {
        layoutStore.switchToSplit('editor')
      }
      message.success(`已创建${entryType === 'file' ? '文件' : '文件夹'}：${targetRel}`)
    } else if (dialogMode.value === 'rename' && dialogTargetNode.value) {
      const normalized = rawValue.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
      const baseDir = parentDirOf(dialogTargetNode.value.relativePath)
      const nextRel = normalized.includes('/')
        ? normalized
        : baseDir
          ? `${baseDir}/${normalized}`
          : normalized
      await workspaceStore.renameEntry(dialogTargetNode.value.relativePath, nextRel)
      message.success(`已重命名为：${nextRel}`)
    } else if (dialogMode.value === 'delete' && dialogTargetNode.value) {
      await workspaceStore.deleteEntry(dialogTargetNode.value.relativePath)
      message.success(`已删除：${dialogTargetNode.value.relativePath}`)
    }
    dialogOpen.value = false
  } catch (err) {
    message.error(err instanceof Error ? err.message : '操作失败')
  } finally {
    dialogSubmitting.value = false
  }
}

const matchedFiles = computed(() => {
  const q = keyword.value.trim().toLowerCase()
  if (!q) return []
  return workspaceStore.flattenedFiles
    .filter((p) => p.toLowerCase().includes(q))
    .slice(0, 60)
})

const handleSelectFile = async (relativePath: string) => {
  try {
    const hasDiff = Boolean(diffReviewStore.getDiffByPath(relativePath))
    await workspaceStore.openFile(relativePath, hasDiff ? 'diff' : 'code')
    layoutStore.switchToSplit('editor')
  } catch (err) {
    message.error(err instanceof Error ? err.message : '读取文件失败')
  }
}

const handleOpenFolder = async () => {
  try {
    const ok = await workspaceStore.pickAndOpenWorkspace()
    if (ok) await agentStore.refreshSessions()
  } catch (err) {
    message.error(err instanceof Error ? err.message : '打开目录失败')
  }
}
</script>

<style scoped>
.file-tree-panel {
  height: 100%;
  display: flex;
  flex-direction: column;
}

.tree-toolbar {
  padding: 8px 10px;
  display: flex;
  align-items: center;
  gap: 6px;
}

.search-box {
  flex: 1;
  height: 28px;
  padding: 0 8px;
  border-radius: 7px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface-code);
  display: flex;
  align-items: center;
  gap: 6px;
}

.search-icon {
  color: var(--erj-ink-subtle);
  flex-shrink: 0;
}

.filter-input {
  width: 100%;
  border: none;
  background: transparent;
  font-size: 12px;
  color: var(--erj-ink-primary);
  outline: none;
}

.refresh-btn {
  width: 28px;
  height: 28px;
  border-radius: 7px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.refresh-btn:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.tree-scroll {
  flex: 1;
  overflow-y: auto;
  padding: 2px 6px 12px;
}

.flat-file-item {
  width: 100%;
  padding: 6px 8px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--erj-ink-secondary);
  font-size: var(--erj-font-size-sm, 12px);
  text-align: left;
  cursor: pointer;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.flat-file-item:hover {
  background: var(--erj-surface-subtle);
}

.flat-file-item.active {
  background: var(--erj-accent-soft);
  color: var(--erj-accent);
}

.empty-workspace {
  padding: 32px 16px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}

.empty-icon {
  color: var(--erj-ink-subtle);
}

.empty-text {
  margin: 0;
  font-size: 12px;
  color: var(--erj-ink-muted);
  line-height: 1.5;
}

.open-dir-btn {
  height: 32px;
  padding: 0 14px;
  border-radius: 8px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  color: var(--erj-ink-primary);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  box-shadow: var(--erj-shadow-ceramic-btn);
  transition: background-color 0.14s ease, border-color 0.14s ease;
}

.open-dir-btn:hover {
  background: var(--erj-surface-subtle);
  border-color: var(--erj-border-strong);
}

.no-match {
  padding: 16px;
  text-align: center;
  color: var(--erj-ink-subtle);
  font-size: 12px;
}
</style>
