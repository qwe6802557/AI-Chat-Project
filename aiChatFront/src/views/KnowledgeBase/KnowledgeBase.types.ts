import type { KnowledgeDocumentItem } from '@/interface/knowledge'

/** 知识库上传区支持的文档与视觉文件格式标签 */
export const SUPPORTED_KB_FORMATS = [
  'PDF',
  'DOCX',
  'MD',
  'TXT',
  'PNG',
  'JPG',
  'WEBP',
] as const

/** 窄视口下中栏与右栏切换页签类型 */
export type KnowledgeBaseTab = 'documents' | 'test'

/** 新建知识库表单状态 */
export interface CreateKnowledgeBaseForm {
  name: string
  description: string
}

/** 格式化文档文件体积显示 */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** 判断文档是否为多模态图片类文件 */
export function isImageDoc(doc: KnowledgeDocumentItem): boolean {
  return ['png', 'jpg', 'jpeg', 'webp'].includes((doc.fileType || '').toLowerCase())
}

/** 将后端文档解析阶段与进度映射为用户可读状态文案 */
export function getDocumentStatusText(doc: KnowledgeDocumentItem): string {
  if (doc.status === 'completed') return '已完成'
  if (doc.status === 'failed') return '失败'
  const pct = Math.min(100, Math.max(0, doc.progress ?? 0))
  switch (doc.stage) {
    case 'parsing':
      return `提取内容 ${pct}%`
    case 'vision_extracting':
      if (doc.totalVisuals) {
        return `视觉解析 ${doc.processedVisuals ?? 0}/${doc.totalVisuals} (${pct}%)`
      }
      return `视觉解析 ${pct}%`
    case 'chunking':
      return `语义切片 ${pct}%`
    case 'embedding':
      if (doc.totalChunks) {
        return `向量化 ${doc.processedChunks ?? 0}/${doc.totalChunks} (${pct}%)`
      }
      return `向量化 ${pct}%`
    case 'saving':
      return `写入索引 ${pct}%`
    case 'queued':
    default:
      return doc.status === 'processing' ? `解析中 ${pct}%` : '排队中'
  }
}

/** 安全提取错误文案，避免 catch any */
export function getKbErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message
  if (typeof err === 'object' && err !== null && 'message' in err) {
    const msg = (err as { message?: unknown }).message
    if (typeof msg === 'string' && msg) return msg
  }
  return fallback
}
