<template>
  <div :class="['retrieval-playground', { 'is-compact': compact }]">
    <div class="search-controls-card">
      <div class="search-input-row">
        <div class="query-input-shell">
          <Search :size="15" :stroke-width="1.8" class="input-search-icon" />
          <input
            v-model="query"
            type="text"
            placeholder="输入检索词验证召回效果..."
            class="stitch-query-input"
            @keydown.enter="handleSearch"
          />
        </div>
        <button
          type="button"
          class="stitch-btn primary"
          :disabled="isSearching || !query.trim()"
          @click="handleSearch"
        >
          <Loader2 v-if="isSearching" :size="14" :stroke-width="2" class="is-spinning" />
          <span>立即测试</span>
        </button>
      </div>

      <div class="params-toolbar">
        <div class="param-group mode-param-group">
          <span class="param-label">模式</span>
          <div class="mode-segmented" role="tablist" aria-label="检索模式">
            <button
              v-for="opt in RETRIEVAL_MODE_OPTIONS"
              :key="opt.value"
              type="button"
              :class="['mode-seg-btn', { active: mode === opt.value }]"
              @click="mode = opt.value"
            >
              {{ opt.label }}
            </button>
          </div>
        </div>

        <div class="params-secondary-row">
          <div class="param-group">
            <span class="param-label">Top-K</span>
            <a-select v-model:value="limit" size="small" class="param-select-sm">
              <a-select-option :value="3">3 条</a-select-option>
              <a-select-option :value="5">5 条</a-select-option>
              <a-select-option :value="6">6 条</a-select-option>
              <a-select-option :value="8">8 条</a-select-option>
              <a-select-option :value="10">10 条</a-select-option>
            </a-select>
          </div>

          <div class="param-group">
            <span class="param-label">阈值</span>
            <a-select v-model:value="minScore" size="small" class="param-select-md">
              <a-select-option :value="0">不限</a-select-option>
              <a-select-option :value="0.3">≥ 30%</a-select-option>
              <a-select-option :value="0.5">≥ 50%</a-select-option>
              <a-select-option :value="0.7">≥ 70%</a-select-option>
            </a-select>
          </div>

          <div class="param-group rerank-group">
            <span class="param-label">Rerank</span>
            <a-switch v-model:checked="enableRerank" size="small" />
          </div>
        </div>

        <div v-if="completedDocuments.length > 0" class="param-group doc-filter-group">
          <span class="param-label">文档范围</span>
          <a-select
            v-model:value="selectedDocIds"
            mode="multiple"
            size="small"
            allow-clear
            :max-tag-count="1"
            placeholder="全部已完成文档"
            class="doc-filter-select"
          >
            <a-select-option v-for="doc in completedDocuments" :key="doc.id" :value="doc.id">
              {{ doc.title }}
            </a-select-option>
          </a-select>
        </div>
      </div>
    </div>

    <div class="search-results-viewport">
      <div v-if="isSearching" class="search-skeleton-box">
        <div v-for="i in 3" :key="i" class="result-skeleton-card" />
      </div>

      <div v-else-if="hasSearched && results.length === 0" class="search-empty-box">
        <div class="hint-icon-badge">
          <FolderOpen :size="20" :stroke-width="1.6" />
        </div>
        <p>未召回满足条件的切片，可尝试降低阈值或切换混合模式</p>
      </div>

      <div v-else-if="results.length > 0" class="results-stack">
        <div class="results-section-head">
          <span class="results-section-title">检索召回结果</span>
          <span class="results-section-count font-mono">{{ results.length }} 条命中</span>
        </div>

        <div
          v-for="(res, idx) in results"
          :key="res.chunkId || idx"
          class="result-item-card"
        >
          <div class="res-card-top">
            <div class="res-meta-left">
              <span class="rank-badge font-mono">#{{ idx + 1 }}</span>
              <span class="res-score-badge font-mono">
                置信度 {{ (res.score * 100).toFixed(0) }}%
              </span>
            </div>
            <span v-if="res.hitSource" :class="['hit-source-badge', res.hitSource]">
              {{ getHitSourceLabel(res.hitSource) }}
            </span>
          </div>

          <div class="res-doc-title-row" :title="res.documentTitle">
            {{ res.documentTitle }}
          </div>

          <div v-if="formatSubMetrics(res)" class="res-metrics-strip font-mono">
            <span>{{ formatSubMetrics(res) }}</span>
            <span v-if="res.rerankApplied" class="rerank-flag">BGE-Reranker 已精排</span>
          </div>

          <div class="res-content-box">
            <ChunkVisualPreview
              v-if="res.visualAssetUrl"
              :image-url="res.visualAssetUrl"
              :visual-type="res.visualType"
              :page-number="res.pageNumber"
              :caption="res.documentTitle"
              variant="full"
            />
            <p class="res-text">
              <ChunkHighlightText
                :content="res.content"
                :highlights="res.highlights"
                :keyword="lastExecutedQuery"
              />
            </p>
          </div>

          <div class="res-card-bottom">
            <div class="bottom-left">
              <span class="char-info font-mono">切片 #{{ res.chunkIndex + 1 }} · {{ res.charCount }} 字符</span>
              <div v-if="res.matchedTerms?.length" class="matched-terms-row">
                <span
                  v-for="term in res.matchedTerms.slice(0, 6)"
                  :key="term"
                  class="matched-term-chip font-mono"
                >
                  {{ term }}
                </span>
              </div>
            </div>
            <button
              type="button"
              class="context-preview-btn"
              @click="emit('open-context', res)"
            >
              <Eye :size="13" :stroke-width="1.8" />
              <span>查看上下文</span>
            </button>
          </div>
        </div>
      </div>

      <div v-else class="search-initial-hint">
        <div class="hint-icon-badge">
          <Sparkles :size="20" :stroke-width="1.6" />
        </div>
        <p class="hint-title">等待检索评测</p>
        <p class="hint-sub">输入测试问题，支持双路 RRF 召回对比、Rerank 精排与原文上下文定位</p>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Eye, FolderOpen, Loader2, Search, Sparkles } from 'lucide-vue-next'
import type { KnowledgeDocumentItem, RagSearchResultItem } from '@/interface/knowledge'
import ChunkHighlightText from '../ChunkHighlightText.vue'
import ChunkVisualPreview from '../ChunkVisualPreview.vue'
import { RETRIEVAL_MODE_OPTIONS, useRetrievalPlayground } from './RetrievalPlayground'

defineOptions({
  name: 'RetrievalPlayground',
})

const props = withDefaults(
  defineProps<{
    knowledgeBaseId: string
    documents: KnowledgeDocumentItem[]
    compact?: boolean
  }>(),
  {
    compact: false,
  },
)

const emit = defineEmits<{
  'open-context': [item: RagSearchResultItem]
}>()

const {
  query,
  lastExecutedQuery,
  mode,
  limit,
  minScore,
  enableRerank,
  selectedDocIds,
  isSearching,
  hasSearched,
  results,
  completedDocuments,
  handleSearch,
  getHitSourceLabel,
  formatSubMetrics,
} = useRetrievalPlayground(props)
</script>

<style scoped lang="scss" src="./RetrievalPlayground.scss"></style>
