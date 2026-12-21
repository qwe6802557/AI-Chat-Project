<template>
  <div
    :class="['preview-code-box', `mode-${previewMode}`]"
    :style="{ fontSize: `${appearanceStore.codeFontSize}px` }"
  >
    <div class="preview-header mono-num">
      <span>code-gateway.service.ts</span>
      <span class="preview-accent-pill" :style="{ color: accentColor }">
        {{ previewMode === 'dark' ? '曜石石墨' : '光学陶瓷' }}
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
    ? `color-mix(in srgb, ${appearanceStore.darkAccent} 72%, #FFFFFF)`
    : appearanceStore.lightAccent,
)
</script>

<style scoped>
.preview-code-box {
  margin: 8px 16px 14px;
  border-radius: var(--erj-radius-md);
  overflow: hidden;
  line-height: 1.6;
}

.mode-light {
  background: #ffffff;
  border: 1px solid #dce3ec;
  color: #0b1220;
}

.mode-dark {
  background: #070709;
  border: 1px solid rgba(255, 255, 255, 0.11);
  color: #f4f4f6;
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
  background: #f4f6f9;
  border-bottom: 1px solid rgba(15, 23, 42, 0.07);
  color: #64748b;
}

.mode-dark .preview-header {
  background: #111015;
  border-bottom: 1px solid rgba(255, 255, 255, 0.065);
  color: #93929b;
}

.preview-accent-pill {
  font-weight: 600;
}

.preview-body {
  padding: 6px 0;
  overflow-x: auto;
}

.code-line {
  padding: 1px 12px;
  display: flex;
  gap: 12px;
  white-space: pre;
  min-width: max-content;
}

.ln {
  width: 18px;
  text-align: right;
  flex-shrink: 0;
  opacity: 0.48;
}

.mode-light .kw {
  color: #1d4ed8;
  font-weight: 500;
}

.mode-dark .kw {
  color: #7aa2f7;
  font-weight: 500;
}

.mode-light .num {
  color: #b45309;
}

.mode-dark .num {
  color: #e0af68;
}

.mode-light .is-del {
  background: rgba(220, 38, 38, 0.07);
  box-shadow: inset 3px 0 0 #f43f5e;
  color: #991b1b;
}

.mode-light .is-add {
  background: rgba(16, 185, 129, 0.08);
  box-shadow: inset 3px 0 0 #10b981;
  color: #065f46;
}

.mode-dark .is-del {
  background: rgba(248, 113, 113, 0.1);
  box-shadow: inset 3px 0 0 #f87171;
  color: #fca5a5;
}

.mode-dark .is-add {
  background: rgba(52, 211, 153, 0.1);
  box-shadow: inset 3px 0 0 #34d399;
  color: #6ee7b7;
}
</style>
