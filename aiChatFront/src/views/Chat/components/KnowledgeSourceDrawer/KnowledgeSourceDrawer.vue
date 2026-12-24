<template>
  <a-drawer
    v-model:open="visible"
    :title="null"
    placement="right"
    width="520"
    :closable="false"
    class="knowledge-source-drawer"
  >
    <div v-if="source" class="source-drawer-body">
      <div class="drawer-header-bar">
        <div class="header-left">
          <span class="source-tag">知识库参考切片</span>
          <span class="chunk-index font-mono">切片 #{{ (source.chunkIndex ?? 0) + 1 }}</span>
          <span v-if="hitSourceLabel" :class="['hit-source-pill', source.hitSource]">
            {{ hitSourceLabel }}
          </span>
        </div>
        <button type="button" class="drawer-close-btn" @click="visible = false">
          <CloseOutlined />
        </button>
      </div>

      <div class="doc-info-card">
        <div class="doc-icon-wrap">
          <FileTextOutlined />
        </div>
        <div class="doc-meta-col">
          <h3 class="doc-title" :title="source.title">{{ source.title }}</h3>
          <div class="doc-stats-row">
            <span v-if="source.score" class="score-pill font-mono">
              <ThunderboltFilled class="score-icon" />
              置信度 {{ (source.score * 100).toFixed(0) }}%
            </span>
            <span v-if="typeof source.rerankScore === 'number'" class="subscore-pill font-mono">
              Rerank {{ (source.rerankScore * 100).toFixed(0) }}%
            </span>
            <span v-if="typeof source.denseScore === 'number'" class="subscore-pill font-mono">
              Dense {{ (source.denseScore * 100).toFixed(0) }}%
            </span>
            <span class="char-count font-mono">{{ source.snippet.length }} 字符</span>
          </div>
        </div>
      </div>

      <div class="snippet-content-section">
        <div class="section-title-row">
          <span class="section-title">切片正文内容</span>
          <div class="section-actions">
            <button
              v-if="source.chunkId"
              type="button"
              class="context-toggle-btn"
              :disabled="loadingContext"
              @click="handleToggleContext"
            >
              <LoadingOutlined v-if="loadingContext" spin />
              <span>{{ showContext ? '收起前后文切片' : '展开前后文切片' }}</span>
            </button>
            <button type="button" class="copy-chunk-btn" @click="handleCopySnippet">
              <CopyOutlined />
              <span>复制片段</span>
            </button>
          </div>
        </div>

        <div v-if="showContext && contextData?.prevChunks.length" class="neighbor-chunks-group">
          <div
            v-for="prev in contextData.prevChunks"
            :key="prev.id"
            class="neighbor-card"
          >
            <div class="neighbor-head font-mono">上文 · 切片 #{{ prev.chunkIndex + 1 }}</div>
            <ChunkVisualPreview
              v-if="prev.visualAssetUrl"
              :image-url="prev.visualAssetUrl"
              :visual-type="prev.visualType"
              :page-number="prev.pageNumber"
              variant="compact"
            />
            <div class="neighbor-text font-mono">{{ prev.content }}</div>
          </div>
        </div>

        <ChunkVisualPreview
          v-if="source.visualAssetUrl"
          :image-url="source.visualAssetUrl"
          :visual-type="source.visualType"
          :page-number="source.pageNumber"
          :visual-injected="source.visualInjected"
          :caption="source.title"
          variant="full"
        />

        <div class="snippet-text-card font-mono">
          <ChunkHighlightText :content="source.snippet" :highlights="source.highlights" />
        </div>

        <div v-if="showContext && contextData?.nextChunks.length" class="neighbor-chunks-group">
          <div
            v-for="next in contextData.nextChunks"
            :key="next.id"
            class="neighbor-card"
          >
            <div class="neighbor-head font-mono">下文 · 切片 #{{ next.chunkIndex + 1 }}</div>
            <ChunkVisualPreview
              v-if="next.visualAssetUrl"
              :image-url="next.visualAssetUrl"
              :visual-type="next.visualType"
              :page-number="next.pageNumber"
              variant="compact"
            />
            <div class="neighbor-text font-mono">{{ next.content }}</div>
          </div>
        </div>
      </div>
    </div>
  </a-drawer>
</template>

<script setup lang="ts">
import {
  CloseOutlined,
  CopyOutlined,
  FileTextOutlined,
  LoadingOutlined,
  ThunderboltFilled,
} from '@ant-design/icons-vue'
import ChunkHighlightText from '@/views/KnowledgeBase/components/ChunkHighlightText.vue'
import ChunkVisualPreview from '@/views/KnowledgeBase/components/ChunkVisualPreview.vue'
import {
  useKnowledgeSourceDrawer,
  type KnowledgeSourceDrawerProps,
} from './KnowledgeSourceDrawer'

defineOptions({
  name: 'KnowledgeSourceDrawer',
})

const props = defineProps<KnowledgeSourceDrawerProps>()

const emit = defineEmits<{
  'update:open': [val: boolean]
}>()

const {
  visible,
  showContext,
  loadingContext,
  contextData,
  hitSourceLabel,
  handleToggleContext,
  handleCopySnippet,
} = useKnowledgeSourceDrawer(props, emit)
</script>

<style scoped lang="scss" src="./KnowledgeSourceDrawer.scss"></style>
