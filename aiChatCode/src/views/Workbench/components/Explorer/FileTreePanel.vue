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

    <div v-else class="tree-scroll">
      <template v-if="keyword.trim()">
        <button
          v-for="filePath in matchedFiles"
          :key="filePath"
          type="button"
          class="flat-file-item mono-num"
          :class="{ active: workspaceStore.activeTabPath === filePath }"
          :title="filePath"
          @click="handleSelectFile(filePath)"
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
        />
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { message } from 'ant-design-vue'
import { FolderOpen, RefreshCw, Search } from 'lucide-vue-next'
import { useAgentTaskStore } from '@/stores/agentTask'
import { useDiffReviewStore } from '@/stores/diffReview'
import { useWorkbenchLayoutStore } from '@/stores/workbenchLayout'
import { useWorkspaceStore } from '@/stores/workspace'
import FileTreeNode from './FileTreeNode.vue'

const workspaceStore = useWorkspaceStore()
const diffReviewStore = useDiffReviewStore()
const agentStore = useAgentTaskStore()
const layoutStore = useWorkbenchLayoutStore()

const keyword = ref('')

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
