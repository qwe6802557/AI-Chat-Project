import type {
  HighlightSpan,
  KnowledgeChunkItem,
  KnowledgeDocumentItem,
} from '@/interface/knowledge'

/** 切片上下文抽屉工作模式：邻接窗预览或全文治理 */
export type ChunkContextDrawerMode = 'context' | 'document'

/** ChunkContextDrawer 组件入参 */
export interface ChunkContextDrawerProps {
  open: boolean
  mode: ChunkContextDrawerMode
  chunkId?: string | null
  document?: KnowledgeDocumentItem | null
  highlights?: HighlightSpan[]
  searchQuery?: string
}

/** 文档治理模式下的文档元信息摘要 */
export interface DocTargetSummary {
  id: string
  title: string
  chunkCount: number
  charCount: number
}

/** 抽屉向父组件发出的事件回调 */
export interface ChunkContextDrawerCallbacks {
  onUpdateOpen: (val: boolean) => void
  onChunkUpdated: () => void
}

/** 判断切片是否处于参与召回的启用状态 */
export function isChunkEnabled(chunk: KnowledgeChunkItem): boolean {
  return chunk.isEnabled !== false
}

/** 安全提取异常消息，避免使用 any */
export function getChunkErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message
  if (typeof err === 'object' && err !== null && 'message' in err) {
    const msg = (err as { message?: unknown }).message
    if (typeof msg === 'string' && msg) return msg
  }
  return fallback
}
