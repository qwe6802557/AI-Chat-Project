<template>
  <div class="artifact-code-viewer">
    <div class="code-viewer-topbar">
      <span class="lang-tag">{{ displayLanguage }}</span>
      <span class="lines-count">{{ lineCount }} 行</span>
    </div>
    <div class="code-scroll-container">
      <div class="line-numbers" aria-hidden="true">
        <span v-for="n in lineCount" :key="n">{{ n }}</span>
      </div>
      <pre class="code-pre"><code class="hljs" :class="`language-${displayLanguage}`" v-html="highlightedCode" /></pre>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import hljs from 'highlight.js/lib/common'

defineOptions({
  name: 'ArtifactCodeViewer',
})

const props = defineProps<{
  code: string
  language?: string
}>()

const displayLanguage = computed(() => {
  if (props.language) return props.language
  // 简易推断
  const text = (props.code || '').trim()
  if (text.startsWith('<svg') || text.includes('</svg>')) return 'xml'
  if (text.startsWith('<!DOCTYPE') || text.startsWith('<html') || text.includes('</div>')) return 'html'
  if (text.startsWith('graph ') || text.startsWith('flowchart ') || text.startsWith('sequenceDiagram')) return 'mermaid'
  return 'plaintext'
})

const lineCount = computed(() => {
  if (!props.code) return 1
  return props.code.split('\n').length
})

const highlightedCode = computed(() => {
  const text = props.code || ''
  const lang = displayLanguage.value
  const validLang = hljs.getLanguage(lang) ? lang : 'plaintext'

  try {
    return hljs.highlight(text, {
      language: validLang,
      ignoreIllegals: true,
    }).value
  } catch {
    // 降级使用普通转义
    return escapeHtml(text)
  }
})

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}
</script>

<style scoped>
.artifact-code-viewer {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: var(--erj-canvas, #f8fafc);
  color: var(--erj-ink-primary, #0f172a);
  overflow: hidden;
  font-family: var(--erj-font-mono);
}

.code-viewer-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 16px;
  background: var(--erj-surface, #ffffff);
  border-bottom: 1px solid var(--erj-border, #e2e8f0);
  font-size: 11px;
}

.lang-tag {
  color: var(--erj-ink-secondary, #334155);
  text-transform: uppercase;
  font-weight: 700;
  letter-spacing: 0.05em;
}

.lines-count {
  color: var(--erj-ink-muted, #64748b);
  font-variant-numeric: tabular-nums;
}

.code-scroll-container {
  display: flex;
  flex: 1;
  overflow: auto;
  padding: 12px 0;
  scrollbar-width: thin;
  scrollbar-color: #cbd5e1 transparent;
}

.code-scroll-container::-webkit-scrollbar {
  width: 4px;
  height: 4px;
}

.code-scroll-container::-webkit-scrollbar-track {
  background: transparent;
}

.code-scroll-container::-webkit-scrollbar-thumb {
  background: #cbd5e1;
  border-radius: 999px;
}

.line-numbers {
  display: flex;
  flex-direction: column;
  padding: 0 12px 0 16px;
  text-align: right;
  color: var(--erj-ink-subtle, #94a3b8);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  line-height: 1.6;
  user-select: none;
  border-right: 1px solid var(--erj-border, #e2e8f0);
}

.code-pre {
  margin: 0;
  padding: 0 16px;
  flex: 1;
  background: transparent;
  font-family: inherit;
  font-size: 12.5px;
  line-height: 1.6;
  overflow: visible;
  color: var(--erj-ink-primary, #0f172a);
}

.code-pre code {
  background: transparent !important;
  padding: 0 !important;
  font-family: inherit;
  white-space: pre;
  color: var(--erj-ink-primary, #0f172a);
}

/* 严格局部作用域的浅色建筑画廊语法高亮，绝不污染全局 Markdown 代码块样式 */
.code-pre :deep(.hljs) {
  color: #0f172a;
  background: transparent;
}

.code-pre :deep(.hljs-comment),
.code-pre :deep(.hljs-quote) {
  color: #64748b;
  font-style: italic;
}

.code-pre :deep(.hljs-keyword),
.code-pre :deep(.hljs-selector-tag),
.code-pre :deep(.hljs-subst),
.code-pre :deep(.hljs-doctag),
.code-pre :deep(.hljs-meta .hljs-keyword) {
  color: #cf222e;
}

.code-pre :deep(.hljs-string),
.code-pre :deep(.hljs-regexp),
.code-pre :deep(.hljs-meta .hljs-string) {
  color: #0a3069;
}

.code-pre :deep(.hljs-number),
.code-pre :deep(.hljs-literal),
.code-pre :deep(.hljs-variable),
.code-pre :deep(.hljs-template-variable),
.code-pre :deep(.hljs-attr),
.code-pre :deep(.hljs-attribute) {
  color: #0550ae;
}

.code-pre :deep(.hljs-title),
.code-pre :deep(.hljs-section),
.code-pre :deep(.hljs-selector-id),
.code-pre :deep(.hljs-selector-class) {
  color: #1d4ed8;
  font-weight: 600;
}

.code-pre :deep(.hljs-name),
.code-pre :deep(.hljs-tag) {
  color: #116329;
}

.code-pre :deep(.hljs-built_in),
.code-pre :deep(.hljs-type),
.code-pre :deep(.hljs-symbol),
.code-pre :deep(.hljs-bullet) {
  color: #953800;
}
</style>
