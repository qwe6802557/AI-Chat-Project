<template>
  <div class="rag-trace-detail">
    <div class="rag-head">
      <span class="rag-count mono-num">命中 {{ citations.length }} 条云端知识库切片</span>
    </div>

    <div class="citation-list">
      <article
        v-for="(item, idx) in citations"
        :key="item.chunkId || `${item.documentId}-${idx}`"
        class="citation-card"
      >
        <div class="citation-top">
          <span class="cit-rank mono-num">#{{ idx + 1 }}</span>
          <span class="cit-title" :title="item.documentTitle">{{ item.documentTitle }}</span>
          <span v-if="item.knowledgeBaseName" class="cit-kb">{{ item.knowledgeBaseName }}</span>
          <span v-if="item.chunkIndex !== undefined" class="cit-idx mono-num">
            Chunk #{{ item.chunkIndex }}
          </span>
          <span v-if="item.score !== undefined" class="cit-score mono-num">
            {{ item.score.toFixed(3) }}
          </span>
          <button
            type="button"
            class="cit-preview-btn"
            @click.stop="handlePreview(item)"
          >
            <Eye :size="11.5" :stroke-width="1.65" />
            <span>分屏上下文</span>
          </button>
        </div>

        <p v-if="item.content" class="cit-excerpt">{{ item.content }}</p>
      </article>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Eye } from 'lucide-vue-next'
import type { CloudRagCitationItem } from '../../../../../electron/ipc/protocol'
import { useCloudSyncStore } from '@/stores/cloudSync'

defineProps<{
  citations: CloudRagCitationItem[]
}>()

const cloudSyncStore = useCloudSyncStore()

const handlePreview = (item: CloudRagCitationItem) => {
  void cloudSyncStore.openChunkPreview(item)
}
</script>

<style scoped>
.rag-trace-detail {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.rag-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.rag-count {
  font-size: 11px;
  color: var(--erj-ink-muted);
}

.citation-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.citation-card {
  padding: 7px 9px;
  border-radius: 7px;
  border: 1px solid var(--erj-border-hairline);
  border-left: 2.5px solid var(--erj-accent);
  background: var(--erj-bento-card-bg);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.citation-top {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.cit-rank {
  font-size: 11px;
  font-weight: 600;
  color: var(--erj-accent);
}

.cit-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--erj-ink-primary);
  max-width: 240px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cit-kb {
  font-size: 10.5px;
  padding: 0 6px;
  border-radius: 4px;
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-secondary);
}

.cit-idx {
  font-size: 10.5px;
  color: var(--erj-ink-muted);
}

.cit-score {
  font-size: 10.5px;
  padding: 0 5px;
  border-radius: 4px;
  background: var(--erj-mint-soft);
  color: var(--erj-mint-ink);
}

.cit-preview-btn {
  margin-left: auto;
  height: 22px;
  padding: 0 7px;
  border: 1px solid var(--erj-border);
  border-radius: 5px;
  background: var(--erj-stage-bg);
  color: var(--erj-accent);
  font-size: 11px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
  transition: background-color 0.14s ease, border-color 0.14s ease;
}

.cit-preview-btn:hover {
  border-color: var(--erj-accent);
  background: var(--erj-accent-soft);
}

.cit-excerpt {
  margin: 0;
  font-size: 11.5px;
  line-height: 1.45;
  color: var(--erj-ink-secondary);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
</style>
