<template>
  <div class="kb-workbench-layout">
    <div class="kb-main-container">
      <div class="kb-body-grid">
        <!-- 左侧：知识库目录栏 -->
        <aside class="kb-sidebar-column">
          <button type="button" class="ceramic-create-btn create-kb-btn" @click="handleOpenCreateModal">
            <Plus :size="15" :stroke-width="2" class="btn-icon" />
            <span>新建知识库</span>
          </button>

          <div class="sidebar-divider" />

          <div class="column-header">
            <span class="column-title">知识库目录 ({{ knowledgeBases.length }})</span>
            <button
              type="button"
              class="icon-action-btn"
              title="刷新列表"
              :disabled="loadingBases || isRefreshing"
              @click="handleManualRefresh"
            >
              <RefreshCw :size="14" :stroke-width="1.8" :class="{ 'is-spinning': loadingBases || isRefreshing }" />
            </button>
          </div>

          <div v-if="knowledgeBases.length >= 5 || kbSearchQuery" class="kb-search-box">
            <Search :size="13" :stroke-width="1.8" class="kb-search-icon" />
            <input
              v-model="kbSearchQuery"
              type="text"
              class="kb-search-input"
              placeholder="筛选知识库..."
              aria-label="筛选知识库"
            />
          </div>

          <div v-if="loadingBases && knowledgeBases.length === 0" class="skeleton-list">
            <div v-for="i in 3" :key="i" class="kb-skeleton-card" />
          </div>

          <div v-else-if="knowledgeBases.length === 0" class="empty-kb-box">
            <div class="empty-icon-badge">
              <FolderOpen :size="22" :stroke-width="1.6" />
            </div>
            <p>暂无知识库，点击上方新建</p>
          </div>

          <div v-else-if="filteredKnowledgeBases.length === 0" class="empty-kb-box">
            <p>未找到匹配的知识库</p>
          </div>

          <div v-else class="kb-cards-stack">
            <div
              v-for="kb in filteredKnowledgeBases"
              :key="kb.id"
              :class="['kb-item-card', { active: currentKb?.id === kb.id }]"
              @click="selectKnowledgeBase(kb)"
            >
              <div class="kb-meta">
                <span class="kb-name" :title="kb.name">{{ kb.name }}</span>
                <span class="kb-stats-line font-mono">
                  {{ kb.documentCount }} 文档 · {{ kb.chunkCount.toLocaleString() }} 切片
                </span>
              </div>
              <div class="card-actions" @click.stop>
                <button
                  type="button"
                  class="card-action-icon danger"
                  title="删除知识库"
                  @click="handleDeleteKnowledgeBase(kb)"
                >
                  <Trash2 :size="14" :stroke-width="1.8" />
                </button>
              </div>
            </div>
          </div>
        </aside>

        <!-- 中栏与右栏：文档解析舞台 + 召回测试实验室 -->
        <div v-if="currentKb" class="kb-workspace-body">
          <div class="responsive-tab-bar">
            <div class="tab-buttons">
              <button
                type="button"
                :class="['tab-pill', { active: activeTab === 'documents' }]"
                @click="activeTab = 'documents'"
              >
                <FileText :size="14" :stroke-width="1.8" />
                <span>文档管理 ({{ currentDocuments.length }})</span>
              </button>
              <button
                type="button"
                :class="['tab-pill', { active: activeTab === 'test' }]"
                @click="activeTab = 'test'"
              >
                <Search :size="14" :stroke-width="1.8" />
                <span>召回测试实验室</span>
              </button>
            </div>
            <div class="current-kb-indicator">
              <span class="label">当前:</span>
              <span class="name" :title="currentKb.name">{{ currentKb.name }}</span>
            </div>
          </div>

          <div class="kb-stage-grid">
            <!-- 中栏：整卡合一的文档上传与结构化解析台账 -->
            <section :class="['kb-center-column', { 'is-hidden-compact': activeTab !== 'documents' }]">
              <header class="kb-stage-header">
                <div class="stage-title-group">
                  <h1 class="stage-title" :title="currentKb.name">{{ currentKb.name }}</h1>
                  <p v-if="currentKb.description" class="stage-desc" :title="currentKb.description">
                    {{ currentKb.description }}
                  </p>
                </div>
                <div class="stage-header-right">
                  <span class="stage-ready-pill">
                    <span class="ready-dot" />
                    <span>BGE-M3 · 已就绪</span>
                  </span>
                  <div class="stage-metrics font-mono">
                    <span>{{ currentDocuments.length }} 文档 · {{ currentKb.chunkCount.toLocaleString() }} 切片</span>
                  </div>
                </div>
              </header>

              <div
                class="upload-dropzone"
                :class="{ dragging: isDragging, uploading: isUploading }"
                @dragover.prevent="isDragging = true"
                @dragleave.prevent="isDragging = false"
                @drop.prevent="handleFileDrop"
                @click="triggerDocUpload"
              >
                <input
                  ref="docFileInputRef"
                  type="file"
                  class="hidden-file-input"
                  accept=".pdf,.docx,.md,.txt,.png,.jpg,.jpeg,.webp"
                  @change="handleFileInputChange"
                />
                <div class="upload-banner-left">
                  <span class="upload-icon-badge" aria-hidden="true">
                    <Loader2 v-if="isUploading" :size="18" :stroke-width="1.9" class="is-spinning" />
                    <CloudUpload v-else :size="18" :stroke-width="1.8" />
                  </span>
                  <span class="primary-text">
                    {{ isUploading ? '正在上传文件并加入后台解析队列...' : '点击或拖拽文件至此处上传解析' }}
                  </span>
                </div>
                <div class="upload-format-pills">
                  <span v-for="fmt in supportedFormats" :key="fmt" class="format-pill">
                    {{ fmt }}
                  </span>
                </div>
              </div>

              <div class="documents-table-wrapper">
                <div class="table-section-head">
                  <span class="table-card-title">文档解析列表</span>
                </div>
                <div v-if="loadingDocs && currentDocuments.length === 0" class="table-loading-skeleton">
                  <div v-for="i in 4" :key="i" class="table-row-skeleton" />
                </div>

                <div v-else-if="currentDocuments.length === 0" class="table-empty">
                  <div class="empty-icon-badge">
                    <FolderOpen :size="24" :stroke-width="1.5" />
                  </div>
                  <p>该知识库暂无文档，请点击或拖拽文件到上方上传区</p>
                </div>

                <div v-else class="documents-table-scroll">
                  <div class="documents-table-inner">
                    <div class="table-header-row">
                      <span class="col-title col-name">文档名称</span>
                      <span class="col-title col-type">类型</span>
                      <span class="col-title col-size">大小</span>
                      <span class="col-title col-chunks">切片数</span>
                      <span class="col-title col-chars">字符数</span>
                      <span class="col-title col-status">状态</span>
                      <span class="col-title col-actions">操作</span>
                    </div>

                    <div class="table-body">
                      <div
                        v-for="doc in currentDocuments"
                        :key="doc.id"
                        class="table-data-row"
                      >
                        <div class="col-cell col-name" :title="doc.title">
                          <ImageIcon v-if="isImageDoc(doc)" :size="16" :stroke-width="1.7" class="doc-icon" />
                          <FileText v-else :size="16" :stroke-width="1.7" class="doc-icon" />
                          <span class="doc-title-text">{{ doc.title }}</span>
                        </div>
                        <div class="col-cell col-type">
                          <span class="type-tag">{{ doc.fileType.toUpperCase() }}</span>
                        </div>
                        <div class="col-cell col-size font-mono">
                          {{ formatFileSize(doc.fileSize) }}
                        </div>
                        <div class="col-cell col-chunks font-mono">
                          {{ doc.chunkCount.toLocaleString() }}
                        </div>
                        <div class="col-cell col-chars font-mono">
                          {{ doc.charCount.toLocaleString() }}
                        </div>
                        <div class="col-cell col-status">
                          <div class="status-cell-inner">
                            <span
                              :class="['status-badge', doc.status]"
                              :title="doc.status === 'failed' ? doc.errorMessage || '解析失败' : undefined"
                            >
                              <span v-if="doc.status === 'completed'" class="status-dot" />
                              <Loader2
                                v-else-if="doc.status === 'processing'"
                                :size="12"
                                :stroke-width="2"
                                class="is-spinning"
                              />
                              <AlertCircle v-else-if="doc.status === 'failed'" :size="12" :stroke-width="2" />
                              <Clock v-else :size="12" :stroke-width="1.8" />
                              <span>{{ getStatusText(doc) }}</span>
                            </span>
                            <div
                              v-if="doc.status === 'pending' || doc.status === 'processing'"
                              class="doc-progress-track"
                            >
                              <div
                                class="doc-progress-fill"
                                :style="{ width: `${Math.min(100, Math.max(0, doc.progress ?? 0))}%` }"
                              />
                            </div>
                            <span
                              v-else-if="doc.status === 'failed' && doc.errorMessage"
                              class="doc-error-hint"
                              :title="doc.errorMessage"
                            >
                              {{ doc.errorMessage }}
                            </span>
                          </div>
                        </div>
                        <div class="col-cell col-actions">
                          <button
                            type="button"
                            class="row-action-btn"
                            :disabled="doc.status !== 'completed'"
                            :title="doc.status === 'completed' ? '预览与治理切片' : '文档解析完成后可预览'"
                            @click="handlePreviewChunks(doc)"
                          >
                            切片
                          </button>
                          <template v-if="doc.status === 'failed'">
                            <span class="action-sep" aria-hidden="true">·</span>
                            <button
                              type="button"
                              class="row-action-btn retry"
                              title="重新解析入库"
                              @click="handleRetryDocument(doc)"
                            >
                              重试
                            </button>
                          </template>
                          <span class="action-sep" aria-hidden="true">·</span>
                          <button
                            type="button"
                            class="row-action-btn danger"
                            title="删除文档"
                            @click="handleDeleteDocument(doc)"
                          >
                            删除
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            <!-- 右栏：常驻召回测试实验室 -->
            <aside :class="['kb-playground-column', { 'is-hidden-compact': activeTab !== 'test' }]">
              <header class="playground-panel-header">
                <div class="panel-title-wrap">
                  <span class="panel-title">召回测试实验室</span>
                  <span class="panel-subtitle">BM25 + pgvector 混合语义检索 · Hybrid RRF</span>
                </div>
              </header>
              <div class="playground-panel-body">
                <RetrievalPlayground
                  :knowledge-base-id="currentKb.id"
                  :documents="currentDocuments"
                  compact
                  @open-context="handleOpenHitContext"
                />
              </div>
            </aside>
          </div>
        </div>

        <section v-else class="kb-detail-column empty-selection">
          <div class="empty-selection-badge">
            <Database :size="28" :stroke-width="1.5" />
          </div>
          <p class="empty-selection-title">请在左侧选择知识库或新建知识库</p>
          <p class="empty-selection-sub">支持 PDF / DOCX / Markdown / 多模态图表入库与 Hybrid RRF 召回评测</p>
        </section>
      </div>
    </div>

    <!-- 新建知识库弹窗 -->
    <a-modal
      v-model:open="showCreateModal"
      title="新建 RAG 知识库"
      width="480px"
      centered
      wrap-class-name="erj-ceramic-modal"
      :confirm-loading="creating"
      ok-text="确认创建"
      cancel-text="取消"
      @ok="handleConfirmCreate"
    >
      <div class="modal-form">
        <div class="form-field">
          <label class="field-label">知识库名称 <span class="required">*</span></label>
          <a-input
            v-model:value="createForm.name"
            placeholder="例如: 智能投研知识库、产品开发手册"
            maxlength="60"
          />
        </div>
        <div class="form-field">
          <label class="field-label">描述说明</label>
          <a-textarea
            v-model:value="createForm.description"
            placeholder="简要描述知识库覆盖的业务领域与数据类型..."
            :rows="3"
            maxlength="200"
          />
        </div>
      </div>
    </a-modal>

    <!-- 切片上下文预览与治理抽屉 -->
    <ChunkContextDrawer
      v-model:open="showChunkDrawer"
      :mode="drawerMode"
      :chunk-id="drawerChunkId"
      :document="previewDoc"
      :highlights="drawerHighlights"
      @chunk-updated="handleChunkUpdated"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, ref, reactive, onMounted, onActivated, onDeactivated, onBeforeUnmount } from 'vue'
import { storeToRefs } from 'pinia'
import { message, Modal } from 'ant-design-vue'
import {
  AlertCircle,
  Clock,
  CloudUpload,
  Database,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-vue-next'
import {
  createKnowledgeBase,
  deleteKnowledgeBase,
  getKnowledgeDocuments,
  uploadKnowledgeDocument,
  retryKnowledgeDocument,
  deleteKnowledgeDocument,
  subscribeKnowledgeDocumentEvents,
} from '@/api/knowledge'
import { useKnowledgeStore } from '@/stores'
import type {
  DocumentProgressStreamEvent,
  HighlightSpan,
  KnowledgeBaseItem,
  KnowledgeDocumentItem,
  RagSearchResultItem,
} from '@/interface/knowledge'
import RetrievalPlayground from './components/RetrievalPlayground.vue'
import ChunkContextDrawer from './components/ChunkContextDrawer.vue'

defineOptions({
  name: 'KnowledgeBaseWorkbench',
})

const knowledgeStore = useKnowledgeStore()
const { knowledgeBases, loading: loadingBases, isRefreshing } = storeToRefs(knowledgeStore)
const currentKb = ref<KnowledgeBaseItem | null>(null)
const kbSearchQuery = ref('')

// 按名称与描述实时过滤左侧知识库目录
const filteredKnowledgeBases = computed(() => {
  const kw = kbSearchQuery.value.trim().toLowerCase()
  if (!kw) return knowledgeBases.value
  return knowledgeBases.value.filter(
    (kb) =>
      kb.name.toLowerCase().includes(kw) ||
      (kb.description || '').toLowerCase().includes(kw),
  )
})

const activeTab = ref<'documents' | 'test'>('documents')
const loadingDocs = ref(false)
const currentDocuments = ref<KnowledgeDocumentItem[]>([])

const isDragging = ref(false)
const isUploading = ref(false)
const supportedFormats = ['PDF', 'DOCX', 'MD', 'TXT', 'PNG', 'JPG', 'WEBP'] as const
const docFileInputRef = ref<HTMLInputElement | null>(null)

const showCreateModal = ref(false)
const creating = ref(false)
const createForm = reactive({
  name: '',
  description: '',
})

// 切片预览 / 上下文抽屉状态
const showChunkDrawer = ref(false)
const drawerMode = ref<'context' | 'document'>('document')
const drawerChunkId = ref<string | null>(null)
const drawerHighlights = ref<HighlightSpan[] | undefined>(undefined)
const previewDoc = ref<KnowledgeDocumentItem | null>(null)

let documentEventHandle: { abort: () => void } | null = null

const stopDocumentEventStream = () => {
  if (documentEventHandle) {
    documentEventHandle.abort()
    documentEventHandle = null
  }
}

const applyDocumentEvent = (event: DocumentProgressStreamEvent) => {
  if (event.type === 'error') return

  if (event.type === 'snapshot') {
    if (currentKb.value?.id !== event.knowledgeBaseId) return
    const snapshotMap = new Map(event.documents.map((d) => [d.documentId, d]))
    currentDocuments.value = currentDocuments.value.map((doc) => {
      const snap = snapshotMap.get(doc.id)
      if (!snap) return doc
      return {
        ...doc,
        status: snap.status,
        stage: snap.stage,
        progress: snap.progress,
        chunkCount: snap.chunkCount ?? doc.chunkCount,
        charCount: snap.charCount ?? doc.charCount,
        errorMessage: snap.errorMessage ?? undefined,
      }
    })
    return
  }

  if (currentKb.value?.id !== event.knowledgeBaseId) return

  const targetIdx = currentDocuments.value.findIndex((d) => d.id === event.documentId)
  if (targetIdx === -1) {
    void fetchDocuments(event.knowledgeBaseId)
  } else {
    const existing = currentDocuments.value[targetIdx]
    if (existing) {
      currentDocuments.value[targetIdx] = {
        ...existing,
        status: event.status,
        stage: event.stage,
        progress: event.progress,
        processedChunks: event.processedChunks,
        totalChunks: event.totalChunks,
        processedVisuals: event.processedVisuals,
        totalVisuals: event.totalVisuals,
        chunkCount: event.chunkCount ?? existing.chunkCount,
        charCount: event.charCount ?? existing.charCount,
        errorMessage: event.errorMessage ?? undefined,
      }
    }
  }

  if (event.type === 'completed') {
    void fetchKnowledgeBases(true, true)
  }
}

const startDocumentEventStream = (kbId: string) => {
  stopDocumentEventStream()
  documentEventHandle = subscribeKnowledgeDocumentEvents(kbId, {
    onEvent: applyDocumentEvent,
  })
}

const selectKnowledgeBase = (kb: KnowledgeBaseItem) => {
  if (currentKb.value?.id !== kb.id) {
    currentDocuments.value = []
  }
  currentKb.value = kb
  void fetchDocuments(kb.id)
  startDocumentEventStream(kb.id)
}

const fetchKnowledgeBases = async (force = false, silent = true) => {
  if (knowledgeBases.value.length > 0 && !currentKb.value) {
    const firstKb = knowledgeBases.value[0]
    if (firstKb) {
      selectKnowledgeBase(firstKb)
    }
  }
  const list = await knowledgeStore.fetchKnowledgeBases(force, silent)
  if (list && list.length > 0) {
    if (!currentKb.value || !list.some((b) => b.id === currentKb.value?.id)) {
      const firstKb = list[0]
      if (firstKb) {
        selectKnowledgeBase(firstKb)
      }
    } else {
      const updated = list.find((b) => b.id === currentKb.value?.id)
      if (updated) currentKb.value = updated
    }
  } else if (!list || list.length === 0) {
    currentKb.value = null
  }
}

const handleManualRefresh = async () => {
  await fetchKnowledgeBases(true, false)
}

const fetchDocuments = async (kbId: string) => {
  loadingDocs.value = true
  try {
    const res = await getKnowledgeDocuments(kbId)
    currentDocuments.value = res.data || []
  } catch (err: any) {
    message.error(err.message || '加载文档列表失败')
  } finally {
    loadingDocs.value = false
  }
}

const handleOpenCreateModal = () => {
  createForm.name = ''
  createForm.description = ''
  showCreateModal.value = true
}

const handleConfirmCreate = async () => {
  if (!createForm.name.trim()) {
    message.warning('请输入知识库名称')
    return
  }
  creating.value = true
  try {
    const res = await createKnowledgeBase({
      name: createForm.name.trim(),
      description: createForm.description.trim(),
    })
    message.success('知识库创建成功')
    showCreateModal.value = false
    await fetchKnowledgeBases(true, true)
    if (res.data) {
      selectKnowledgeBase(res.data)
    }
  } catch (err: any) {
    message.error(err.message || '创建失败')
  } finally {
    creating.value = false
  }
}

const handleDeleteKnowledgeBase = (kb: KnowledgeBaseItem) => {
  Modal.confirm({
    title: '确认删除知识库',
    content: `删除知识库 "${kb.name}" 将同时清空其下所有文档和向量切片，且不可恢复。确认继续？`,
    okText: '确认删除',
    okType: 'danger',
    cancelText: '取消',
    onOk: async () => {
      try {
        await deleteKnowledgeBase(kb.id)
        message.success('知识库删除成功')
        if (currentKb.value?.id === kb.id) {
          currentKb.value = null
        }
        await fetchKnowledgeBases(true, true)
      } catch (err: any) {
        message.error(err.message || '删除失败')
      }
    },
  })
}

const triggerDocUpload = () => {
  if (isUploading.value) return
  docFileInputRef.value?.click()
}

const handleFileInputChange = (e: Event) => {
  const target = e.target as HTMLInputElement
  const file = target.files?.[0]
  if (file) {
    uploadDocFile(file)
    target.value = ''
  }
}

const handleFileDrop = (e: DragEvent) => {
  isDragging.value = false
  const file = e.dataTransfer?.files?.[0]
  if (file) {
    uploadDocFile(file)
  }
}

const uploadDocFile = async (file: File) => {
  if (!currentKb.value) {
    message.warning('请先选择知识库')
    return
  }
  const targetKbId = currentKb.value.id
  isUploading.value = true
  try {
    const res = await uploadKnowledgeDocument(targetKbId, file)
    if (res.data && currentKb.value?.id === targetKbId) {
      const idx = currentDocuments.value.findIndex((d) => d.id === res.data.id)
      if (idx >= 0) {
        currentDocuments.value[idx] = res.data
      } else {
        currentDocuments.value = [res.data, ...currentDocuments.value]
      }
    }
    message.success(`文档 "${file.name}" 已上传，正在后台排队解析`)
  } catch (err: unknown) {
    message.error(err instanceof Error ? err.message : '上传失败')
  } finally {
    isUploading.value = false
  }
}

const handleRetryDocument = async (doc: KnowledgeDocumentItem) => {
  try {
    const res = await retryKnowledgeDocument(doc.id)
    if (res.data) {
      const idx = currentDocuments.value.findIndex((d) => d.id === doc.id)
      if (idx >= 0) {
        currentDocuments.value[idx] = res.data
      }
    }
    message.success(`已重新加入解析队列: ${doc.title}`)
  } catch (err: unknown) {
    message.error(err instanceof Error ? err.message : '重试失败')
  }
}

const handleDeleteDocument = (doc: KnowledgeDocumentItem) => {
  Modal.confirm({
    title: '删除文档',
    content: `确认删除文档 "${doc.title}" 及其所有切片？`,
    okText: '删除',
    okType: 'danger',
    cancelText: '取消',
    onOk: async () => {
      try {
        await deleteKnowledgeDocument(doc.id)
        message.success('文档删除成功')
        if (currentKb.value) {
          await fetchDocuments(currentKb.value.id)
          await fetchKnowledgeBases(true, true)
        }
      } catch (err: any) {
        message.error(err.message || '删除失败')
      }
    },
  })
}

const handlePreviewChunks = (doc: KnowledgeDocumentItem) => {
  if (doc.status !== 'completed') return
  drawerMode.value = 'document'
  drawerChunkId.value = null
  drawerHighlights.value = undefined
  previewDoc.value = doc
  showChunkDrawer.value = true
}

const handleOpenHitContext = (item: RagSearchResultItem) => {
  drawerMode.value = 'context'
  drawerChunkId.value = item.chunkId
  drawerHighlights.value = item.highlights
  previewDoc.value = null
  showChunkDrawer.value = true
}

const handleChunkUpdated = async () => {
  if (currentKb.value) {
    await fetchDocuments(currentKb.value.id)
  }
}

const formatFileSize = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

const isImageDoc = (doc: KnowledgeDocumentItem): boolean => {
  return ['png', 'jpg', 'jpeg', 'webp'].includes((doc.fileType || '').toLowerCase())
}

const getStatusText = (doc: KnowledgeDocumentItem): string => {
  if (doc.status === 'completed') return '已完成'
  if (doc.status === 'failed') return '失败'
  const pct = Math.min(100, Math.max(0, doc.progress ?? 0))
  switch (doc.stage) {
    case 'parsing':
      return `提取内容 ${pct}%`
    case 'vision_extracting':
      if (doc.totalVisuals) {
        return `视觉解析 ${doc.processedVisuals ?? 0}/${doc.totalVisuals} (${pct}%)`
      }
      return `视觉解析 ${pct}%`
    case 'chunking':
      return `语义切片 ${pct}%`
    case 'embedding':
      if (doc.totalChunks) {
        return `向量化 ${doc.processedChunks ?? 0}/${doc.totalChunks} (${pct}%)`
      }
      return `向量化 ${pct}%`
    case 'saving':
      return `写入索引 ${pct}%`
    case 'queued':
    default:
      return doc.status === 'processing' ? `解析中 ${pct}%` : '排队中'
  }
}

onMounted(() => {
  void fetchKnowledgeBases()
})

onActivated(() => {
  void fetchKnowledgeBases()
  if (currentKb.value && !documentEventHandle) {
    startDocumentEventStream(currentKb.value.id)
  }
})

onDeactivated(() => {
  stopDocumentEventStream()
})

onBeforeUnmount(() => {
  stopDocumentEventStream()
})
</script>

<style scoped lang="scss">
@keyframes kb-spin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}

.is-spinning {
  animation: kb-spin 0.9s linear infinite;
}

.kb-workbench-layout {
  display: flex;
  flex-direction: column;
  flex: 1;
  height: calc(100vh - 56px);
  min-height: 0;
  overflow: hidden;
  background-color: #f3f6fb;
  background-image: radial-gradient(
    64% 38% at 58% 0%,
    rgba(219, 234, 254, 0.58) 0%,
    rgba(235, 244, 255, 0.24) 48%,
    rgba(243, 246, 251, 0) 78%
  );
  background-repeat: no-repeat;
  color: var(--erj-ink-secondary);
  font-family: var(--erj-font-body);

  @media (max-width: 1279px) {
    height: auto;
    overflow-y: auto;
  }
}

.kb-main-container {
  flex: 1;
  width: 100%;
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.ceramic-create-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  height: 40px;
  padding: 0 16px;
  border-radius: 9px;
  font-family: var(--erj-font-body);
  font-size: 13.5px;
  font-weight: 600;
  color: var(--erj-ink-primary);
  background: #ffffff;
  border: 1px solid #d8e0ea;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
  cursor: pointer;
  transition: border-color 0.16s ease, background-color 0.16s ease, box-shadow 0.16s ease;

  .btn-icon {
    color: var(--erj-accent);
  }

  &:hover:not(:disabled) {
    border-color: #cbd5e1;
    background: #f8fafc;
    box-shadow: 0 2px 6px rgba(15, 23, 42, 0.05);
  }

  &:active:not(:disabled) {
    transform: translateY(1px);
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
}

.kb-body-grid {
  flex: 1;
  height: 100%;
  min-height: 0;
  display: grid;
  grid-template-columns: 265px minmax(0, 1fr);
  gap: 0;
  align-items: stretch;

  @media (max-width: 992px) {
    grid-template-columns: minmax(0, 1fr);
    height: auto;
  }
}

.kb-sidebar-column {
  background: #f8fafc;
  border-right: 1px solid #e6ecf3;
  padding: 22px 20px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-height: 0;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: rgba(148, 163, 184, 0.38) transparent;

  &::-webkit-scrollbar {
    width: 5px;
  }

  &::-webkit-scrollbar-button {
    display: none;
  }

  &::-webkit-scrollbar-thumb {
    background: rgba(148, 163, 184, 0.38);
    border-radius: 9999px;
  }

  .create-kb-btn {
    width: 100%;
  }

  .sidebar-divider {
    height: 1px;
    background: #e5ebf3;
    margin: 2px 0;
  }

  .column-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 0 2px;

    .column-title {
      font-family: var(--erj-font-display);
      font-size: 13px;
      font-weight: 700;
      color: var(--erj-ink-primary);
    }

    .icon-action-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 26px;
      height: 26px;
      background: transparent;
      border: 1px solid transparent;
      color: var(--erj-ink-muted);
      cursor: pointer;
      border-radius: 7px;
      transition: all 0.15s ease;

      &:hover:not(:disabled) {
        color: var(--erj-ink-primary);
        background: #ffffff;
        border-color: var(--erj-border);
      }

      &:disabled {
        opacity: 0.55;
        cursor: not-allowed;
      }
    }
  }
}

.kb-search-box {
  display: flex;
  align-items: center;
  gap: 7px;
  height: 32px;
  padding: 0 10px;
  border-radius: 8px;
  background: #ffffff;
  border: 1px solid var(--erj-border);
  transition: border-color 0.16s ease, box-shadow 0.16s ease;

  &:focus-within {
    border-color: var(--erj-accent);
    box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.1);
  }

  .kb-search-icon {
    color: var(--erj-ink-subtle);
    flex-shrink: 0;
  }

  .kb-search-input {
    flex: 1;
    min-width: 0;
    border: none;
    outline: none;
    background: transparent;
    font-size: 12.5px;
    color: var(--erj-ink-primary);

    &::placeholder {
      color: var(--erj-ink-subtle);
    }
  }
}

.skeleton-list {
  display: flex;
  flex-direction: column;
  gap: 10px;

  .kb-skeleton-card {
    height: 68px;
    border-radius: 11px;
    background: linear-gradient(
      90deg,
      #eef2f7 25%,
      #e2e8f0 50%,
      #eef2f7 75%
    );
    background-size: 200% 100%;
    animation: kb-shimmer 1.5s infinite;
  }
}

@keyframes kb-shimmer {
  0% {
    background-position: 200% 0;
  }
  100% {
    background-position: -200% 0;
  }
}

.empty-icon-badge {
  width: 48px;
  height: 48px;
  border-radius: 12px;
  background: #f1f5f9;
  border: 1px solid #e2e8f0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--erj-ink-subtle);
}

.empty-kb-box {
  padding: 36px 14px;
  text-align: center;
  color: var(--erj-ink-muted);
  font-size: 12.5px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;

  p {
    margin: 0;
  }
}

.kb-cards-stack {
  display: flex;
  flex-direction: column;
  gap: 11px;
}

.kb-item-card {
  position: relative;
  overflow: hidden;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px 12px 14px 16px;
  background: #ffffff;
  border: 1px solid #e3e9f1;
  border-radius: 10px;
  cursor: pointer;
  transition: border-color 0.16s ease, box-shadow 0.16s ease;

  &:hover {
    background: #ffffff;
    border-color: #cbd5e1;

    .card-actions {
      opacity: 1;
    }
  }

  &.active {
    background: #ffffff;
    border-color: #cbd5e1;
    box-shadow: 0 2px 10px -2px rgba(37, 99, 235, 0.12), 0 1px 2px rgba(15, 23, 42, 0.04);

    &::before {
      content: '';
      position: absolute;
      left: 0;
      top: 0;
      bottom: 0;
      width: 3.5px;
      background: var(--erj-accent);
    }

    .kb-meta .kb-name {
      color: var(--erj-ink-primary);
    }
  }

  .kb-meta {
    flex: 1;
    min-width: 0;

    .kb-name {
      display: block;
      font-family: var(--erj-font-display);
      font-size: 13.5px;
      font-weight: 600;
      color: var(--erj-ink-primary);
      line-height: 1.35;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .kb-stats-line {
      display: block;
      font-size: 12px;
      color: var(--erj-ink-muted);
      margin-top: 3px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
  }

  .card-actions {
    opacity: 0;
    transition: opacity 0.15s ease;
    flex-shrink: 0;

    .card-action-icon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 26px;
      height: 26px;
      background: transparent;
      border: none;
      color: var(--erj-ink-subtle);
      cursor: pointer;
      border-radius: 6px;
      transition: all 0.15s ease;

      &.danger:hover {
        color: var(--erj-coral);
        background: var(--erj-coral-soft);
      }
    }
  }
}

.kb-workspace-body {
  min-width: 0;
  min-height: 0;
  height: 100%;
  box-sizing: border-box;
  padding: 24px 32px 26px 31px;
  display: flex;
  flex-direction: column;
  gap: 14px;

  @media (max-width: 1279px) {
    height: auto;
    padding: 18px 20px 22px;
  }
}

/* 仅在低于 1280px 视口展示中右双栏切换胶囊 */
.responsive-tab-bar {
  display: none;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  padding: 12px 16px;
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  border-radius: var(--erj-radius-lg);

  @media (max-width: 1279px) {
    display: flex;
  }

  .tab-buttons {
    display: inline-flex;
    background: var(--erj-surface-subtle);
    padding: 3px;
    border-radius: var(--erj-radius-full);
    gap: 2px;

    .tab-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 6px 14px;
      border-radius: var(--erj-radius-full);
      border: none;
      background: transparent;
      color: var(--erj-ink-muted);
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      transition: all 0.2s ease;
      outline: none;

      &:hover {
        color: var(--erj-ink-primary);
      }

      &.active {
        color: var(--erj-ink-primary);
        background: var(--erj-surface);
        font-weight: 600;
      }
    }
  }

  .current-kb-indicator {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    min-width: 0;

    .label {
      color: var(--erj-ink-muted);
      flex-shrink: 0;
    }

    .name {
      color: var(--erj-ink-primary);
      font-weight: 600;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: 240px;
    }
  }
}

.kb-stage-grid {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 369px;
  gap: 21px;
  align-items: stretch;

  @media (max-width: 1279px) {
    grid-template-columns: minmax(0, 1fr);

    .is-hidden-compact {
      display: none;
    }
  }
}

.kb-center-column {
  min-width: 0;
  min-height: 0;
  background: #ffffff;
  border: 1px solid #e3e9f1;
  border-radius: 14px;
  box-shadow: 0 4px 20px rgba(15, 23, 42, 0.035);
  display: flex;
  flex-direction: column;
  overflow: hidden;

  @media (max-width: 1279px) {
    min-height: calc(100vh - 160px);
  }
}

/* 与右栏召回测试实验室表头锁齐 82px，确保双卡底部分割线水平贯通 */
.kb-stage-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
  height: 82px;
  padding: 0 24px;
  box-sizing: border-box;
  border-bottom: 1px solid #eaeff5;
  flex-shrink: 0;
  flex-wrap: nowrap;

  .stage-title-group {
    min-width: 0;
    flex: 1;

    .stage-title {
      margin: 0;
      font-family: var(--erj-font-display);
      font-size: 21px;
      font-weight: 700;
      color: var(--erj-ink-primary);
      letter-spacing: -0.025em;
      line-height: 1.25;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .stage-desc {
      margin: 4px 0 0;
      font-size: 12.5px;
      color: var(--erj-ink-muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
  }

  .stage-header-right {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-shrink: 0;
    flex-wrap: wrap;
  }

  .stage-ready-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 11px;
    border-radius: var(--erj-radius-full);
    background: var(--erj-mint-soft);
    border: 1px solid #bbf7d0;
    color: var(--erj-mint);
    font-family: var(--erj-font-mono);
    font-size: 12px;
    font-weight: 600;

    .ready-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: var(--erj-mint-bright);
    }
  }

  .stage-metrics {
    font-size: 13px;
    font-weight: 500;
    color: #475569;
    flex-shrink: 0;
  }
}

.upload-dropzone {
  margin: 20px 24px 0;
  height: 64px;
  padding: 0 18px;
  border-radius: 10px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: nowrap;
  flex-shrink: 0;
  background: #f2f7fe;
  border: 1px solid #d5e2f4;
  cursor: pointer;
  transition: border-color 0.16s ease, background-color 0.16s ease;

  @media (max-width: 1440px) {
    height: auto;
    min-height: 60px;
    padding: 12px 18px;
    flex-wrap: wrap;
  }

  &:hover {
    border-color: #93c5fd;
    background: #eaf3ff;
  }

  &.dragging {
    border: 1.5px dashed var(--erj-accent);
    background: #dbeafe;
  }

  &.uploading {
    opacity: 0.8;
    cursor: progress;
  }

  .upload-banner-left {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    flex: 1 1 auto;
  }

  .upload-icon-badge {
    color: var(--erj-accent);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .primary-text {
    font-size: 13.5px;
    font-weight: 500;
    color: #1e3a5f;
    line-height: 1.3;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .upload-format-pills {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
    flex-shrink: 0;

    .format-pill {
      height: 26px;
      min-width: 40px;
      padding: 0 8px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-family: var(--erj-font-mono);
      font-size: 11px;
      font-weight: 600;
      color: #334155;
      background: #ffffff;
      border: 1px solid #d5e2f4;
      border-radius: 6px;
    }
  }
}

.documents-table-wrapper {
  flex: 1;
  padding: 20px 24px;
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;

  .table-section-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 12px;
    flex-shrink: 0;
  }

  .table-card-title {
    font-family: var(--erj-font-display);
    font-size: 14.5px;
    font-weight: 700;
    color: var(--erj-ink-primary);
  }

  .documents-table-scroll {
    flex: 1;
    min-height: 0;
    overflow: auto;
    border: none;
    border-radius: 0;
    background: #ffffff;
    scrollbar-width: thin;
    scrollbar-color: rgba(148, 163, 184, 0.38) transparent;

    &::-webkit-scrollbar {
      width: 5px;
      height: 5px;
    }

    &::-webkit-scrollbar-button {
      display: none;
    }

    &::-webkit-scrollbar-thumb {
      background: rgba(148, 163, 184, 0.38);
      border-radius: 9999px;
    }
  }

  .documents-table-inner {
    min-width: 680px;
  }

  .table-header-row {
    display: grid;
    grid-template-columns: minmax(310px, 1fr) 56px 76px 64px 78px 98px 94px;
    height: 40px;
    padding: 0 16px;
    align-items: center;
    background: #f4f6f9;
    border-bottom: 1px solid #e5eaf1;
    font-size: 12px;
    font-weight: 600;
    color: var(--erj-ink-muted);

    .col-title.col-actions {
      justify-content: flex-end;
      text-align: right;
    }
  }

  .table-loading-skeleton {
    border: 1px solid #e8eef6;
    border-radius: 10px;
    overflow: hidden;

    .table-row-skeleton {
      height: 48px;
      border-bottom: 1px solid var(--erj-surface-subtle);
      background: linear-gradient(
        90deg,
        var(--erj-surface-subtle) 25%,
        var(--erj-border) 50%,
        var(--erj-surface-subtle) 75%
      );
      background-size: 200% 100%;
      animation: kb-shimmer 1.5s infinite;
    }
  }

  .table-empty {
    flex: 1;
    min-height: 240px;
    padding: 48px 20px;
    background: transparent;
    text-align: center;
    color: var(--erj-ink-muted);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;

    p {
      font-size: 13px;
      margin: 0;
    }
  }

  .table-data-row {
    display: grid;
    grid-template-columns: minmax(310px, 1fr) 56px 76px 64px 78px 98px 94px;
    min-height: 52px;
    padding: 0 16px;
    border-bottom: 1px solid #edf1f6;
    align-items: center;
    font-size: 13px;
    transition: background-color 0.14s ease;

    &:hover {
      background: #f8fafc;
    }
  }

  .col-name {
    display: flex;
    align-items: center;
    gap: 9px;
    overflow: hidden;
    padding-right: 12px;

    .doc-icon {
      color: #64748b;
      flex-shrink: 0;
    }

    .doc-title-text {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      color: var(--erj-ink-primary);
      font-weight: 500;
    }
  }

  .type-tag {
    font-family: var(--erj-font-mono);
    font-size: 12px;
    font-weight: 500;
    color: #475569;
  }

  .status-cell-inner {
    display: flex;
    flex-direction: column;
    gap: 5px;
    min-width: 0;
    padding-right: 8px;
  }

  .status-badge {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12.5px;
    font-weight: 500;
    padding: 0;
    background: transparent;
    align-self: flex-start;

    .status-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: var(--erj-mint-bright);
    }

    &.completed {
      color: #059669;
    }
    &.pending {
      color: var(--erj-ink-muted);
    }
    &.processing {
      color: var(--erj-accent);
    }
    &.failed {
      color: var(--erj-error);
    }
  }

  .doc-progress-track {
    width: 100%;
    height: 4px;
    background: var(--erj-border);
    border-radius: var(--erj-radius-full);
    overflow: hidden;

    .doc-progress-fill {
      height: 100%;
      background: var(--erj-accent);
      border-radius: var(--erj-radius-full);
      transition: width 0.25s ease;
    }
  }

  .doc-error-hint {
    font-size: 11px;
    color: var(--erj-error);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .col-actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 6px;
    text-align: right;

    .action-sep {
      color: #cbd5e1;
      font-size: 12px;
      user-select: none;
    }

    .row-action-btn {
      display: inline-flex;
      align-items: center;
      background: transparent;
      border: none;
      color: #334155;
      font-size: 12.5px;
      font-weight: 500;
      cursor: pointer;
      padding: 2px;
      transition: color 0.14s ease;

      &:hover:not(:disabled) {
        color: var(--erj-accent);
      }

      &:disabled {
        color: var(--erj-ink-subtle);
        cursor: not-allowed;
      }

      &.retry:hover:not(:disabled) {
        color: #b45309;
      }

      &.danger {
        color: #64748b;

        &:hover:not(:disabled) {
          color: var(--erj-coral);
        }
      }
    }
  }
}

.kb-playground-column {
  min-width: 0;
  min-height: 0;
  background: #ffffff;
  border: 1px solid #e3e9f1;
  border-radius: 14px;
  box-shadow: 0 4px 20px rgba(15, 23, 42, 0.035);
  overflow: hidden;
  display: flex;
  flex-direction: column;

  @media (max-width: 1279px) {
    min-height: calc(100vh - 160px);
  }

  .playground-panel-header {
    display: flex;
    align-items: center;
    height: 82px;
    padding: 0 20px;
    box-sizing: border-box;
    border-bottom: 1px solid #eaeff5;
    flex-shrink: 0;

    .panel-title-wrap {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: 0;

      .panel-title {
        font-family: var(--erj-font-display);
        font-size: 16px;
        font-weight: 700;
        color: var(--erj-ink-primary);
        line-height: 1.25;
      }

      .panel-subtitle {
        font-size: 12px;
        color: var(--erj-ink-muted);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
    }
  }

  .playground-panel-body {
    flex: 1;
    min-height: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
}

.kb-detail-column.empty-selection {
  background: #ffffff;
  border: 1px solid #e3e9f1;
  border-radius: 14px;
  box-shadow: 0 4px 20px rgba(15, 23, 42, 0.035);
  margin: 24px 32px 26px 31px;
  min-height: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 64px 24px;
  text-align: center;

  .empty-selection-badge {
    width: 60px;
    height: 60px;
    border-radius: 15px;
    background: linear-gradient(180deg, #f8fbff 0%, #edf4ff 100%);
    border: 1px solid #d5e4fa;
    color: var(--erj-accent);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    margin-bottom: 4px;
    box-shadow: var(--erj-highlight-inset);
  }

  .empty-selection-title {
    margin: 0;
    font-family: var(--erj-font-display);
    font-size: 15px;
    font-weight: 600;
    color: var(--erj-ink-primary);
  }

  .empty-selection-sub {
    margin: 0;
    font-size: 12.5px;
    color: var(--erj-ink-muted);
  }
}

.font-mono {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
}

.hidden-file-input {
  display: none;
}

.modal-form {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 12px 0;

  .form-field {
    display: flex;
    flex-direction: column;
    gap: 6px;

    .field-label {
      font-size: 13px;
      font-weight: 500;
      color: var(--erj-ink-secondary);

      .required {
        color: var(--erj-coral);
      }
    }
  }
}
</style>
