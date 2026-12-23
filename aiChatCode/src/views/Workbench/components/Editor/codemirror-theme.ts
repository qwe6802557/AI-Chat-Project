import { css } from '@codemirror/lang-css'
import { html } from '@codemirror/lang-html'
import { javascript } from '@codemirror/lang-javascript'
import { json } from '@codemirror/lang-json'
import { markdown } from '@codemirror/lang-markdown'
import { python } from '@codemirror/lang-python'
import { vue } from '@codemirror/lang-vue'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import type { Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { tags } from '@lezer/highlight'

const MONO_FONT_STACK =
  "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"

/**
 * 瑞士光学陶瓷浅色 CodeMirror 6 编辑器主题（#FFFFFF 主代码面 + #F7F9FC 行号井）
 */
export const erjCeramicEditorTheme = EditorView.theme(
  {
    '&': {
      height: '100%',
      maxHeight: '100%',
      backgroundColor: '#FFFFFF',
      color: '#0B1220',
      fontFamily: MONO_FONT_STACK,
      fontSize: '14px',
    },
    '.cm-scroller': {
      overflow: 'auto',
      lineHeight: '1.65',
      fontFamily: MONO_FONT_STACK,
    },
    '.cm-content': {
      padding: '10px 0 28px',
    },
    '.cm-line': {
      padding: '0 16px',
    },
    '.cm-gutters': {
      minWidth: '48px',
      paddingRight: '6px',
      backgroundColor: '#F7F9FC',
      color: '#94A3B8',
      borderRight: '1px solid rgba(15, 23, 42, 0.07)',
      fontVariantNumeric: 'tabular-nums',
    },
    '.cm-activeLineGutter': {
      backgroundColor: 'var(--erj-accent-soft)',
      color: 'var(--erj-link-ink)',
      fontWeight: '600',
    },
    '.cm-activeLine': {
      backgroundColor: 'rgba(15, 23, 42, 0.025)',
    },
    '.cm-jump-highlight-line': {
      backgroundColor: 'var(--erj-accent-soft)',
      boxShadow: 'inset 3px 0 0 var(--erj-accent)',
      transition: 'background-color 0.2s ease',
    },
    '.cm-cursor': {
      borderLeftColor: 'var(--erj-accent)',
      borderLeftWidth: '2px',
    },
    '&.cm-focused .cm-selectionBackground, ::selection': {
      backgroundColor: 'color-mix(in srgb, var(--erj-accent) 16%, transparent)',
    },
    '.cm-deletedChunk': {
      position: 'relative',
      backgroundColor: 'rgba(220, 38, 38, 0.065)',
      color: '#0B1220',
      opacity: '1',
      borderLeft: '3px solid #F43F5E',
      paddingLeft: '0',
      paddingTop: '0',
      paddingBottom: '2px',
    },
    '.cm-deletedChunk .cm-chunkButtons': {
      position: 'absolute',
      top: '3px',
      right: '12px',
      left: 'auto',
      insetInlineEnd: '12px',
      zIndex: '4',
      display: 'inline-flex',
      justifyContent: 'flex-end',
      alignItems: 'center',
      gap: '4px',
      padding: '2px 4px',
      border: '1px solid #DCE3EC',
      borderRadius: '6px',
      backgroundColor: 'rgba(255, 255, 255, 0.96)',
      boxShadow: '0 2px 6px rgba(11, 18, 32, 0.08)',
      opacity: '0',
      pointerEvents: 'none',
      transition: 'opacity 0.11s ease',
    },
    '.cm-deletedChunk:hover .cm-chunkButtons': {
      opacity: '1',
      pointerEvents: 'auto',
    },
    '.cm-deletedChunk .cm-chunkButtons button': {
      margin: '0',
      borderRadius: '4px',
      fontFamily: 'var(--erj-font-body)',
      fontSize: '11px',
      fontWeight: '500',
      padding: '2px 7px',
      lineHeight: '1.35',
      cursor: 'pointer',
    },
    '.cm-deletedChunk .cm-chunkButtons button[name=accept]': {
      backgroundColor: 'transparent',
      color: '#065F46',
      border: 'none',
    },
    '.cm-deletedChunk .cm-chunkButtons button[name=accept]:hover': {
      backgroundColor: 'rgba(16, 185, 129, 0.12)',
    },
    '.cm-deletedChunk .cm-chunkButtons button[name=reject]': {
      backgroundColor: 'transparent',
      color: '#DC2626',
      border: 'none',
    },
    '.cm-deletedChunk .cm-chunkButtons button[name=reject]:hover': {
      backgroundColor: 'rgba(220, 38, 38, 0.10)',
    },
    '&.cm-editor.cm-merge-a .cm-changedText, &.cm-editor .cm-deletedChunk .cm-deletedText, .cm-deletedChunk del, .cm-deletedText': {
      textDecoration: 'none',
      background: 'rgba(220, 38, 38, 0.11)',
      backgroundImage: 'none',
      borderRadius: '4px',
    },
    'ins.cm-insertedLine, .cm-insertedLine': {
      textDecoration: 'none',
    },
    '.cm-changedLine': {
      textDecoration: 'none',
      backgroundColor: 'rgba(16, 185, 129, 0.075)',
      boxShadow: 'inset 3px 0 0 #10B981',
    },
    '&.cm-editor.cm-merge-b .cm-changedText, &.cm-merge-b .cm-changedText, .cm-changedText': {
      textDecoration: 'none',
      background: 'rgba(5, 150, 105, 0.12)',
      backgroundImage: 'none',
      borderRadius: '4px',
    },
    '.cm-collapsedLines': {
      backgroundColor: '#F7F9FC',
      color: '#64748B',
      borderTop: '1px solid rgba(15, 23, 42, 0.07)',
      borderBottom: '1px solid rgba(15, 23, 42, 0.07)',
      padding: '4px 16px',
      fontSize: '11.5px',
      cursor: 'pointer',
    },
    '.cm-merge-revert': {
      display: 'inline-flex',
      gap: '6px',
      padding: '4px 10px',
    },
    '.cm-merge-revert button': {
      borderRadius: '6px',
      border: '1px solid #DCE3EC',
      backgroundColor: '#FFFFFF',
      color: '#0B1220',
      fontFamily: 'var(--erj-font-body)',
      fontSize: '11px',
      fontWeight: '500',
      padding: '2px 9px',
      cursor: 'pointer',
      boxShadow: '0 1px 2px rgba(11, 18, 32, 0.04)',
    },
    '.cm-merge-revert button:hover': {
      borderColor: 'var(--erj-accent-border)',
      backgroundColor: 'var(--erj-accent-soft)',
      color: 'var(--erj-link-ink)',
    },
  },
  { dark: false },
)

export const erjCeramicHighlight = syntaxHighlighting(
  HighlightStyle.define([
    { tag: [tags.keyword, tags.modifier, tags.operatorKeyword], color: '#1D4ED8', fontWeight: '500' },
    { tag: [tags.string, tags.special(tags.string)], color: '#059669' },
    { tag: [tags.number, tags.bool, tags.atom], color: '#92400E' },
    { tag: [tags.typeName, tags.className, tags.namespace], color: '#0369A1' },
    { tag: [tags.function(tags.variableName), tags.propertyName], color: '#0F172A' },
    { tag: [tags.comment, tags.meta], color: '#64748B', fontStyle: 'normal' },
    { tag: [tags.tagName], color: '#1D4ED8' },
    { tag: [tags.attributeName], color: '#475569' },
  ]),
)

/**
 * 深曜石暗色 CodeMirror 6 编辑器主题（#070709 主代码面 + #0D0C11 行号井 + 3px 光学导轨 Diff）
 */
export const erjObsidianDarkEditorTheme = EditorView.theme(
  {
    '&': {
      height: '100%',
      maxHeight: '100%',
      backgroundColor: '#070709',
      color: '#F4F4F6',
      fontFamily: MONO_FONT_STACK,
      fontSize: '14px',
    },
    '.cm-scroller': {
      overflow: 'auto',
      lineHeight: '1.65',
      fontFamily: MONO_FONT_STACK,
    },
    '.cm-content': {
      padding: '10px 0 28px',
    },
    '.cm-line': {
      padding: '0 16px',
    },
    '.cm-gutters': {
      minWidth: '48px',
      paddingRight: '6px',
      backgroundColor: '#0D0C11',
      color: '#696872',
      borderRight: '1px solid rgba(255, 255, 255, 0.065)',
      fontVariantNumeric: 'tabular-nums',
    },
    '.cm-activeLineGutter': {
      backgroundColor: 'var(--erj-accent-soft)',
      color: 'var(--erj-link-ink)',
      fontWeight: '600',
    },
    '.cm-activeLine': {
      backgroundColor: 'rgba(255, 255, 255, 0.03)',
    },
    '.cm-jump-highlight-line': {
      backgroundColor: 'var(--erj-accent-soft)',
      boxShadow: 'inset 3px 0 0 var(--erj-link-ink)',
      transition: 'background-color 0.2s ease',
    },
    '.cm-cursor': {
      borderLeftColor: 'var(--erj-accent)',
      borderLeftWidth: '2px',
    },
    '&.cm-focused .cm-selectionBackground, ::selection': {
      backgroundColor: 'color-mix(in srgb, var(--erj-accent) 26%, transparent)',
    },
    '.cm-deletedChunk': {
      position: 'relative',
      backgroundColor: 'rgba(248, 113, 113, 0.09)',
      borderLeft: '3px solid #F87171',
      paddingLeft: '0',
      paddingTop: '0',
      paddingBottom: '2px',
    },
    '.cm-deletedChunk .cm-chunkButtons': {
      position: 'absolute',
      top: '3px',
      right: '12px',
      left: 'auto',
      insetInlineEnd: '12px',
      zIndex: '4',
      display: 'inline-flex',
      justifyContent: 'flex-end',
      alignItems: 'center',
      gap: '4px',
      padding: '2px 4px',
      border: '1px solid rgba(255, 255, 255, 0.14)',
      borderRadius: '6px',
      backgroundColor: 'rgba(22, 21, 27, 0.96)',
      boxShadow: '0 4px 14px rgba(0, 0, 0, 0.62)',
      opacity: '0',
      pointerEvents: 'none',
      transition: 'opacity 0.11s ease',
    },
    '.cm-deletedChunk:hover .cm-chunkButtons': {
      opacity: '1',
      pointerEvents: 'auto',
    },
    '.cm-deletedChunk .cm-chunkButtons button': {
      margin: '0',
      borderRadius: '4px',
      fontFamily: 'var(--erj-font-body)',
      fontSize: '11px',
      fontWeight: '500',
      padding: '2px 7px',
      lineHeight: '1.35',
      cursor: 'pointer',
    },
    '.cm-deletedChunk .cm-chunkButtons button[name=accept]': {
      backgroundColor: 'transparent',
      color: '#6EE7B7',
      border: 'none',
    },
    '.cm-deletedChunk .cm-chunkButtons button[name=accept]:hover': {
      backgroundColor: 'rgba(52, 211, 153, 0.16)',
    },
    '.cm-deletedChunk .cm-chunkButtons button[name=reject]': {
      backgroundColor: 'transparent',
      color: '#FCA5A5',
      border: 'none',
    },
    '.cm-deletedChunk .cm-chunkButtons button[name=reject]:hover': {
      backgroundColor: 'rgba(248, 113, 113, 0.16)',
    },
    '&.cm-editor.cm-merge-a .cm-changedText, &.cm-editor .cm-deletedChunk .cm-deletedText, .cm-deletedChunk del, .cm-deletedText': {
      textDecoration: 'none',
      background: 'rgba(248, 113, 113, 0.18)',
      backgroundImage: 'none',
      color: '#FFE4E6',
      borderRadius: '4px',
      padding: '0 1px',
    },
    'ins.cm-insertedLine, .cm-insertedLine': {
      textDecoration: 'none',
    },
    '.cm-changedLine': {
      textDecoration: 'none',
      backgroundColor: 'rgba(52, 211, 153, 0.085)',
      boxShadow: 'inset 3px 0 0 #34D399',
    },
    '&.cm-editor.cm-merge-b .cm-changedText, &.cm-merge-b .cm-changedText, .cm-changedText': {
      textDecoration: 'none',
      background: 'rgba(52, 211, 153, 0.14)',
      backgroundImage: 'none',
      color: '#F4F4F6',
      borderRadius: '4px',
      padding: '0 1px',
    },
    '.cm-collapsedLines': {
      backgroundColor: '#0D0C11',
      color: '#93929B',
      borderTop: '1px solid rgba(255, 255, 255, 0.065)',
      borderBottom: '1px solid rgba(255, 255, 255, 0.065)',
      padding: '4px 16px',
      fontSize: '11.5px',
      cursor: 'pointer',
    },
  },
  { dark: true },
)

export const erjObsidianDarkHighlight = syntaxHighlighting(
  HighlightStyle.define([
    { tag: [tags.keyword, tags.modifier, tags.operatorKeyword], color: '#7AA2F7', fontWeight: '500' },
    { tag: [tags.string, tags.special(tags.string)], color: '#73DACA' },
    { tag: [tags.number, tags.bool, tags.atom], color: '#E0AF68' },
    { tag: [tags.typeName, tags.className, tags.namespace], color: '#7DCFFF' },
    { tag: [tags.function(tags.variableName), tags.propertyName], color: '#F4F4F6' },
    { tag: [tags.comment, tags.meta], color: '#7A7985', fontStyle: 'normal' },
    { tag: [tags.tagName], color: '#7AA2F7' },
    { tag: [tags.attributeName], color: '#B4B2C2' },
  ]),
)

/**
 * 构造支持深浅双主题与动态字号的 CodeMirror 6 扩展组合（供 Compartment 热切换）
 */
export function buildEditorThemeExtension(isDark: boolean, fontSizePx: number): Extension {
  const fontOverride = EditorView.theme({
    '&, .cm-scroller, .cm-content': { fontSize: `${fontSizePx}px` },
  })
  return isDark
    ? [erjObsidianDarkEditorTheme, erjObsidianDarkHighlight, fontOverride]
    : [erjCeramicEditorTheme, erjCeramicHighlight, fontOverride]
}

/**
 * 按文件后缀动态解析 CodeMirror 6 语言扩展
 */
export function resolveLanguageExtension(filePath: string): Extension {
  const lower = filePath.toLowerCase()
  if (lower.endsWith('.ts')) return javascript({ typescript: true })
  if (lower.endsWith('.tsx')) return javascript({ typescript: true, jsx: true })
  if (lower.endsWith('.jsx')) return javascript({ jsx: true })
  if (lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.cjs')) {
    return javascript()
  }
  if (lower.endsWith('.vue')) return vue()
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return html()
  if (lower.endsWith('.css') || lower.endsWith('.scss')) return css()
  if (lower.endsWith('.json')) return json()
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return markdown()
  if (lower.endsWith('.py')) return python()
  return []
}
