import DOMPurify from 'dompurify'
import hljs from 'highlight.js/lib/common'
import { marked } from 'marked'
import { parseFileReference, type ParsedFileReference } from './file-link'

marked.setOptions({
  breaks: true,
  gfm: true,
})

const renderer = new marked.Renderer()
const defaultTableRenderer = marked.Renderer.prototype.table
const defaultCodespanRenderer = marked.Renderer.prototype.codespan
const defaultLinkRenderer = marked.Renderer.prototype.link

const escapeAttr = (raw: string): string =>
  raw.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const buildFileDataAttrs = (ref: ParsedFileReference): string => {
  const attrs = [`data-erj-file-path="${escapeAttr(ref.path)}"`]
  if (ref.line) attrs.push(`data-erj-file-line="${ref.line}"`)
  if (ref.endLine) attrs.push(`data-erj-file-end-line="${ref.endLine}"`)
  if (ref.column) attrs.push(`data-erj-file-col="${ref.column}"`)
  const locSuffix = ref.line
    ? ref.endLine
      ? `:${ref.line}-${ref.endLine}`
      : `:${ref.line}`
    : ''
  attrs.push(`title="点击在右侧分屏编辑器中打开 ${escapeAttr(ref.path + locSuffix)}"`)
  return attrs.join(' ')
}

renderer.codespan = function (token) {
  const fileRef = parseFileReference(token.text)
  if (!fileRef) {
    return defaultCodespanRenderer.call(this, token)
  }
  const safeText = escapeAttr(token.text)
  return `<code class="erj-file-ref" role="button" tabindex="0" ${buildFileDataAttrs(fileRef)}>${safeText}</code>`
}

renderer.link = function (token) {
  const fileRef = token.href ? parseFileReference(token.href) : null
  if (fileRef) {
    const labelHtml = this.parser.parseInline(token.tokens)
    return `<a href="#" class="erj-file-link" ${buildFileDataAttrs(fileRef)}>${labelHtml}</a>`
  }
  const rendered = defaultLinkRenderer.call(this, token)
  if (/^https?:\/\//i.test(token.href || '')) {
    return rendered.replace(/^<a /, '<a target="_blank" rel="noopener noreferrer" ')
  }
  return rendered
}

renderer.code = ({ text, lang }) => {
  const cleanLang = (lang || '').trim().split(/\s+/)[0] || ''
  const safeLang = cleanLang && hljs.getLanguage(cleanLang) ? cleanLang : ''
  const highlighted = safeLang
    ? hljs.highlight(text, { language: safeLang }).value
    : hljs.highlightAuto(text).value
  const displayLang = escapeAttr(safeLang || cleanLang || 'code')
  return [
    '<div class="erj-md-code-block">',
    `<div class="erj-code-head"><span class="erj-code-lang">${displayLang}</span><button type="button" class="erj-code-copy-btn" data-erj-copy-code="1" title="复制代码">复制</button></div>`,
    `<pre class="erj-md-pre"><code class="hljs ${safeLang ? `language-${safeLang}` : ''}">${highlighted}</code></pre>`,
    '</div>',
  ].join('')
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
