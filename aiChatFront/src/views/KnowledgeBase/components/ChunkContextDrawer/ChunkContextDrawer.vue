<template>
  <a-drawer
    v-model:open="visible"
    :title="null"
    :closable="false"
    placement="right"
    width="520"
    :body-style="{ padding: '0' }"
    class="chunk-context-drawer"
    :destroy-on-close="true"
  >
    <div class="chunk-drawer-shell">
      <ArchitecturalDrawerHeader
        :badge="activeMode === 'context' ? 'CHUNK CONTEXT' : 'CHUNK GOVERNANCE'"
        :meta-tag="drawerHeaderMetaTag"
        :title="activeMode === 'context' ? '命中切片上下文预览' : '文档语义切片审阅与治理'"
        :subtitle="drawerHeaderSubtitle"
        @close="visible = false"
      />

      <div class="chunk-drawer-scroll">
        <!-- 模式一：命中上下文邻接窗预览 -->
        <template v-if="activeMode === 'context'">
          <div v-if="loadingContext && !contextData" class="drawer-loading-skeleton">
            <div v-for="i in 3" :key="i" class="chunk-skeleton-item" />
          </div>

          <div v-else-if="contextData" class="context-view">
            <div class="chunk-drawer-header">
              <div class="header-main-row">
                <h3 class="preview-doc-title">{{ contextData.document.title }}</h3>
                <button type="button" class="switch-mode-btn" @click="switchToFullDocument">
                  <UnorderedListOutlined />
                  <span>浏览整篇切片</span>
                </button>
              </div>
              <div class="preview-doc-meta font-mono">
                <span>总切片: {{ contextData.document.chunkCount }}</span>
                <span>总字符: {{ contextData.document.charCount }}</span>
                <span>当前窗口: ±{{ contextData.window }} 段</span>
              </div>
            </div>

            <div class="window-expand-row">
              <button
                type="button"
                class="expand-neighbor-btn"
                :disabled="!canExpandPrev || loadingContext"
                @click="expandWindow"
              >
                <UpOutlined />
                <span>{{ canExpandPrev ? '展开上一段上下文' : '已到文档首段' }}</span>
              </button>
            </div>

            <div class="chunk-list-stack">
              <div
                v-for="chunk in contextData.prevChunks"
                :key="chunk.id"
                :class="['chunk-card-item neighbor', { disabled: !isChunkEnabled(chunk) }]"
              >
                <div class="chunk-top-row">
                  <div class="chunk-left-meta">
                    <span class="chunk-idx font-mono">上文 · 切片 #{{ chunk.chunkIndex + 1 }}</span>
                    <span class="chunk-chars font-mono">{{ chunk.charCount }} 字符</span>
                  </div>
                  <div class="chunk-actions">
                    <a-switch
                      size="small"
                      :checked="isChunkEnabled(chunk)"
                      :loading="togglingChunkId === chunk.id"
                      @change="handleToggleEnabled(chunk)"
                    />
                    <button type="button" class="mini-action-btn" @click="startEdit(chunk)">
                      <EditOutlined />
                    </button>
                  </div>
                </div>
                <div v-if="editingChunkId === chunk.id" class="edit-box">
                  <a-textarea v-model:value="editingContent" :rows="4" />
                  <div class="edit-actions">
                    <button type="button" class="cancel-edit-btn" @click="cancelEdit">取消</button>
                    <button
                      type="button"
                      class="save-edit-btn"
                      :disabled="savingChunkId === chunk.id"
                      @click="saveEdit(chunk)"
                    >
                      {{ savingChunkId === chunk.id ? '重算向量中...' : '保存并重算向量' }}
                    </button>
                  </div>
                </div>
                <div v-else class="chunk-content-body font-mono">
                  <ChunkVisualPreview
                    v-if="chunk.visualAssetUrl"
                    :image-url="chunk.visualAssetUrl"
                    :visual-type="chunk.visualType"
                    :page-number="chunk.pageNumber"
                    variant="full"
                  />
                  <ChunkHighlightText :content="chunk.content" :keyword="searchQuery" />
                </div>
              </div>

              <!-- 命中目标切片 -->
              <div
                ref="targetCardRef"
                :class="['chunk-card-item target-hit', { disabled: !isChunkEnabled(contextData.targetChunk) }]"
              >
                <div class="chunk-top-row">
                  <div class="chunk-left-meta">
                    <span class="target-tag">当前命中</span>
                    <span class="chunk-idx font-mono">切片 #{{ contextData.targetChunk.chunkIndex + 1 }}</span>
                    <span class="chunk-chars font-mono">{{ contextData.targetChunk.charCount }} 字符</span>
                  </div>
                  <div class="chunk-actions">
                    <a-switch
                      size="small"
                      :checked="isChunkEnabled(contextData.targetChunk)"
                      :loading="togglingChunkId === contextData.targetChunk.id"
                      @change="handleToggleEnabled(contextData.targetChunk)"
                    />
                    <button
                      type="button"
                      class="mini-action-btn"
                      @click="startEdit(contextData.targetChunk)"
                    >
                      <EditOutlined />
                    </button>
                  </div>
                </div>
                <div v-if="editingChunkId === contextData.targetChunk.id" class="edit-box">
                  <a-textarea v-model:value="editingContent" :rows="5" />
                  <div class="edit-actions">
                    <button type="button" class="cancel-edit-btn" @click="cancelEdit">取消</button>
                    <button
                      type="button"
                      class="save-edit-btn"
                      :disabled="savingChunkId === contextData.targetChunk.id"
                      @click="saveEdit(contextData.targetChunk)"
                    >
                      {{ savingChunkId === contextData.targetChunk.id ? '重算向量中...' : '保存并重算向量' }}
                    </button>
                  </div>
                </div>
                <div v-else class="chunk-content-body font-mono">
                  <ChunkVisualPreview
                    v-if="contextData.targetChunk.visualAssetUrl"
                    :image-url="contextData.targetChunk.visualAssetUrl"
                    :visual-type="contextData.targetChunk.visualType"
                    :page-number="contextData.targetChunk.pageNumber"
                    variant="full"
                  />
                  <ChunkHighlightText
                    :content="contextData.targetChunk.content"
                    :highlights="highlights"
                    :keyword="searchQuery"
                  />
                </div>
              </div>

              <div
                v-for="chunk in contextData.nextChunks"
                :key="chunk.id"
                :class="['chunk-card-item neighbor', { disabled: !isChunkEnabled(chunk) }]"
              >
                <div class="chunk-top-row">
                  <div class="chunk-left-meta">
                    <span class="chunk-idx font-mono">下文 · 切片 #{{ chunk.chunkIndex + 1 }}</span>
                    <span class="chunk-chars font-mono">{{ chunk.charCount }} 字符</span>
                  </div>
                  <div class="chunk-actions">
                    <a-switch
                      size="small"
                      :checked="isChunkEnabled(chunk)"
                      :loading="togglingChunkId === chunk.id"
                      @change="handleToggleEnabled(chunk)"
                    />
                    <button type="button" class="mini-action-btn" @click="startEdit(chunk)">
                      <EditOutlined />
                    </button>
                  </div>
                </div>
                <div v-if="editingChunkId === chunk.id" class="edit-box">
                  <a-textarea v-model:value="editingContent" :rows="4" />
                  <div class="edit-actions">
                    <button type="button" class="cancel-edit-btn" @click="cancelEdit">取消</button>
                    <button
                      type="button"
                      class="save-edit-btn"
                      :disabled="savingChunkId === chunk.id"
                      @click="saveEdit(chunk)"
                    >
                      {{ savingChunkId === chunk.id ? '重算向量中...' : '保存并重算向量' }}
                    </button>
                  </div>
                </div>
                <div v-else class="chunk-content-body font-mono">
                  <ChunkVisualPreview
                    v-if="chunk.visualAssetUrl"
                    :image-url="chunk.visualAssetUrl"
                    :visual-type="chunk.visualType"
                    :page-number="chunk.pageNumber"
                    variant="full"
                  />
                  <ChunkHighlightText :content="chunk.content" :keyword="searchQuery" />
                </div>
              </div>
            </div>

            <div class="window-expand-row">
              <button
                type="button"
                class="expand-neighbor-btn"
                :disabled="!canExpandNext || loadingContext"
                @click="expandWindow"
              >
                <DownOutlined />
                <span>{{ canExpandNext ? '展开下一段上下文' : '已到文档末段' }}</span>
              </button>
            </div>
          </div>
        </template>

        <!-- 模式二：文档完整切片分页浏览与治理 -->
        <template v-else>
          <div v-if="docTarget" class="chunk-drawer-header">
            <div class="header-main-row">
              <h3 class="preview-doc-title">{{ docTarget.title }}</h3>
              <button
                v-if="chunkId && contextData"
                type="button"
                class="switch-mode-btn"
                @click="activeMode = 'context'"
              >
                返回命中上下文
              </button>
            </div>
            <div class="preview-doc-meta font-mono">
              <span>总切片数: {{ docTarget.chunkCount }}</span>
              <span>总字符数: {{ docTarget.charCount }}</span>
            </div>

            <div class="doc-filter-bar">
              <a-input
                v-model:value="keywordInput"
                allow-clear
                placeholder="输入关键词筛选本篇切片..."
                class="chunk-keyword-input"
              >
                <template #prefix><SearchOutlined class="filter-icon" /></template>
              </a-input>
              <label class="enabled-filter-label">
                <a-switch v-model:checked="enabledOnly" size="small" />
                <span>仅看已启用</span>
              </label>
            </div>
          </div>

          <div v-if="loadingDocChunks" class="drawer-loading-skeleton">
            <div v-for="i in 5" :key="i" class="chunk-skeleton-item" />
          </div>

          <div v-else-if="chunks.length === 0" class="drawer-empty">
            <InboxOutlined class="empty-icon" />
            <p>暂无符合条件的切片数据</p>
          </div>

          <div v-else class="chunk-list-stack">
            <div
              v-for="chunk in chunks"
              :key="chunk.id"
              :class="[
                'chunk-card-item',
                {
                  'target-hit': chunk.id === chunkId,
                  disabled: !isChunkEnabled(chunk),
                },
              ]"
            >
              <div class="chunk-top-row">
                <div class="chunk-left-meta">
                  <span v-if="chunk.id === chunkId" class="target-tag">命中</span>
                  <span class="chunk-idx font-mono">切片 #{{ chunk.chunkIndex + 1 }}</span>
                  <span class="chunk-chars font-mono">{{ chunk.charCount }} 字符</span>
                  <span v-if="!isChunkEnabled(chunk)" class="disabled-tag">已停用</span>
                </div>
                <div class="chunk-actions">
                  <a-switch
                    size="small"
                    :checked="isChunkEnabled(chunk)"
                    :loading="togglingChunkId === chunk.id"
                    title="启用或停用此切片"
                    @change="handleToggleEnabled(chunk)"
                  />
                  <button
                    type="button"
                    class="mini-action-btn"
                    title="编辑正文并重算向量"
                    @click="startEdit(chunk)"
                  >
                    <EditOutlined />
                    <span>编辑</span>
                  </button>
                </div>
              </div>

              <div v-if="editingChunkId === chunk.id" class="edit-box">
                <a-textarea v-model:value="editingContent" :rows="5" />
                <div class="edit-actions">
                  <button type="button" class="cancel-edit-btn" @click="cancelEdit">取消</button>
                  <button
                    type="button"
                    class="save-edit-btn"
                    :disabled="savingChunkId === chunk.id"
                    @click="saveEdit(chunk)"
                  >
                    {{ savingChunkId === chunk.id ? '重算向量中...' : '保存并重算向量' }}
                  </button>
                </div>
              </div>

              <div v-else class="chunk-content-body font-mono">
                <ChunkVisualPreview
                  v-if="chunk.visualAssetUrl"
                  :image-url="chunk.visualAssetUrl"
                  :visual-type="chunk.visualType"
                  :page-number="chunk.pageNumber"
                  variant="full"
                />
                <ChunkHighlightText
                  :content="chunk.content"
                  :highlights="chunk.id === chunkId ? highlights : undefined"
                  :keyword="keywordInput"
                />
              </div>
            </div>
          </div>

          <div v-if="totalChunks > 0" class="drawer-pagination">
            <a-pagination
              v-model:current="page"
              v-model:pageSize="pageSize"
              :total="totalChunks"
              size="small"
              show-size-changer
              :page-size-options="['10', '20', '50']"
              @change="fetchDocChunks"
            />
          </div>
        </template>
      </div>
    </div>
  </a-drawer>
</template>

<script setup lang="ts">
import {
  SearchOutlined,
  InboxOutlined,
  EditOutlined,
  UpOutlined,
  DownOutlined,
  UnorderedListOutlined,
} from '@ant-design/icons-vue'
import ArchitecturalDrawerHeader from '@/components/common/ArchitecturalDrawerHeader.vue'
import ChunkHighlightText from '../ChunkHighlightText.vue'
import ChunkVisualPreview from '../ChunkVisualPreview.vue'
import type { ChunkContextDrawerProps } from './ChunkContextDrawer.types'
import { useChunkContextDrawer } from './ChunkContextDrawer'

defineOptions({
  name: 'ChunkContextDrawer',
})

const props = defineProps<ChunkContextDrawerProps>()

const emit = defineEmits<{
  'update:open': [val: boolean]
  'chunk-updated': []
}>()

const {
  visible,
  activeMode,
  contextData,
  loadingContext,
  targetCardRef,
  docTarget,
  drawerHeaderMetaTag,
  drawerHeaderSubtitle,
  chunks,
  totalChunks,
  page,
  pageSize,
  keywordInput,
  enabledOnly,
  loadingDocChunks,
  editingChunkId,
  editingContent,
  savingChunkId,
  togglingChunkId,
  canExpandPrev,
  canExpandNext,
  isChunkEnabled,
  fetchDocChunks,
  expandWindow,
  switchToFullDocument,
  handleToggleEnabled,
  startEdit,
  cancelEdit,
  saveEdit,
} = useChunkContextDrawer(props, {
  onUpdateOpen: (val) => emit('update:open', val),
  onChunkUpdated: () => emit('chunk-updated'),
})
</script>

<style scoped lang="scss" src="./ChunkContextDrawer.scss"></style>
