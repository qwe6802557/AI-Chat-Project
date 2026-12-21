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

const MAX_RENDER_CACHE_ENTRIES = 240
const renderedHtmlCache = new Map<string, string>()

/**
 * 按顶级空行与围栏代码块边界切分 Markdown，供流式阶段冻结已稳定前缀块避免整段 DOM 重建
 */
export function splitMarkdownBlocks(source: string): string[] {
  if (!source) return []
  const lines = source.split('\n')
  const blocks: string[] = []
  let current: string[] = []
  let fenceChar: '`' | '~' | null = null
  let fenceLen = 0

  const flush = () => {
    const joined = current.join('\n').trim()
    if (joined) blocks.push(joined)
    current = []
  }

  for (const line of lines) {
    const trimmed = line.trim()
    if (fenceChar) {
      current.push(line)
      const closeRe = new RegExp(`^${fenceChar}{${fenceLen},}\\s*$`)
      if (closeRe.test(trimmed)) {
        fenceChar = null
        fenceLen = 0
      }
      continue
    }

    const openMatch = trimmed.match(/^(`{3,}|~{3,})/)
    if (openMatch) {
      fenceChar = openMatch[1][0] as '`' | '~'
      fenceLen = openMatch[1].length
      current.push(line)
      continue
    }

    if (trimmed === '') {
      flush()
      continue
    }

    current.push(line)
  }

  flush()
  return blocks
}

/**
 * 将 Agent Markdown 回复安全渲染为净化后的 HTML（带 LRU 缓存以消除重复解析开销）
 */
export function renderSafeMarkdown(markdown: string): string {
  if (!markdown) return ''
  const cached = renderedHtmlCache.get(markdown)
  if (cached !== undefined) {
    renderedHtmlCache.delete(markdown)
    renderedHtmlCache.set(markdown, cached)
    return cached
  }
  const rawHtml = marked.parse(markdown, { renderer, async: false }) as string
  // 外层临时包装可避免 happy-dom 在单根片段场景剥离最外层 <p> / .erj-md-code-block 标签
  const safeHtml = DOMPurify.sanitize(`<div class="erj-md-root">${rawHtml}</div>`).replace(
    /^<div class="erj-md-root">([\s\S]*)<\/div>$/,
    '$1',
  )
  renderedHtmlCache.set(markdown, safeHtml)
  if (renderedHtmlCache.size > MAX_RENDER_CACHE_ENTRIES) {
    const oldestKey = renderedHtmlCache.keys().next().value
    if (oldestKey !== undefined) {
      renderedHtmlCache.delete(oldestKey)
    }
  }
  return safeHtml
}
