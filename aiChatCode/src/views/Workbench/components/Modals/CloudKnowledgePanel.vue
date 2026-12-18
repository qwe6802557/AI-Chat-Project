<template>
  <div class="panel-root">
    <div class="panel-head-row">
      <div class="section-header">
        <h3 class="section-title">云端知识库挂载</h3>
        <p class="section-subtitle">
          为当前工作区挂载默认云端 RAG 知识库，偏好存于本地配置目录，不污染 Git 状态。
        </p>
      </div>
      <div class="head-actions">
        <button
          type="button"
          class="ghost-btn"
          :disabled="cloudSyncStore.loadingKnowledgeBases"
          @click="handleRefresh"
        >
          <RefreshCw :size="13" :stroke-width="1.6" />
          <span>{{ cloudSyncStore.loadingKnowledgeBases ? '同步中' : '刷新库列表' }}</span>
        </button>
      </div>
    </div>

    <div
      v-if="!cloudSyncStore.hasCloudCredentials && !cloudSyncStore.isOfflineOrPreview"
      class="guide-banner is-warn"
    >
      <div class="banner-title">尚未检测到云端登录凭证</div>
      <div class="banner-desc">
        请先登录云端账号后即可同步知识库目录与混合 RAG 检索能力。
      </div>
    </div>

    <section class="prefs-strip" aria-label="工作区云边协同策略">
      <div class="prefs-title">当前作用域策略</div>
      <div class="prefs-row">
        <label class="toggle-item">
          <input
            type="checkbox"
            :checked="cloudSyncStore.workspacePrefs.memoryAutoRecall"
            @change="onTogglePref('memoryAutoRecall', $event)"
          />
          <span>新会话首轮自动温和召回云端记忆</span>
        </label>
        <label class="toggle-item">
          <input
            type="checkbox"
            :checked="cloudSyncStore.workspacePrefs.memoryAutoExtract"
            @change="onTogglePref('memoryAutoExtract', $event)"
          />
          <span>对话空闲 180s 后自动脱敏提炼编码记忆</span>
        </label>
      </div>
    </section>

    <div v-if="cloudSyncStore.loadingKnowledgeBases" class="skeleton-stack" aria-busy="true">
      <div class="skeleton-card" />
      <div class="skeleton-card" />
    </div>

    <div v-else-if="cloudSyncStore.knowledgeBases.length === 0" class="empty-card">
      <Database :size="18" :stroke-width="1.5" class="empty-icon" />
      <div class="empty-title">暂无可用云端知识库</div>
      <div class="empty-desc">
        可在云端控制台创建文档知识库后点击右上角刷新；Agent 也会在需要时自动探索可用目录。
      </div>
    </div>

    <div v-else class="kb-list">
      <article
        v-for="kb in cloudSyncStore.knowledgeBases"
        :key="kb.id"
        :class="['kb-card', { 'is-bound': isKbBound(kb.id) }]"
      >
        <div class="kb-main">
          <div class="kb-info">
            <div class="kb-head">
              <span class="kb-name">{{ kb.name }}</span>
              <span class="count-tag mono-num">
                {{ kb.documentCount ?? 0 }} 文档 · {{ kb.chunkCount ?? 0 }} 分块
              </span>
            </div>
            <p class="kb-desc">{{ kb.description || '未填写知识库说明' }}</p>
          </div>

          <div class="kb-actions">
            <button
              type="button"
              class="row-btn"
              @click="handleToggleDocs(kb.id)"
            >
              {{ expandedKbId === kb.id ? '收起文档' : '浏览文档' }}
            </button>
            <button
              type="button"
              class="row-btn"
              title="直接将此知识库注入输入框上下文"
              @click="emitAttachKb(kb)"
            >
              @ 引用
            </button>
            <button
              type="button"
              :class="['bind-btn', { active: isKbBound(kb.id) }]"
              @click="handleToggleBind(kb.id)"
            >
              {{ isKbBound(kb.id) ? '已默认挂载' : '设为默认' }}
            </button>
          </div>
        </div>

        <div v-if="expandedKbId === kb.id" class="kb-docs-drawer">
          <div v-if="cloudSyncStore.loadingDocsByKb[kb.id]" class="skeleton-line" />
          <div
            v-else-if="(cloudSyncStore.documentsByKb[kb.id] || []).length === 0"
            class="docs-empty"
          >
            该知识库暂未包含已完成解析的文档。
          </div>
          <div v-else class="doc-list">
            <div
              v-for="doc in cloudSyncStore.documentsByKb[kb.id]"
              :key="doc.id"
              class="doc-row"
            >
              <div class="doc-meta">
                <FileText :size="12.5" :stroke-width="1.6" class="doc-icon" />
                <span class="doc-title">{{ doc.title || doc.fileName }}</span>
                <span class="doc-stat mono-num">
                  {{ doc.fileType || 'doc' }} · {{ doc.chunkCount ?? 0 }} 段
                </span>
              </div>
              <button
                type="button"
                class="doc-attach-btn"
                @click="emitAttachDoc(kb, doc)"
              >
                插入 @kb
              </button>
            </div>
          </div>
        </div>
      </article>
    </div>

    <section class="rag-sandbox" aria-label="混合 RAG 检索即时验证">
      <div class="sandbox-head">
        <span class="sandbox-title">混合 RAG 召回验证</span>
        <span class="sandbox-hint">
          {{ boundCountLabel }}
        </span>
      </div>
      <form class="sandbox-form" @submit.prevent="handleTestSearch">
        <input
          v-model="testQuery"
          type="text"
          class="field-input"
          placeholder="输入技术问题或规范关键词，例如：数据库迁移规范 / Prompt Cache"
        />
        <button
          type="submit"
          class="primary-btn"
          :disabled="searching || !testQuery.trim()"
        >
          {{ searching ? '检索中' : '测试召回' }}
        </button>
      </form>

      <div v-if="searching" class="skeleton-stack">
        <div class="skeleton-line" />
        <div class="skeleton-line" />
      </div>

      <div v-else-if="searchError" class="guide-banner is-warn">
        <div class="banner-desc">{{ searchError }}</div>
      </div>

      <div v-else-if="searchHits.length > 0" class="hit-list">
        <div
          v-for="(hit, idx) in searchHits"
          :key="hit.chunkId || `${hit.documentId}-${idx}`"
          class="hit-row"
        >
          <div class="hit-head">
            <span class="hit-rank mono-num">#{{ idx + 1 }}</span>
            <span class="hit-doc">{{ hit.documentTitle }}</span>
            <span v-if="hit.chunkIndex !== undefined" class="hit-chunk mono-num">
              Chunk #{{ hit.chunkIndex }}
            </span>
            <span v-if="hit.score !== undefined" class="hit-score mono-num">
              {{ hit.score.toFixed(3) }}
            </span>
            <button
              type="button"
              class="preview-link-btn"
              @click="handlePreviewHit(hit)"
            >
              分屏预览上下文
            </button>
          </div>
          <p class="hit-excerpt">{{ hit.content }}</p>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { message } from 'ant-design-vue'
import { Database, FileText, RefreshCw } from 'lucide-vue-next'
import type {
  SharedKnowledgeBaseSummary,
  SharedKnowledgeDocumentSummary,
  SharedRagChunkHit,
} from '@erj/shared'
import type { ContextMentionPayload } from '../../../../../electron/ipc/protocol'
import { useCloudSyncStore } from '@/stores/cloudSync'
import { useWorkbenchLayoutStore } from '@/stores/workbenchLayout'

const emit = defineEmits<{
  'attach-context': [mention: ContextMentionPayload]
}>()

const cloudSyncStore = useCloudSyncStore()
const layoutStore = useWorkbenchLayoutStore()

const expandedKbId = ref<string>('')
const testQuery = ref('')
const searching = ref(false)
const searchError = ref('')
const searchHits = ref<SharedRagChunkHit[]>([])

const isKbBound = (kbId: string) =>
  cloudSyncStore.workspacePrefs.boundKnowledgeBaseIds.includes(kbId)

const boundCountLabel = computed(() => {
  const count = cloudSyncStore.workspacePrefs.boundKnowledgeBaseIds.length
  return count > 0 ? `将在 ${count} 个默认绑定知识库内召回` : '当前未绑定默认库，验证将按目录探索全部可用库'
})

const handleRefresh = async () => {
  try {
    await Promise.all([
      cloudSyncStore.loadKnowledgeBases(true),
      cloudSyncStore.loadWorkspacePrefs(),
    ])
    message.success('已同步云端知识库目录')
  } catch (err) {
    message.error(err instanceof Error ? err.message : '同步知识库失败')
  }
}

const onTogglePref = async (
  key: 'memoryAutoRecall' | 'memoryAutoExtract',
  event: Event,
) => {
  const checked = (event.target as HTMLInputElement).checked
  try {
    await cloudSyncStore.updateWorkspacePrefs({ [key]: checked })
  } catch (err) {
    message.error(err instanceof Error ? err.message : '更新云端偏好失败')
  }
}

const handleToggleBind = async (kbId: string) => {
  try {
    await cloudSyncStore.toggleBoundKb(kbId)
  } catch (err) {
    message.error(err instanceof Error ? err.message : '更新默认挂载失败')
  }
}

const handleToggleDocs = async (kbId: string) => {
  if (expandedKbId.value === kbId) {
    expandedKbId.value = ''
    return
  }
  expandedKbId.value = kbId
  try {
    await cloudSyncStore.loadKnowledgeDocuments(kbId)
  } catch (err) {
    message.error(err instanceof Error ? err.message : '读取知识库文档列表失败')
  }
}

const emitAttachKb = (kb: SharedKnowledgeBaseSummary) => {
  emit('attach-context', {
    kind: 'kb',
    label: `KB:${kb.name}`,
    value: `kb:${kb.id}`,
  })
  layoutStore.closeMcpModal()
  message.success(`已插入 @kb:${kb.name}`)
}

const emitAttachDoc = (
  kb: SharedKnowledgeBaseSummary,
  doc: SharedKnowledgeDocumentSummary,
) => {
  const docLabel = doc.title || doc.fileName
  emit('attach-context', {
    kind: 'kb',
    label: `KB:${docLabel}`,
    value: `kbdoc:${kb.id}::${doc.id}`,
  })
  layoutStore.closeMcpModal()
  message.success(`已插入 @kb 文档「${docLabel}」`)
}

const handleTestSearch = async () => {
  const q = testQuery.value.trim()
  if (!q || searching.value) return
  searching.value = true
  searchError.value = ''
  try {
    const ids = cloudSyncStore.workspacePrefs.boundKnowledgeBaseIds
    searchHits.value = await cloudSyncStore.searchKnowledgeBases({
      query: q,
      knowledgeBaseIds: ids.length > 0 ? ids : undefined,
      limit: 5,
      mode: 'hybrid',
    })
  } catch (err) {
    searchHits.value = []
    searchError.value = err instanceof Error ? err.message : '知识库检索失败'
  } finally {
    searching.value = false
  }
}

const handlePreviewHit = async (hit: SharedRagChunkHit) => {
  const kb = cloudSyncStore.knowledgeBases.find((k) => k.id === hit.knowledgeBaseId)
  layoutStore.closeMcpModal()
  await cloudSyncStore.openChunkPreview({
    chunkId: hit.chunkId,
    documentId: hit.documentId,
    documentTitle: hit.documentTitle,
    knowledgeBaseId: hit.knowledgeBaseId,
    knowledgeBaseName: hit.knowledgeBaseName || kb?.name || '云端知识库',
    chunkIndex: hit.chunkIndex,
    score: hit.score,
    content: hit.content,
    hitSource: hit.hitSource,
  })
}
</script>

<style scoped>
.panel-root {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.panel-head-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
}

.section-header {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.section-title {
  margin: 0;
  font-family: var(--erj-font-display);
  font-size: 20px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--erj-ink-primary);
}

.section-subtitle {
  margin: 0;
  font-size: 12.5px;
  color: var(--erj-ink-muted);
  line-height: 1.5;
}

.head-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.ghost-btn,
.primary-btn,
.row-btn,
.bind-btn,
.doc-attach-btn,
.preview-link-btn {
  border-radius: var(--erj-radius-sm);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
}

.ghost-btn {
  height: 29px;
  padding: 0 11px;
  border: 1px solid var(--erj-border);
  background: transparent;
  color: var(--erj-ink-secondary);
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.ghost-btn:hover:not(:disabled) {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.primary-btn {
  height: 32px;
  padding: 0 13px;
  border: none;
  background: var(--erj-cta-bg);
  color: var(--erj-cta-ink);
  white-space: nowrap;
}

.primary-btn:hover:not(:disabled) {
  background: var(--erj-cta-hover);
}

.ghost-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.primary-btn:disabled {
  background: var(--erj-cta-disabled-bg);
  color: var(--erj-cta-disabled-ink);
  opacity: 1;
  cursor: not-allowed;
}

.guide-banner {
  padding: 10px 12px;
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-border);
  background: var(--erj-bg-elevated);
}

.guide-banner.is-warn {
  border-color: var(--erj-amber-border);
  background: var(--erj-amber-soft);
}

.banner-title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.banner-desc {
  margin-top: 2px;
  font-size: 12px;
  color: var(--erj-ink-muted);
}

.prefs-strip {
  padding: 10px 2px;
  border-radius: 0;
  border-top: 1px solid var(--erj-border-hairline);
  border-bottom: 1px solid var(--erj-border-hairline);
  background: transparent;
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.prefs-title {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--erj-ink-muted);
}

.prefs-row {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
}

.toggle-item {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 12.5px;
  color: var(--erj-ink-primary);
  cursor: pointer;
}

.skeleton-stack {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.skeleton-card,
.skeleton-line {
  border-radius: 8px;
  background: linear-gradient(
    90deg,
    var(--erj-surface-subtle) 0%,
    var(--erj-border-hairline) 50%,
    var(--erj-surface-subtle) 100%
  );
  background-size: 200% 100%;
  animation: erj-shimmer 1.4s ease-in-out infinite;
}

.skeleton-card {
  height: 74px;
}

.skeleton-line {
  height: 30px;
}

@keyframes erj-shimmer {
  0% {
    background-position: 100% 0;
  }
  100% {
    background-position: -100% 0;
  }
}

.empty-card {
  padding: 24px 16px;
  border-radius: 10px;
  border: 1px dashed var(--erj-border);
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}

.empty-icon {
  color: var(--erj-ink-subtle);
}

.empty-title {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.empty-desc {
  font-size: 12px;
  color: var(--erj-ink-muted);
  max-width: 440px;
}

.kb-list {
  display: flex;
  flex-direction: column;
  gap: 0;
  border-top: 1px solid var(--erj-border-hairline);
}

.kb-card {
  padding: 12px 2px;
  border-radius: 0;
  border: none;
  border-bottom: 1px solid var(--erj-border-hairline);
  background: transparent;
  display: flex;
  flex-direction: column;
  gap: 10px;
  transition: background-color 0.14s ease;
}

.kb-card.is-bound {
  background: transparent;
}

.kb-main {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.kb-info {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.kb-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.kb-name {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.bound-tag {
  font-size: 10.5px;
  font-weight: 600;
  padding: 1px 7px;
  border-radius: 5px;
  background: var(--erj-accent-soft);
  color: var(--erj-accent);
}

.count-tag {
  font-size: 11px;
  color: var(--erj-ink-muted);
}

.kb-desc {
  margin: 0;
  font-size: 12px;
  color: var(--erj-ink-muted);
  line-height: 1.5;
}

.kb-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.row-btn,
.bind-btn {
  height: 26px;
  padding: 0 9px;
  border: 1px solid var(--erj-border);
  background: transparent;
  color: var(--erj-ink-secondary);
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.row-btn:hover,
.bind-btn:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.bind-btn.active {
  border-color: var(--erj-border-strong);
  background: var(--erj-bg-active);
  color: var(--erj-ink-primary);
}

.bind-btn.active::before {
  content: '';
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--erj-mint);
  flex-shrink: 0;
}

.kb-docs-drawer {
  padding-top: 8px;
  border-top: 1px solid var(--erj-border-hairline);
}

.docs-empty {
  font-size: 12px;
  color: var(--erj-ink-muted);
}

.doc-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.doc-row {
  padding: 5px 8px;
  border-radius: 6px;
  background: var(--erj-surface-subtle);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.doc-meta {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 7px;
}

.doc-icon {
  color: var(--erj-ink-muted);
  flex-shrink: 0;
}

.doc-title {
  font-size: 12px;
  color: var(--erj-ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.doc-stat {
  font-size: 11px;
  color: var(--erj-ink-muted);
  flex-shrink: 0;
}

.doc-attach-btn {
  height: 24px;
  padding: 0 8px;
  border: 1px solid var(--erj-border);
  background: transparent;
  color: var(--erj-ink-secondary);
  flex-shrink: 0;
}

.doc-attach-btn:hover {
  background: var(--erj-bg-hover);
  color: var(--erj-ink-primary);
}

.rag-sandbox {
  margin-top: 4px;
  padding-top: 14px;
  border-top: 1px solid var(--erj-border-hairline);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.sandbox-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.sandbox-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.sandbox-hint {
  font-size: 11.5px;
  color: var(--erj-ink-muted);
}

.sandbox-form {
  display: flex;
  align-items: center;
  gap: 8px;
}

.field-input {
  flex: 1;
  height: 32px;
  padding: 0 10px;
  border-radius: 7px;
  border: 1px solid var(--erj-border);
  background: var(--erj-stage-bg);
  color: var(--erj-ink-primary);
  font-size: 12.5px;
  outline: none;
}

.field-input:focus {
  border-color: var(--erj-accent);
}

.hit-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.hit-row {
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid var(--erj-border-hairline);
  background: var(--erj-bento-card-bg);
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.hit-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.hit-rank {
  font-size: 11px;
  font-weight: 600;
  color: var(--erj-accent);
}

.hit-doc {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.hit-chunk,
.hit-score {
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-muted);
}

.hit-score {
  color: var(--erj-ink-secondary);
  background: transparent;
  border: 1px solid var(--erj-border-default);
}

.preview-link-btn {
  margin-left: auto;
  height: 24px;
  padding: 0 8px;
  border: 1px solid var(--erj-border);
  background: transparent;
  color: var(--erj-ink-secondary);
}

.preview-link-btn:hover {
  background: var(--erj-bg-hover);
  color: var(--erj-ink-primary);
}

.hit-excerpt {
  margin: 0;
  font-size: 12px;
  color: var(--erj-ink-secondary);
  line-height: 1.5;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
</style>
