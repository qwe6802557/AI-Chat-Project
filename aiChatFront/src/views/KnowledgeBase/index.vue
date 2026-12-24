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
import RetrievalPlayground from './components/RetrievalPlayground.vue'
import ChunkContextDrawer from './components/ChunkContextDrawer'
import {
  SUPPORTED_KB_FORMATS as supportedFormats,
  formatFileSize,
  getDocumentStatusText as getStatusText,
  isImageDoc,
} from './KnowledgeBase.types'
import { useKnowledgeBaseWorkbench } from './KnowledgeBase'

defineOptions({
  name: 'KnowledgeBaseWorkbench',
})

const {
  knowledgeBases,
  loadingBases,
  isRefreshing,
  currentKb,
  kbSearchQuery,
  filteredKnowledgeBases,
  activeTab,
  loadingDocs,
  currentDocuments,
  isDragging,
  isUploading,
  docFileInputRef,
  showCreateModal,
  creating,
  createForm,
  showChunkDrawer,
  drawerMode,
  drawerChunkId,
  drawerHighlights,
  previewDoc,
  selectKnowledgeBase,
  handleManualRefresh,
  handleOpenCreateModal,
  handleConfirmCreate,
  handleDeleteKnowledgeBase,
  triggerDocUpload,
  handleFileInputChange,
  handleFileDrop,
  handleRetryDocument,
  handleDeleteDocument,
  handlePreviewChunks,
  handleOpenHitContext,
  handleChunkUpdated,
} = useKnowledgeBaseWorkbench()
</script>

<style scoped lang="scss" src="./KnowledgeBase.scss"></style>
