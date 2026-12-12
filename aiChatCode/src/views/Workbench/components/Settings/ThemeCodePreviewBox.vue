<template>
  <div
    :class="['preview-code-box', `mode-${previewMode}`]"
    :style="{ fontSize: `${appearanceStore.codeFontSize}px` }"
  >
    <div class="preview-header mono-num">
      <span>code-gateway.service.ts</span>
      <span class="preview-accent-pill" :style="{ color: accentColor }">
        {{ previewMode === 'dark' ? '曜石深色' : '默认浅色' }}
      </span>
    </div>
    <div class="preview-body mono-num">
      <div class="code-line">
        <span class="ln">18</span>
        <span class="kw">const</span> hasOutput = ctx.hasPayload || ctx.toolCallCount &gt; <span class="num">0</span>
      </div>
      <div class="code-line is-del">
        <span class="ln">19</span>
        <span>- <span class="kw">if</span> (aborted) <span class="kw">await</span> <span class="kw">this</span>.credits.release(ctx.id)</span>
      </div>
      <div class="code-line is-add">
        <span class="ln">20</span>
        <span>+ <span class="kw">if</span> (aborted || !hasOutput) <span class="kw">await</span> <span class="kw">this</span>.credits.release(ctx.id)</span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { type ResolvedTheme, useAppearanceStore } from '@/stores/appearance'

const props = defineProps<{
  previewMode: ResolvedTheme
}>()

const appearanceStore = useAppearanceStore()

const accentColor = computed(() =>
  props.previewMode === 'dark'
    ? appearanceStore.darkAccent
    : appearanceStore.lightAccent,
)
</script>

<style scoped>
.preview-code-box {
  margin: 8px 16px 14px;
  border-radius: 10px;
  overflow: hidden;
  line-height: 1.6;
}

.mode-light {
  background: #ffffff;
  border: 1px solid #e5e7eb;
  color: #0a0a0c;
}

.mode-dark {
  background: #070708;
  border: 1px solid #222226;
  color: #e4e4e7;
}

.preview-header {
  height: 30px;
  padding: 0 12px;
  font-size: 11px;
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.mode-light .preview-header {
  background: #f8fafc;
  border-bottom: 1px solid #eef0f4;
  color: #64748b;
}

.mode-dark .preview-header {
  background: #0e0e10;
  border-bottom: 1px solid #1b1b1f;
  color: #8e8e93;
}

.preview-accent-pill {
  font-weight: 600;
}

.preview-body {
  padding: 6px 0;
}

.code-line {
  padding: 1px 12px;
  display: flex;
  gap: 12px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ln {
  width: 18px;
  text-align: right;
  flex-shrink: 0;
  opacity: 0.45;
}

.mode-light .kw {
  color: #2f75c3;
  font-weight: 500;
}

.mode-dark .kw {
  color: #60a5fa;
  font-weight: 500;
}

.mode-light .num {
  color: #d97706;
}

.mode-dark .num {
  color: #fbbf24;
}

.mode-light .is-del {
  background: #fef2f2;
  color: #991b1b;
}

.mode-light .is-add {
  background: #ecfdf5;
  color: #065f46;
}

.mode-dark .is-del {
  background: rgba(239, 68, 68, 0.14);
  color: #fca5a5;
}

.mode-dark .is-add {
  background: rgba(16, 185, 129, 0.14);
  color: #6ee7b7;
}
</style>
