<template>
  <div class="kb-workbench-layout">
    <div class="kb-main-container">
      <div class="kb-body-grid">
        <!-- 左侧：知识库目录栏 -->
        <aside class="kb-sidebar-column">
          <button type="button" class="stitch-btn primary create-kb-btn" @click="handleOpenCreateModal">
            <PlusOutlined class="btn-icon" />
            <span>新建知识库</span>
          </button>

          <div class="column-header">
            <span class="column-title">知识库目录 ({{ knowledgeBases.length }})</span>
            <button
              type="button"
              class="icon-action-btn"
              title="刷新列表"
              :disabled="loadingBases || isRefreshing"
              @click="handleManualRefresh"
            >
              <ReloadOutlined :spin="loadingBases || isRefreshing" />
            </button>
          </div>

          <div v-if="loadingBases && knowledgeBases.length === 0" class="skeleton-list">
            <div v-for="i in 3" :key="i" class="kb-skeleton-card" />
          </div>

          <div v-else-if="knowledgeBases.length === 0" class="empty-kb-box">
            <InboxOutlined class="empty-icon" />
            <p>暂无知识库，点击上方新建</p>
          </div>

          <div v-else class="kb-cards-stack">
            <div
              v-for="kb in knowledgeBases"
              :key="kb.id"
              :class="['kb-item-card', { active: currentKb?.id === kb.id }]"
              @click="selectKnowledgeBase(kb)"
            >
              <div class="card-top">
                <div class="kb-avatar">
                  <DatabaseOutlined />
                </div>
                <div class="kb-meta">
                  <span class="kb-name" :title="kb.name">{{ kb.name }}</span>
                  <span class="kb-desc" :title="kb.description || '暂无描述'">
                    {{ kb.description || '暂无描述' }}
                  </span>
                </div>
              </div>
              <div class="card-bottom">
                <div class="stats-pills">
                  <span class="stat-pill">
                    <FileTextOutlined class="pill-icon" />
                    <span class="stat-value">{{ kb.documentCount }} 文档</span>
                  </span>
                  <span class="stat-pill">
                    <ApartmentOutlined class="pill-icon" />
                    <span class="stat-value">{{ kb.chunkCount }} 切片</span>
                  </span>
                </div>
                <div class="card-actions" @click.stop>
                  <button
                    type="button"
                    class="card-action-icon danger"
                    title="删除知识库"
                    @click="handleDeleteKnowledgeBase(kb)"
                  >
                    <DeleteOutlined />
                  </button>
                </div>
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
                <FileTextOutlined />
                <span>文档管理 ({{ currentDocuments.length }})</span>
              </button>
              <button
                type="button"
                :class="['tab-pill', { active: activeTab === 'test' }]"
                @click="activeTab = 'test'"
              >
                <SearchOutlined />
                <span>召回测试实验室</span>
              </button>
            </div>
            <div class="current-kb-indicator">
              <span class="label">当前:</span>
              <span class="name" :title="currentKb.name">{{ currentKb.name }}</span>
            </div>
          </div>

          <div class="kb-stage-grid">
            <!-- 中栏：文档上传与结构化解析台账 -->
            <section :class="['kb-center-column', { 'is-hidden-compact': activeTab !== 'documents' }]">
              <header class="kb-stage-header">
                <div class="stage-title-group">
                  <div class="stage-title-row">
                    <h1 class="stage-title" :title="currentKb.name">{{ currentKb.name }}</h1>
                    <span class="stage-ready-pill">
                      <span class="ready-dot" />
                      <span>BGE-M3 · 已就绪</span>
                    </span>
                  </div>
                  <p v-if="currentKb.description" class="stage-desc" :title="currentKb.description">
                    {{ currentKb.description }}
                  </p>
                </div>
                <div class="stage-metrics">
                  <span class="metric-chip">{{ currentDocuments.length }} 文档</span>
                  <span class="metric-chip">{{ currentKb.chunkCount }} 切片</span>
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
                <div class="upload-main">
                  <div class="upload-icon-badge">
                    <CloudUploadOutlined />
                  </div>
                  <div class="upload-texts">
                    <span class="primary-text">
                      {{ isUploading ? '正在上传文件并加入后台解析队列...' : '点击或拖拽文件至此处上传解析' }}
                    </span>
                    <span class="secondary-text">
                      支持 PDF 图表多模态解析与 BGE-M3 混合向量化
                    </span>
                  </div>
                </div>
                <div class="upload-footer">
                  <div class="upload-format-pills">
                    <span v-for="fmt in supportedFormats" :key="fmt" class="format-pill">
                      {{ fmt }}
                    </span>
                  </div>
                  <span class="upload-cta-chip">选择文件上传</span>
                </div>
              </div>

              <div class="documents-table-wrapper">
                <div v-if="loadingDocs && currentDocuments.length === 0" class="table-loading-skeleton">
                  <div v-for="i in 4" :key="i" class="table-row-skeleton" />
                </div>

                <div v-else-if="currentDocuments.length === 0" class="table-empty">
                  <InboxOutlined class="empty-icon" />
                  <p>该知识库暂无文档，请上传文件</p>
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
                          <PictureOutlined v-if="isImageDoc(doc)" class="doc-icon" />
                          <FileTextOutlined v-else class="doc-icon" />
                          <span class="doc-title-text">{{ doc.title }}</span>
                        </div>
                        <div class="col-cell col-type">
                          <span class="type-tag">{{ doc.fileType.toUpperCase() }}</span>
                        </div>
                        <div class="col-cell col-size font-mono">
                          {{ formatFileSize(doc.fileSize) }}
                        </div>
                        <div class="col-cell col-chunks font-mono">
                          {{ doc.chunkCount }}
                        </div>
                        <div class="col-cell col-chars font-mono">
                          {{ doc.charCount }}
                        </div>
                        <div class="col-cell col-status">
                          <div class="status-cell-inner">
                            <span
                              :class="['status-badge', doc.status]"
                              :title="doc.status === 'failed' ? doc.errorMessage || '解析失败' : undefined"
                            >
                              <CheckCircleOutlined v-if="doc.status === 'completed'" />
                              <SyncOutlined
                                v-else-if="doc.status === 'processing' || doc.status === 'pending'"
                                :spin="doc.status === 'processing'"
                              />
                              <CloseCircleOutlined v-else-if="doc.status === 'failed'" />
                              <ClockCircleOutlined v-else />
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
                            class="text-btn"
                            :disabled="doc.status !== 'completed'"
                            :title="doc.status === 'completed' ? '预览与治理切片' : '文档解析完成后可预览'"
                            @click="handlePreviewChunks(doc)"
                          >
                            预览切片
                          </button>
                          <button
                            v-if="doc.status === 'failed'"
                            type="button"
                            class="text-btn retry"
                            title="重新解析入库"
                            @click="handleRetryDocument(doc)"
                          >
                            重试
                          </button>
                          <button
                            type="button"
                            class="text-btn danger"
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
                  <SearchOutlined class="panel-icon" />
                  <span class="panel-title">召回测试实验室</span>
                </div>
                <span class="protocol-badge">Hybrid · RRF</span>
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
          <DatabaseOutlined class="watermark-icon" />
          <p>请在左侧选择知识库或新建知识库</p>
        </section>
      </div>
    </div>

    <!-- 新建知识库弹窗 -->
    <a-modal
      v-model:open="showCreateModal"
      title="新建 RAG 知识库"
      width="480px"
      centered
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
import { ref, reactive, onMounted, onActivated, onDeactivated, onBeforeUnmount } from 'vue'
import { storeToRefs } from 'pinia'
import { message, Modal } from 'ant-design-vue'
import {
  DatabaseOutlined,
  PlusOutlined,
  ReloadOutlined,
  FileTextOutlined,
  PictureOutlined,
  ApartmentOutlined,
  DeleteOutlined,
  CloudUploadOutlined,
  SearchOutlined,
  CheckCircleOutlined,
  SyncOutlined,
  CloseCircleOutlined,
  ClockCircleOutlined,
  InboxOutlined,
} from '@ant-design/icons-vue'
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

const activeTab = ref<'documents' | 'test'>('documents')
const loadingDocs = ref(false)
const currentDocuments = ref<KnowledgeDocumentItem[]>([])

const isDragging = ref(false)
const isUploading = ref(false)
const supportedFormats = ['PDF', 'DOCX', 'MD', 'TXT', 'PNG', 'JPG', 'JPEG', 'WEBP'] as const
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
@keyframes shimmer {
  0% {
    background-position: -200% 0;
  }
  100% {
    background-position: 200% 0;
  }
}

.kb-workbench-layout {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  background-color: var(--erj-canvas);
  color: var(--erj-ink-secondary);
  font-family: var(--erj-font-body);
}

.kb-main-container {
  flex: 1;
  max-width: 1600px;
  width: 100%;
  margin: 0 auto;
  padding: 20px 24px 36px;
  display: flex;
  flex-direction: column;
}

.stitch-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 9px 16px;
  border-radius: var(--erj-radius-md);
  font-family: var(--erj-font-body);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s var(--erj-ease-spring);
  border: 1px solid transparent;

  &.primary {
    background: var(--erj-accent);
    color: var(--erj-surface);

    &:hover:not(:disabled) {
      background: var(--erj-accent-hover);
    }

    &:active:not(:disabled) {
      transform: translateY(1px);
    }
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
}

.kb-body-grid {
  display: grid;
  grid-template-columns: 260px minmax(0, 1fr);
  gap: 20px;
  align-items: start;

  @media (max-width: 992px) {
    grid-template-columns: minmax(0, 1fr);
  }
}

.kb-sidebar-column {
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  border-radius: var(--erj-radius-lg);
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 12px;

  .create-kb-btn {
    width: 100%;
  }

  .column-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 4px 4px 8px;
    border-bottom: 1px solid var(--erj-surface-subtle);

    .column-title {
      font-size: 12px;
      font-weight: 600;
      color: var(--erj-ink-muted);
      letter-spacing: 0.02em;
    }

    .icon-action-btn {
      background: transparent;
      border: none;
      color: var(--erj-ink-muted);
      cursor: pointer;
      font-size: 13px;
      padding: 4px;
      border-radius: var(--erj-radius-sm);
      transition: all 0.15s;

      &:hover {
        color: var(--erj-ink-primary);
        background: var(--erj-surface-subtle);
      }
    }
  }
}

.skeleton-list {
  display: flex;
  flex-direction: column;
  gap: 10px;

  .kb-skeleton-card {
    height: 82px;
    border-radius: var(--erj-radius-md);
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

@keyframes kb-shimmer {
  0% {
    background-position: 200% 0;
  }
  100% {
    background-position: -200% 0;
  }
}

.empty-kb-box {
  padding: 36px 14px;
  text-align: center;
  color: var(--erj-ink-subtle);
  font-size: 13px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;

  .empty-icon {
    font-size: 30px;
    color: var(--erj-border-strong);
  }
}

.kb-cards-stack {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.kb-item-card {
  padding: 12px;
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  border-radius: var(--erj-radius-md);
  cursor: pointer;
  transition: all 0.2s var(--erj-ease-spring);

  &:hover {
    border-color: var(--erj-accent-border);
    background: var(--erj-canvas);
  }

  &.active {
    border-color: var(--erj-accent);
    background: var(--erj-accent-soft);

    .card-top .kb-avatar {
      background: var(--erj-accent);
      color: var(--erj-surface);
      border-color: var(--erj-accent);
    }

    .card-top .kb-meta .kb-name {
      color: var(--erj-accent-hover);
    }

    .card-bottom .stats-pills .stat-pill {
      background: var(--erj-surface);
      border-color: var(--erj-accent-border);
      color: var(--erj-accent);
    }
  }

  .card-top {
    display: flex;
    gap: 10px;
    align-items: flex-start;

    .kb-avatar {
      width: 34px;
      height: 34px;
      border-radius: var(--erj-radius-md);
      background: var(--erj-accent-soft);
      color: var(--erj-accent);
      border: 1px solid var(--erj-accent-border);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 15px;
      flex-shrink: 0;
      transition: all 0.2s;
    }

    .kb-meta {
      flex: 1;
      min-width: 0;

      .kb-name {
        display: block;
        font-family: var(--erj-font-display);
        font-size: 13px;
        font-weight: 600;
        color: var(--erj-ink-primary);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .kb-desc {
        display: block;
        font-size: 12px;
        color: var(--erj-ink-muted);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        margin-top: 2px;
      }
    }
  }

  .card-bottom {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-top: 10px;
    padding-top: 8px;
    border-top: 1px solid var(--erj-surface-subtle);

    .stats-pills {
      display: flex;
      gap: 6px;

      .stat-pill {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        font-size: 11px;
        font-weight: 500;
        color: var(--erj-ink-muted);
        background: var(--erj-canvas);
        border: 1px solid var(--erj-border);
        padding: 2px 6px;
        border-radius: 4px;

        .pill-icon {
          font-size: 11px;
        }

        .stat-value {
          font-family: var(--erj-font-mono);
          font-variant-numeric: tabular-nums;
        }
      }
    }

    .card-actions {
      .card-action-icon {
        background: transparent;
        border: none;
        color: var(--erj-ink-subtle);
        cursor: pointer;
        padding: 4px;
        border-radius: 4px;
        transition: all 0.15s;

        &.danger:hover {
          color: var(--erj-coral);
          background: var(--erj-coral-soft);
        }
      }
    }
  }
}

.kb-workspace-body {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 16px;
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
  display: grid;
  grid-template-columns: minmax(0, 1fr) 400px;
  gap: 20px;
  align-items: start;

  @media (max-width: 1279px) {
    grid-template-columns: minmax(0, 1fr);

    .is-hidden-compact {
      display: none;
    }
  }
}

.kb-center-column {
  min-width: 0;
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  border-radius: var(--erj-radius-lg);
  padding: 20px;
  min-height: 620px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.kb-stage-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--erj-surface-subtle);
  flex-wrap: wrap;

  .stage-title-group {
    min-width: 0;
    flex: 1;

    .stage-title-row {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;

      .stage-title {
        margin: 0;
        font-family: var(--erj-font-display);
        font-size: 18px;
        font-weight: 600;
        color: var(--erj-ink-primary);
        letter-spacing: -0.02em;
        line-height: 1.3;
      }

      .stage-ready-pill {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 2px 9px;
        border-radius: var(--erj-radius-full);
        background: var(--erj-mint-soft);
        border: 1px solid #a7f3d0;
        color: var(--erj-mint-ink);
        font-family: var(--erj-font-mono);
        font-size: 11px;
        font-weight: 500;

        .ready-dot {
          width: 6px;
          height: 6px;
          border-radius: 50%;
          background: var(--erj-mint);
        }
      }
    }

    .stage-desc {
      margin: 4px 0 0;
      font-size: 12px;
      color: var(--erj-ink-muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
  }

  .stage-metrics {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;

    .metric-chip {
      font-family: var(--erj-font-mono);
      font-variant-numeric: tabular-nums;
      font-size: 11px;
      font-weight: 500;
      color: var(--erj-ink-muted);
      background: var(--erj-canvas);
      border: 1px solid var(--erj-border);
      border-radius: var(--erj-radius-sm);
      padding: 3px 8px;
    }
  }
}

.upload-dropzone {
  border: 1.5px dashed var(--erj-border-strong);
  border-radius: var(--erj-radius-lg);
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  background: var(--erj-canvas);
  cursor: pointer;
  transition: all 0.2s var(--erj-ease-spring);

  &:hover,
  &.dragging {
    border-color: var(--erj-accent);
    background: var(--erj-accent-soft);

    .upload-cta-chip {
      background: var(--erj-accent-hover);
    }
  }

  &.uploading {
    opacity: 0.78;
    cursor: progress;
  }

  .upload-main {
    display: flex;
    align-items: center;
    gap: 14px;

    .upload-icon-badge {
      width: 40px;
      height: 40px;
      border-radius: 10px;
      background: var(--erj-accent-soft);
      border: 1px solid var(--erj-accent-border);
      color: var(--erj-accent);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 18px;
      flex-shrink: 0;
    }

    .upload-texts {
      display: flex;
      flex-direction: column;
      gap: 3px;
      min-width: 0;

      .primary-text {
        font-size: 13px;
        font-weight: 600;
        color: var(--erj-ink-primary);
      }

      .secondary-text {
        font-size: 12px;
        color: var(--erj-ink-muted);
      }
    }
  }

  .upload-footer {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
    padding-top: 10px;
    border-top: 1px solid var(--erj-border);

    .upload-format-pills {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 5px;

      .format-pill {
        font-family: var(--erj-font-mono);
        font-size: 10px;
        font-weight: 600;
        color: var(--erj-ink-muted);
        background: var(--erj-surface);
        border: 1px solid var(--erj-border);
        border-radius: 4px;
        padding: 1px 6px;
      }
    }

    .upload-cta-chip {
      font-size: 12px;
      font-weight: 600;
      color: var(--erj-surface);
      background: var(--erj-accent);
      padding: 5px 12px;
      border-radius: var(--erj-radius-sm);
      transition: background 0.15s;
    }
  }
}

.documents-table-wrapper {
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  border-radius: 10px;
  overflow: hidden;

  .documents-table-scroll {
    overflow-x: auto;
  }

  .documents-table-inner {
    min-width: 660px;
  }

  .table-header-row {
    display: grid;
    grid-template-columns: minmax(160px, 2fr) 60px 72px 62px 72px 148px 132px;
    padding: 10px 14px;
    background: var(--erj-canvas);
    border-bottom: 1px solid var(--erj-border);
    font-size: 12px;
    font-weight: 600;
    color: var(--erj-ink-muted);
  }

  .table-loading-skeleton {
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
    padding: 48px 20px;
    text-align: center;
    color: var(--erj-ink-subtle);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;

    .empty-icon {
      font-size: 32px;
      color: var(--erj-border-strong);
    }

    p {
      font-size: 13px;
      margin: 0;
    }
  }

  .table-data-row {
    display: grid;
    grid-template-columns: minmax(160px, 2fr) 60px 72px 62px 72px 148px 132px;
    padding: 12px 14px;
    border-bottom: 1px solid var(--erj-surface-subtle);
    align-items: center;
    font-size: 13px;
    transition: background 0.15s;

    &:last-child {
      border-bottom: none;
    }

    &:hover {
      background: var(--erj-canvas);
    }
  }

  .col-name {
    display: flex;
    align-items: center;
    gap: 8px;
    overflow: hidden;
    padding-right: 8px;

    .doc-icon {
      color: var(--erj-accent);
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
    font-size: 11px;
    font-weight: 500;
    background: var(--erj-surface-subtle);
    border: 1px solid var(--erj-border);
    padding: 2px 6px;
    border-radius: 4px;
    color: var(--erj-ink-secondary);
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
    gap: 4px;
    font-size: 12px;

    &.completed {
      color: var(--erj-mint-ink);
      font-weight: 500;
    }
    &.pending {
      color: var(--erj-ink-muted);
    }
    &.processing {
      color: var(--erj-accent);
      font-weight: 500;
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
    gap: 10px;

    .text-btn {
      background: transparent;
      border: none;
      color: var(--erj-accent);
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      padding: 0;

      &:hover:not(:disabled) {
        text-decoration: underline;
      }

      &:disabled {
        color: var(--erj-ink-subtle);
        cursor: not-allowed;
      }

      &.retry {
        color: #b45309;
      }

      &.danger {
        color: var(--erj-error);
      }
    }
  }
}

.kb-playground-column {
  min-width: 0;
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  border-radius: var(--erj-radius-lg);
  overflow: hidden;
  display: flex;
  flex-direction: column;

  .playground-panel-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 14px 16px;
    border-bottom: 1px solid var(--erj-border);
    background: var(--erj-canvas);

    .panel-title-wrap {
      display: flex;
      align-items: center;
      gap: 8px;

      .panel-icon {
        color: var(--erj-accent);
        font-size: 15px;
      }

      .panel-title {
        font-family: var(--erj-font-display);
        font-size: 14px;
        font-weight: 600;
        color: var(--erj-ink-primary);
      }
    }

    .protocol-badge {
      font-family: var(--erj-font-mono);
      font-size: 11px;
      font-weight: 500;
      color: var(--erj-accent);
      background: var(--erj-accent-soft);
      border: 1px solid var(--erj-accent-border);
      padding: 2px 8px;
      border-radius: var(--erj-radius-full);
    }
  }

  .playground-panel-body {
    padding: 14px;
  }
}

.kb-detail-column.empty-selection {
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  border-radius: var(--erj-radius-lg);
  min-height: 620px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  color: var(--erj-ink-muted);
  padding: 80px 24px;

  .watermark-icon {
    font-size: 52px;
    margin-bottom: 14px;
    color: var(--erj-border-strong);
  }

  p {
    font-size: 14px;
    margin: 0;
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
