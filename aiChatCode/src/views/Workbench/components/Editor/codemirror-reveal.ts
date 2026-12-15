import { StateEffect, StateField, type Extension } from '@codemirror/state'
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view'

export interface CodeMirrorRevealRequest {
  line: number
  endLine?: number
  column?: number
  seq: number
}

interface FlashLineRange {
  fromLine: number
  toLine: number
}

const setJumpFlashEffect = StateEffect.define<FlashLineRange | null>()
const jumpLineMark = Decoration.line({ class: 'cm-jump-highlight-line' })

/**
 * CodeMirror 6 行定位闪烁高亮扩展（供代码编辑器与 Diff 审阅器复用）
 */
export function createJumpHighlightExtension(): Extension {
  return StateField.define<DecorationSet>({
    create() {
      return Decoration.none
    },
    update(decorations, tr) {
      let next = decorations.map(tr.changes)
      for (const eff of tr.effects) {
        if (eff.is(setJumpFlashEffect)) {
          if (!eff.value) {
            next = Decoration.none
          } else {
            const totalLines = tr.state.doc.lines
            const start = Math.min(Math.max(1, eff.value.fromLine), totalLines)
            const end = Math.min(Math.max(start, eff.value.toLine), totalLines)
            const ranges = []
            for (let ln = start; ln <= end; ln += 1) {
              ranges.push(jumpLineMark.range(tr.state.doc.line(ln).from))
            }
            next = Decoration.set(ranges, true)
          }
        }
      }
      return next
    },
    provide: (field) => EditorView.decorations.from(field),
  })
}

/**
 * 滚动并定位光标至目标行，同时施加短暂的行高亮提示（1.8 秒后自动淡出清除）
 */
export function revealEditorLocation(
  view: EditorView,
  target: CodeMirrorRevealRequest,
  flashDurationMs = 1800,
): () => void {
  const totalLines = view.state.doc.lines
  const lineNum = Math.min(Math.max(1, Math.floor(target.line)), totalLines)
  const endLineNum = target.endLine
    ? Math.min(Math.max(lineNum, Math.floor(target.endLine)), totalLines)
    : lineNum
  const lineInfo = view.state.doc.line(lineNum)
  const colOffset =
    target.column && target.column > 1
      ? Math.min(Math.floor(target.column) - 1, lineInfo.length)
      : 0
  const anchor = lineInfo.from + colOffset

  view.dispatch({
    selection: { anchor },
    effects: [
      EditorView.scrollIntoView(anchor, { y: 'center' }),
      setJumpFlashEffect.of({ fromLine: lineNum, toLine: endLineNum }),
    ],
  })
  view.focus()

  let rafId = 0
  if (typeof requestAnimationFrame === 'function') {
    rafId = requestAnimationFrame(() => {
      if (anchor <= view.state.doc.length) {
        view.dispatch({
          effects: EditorView.scrollIntoView(anchor, { y: 'center' }),
        })
      }
    })
  }

  const timer = setTimeout(() => {
    view.dispatch({
      effects: setJumpFlashEffect.of(null),
    })
  }, flashDurationMs)

  return () => {
    if (rafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafId)
    }
    clearTimeout(timer)
  }
}
