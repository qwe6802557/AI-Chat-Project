<template>
  <div class="git-history-sidebar">
    <div class="history-head">
      <span class="history-title">
        <span>最近提交</span>
        <span class="history-count mono-num">{{ commits.length }}</span>
      </span>
      <button
        type="button"
        class="history-refresh-btn"
        :disabled="loading"
        title="刷新提交历史"
        @click="emit('refresh')"
      >
        <RefreshCw :size="11.5" :stroke-width="1.6" :class="{ spin: loading }" />
      </button>
    </div>

    <div class="history-scroll">
      <div v-if="loading && commits.length === 0" class="history-empty">正在读取提交记录...</div>
      <div v-else-if="commits.length === 0" class="history-empty">暂无 Git 提交历史</div>

      <div v-for="commit in commits" :key="commit.hash" class="commit-block">
        <button
          type="button"
          :class="['commit-row', { expanded: expandedHash === commit.hash }]"
          :title="`${commit.shortHash} · ${commit.subject}`"
          @click="toggleCommit(commit.hash)"
        >
          <div class="commit-line-top">
            <ChevronDown
              v-if="expandedHash === commit.hash"
              :size="11.5"
              :stroke-width="1.7"
              class="commit-chevron"
            />
            <ChevronRight v-else :size="11.5" :stroke-width="1.7" class="commit-chevron" />
            <span class="commit-sha mono-num">{{ commit.shortHash }}</span>
            <span
              v-if="commit.unpushed"
              class="unpushed-mark mono-num"
              title="本地尚未推送至远端"
            >
              ↑
            </span>
            <span class="commit-subject">{{ commit.subject }}</span>
          </div>
          <div class="commit-line-meta">
            <span class="commit-author">{{ commit.author }}</span>
            <span class="commit-time mono-num">{{ formatRelativeTime(commit.timestamp) }}</span>
          </div>
        </button>

        <div v-if="expandedHash === commit.hash" class="commit-files-box">
          <div v-if="loadingFilesHash === commit.hash" class="commit-files-tip">
            正在加载文件列表...
          </div>
          <div
            v-else-if="(filesByHash[commit.hash] || []).length === 0"
            class="commit-files-tip"
          >
            此次提交无文件变更
          </div>
          <button
            v-for="file in filesByHash[commit.hash] || []"
            :key="`${commit.hash}-${file.relativePath}`"
            type="button"
            :class="[
              'commit-file-row',
              {
                active:
                  activeCommitHash === commit.hash && activeFilePath === file.relativePath,
              },
            ]"
            :title="file.relativePath"
            @click="emit('select-file', commit.hash, file.relativePath)"
          >
            <span :class="['cf-code', 'mono-num', `gl-${file.status}`]">{{ file.status }}</span>
            <span class="cf-name">{{ shortName(file.relativePath) }}</span>
            <span class="cf-delta mono-num">
              <span v-if="file.additions > 0" class="add">+{{ file.additions }}</span>
              <span v-if="file.deletions > 0" class="del">-{{ file.deletions }}</span>
            </span>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { ChevronDown, ChevronRight, RefreshCw } from 'lucide-vue-next'
import type {
  GitCommitFileEntry,
  GitCommitSummary,
} from '../../../../../electron/ipc/protocol'

const props = defineProps<{
  commits: GitCommitSummary[]
  loading: boolean
  activeCommitHash?: string
  activeFilePath?: string
  loadFiles: (hash: string) => Promise<GitCommitFileEntry[]>
}>()

const emit = defineEmits<{
  refresh: []
  'select-file': [hash: string, relativePath: string]
}>()

const expandedHash = ref('')
const loadingFilesHash = ref('')
const filesByHash = ref<Record<string, GitCommitFileEntry[]>>({})

const shortName = (relPath: string) => relPath.split('/').pop() || relPath

const formatRelativeTime = (ts: number): string => {
  if (!ts) return ''
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000))
  if (diffSec < 60) return '刚刚'
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`
  if (diffSec < 86400 * 30) return `${Math.floor(diffSec / 86400)} 天前`
  const d = new Date(ts)
  return `${d.getMonth() + 1}/${d.getDate()}`
}

const toggleCommit = async (hash: string) => {
  if (expandedHash.value === hash) {
    expandedHash.value = ''
    return
  }
  expandedHash.value = hash
  if (filesByHash.value[hash]) return
  loadingFilesHash.value = hash
  try {
    const list = await props.loadFiles(hash)
    filesByHash.value = {
      ...filesByHash.value,
      [hash]: list,
    }
  } finally {
    if (loadingFilesHash.value === hash) {
      loadingFilesHash.value = ''
    }
  }
}
</script>

<style scoped>
.git-history-sidebar {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.history-head {
  height: 28px;
  padding: 0 10px;
  border-bottom: 1px solid var(--erj-border-hairline);
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-shrink: 0;
}

.history-title {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  font-weight: 600;
  color: var(--erj-ink-subtle);
}

.history-count {
  color: var(--erj-ink-muted);
  font-size: 10.5px;
}

.history-refresh-btn {
  width: 22px;
  height: 22px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.history-refresh-btn:hover:not(:disabled) {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.history-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}

.history-empty {
  padding: 20px 12px;
  text-align: center;
  font-size: 11.5px;
  color: var(--erj-ink-subtle);
}

.commit-block {
  border-bottom: 1px solid var(--erj-border-hairline);
}

.commit-row {
  width: 100%;
  border: none;
  background: transparent;
  padding: 7px 9px;
  text-align: left;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 3px;
  transition: background-color 0.12s ease;
}

.commit-row:hover,
.commit-row.expanded {
  background: var(--erj-surface-subtle);
}

.commit-line-top {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}

.commit-chevron {
  color: var(--erj-ink-subtle);
  flex-shrink: 0;
}

.commit-sha {
  font-size: 10.5px;
  color: var(--erj-accent);
  font-weight: 600;
  flex-shrink: 0;
}

.unpushed-mark {
  font-size: 10px;
  font-weight: 700;
  color: var(--erj-amber);
  flex-shrink: 0;
}

.commit-subject {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11.5px;
  color: var(--erj-ink-primary);
}

.commit-line-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-left: 16px;
  font-size: 10.5px;
  color: var(--erj-ink-subtle);
}

.commit-author {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 120px;
}

.commit-files-box {
  padding: 2px 0 6px;
  background: var(--erj-stage-bg);
}

.commit-files-tip {
  padding: 6px 12px 6px 24px;
  font-size: 11px;
  color: var(--erj-ink-subtle);
}

.commit-file-row {
  width: 100%;
  height: 25px;
  padding: 0 10px 0 22px;
  border: none;
  background: transparent;
  display: flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  font-size: 11px;
  color: var(--erj-ink-secondary);
  text-align: left;
}

.commit-file-row:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.commit-file-row.active {
  background: var(--erj-pill-active);
  color: var(--erj-ink-primary);
}

.cf-code {
  width: 11px;
  font-size: 10px;
  font-weight: 700;
  text-align: center;
  flex-shrink: 0;
}

.gl-M { color: var(--erj-amber); }
.gl-A { color: var(--erj-mint); }
.gl-D { color: var(--erj-coral); }
.gl-R { color: var(--erj-accent); }

.cf-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cf-delta {
  display: inline-flex;
  gap: 3px;
  font-size: 10px;
  flex-shrink: 0;
}

.cf-delta .add { color: var(--erj-mint); }
.cf-delta .del { color: var(--erj-coral); }

.spin {
  animation: history-spin 0.85s linear infinite;
}

@keyframes history-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
