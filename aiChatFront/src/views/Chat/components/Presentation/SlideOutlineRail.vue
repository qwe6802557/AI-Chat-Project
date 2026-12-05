<template>
  <aside class="outline-rail">
    <div class="rail-header">
      <span class="rail-title">全片页面大纲</span>
      <span class="rail-count mono">{{ slides.length }} 页</span>
    </div>

    <div class="rail-list">
      <div
        v-for="(slide, idx) in slides"
        :key="slide.uid"
        :class="['rail-item', { 'is-active': slide.uid === activeUid }]"
        data-testid="outline-slide-item"
        @click="$emit('select', slide.uid)"
      >
        <div class="item-top">
          <span class="item-index mono">{{ String(idx + 1).padStart(2, '0') }}</span>
          <span class="item-layout">{{ slide.layoutLabel }}</span>
          <span
            v-if="slide.speakerNotes.trim()"
            class="notes-dot"
            title="已配置演讲词"
          />
        </div>

        <div class="item-title" :title="slide.title">
          {{ slide.title || '未命名页面' }}
        </div>

        <div class="item-actions" @click.stop>
          <button
            type="button"
            class="mini-btn"
            :disabled="disabled || idx === 0"
            title="上移一页"
            data-testid="move-up-btn"
            @click="$emit('moveUp', idx)"
          >
            <ArrowUpOutlined />
          </button>
          <button
            type="button"
            class="mini-btn"
            :disabled="disabled || idx === slides.length - 1"
            title="下移一页"
            data-testid="move-down-btn"
            @click="$emit('moveDown', idx)"
          >
            <ArrowDownOutlined />
          </button>
          <button
            type="button"
            class="mini-btn is-danger"
            :disabled="disabled || slides.length <= 1"
            :title="slides.length <= 1 ? '至少保留 1 页' : '删除此页'"
            data-testid="delete-slide-btn"
            @click="$emit('remove', idx)"
          >
            <DeleteOutlined />
          </button>
        </div>
      </div>
    </div>
  </aside>
</template>

<script setup lang="ts">
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  DeleteOutlined,
} from '@ant-design/icons-vue'

export interface EditableOutlineSlideItem {
  uid: string
  sourceIndex: number
  layout: string
  layoutLabel: string
  title: string
  speakerNotes: string
}

defineOptions({
  name: 'SlideOutlineRail',
})

defineProps<{
  slides: EditableOutlineSlideItem[]
  activeUid: string
  disabled?: boolean
}>()

defineEmits<{
  (e: 'select', uid: string): void
  (e: 'moveUp', index: number): void
  (e: 'moveDown', index: number): void
  (e: 'remove', index: number): void
}>()
</script>

<style scoped lang="scss">
.outline-rail {
  width: 224px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  background: var(--erj-canvas, #f8fafc);
  border-right: 1px solid var(--erj-border, #e2e8f0);
  min-height: 0;
}

.rail-header {
  padding: 12px 14px 10px;
  border-bottom: 1px solid var(--erj-border, #e2e8f0);
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.rail-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--erj-ink-primary, #0f172a);
}

.rail-count {
  font-size: 11px;
  color: var(--erj-ink-muted, #64748b);
}

.mono {
  font-family: var(--erj-font-mono, 'JetBrains Mono', monospace);
  font-variant-numeric: tabular-nums;
}

.rail-list {
  flex: 1;
  overflow-y: auto;
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.rail-item {
  border: 1px solid var(--erj-border, #e2e8f0);
  background: var(--erj-surface, #ffffff);
  border-radius: 8px;
  padding: 9px 10px;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 5px;
  transition:
    border-color 0.15s ease,
    background-color 0.15s ease;

  &:hover {
    border-color: var(--erj-border-strong, #cbd5e1);
  }

  &.is-active {
    background: var(--erj-accent-soft, #eff6ff);
    border-color: var(--erj-accent, #2563eb);

    .item-index {
      color: var(--erj-accent, #2563eb);
    }
  }
}

.item-top {
  display: flex;
  align-items: center;
  gap: 6px;
}

.item-index {
  font-size: 11px;
  font-weight: 700;
  color: var(--erj-ink-muted, #64748b);
}

.item-layout {
  font-size: 10.5px;
  font-weight: 600;
  color: var(--erj-ink-secondary, #475569);
  background: var(--erj-surface-subtle, #f1f5f9);
  padding: 0 5px;
  border-radius: 4px;
}

.notes-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #10b981;
  margin-left: auto;
  flex-shrink: 0;
}

.item-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--erj-ink-primary, #0f172a);
  line-height: 1.35;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.item-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 4px;
  padding-top: 2px;
}

.mini-btn {
  width: 22px;
  height: 22px;
  border-radius: 5px;
  border: 1px solid var(--erj-border, #e2e8f0);
  background: var(--erj-surface, #ffffff);
  color: var(--erj-ink-secondary, #475569);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  cursor: pointer;
  transition: all 0.14s ease;

  &:hover:not(:disabled) {
    border-color: var(--erj-accent, #2563eb);
    color: var(--erj-accent, #2563eb);
  }

  &.is-danger:hover:not(:disabled) {
    border-color: #ef4444;
    color: #ef4444;
    background: #fef2f2;
  }

  &:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }
}
</style>
