<template>
  <section class="kb-preview-root" aria-label="知识库原文上下文只读预览">
    <header class="kb-preview-bar">
      <div class="kb-preview-meta">
        <Database :size="14" :stroke-width="1.6" class="meta-icon" />
        <span class="kb-name-pill" :title="preview.kbName">{{ preview.kbName }}</span>
        <span class="doc-title" :title="preview.title">{{ preview.title }}</span>
        <span v-if="preview.score !== undefined" class="score-pill mono-num">
          相似度 {{ preview.score.toFixed(3) }}
        </span>
      </div>

      <button type="button" class="close-preview-btn" @click="emit('close')">
        <X :size="12.5" :stroke-width="1.6" />
        <span>退出知识库预览</span>
      </button>
    </header>

    <div class="kb-preview-scroll">
      <div v-if="preview.loading" class="skeleton-stack" aria-busy="true">
        <div class="skeleton-block" />
        <div class="skeleton-block is-tall" />
        <div class="skeleton-block" />
      </div>

      <template v-else>
        <div v-if="preview.error" class="error-strip">
          <span>上下文接口拉取失败（{{ preview.error }}），以下为已缓存命中摘录：</span>
        </div>

        <template v-if="preview.context">
          <article
            v-for="chunk in preview.context.prevChunks"
            :key="chunk.id"
            class="chunk-card is-neighbor"
          >
            <div class="chunk-head">
              <span class="chunk-idx mono-num">前序切片 · Chunk #{{ chunk.chunkIndex }}</span>
            </div>
            <pre class="chunk-body">{{ chunk.content }}</pre>
          </article>

          <article class="chunk-card is-target">
            <div class="chunk-head">
              <span class="target-badge mono-num">
                命中主切片 · Chunk #{{ preview.context.targetChunk.chunkIndex }}
              </span>
            </div>
            <pre class="chunk-body">{{ preview.context.targetChunk.content }}</pre>
          </article>

          <article
            v-for="chunk in preview.context.nextChunks"
            :key="chunk.id"
            class="chunk-card is-neighbor"
          >
            <div class="chunk-head">
              <span class="chunk-idx mono-num">后续切片 · Chunk #{{ chunk.chunkIndex }}</span>
            </div>
            <pre class="chunk-body">{{ chunk.content }}</pre>
          </article>
        </template>

        <article v-else-if="preview.fallbackContent" class="chunk-card is-target">
          <div class="chunk-head">
            <span class="target-badge">命中摘录</span>
          </div>
          <pre class="chunk-body">{{ preview.fallbackContent }}</pre>
        </article>
      </template>
    </div>
  </section>
</template>

<script setup lang="ts">
import { Database, X } from 'lucide-vue-next'
import type { KnowledgePreviewState } from '@/stores/cloudSync'

defineProps<{
  preview: KnowledgePreviewState
}>()

const emit = defineEmits<{
  close: []
}>()
</script>

<style scoped>
.kb-preview-root {
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--erj-stage-bg);
  container-type: inline-size;
}

.kb-preview-bar {
  flex-shrink: 0;
  padding: 9px 14px;
  border-bottom: 1px solid var(--erj-border-hairline);
  background: var(--erj-bento-card-bg);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.kb-preview-meta {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  display: flex;
  align-items: center;
  gap: 8px;
}

.meta-icon {
  color: var(--erj-accent);
  flex-shrink: 0;
}

.kb-name-pill {
  max-width: 148px;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 11px;
  font-weight: 600;
  padding: 2px 7px;
  border-radius: 5px;
  background: var(--erj-accent-soft);
  color: var(--erj-accent);
  white-space: nowrap;
  flex-shrink: 0;
}

.doc-title {
  flex: 1;
  min-width: 0;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--erj-ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.score-pill {
  font-size: 11px;
  padding: 2px 6px;
  border-radius: 5px;
  background: var(--erj-mint-soft);
  color: var(--erj-mint-ink);
  white-space: nowrap;
  flex-shrink: 0;
}

/* 窄分屏下将文档标题折至第二行，避免被徽章挤压消失或顶推右侧退出按钮 */
@container (max-width: 560px) {
  .kb-preview-bar {
    align-items: flex-start;
    gap: 8px;
  }

  .kb-preview-meta {
    flex-wrap: wrap;
    row-gap: 5px;
  }

  .kb-name-pill {
    max-width: 132px;
  }

  .doc-title {
    order: 3;
    flex: 1 0 100%;
  }
}

.close-preview-btn {
  height: 26px;
  padding: 0 9px;
  border: 1px solid var(--erj-border);
  border-radius: 6px;
  background: transparent;
  color: var(--erj-ink-secondary);
  font-size: 11.5px;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  flex-shrink: 0;
}

.close-preview-btn:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.kb-preview-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.skeleton-stack {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.skeleton-block {
  height: 92px;
  border-radius: 9px;
  background: linear-gradient(
    90deg,
    var(--erj-surface-subtle) 0%,
    var(--erj-border-hairline) 50%,
    var(--erj-surface-subtle) 100%
  );
  background-size: 200% 100%;
  animation: erj-kb-shimmer 1.4s ease-in-out infinite;
}

.skeleton-block.is-tall {
  height: 150px;
}

@keyframes erj-kb-shimmer {
  0% {
    background-position: 100% 0;
  }
  100% {
    background-position: -100% 0;
  }
}

.error-strip {
  padding: 8px 11px;
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-amber-border);
  background: var(--erj-amber-soft);
  color: var(--erj-amber-ink);
  font-size: 12px;
}

.chunk-card {
  padding: 12px 14px;
  border-radius: 9px;
  border: 1px solid var(--erj-border-hairline);
  background: var(--erj-bento-card-bg);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.chunk-card.is-neighbor {
  opacity: 0.78;
}

.chunk-card.is-target {
  border-color: var(--erj-accent-border);
  background: var(--erj-bg-elevated);
  box-shadow: var(--erj-shadow-subtle);
}

.chunk-head {
  display: flex;
  align-items: center;
}

.chunk-idx {
  font-size: 11px;
  color: var(--erj-ink-muted);
}

.target-badge {
  font-size: 11px;
  font-weight: 600;
  padding: 2px 7px;
  border-radius: 5px;
  background: var(--erj-accent-soft);
  color: var(--erj-accent);
}

.chunk-body {
  margin: 0;
  white-space: pre-wrap;
  word-break: break-word;
  font-family: var(--erj-font-mono);
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--erj-ink-primary);
}
</style>
