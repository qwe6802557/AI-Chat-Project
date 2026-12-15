import DOMPurify from 'dompurify'
import hljs from 'highlight.js/lib/common'
import { marked } from 'marked'

marked.setOptions({
  breaks: true,
  gfm: true,
})

const renderer = new marked.Renderer()
const defaultTableRenderer = marked.Renderer.prototype.table

renderer.code = ({ text, lang }) => {
  const safeLang = lang && hljs.getLanguage(lang) ? lang : ''
  const highlighted = safeLang
    ? hljs.highlight(text, { language: safeLang }).value
    : hljs.highlightAuto(text).value
  return `<pre class="erj-md-pre"><code class="hljs ${safeLang ? `language-${safeLang}` : ''}">${highlighted}</code></pre>`
}

renderer.table = function (token) {
  const tableHtml = defaultTableRenderer.call(this, token)
  return `<div class="erj-md-table-wrap">${tableHtml}</div>`
}

/**
 * 将 Agent Markdown 回复安全渲染为净化后的 HTML
 */
export function renderSafeMarkdown(markdown: string): string {
  if (!markdown) return ''
  const rawHtml = marked.parse(markdown, { renderer, async: false }) as string
  return DOMPurify.sanitize(rawHtml)
}
