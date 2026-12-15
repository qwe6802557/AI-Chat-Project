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
 * 瑞士光学微立体陶瓷风 CodeMirror 6 编辑器主题（无暗黑大色块、无纯黑）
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
      minWidth: '46px',
      paddingRight: '4px',
      backgroundColor: '#F8FAFC',
      color: '#94A3B8',
      borderRight: '1px solid #E2E8F0',
      fontVariantNumeric: 'tabular-nums',
    },
    '.cm-activeLineGutter': {
      backgroundColor: '#EFF6FF',
      color: '#2563EB',
      fontWeight: '600',
    },
    '.cm-activeLine': {
      backgroundColor: 'rgba(37, 99, 235, 0.04)',
    },
    '.cm-jump-highlight-line': {
      backgroundColor: 'rgba(37, 99, 235, 0.14)',
      boxShadow: 'inset 3px 0 0 #2563EB',
      transition: 'background-color 0.25s ease',
    },
    '.cm-cursor': {
      borderLeftColor: '#2563EB',
      borderLeftWidth: '2px',
    },
    '&.cm-focused .cm-selectionBackground, ::selection': {
      backgroundColor: 'rgba(37, 99, 235, 0.14)',
    },
    '.cm-deletedChunk': {
      position: 'relative',
      backgroundColor: 'rgba(244, 63, 94, 0.06)',
      borderLeft: '3px solid #FB7185',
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
      border: '1px solid #E2E8F0',
      borderRadius: '6px',
      backgroundColor: 'rgba(255, 255, 255, 0.94)',
      opacity: '0',
      pointerEvents: 'none',
      transition: 'opacity 0.12s ease',
    },
    '.cm-deletedChunk:hover .cm-chunkButtons': {
      opacity: '1',
      pointerEvents: 'auto',
    },
    '.cm-deletedChunk .cm-chunkButtons button': {
      margin: '0',
      borderRadius: '5px',
      fontFamily: 'var(--erj-font-body)',
      fontSize: '11px',
      fontWeight: '500',
      padding: '1px 7px',
      lineHeight: '1.4',
      cursor: 'pointer',
    },
    '.cm-deletedChunk .cm-chunkButtons button[name=accept]': {
      backgroundColor: 'transparent',
      color: '#065F46',
      border: 'none',
    },
    '.cm-deletedChunk .cm-chunkButtons button[name=accept]:hover': {
      backgroundColor: '#ECFDF5',
    },
    '.cm-deletedChunk .cm-chunkButtons button[name=reject]': {
      backgroundColor: 'transparent',
      color: '#DC2626',
      border: 'none',
    },
    '.cm-deletedChunk .cm-chunkButtons button[name=reject]:hover': {
      backgroundColor: '#FEF2F2',
    },
    '&.cm-editor.cm-merge-a .cm-changedText, &.cm-editor .cm-deletedChunk .cm-deletedText, .cm-deletedChunk del, .cm-deletedText': {
      textDecoration: 'none',
      background: 'rgba(220, 38, 38, 0.12)',
      backgroundImage: 'none',
      borderRadius: '3px',
    },
    'ins.cm-insertedLine, .cm-insertedLine, .cm-changedLine': {
      textDecoration: 'none',
      backgroundColor: 'rgba(16, 185, 129, 0.07)',
      boxShadow: 'inset 3px 0 0 #10B981',
    },
    '&.cm-editor.cm-merge-b .cm-changedText, &.cm-merge-b .cm-changedText, .cm-changedText': {
      textDecoration: 'none',
      background: 'rgba(5, 150, 105, 0.16)',
      backgroundImage: 'none',
      borderRadius: '3px',
    },
    '.cm-collapsedLines': {
      backgroundColor: '#F8FAFC',
      color: '#64748B',
      borderTop: '1px solid #E2E8F0',
      borderBottom: '1px solid #E2E8F0',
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
      border: '1px solid #CBD5E1',
      backgroundColor: '#FFFFFF',
      color: '#0B1220',
      fontFamily: "var(--erj-font-body)",
      fontSize: '11px',
      fontWeight: '500',
      padding: '2px 9px',
      cursor: 'pointer',
      boxShadow: '0 1px 2px rgba(15, 23, 42, 0.05)',
    },
    '.cm-merge-revert button:hover': {
      borderColor: '#BFDBFE',
      backgroundColor: '#EFF6FF',
      color: '#2563EB',
    },
  },
  { dark: false },
)

export const erjCeramicHighlight = syntaxHighlighting(
  HighlightStyle.define([
    { tag: [tags.keyword, tags.modifier, tags.operatorKeyword], color: '#2F75C3', fontWeight: '500' },
    { tag: [tags.string, tags.special(tags.string)], color: '#059669' },
    { tag: [tags.number, tags.bool, tags.atom], color: '#D97706' },
    { tag: [tags.typeName, tags.className, tags.namespace], color: '#0284C7' },
    { tag: [tags.function(tags.variableName), tags.propertyName], color: '#1E293B' },
    { tag: [tags.comment, tags.meta], color: '#94A3B8', fontStyle: 'normal' },
    { tag: [tags.tagName], color: '#2F75C3' },
    { tag: [tags.attributeName], color: '#475569' },
  ]),
)

/**
 * ERJ Code V2 光学曜石深色 CodeMirror 6 编辑器主题（#0D0F14 悬浮代码岛 + 3px 左侧柔和光学导轨 Diff）
 */
export const erjObsidianDarkEditorTheme = EditorView.theme(
  {
    '&': {
      height: '100%',
      maxHeight: '100%',
      backgroundColor: '#070708',
      color: '#E4E4E7',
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
      minWidth: '46px',
      paddingRight: '4px',
      backgroundColor: '#070708',
      color: '#52525B',
      borderRight: '1px solid rgba(255, 255, 255, 0.06)',
      fontVariantNumeric: 'tabular-nums',
    },
    '.cm-activeLineGutter': {
      backgroundColor: 'rgba(47, 113, 227, 0.14)',
      color: '#60A5FA',
      fontWeight: '600',
    },
    '.cm-activeLine': {
      backgroundColor: 'rgba(47, 113, 227, 0.08)',
    },
    '.cm-jump-highlight-line': {
      backgroundColor: 'rgba(96, 165, 250, 0.2)',
      boxShadow: 'inset 3px 0 0 #60A5FA',
      transition: 'background-color 0.25s ease',
    },
    '.cm-cursor': {
      borderLeftColor: '#2F71E3',
      borderLeftWidth: '2px',
    },
    '&.cm-focused .cm-selectionBackground, ::selection': {
      backgroundColor: 'rgba(47, 113, 227, 0.28)',
    },
    '.cm-deletedChunk': {
      position: 'relative',
      backgroundColor: 'rgba(244, 63, 94, 0.08)',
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
      border: '1px solid rgba(255, 255, 255, 0.1)',
      borderRadius: '6px',
      backgroundColor: 'rgba(18, 18, 22, 0.94)',
      opacity: '0',
      pointerEvents: 'none',
      transition: 'opacity 0.12s ease',
    },
    '.cm-deletedChunk:hover .cm-chunkButtons': {
      opacity: '1',
      pointerEvents: 'auto',
    },
    '.cm-deletedChunk .cm-chunkButtons button': {
      margin: '0',
      borderRadius: '5px',
      fontFamily: 'var(--erj-font-body)',
      fontSize: '11px',
      fontWeight: '500',
      padding: '1px 7px',
      lineHeight: '1.4',
      cursor: 'pointer',
    },
    '.cm-deletedChunk .cm-chunkButtons button[name=accept]': {
      backgroundColor: 'transparent',
      color: '#6EE7B7',
      border: 'none',
    },
    '.cm-deletedChunk .cm-chunkButtons button[name=accept]:hover': {
      backgroundColor: 'rgba(16, 185, 129, 0.18)',
    },
    '.cm-deletedChunk .cm-chunkButtons button[name=reject]': {
      backgroundColor: 'transparent',
      color: '#FDA4AF',
      border: 'none',
    },
    '.cm-deletedChunk .cm-chunkButtons button[name=reject]:hover': {
      backgroundColor: 'rgba(244, 63, 94, 0.18)',
    },
    '&.cm-editor.cm-merge-a .cm-changedText, &.cm-editor .cm-deletedChunk .cm-deletedText, .cm-deletedChunk del, .cm-deletedText': {
      textDecoration: 'none',
      background: 'rgba(244, 63, 94, 0.26)',
      backgroundImage: 'none',
      color: '#FFE4E6',
      borderRadius: '3px',
      padding: '0 1px',
    },
    'ins.cm-insertedLine, .cm-insertedLine, .cm-changedLine': {
      textDecoration: 'none',
      backgroundColor: 'rgba(16, 185, 129, 0.08)',
      boxShadow: 'inset 3px 0 0 #10B981',
    },
    '&.cm-editor.cm-merge-b .cm-changedText, &.cm-merge-b .cm-changedText, .cm-changedText': {
      textDecoration: 'none',
      background: 'rgba(16, 185, 129, 0.24)',
      backgroundImage: 'none',
      color: '#ECFDF5',
      borderRadius: '3px',
      padding: '0 1px',
    },
    '.cm-collapsedLines': {
      backgroundColor: '#0B0D12',
      color: '#8E8E93',
      borderTop: '1px solid #1E222B',
      borderBottom: '1px solid #1E222B',
      padding: '4px 16px',
      fontSize: '11.5px',
      cursor: 'pointer',
    },
  },
  { dark: true },
)

export const erjObsidianDarkHighlight = syntaxHighlighting(
  HighlightStyle.define([
    { tag: [tags.keyword, tags.modifier, tags.operatorKeyword], color: '#60A5FA', fontWeight: '500' },
    { tag: [tags.string, tags.special(tags.string)], color: '#34D399' },
    { tag: [tags.number, tags.bool, tags.atom], color: '#FBBF24' },
    { tag: [tags.typeName, tags.className, tags.namespace], color: '#38BDF8' },
    { tag: [tags.function(tags.variableName), tags.propertyName], color: '#F4F4F5' },
    { tag: [tags.comment, tags.meta], color: '#8A909E', fontStyle: 'normal' },
    { tag: [tags.tagName], color: '#60A5FA' },
    { tag: [tags.attributeName], color: '#A1A1AA' },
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
