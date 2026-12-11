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

      <!-- 紧凑调参条 -->
      <div class="params-toolbar">
        <div class="param-group mode-param-group">
          <span class="param-label">模式</span>
          <div class="mode-segmented" role="tablist" aria-label="检索模式">
            <button
              v-for="opt in modeOptions"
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

    <!-- 评测结果展示区 -->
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
import { computed, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { Eye, FolderOpen, Loader2, Search, Sparkles } from 'lucide-vue-next'
import { searchKnowledgeBase } from '@/api/knowledge'
import type {
  KnowledgeDocumentItem,
  RagHitSource,
  RagSearchResultItem,
  RetrievalMode,
} from '@/interface/knowledge'
import ChunkHighlightText from './ChunkHighlightText.vue'
import ChunkVisualPreview from './ChunkVisualPreview.vue'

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

const modeOptions: Array<{ value: RetrievalMode; label: string }> = [
  { value: 'hybrid', label: '混合' },
  { value: 'dense', label: '向量' },
  { value: 'sparse', label: '关键词' },
]

const query = ref('')
const lastExecutedQuery = ref('')
const mode = ref<RetrievalMode>('hybrid')
const limit = ref(6)
const minScore = ref(0)
const enableRerank = ref(true)
const selectedDocIds = ref<string[]>([])

const isSearching = ref(false)
const hasSearched = ref(false)
const results = ref<RagSearchResultItem[]>([])

const completedDocuments = computed(() =>
  props.documents.filter((doc) => doc.status === 'completed'),
)

watch(
  () => props.knowledgeBaseId,
  () => {
    results.value = []
    hasSearched.value = false
    selectedDocIds.value = []
    lastExecutedQuery.value = ''
  },
)

const handleSearch = async () => {
  const cleanQuery = query.value.trim()
  if (!cleanQuery || !props.knowledgeBaseId) return

  isSearching.value = true
  hasSearched.value = true
  lastExecutedQuery.value = cleanQuery

  try {
    const res = await searchKnowledgeBase({
      query: cleanQuery,
      knowledgeBaseIds: [props.knowledgeBaseId],
      documentIds: selectedDocIds.value.length > 0 ? selectedDocIds.value : undefined,
      limit: limit.value,
      mode: mode.value,
      minScore: minScore.value > 0 ? minScore.value : undefined,
      enableRerank: enableRerank.value,
    })
    results.value = res.data || []
  } catch (err: any) {
    message.error(err.message || '检索评测失败')
  } finally {
    isSearching.value = false
  }
}

const getHitSourceLabel = (source: RagHitSource): string => {
  switch (source) {
    case 'hybrid':
      return '双路共振'
    case 'dense':
      return '向量召回'
    case 'sparse':
      return '字面匹配'
  }
}

const formatSubMetrics = (item: RagSearchResultItem): string => {
  const parts: string[] = []
  if (item.rerankApplied && typeof item.rerankScore === 'number') {
    parts.push(`Rerank ${(item.rerankScore * 100).toFixed(0)}%`)
  }
  if (typeof item.denseScore === 'number') {
    parts.push(`Dense ${(item.denseScore * 100).toFixed(0)}% (#${item.denseRank ?? '-'})`)
  }
  if (typeof item.sparseRank === 'number') {
    parts.push(`Sparse (#${item.sparseRank})`)
  }
  return parts.join(' · ')
}
</script>

<style scoped lang="scss">
@keyframes rp-shimmer {
  0% {
    background-position: -200% 0;
  }
  100% {
    background-position: 200% 0;
  }
}

@keyframes rp-spin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}

.is-spinning {
  animation: rp-spin 0.9s linear infinite;
}

.retrieval-playground {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  gap: 0;
  font-family: var(--erj-font-body);

  &.is-compact {
    .search-controls-card {
      padding: 18px 20px 16px;
      border-bottom: 1px solid #eaeff5;
    }

    .params-toolbar {
      gap: 10px;

      .doc-filter-group {
        width: 100%;
        min-width: 0;

        .doc-filter-select {
          max-width: none;
        }
      }
    }

    .search-results-viewport {
      padding: 16px 20px 20px;
    }

    .result-item-card {
      padding: 13px;
    }

    .search-initial-hint,
    .search-empty-box {
      padding: 40px 12px;
    }
  }
}

.search-controls-card {
  display: flex;
  flex-direction: column;
  gap: 13px;
  padding-bottom: 14px;
  border-bottom: 1px solid #eaeff5;
  flex-shrink: 0;
}

.search-input-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: nowrap;
}

.query-input-shell {
  flex: 1;
  min-width: 0;
  height: 38px;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 0 11px;
  background: #ffffff;
  border: 1px solid #d5dde7;
  border-radius: 8px;
  transition: border-color 0.16s ease, box-shadow 0.16s ease;

  &:focus-within {
    border-color: var(--erj-accent);
    box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.1);
  }

  .input-search-icon {
    color: var(--erj-ink-subtle);
    flex-shrink: 0;
  }

  .stitch-query-input {
    flex: 1;
    min-width: 0;
    background: transparent;
    border: none;
    outline: none;
    color: var(--erj-ink-primary);
    font-size: 13px;

    &::placeholder {
      color: var(--erj-ink-subtle);
    }
  }
}

.stitch-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 38px;
  padding: 0 15px;
  border-radius: 8px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  border: 1px solid transparent;
  white-space: nowrap;
  flex-shrink: 0;
  transition: background-color 0.16s ease, opacity 0.16s ease, transform 0.12s ease;

  &.primary {
    background: #2563eb;
    border-color: #2563eb;
    color: var(--erj-surface);

    &:hover:not(:disabled) {
      background: #1d4ed8;
      border-color: #1d4ed8;
    }

    &:active:not(:disabled) {
      transform: translateY(1px);
    }
  }

  &:disabled {
    opacity: 0.72;
    cursor: not-allowed;
  }
}

.params-toolbar {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 0;
  background: transparent;
  border: none;

  .mode-param-group {
    width: 100%;
    justify-content: space-between;
  }

  .params-secondary-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: nowrap;
    gap: 6px;
  }

  .param-group {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;

    .param-label {
      font-size: 12px;
      font-weight: 500;
      color: var(--erj-ink-muted);
      white-space: nowrap;
    }
  }

  .doc-filter-group {
    width: 100%;
    min-width: 0;
    gap: 8px;
    flex-shrink: 1;

    .doc-filter-select {
      flex: 1;
      min-width: 0;
      width: 100%;
    }
  }
}

.param-select-sm {
  width: 78px;
}

.param-select-md {
  width: 76px;
}

.param-select-sm,
.param-select-md {
  :deep(.ant-select-selector) {
    padding: 0 7px !important;
    border-color: #d8e0ea !important;
    border-radius: 6px !important;
  }

  :deep(.ant-select-selection-item) {
    padding-inline-end: 16px !important;
    font-size: 12px;
  }

  :deep(.ant-select-arrow) {
    inset-inline-end: 6px;
  }
}

.mode-segmented {
  display: inline-flex;
  background: #f1f5f9;
  padding: 2px;
  border-radius: 8px;
  gap: 2px;
  flex: 1;
  max-width: 248px;

  .mode-seg-btn {
    flex: 1;
    border: none;
    background: transparent;
    color: var(--erj-ink-muted);
    font-size: 12px;
    font-weight: 500;
    padding: 4px 8px;
    border-radius: 6px;
    cursor: pointer;
    transition: all 0.15s ease;

    &:hover {
      color: var(--erj-ink-primary);
    }

    &.active {
      background: #ffffff;
      color: var(--erj-accent);
      font-weight: 600;
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
    }
  }
}

.search-results-viewport {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding-top: 14px;
  display: flex;
  flex-direction: column;
  gap: 12px;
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
}

.search-skeleton-box {
  display: flex;
  flex-direction: column;
  gap: 10px;

  .result-skeleton-card {
    height: 112px;
    border-radius: 12px;
    background: linear-gradient(
      90deg,
      #f1f5f9 25%,
      #e2e8f0 50%,
      #f1f5f9 75%
    );
    background-size: 200% 100%;
    animation: rp-shimmer 1.5s infinite;
  }
}

.results-stack {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.results-section-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  padding: 2px 2px 0;

  .results-section-title {
    font-family: var(--erj-font-display);
    font-size: 13px;
    font-weight: 700;
    color: var(--erj-ink-primary);
  }

  .results-section-count {
    font-size: 11.5px;
    color: var(--erj-ink-muted);
  }
}

.result-item-card {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  padding: 14px;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
  display: flex;
  flex-direction: column;
  gap: 8px;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;

  &:hover {
    border-color: #cbd5e1;
    box-shadow: var(--erj-shadow-card);
  }

  .res-card-top {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;

    .res-meta-left {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;

      .rank-badge {
        background: #eaf2ff;
        color: var(--erj-accent);
        border: 1px solid #c8dcfa;
        font-size: 11px;
        font-weight: 700;
        padding: 1px 7px;
        border-radius: 6px;
      }
    }

    .res-score-badge {
      display: inline-flex;
      align-items: center;
      font-size: 11.5px;
      font-weight: 600;
      color: #059669;
      background: #e6f8ef;
      border: 1px solid #b7ebd2;
      padding: 1px 8px;
      border-radius: var(--erj-radius-full);
    }

    .hit-source-badge {
      font-size: 11px;
      font-weight: 600;
      padding: 1px 7px;
      border-radius: 5px;
      border: 1px solid transparent;
      flex-shrink: 0;

      &.hybrid {
        background: #eff6ff;
        color: #1d4ed8;
        border-color: #bfdbfe;
      }
      &.dense {
        background: #f1f5f9;
        color: #334155;
        border-color: #e2e8f0;
      }
      &.sparse {
        background: #f0f9ff;
        color: #0369a1;
        border-color: #bae6fd;
      }
    }
  }

  .res-doc-title-row {
    font-family: var(--erj-font-display);
    font-size: 13px;
    font-weight: 700;
    color: var(--erj-ink-primary);
    line-height: 1.35;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .res-metrics-strip {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    font-size: 11px;
    color: var(--erj-ink-muted);

    .rerank-flag {
      color: var(--erj-ink-secondary);
      background: #f4f7fb;
      padding: 1px 6px;
      border-radius: 4px;
      border: 1px solid #e2e8f0;
    }
  }

  .res-content-box {
    background: transparent;
    border: none;
    padding: 2px 0;

    .res-text {
      font-size: 12.5px;
      line-height: 1.65;
      color: var(--erj-ink-secondary);
      margin: 0;
      white-space: pre-wrap;
      word-break: break-word;
    }
  }

  .res-card-bottom {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    padding-top: 6px;
    border-top: 1px solid #f1f5f9;
    flex-wrap: wrap;

    .bottom-left {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;

      .char-info {
        font-size: 11px;
        color: var(--erj-ink-muted);
      }

      .matched-terms-row {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;

        .matched-term-chip {
          font-size: 10.5px;
          color: #1d4ed8;
          background: #eff6ff;
          border: 1px solid #bfdbfe;
          padding: 0 6px;
          border-radius: 4px;
        }
      }
    }

    .context-preview-btn {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      background: #f8fafc;
      border: 1px solid #dbe3ee;
      color: var(--erj-ink-secondary);
      font-size: 11.5px;
      font-weight: 500;
      padding: 4px 9px;
      border-radius: 7px;
      cursor: pointer;
      transition: all 0.15s ease;

      &:hover {
        background: var(--erj-accent-soft);
        border-color: var(--erj-accent-border);
        color: var(--erj-accent-hover);
      }
    }
  }
}

.search-initial-hint,
.search-empty-box {
  flex: 1;
  min-height: 220px;
  padding: 44px 16px;
  border: none;
  border-radius: 0;
  background: transparent;
  text-align: center;
  color: var(--erj-ink-muted);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;

  .hint-icon-badge {
    width: 44px;
    height: 44px;
    border-radius: 11px;
    background: #f4f7fc;
    border: 1px solid #e3ebf6;
    color: #3b82f6;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    margin-bottom: 4px;
  }

  .hint-title {
    margin: 0;
    font-size: 13.5px;
    font-weight: 600;
    color: var(--erj-ink-primary);
  }

  .hint-sub,
  p {
    margin: 0;
    font-size: 12px;
    line-height: 1.55;
    color: var(--erj-ink-muted);
  }
}

.font-mono {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
}
</style>
