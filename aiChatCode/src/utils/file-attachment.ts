import type {
  DraftFileInspectionResult,
  LocalFileAttachmentInput,
  LocalFileAttachmentMeta,
  LocalFileAttachmentSource,
  LocalFileCategory,
} from '../../electron/ipc/protocol'
import { formatByteSize, isWorkspaceImagePath, normalizeImageMime } from './image-attachment'

export const MAX_FILES_PER_TURN = 6
export const MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024
const MAX_IN_MEMORY_FALLBACK_BYTES = 8 * 1024 * 1024

export const UNIVERSAL_FILE_ACCEPT = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  '.xlsx',
  '.xls',
  '.csv',
  '.tsv',
  '.pdf',
  '.docx',
  '.pptx',
  '.txt',
  '.md',
  '.markdown',
  '.json',
  '.jsonl',
  '.yaml',
  '.yml',
  '.xml',
  '.toml',
  '.ini',
  '.env',
  '.sql',
  '.log',
  '.html',
  '.htm',
  '.css',
  '.scss',
  '.js',
  '.jsx',
  '.ts',
  '.tsx',
  '.vue',
  '.py',
  '.java',
  '.go',
  '.rs',
  '.c',
  '.cpp',
  '.h',
  '.sh',
  '.ps1',
].join(',')

const SPREADSHEET_EXTS = new Set(['.xlsx', '.xls', '.csv', '.tsv'])
const DATA_EXTS = new Set([
  '.json',
  '.jsonl',
  '.yaml',
  '.yml',
  '.xml',
  '.toml',
  '.ini',
  '.env',
  '.sql',
  '.conf',
  '.cfg',
  '.properties',
])
const TEXT_EXTS = new Set(['.txt', '.md', '.markdown', '.log', '.rst', '.rtf'])
const CODE_EXTS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.vue',
  '.svelte',
  '.html',
  '.htm',
  '.css',
  '.scss',
  '.less',
  '.py',
  '.java',
  '.kt',
  '.go',
  '.rs',
  '.c',
  '.cpp',
  '.cc',
  '.h',
  '.hpp',
  '.cs',
  '.php',
  '.rb',
  '.swift',
  '.sh',
  '.bash',
  '.zsh',
  '.bat',
  '.cmd',
  '.ps1',
  '.graphql',
  '.prisma',
  '.proto',
  '.dockerfile',
])

const BLOCKED_BINARY_EXTS = new Set([
  '.exe',
  '.dll',
  '.so',
  '.dylib',
  '.msi',
  '.dmg',
  '.iso',
  '.bin',
  '.zip',
  '.rar',
  '.7z',
  '.tar',
  '.gz',
  '.bz2',
  '.xz',
  '.mp3',
  '.wav',
  '.flac',
  '.aac',
  '.ogg',
  '.mp4',
  '.mov',
  '.avi',
  '.mkv',
  '.webm',
  '.wmv',
  '.psd',
  '.ai',
  '.sketch',
  '.fig',
  '.ttf',
  '.otf',
  '.woff',
  '.woff2',
  '.ico',
  '.class',
  '.jar',
  '.pyc',
  '.wasm',
])

export interface DraftFileAttachment extends LocalFileAttachmentInput {
  ext: string
  category: LocalFileCategory
  sizeBytes: number
  summaryLabel: string
  sheetNames?: string[]
  pageCount?: number
  lineCount?: number
  encoding?: string
  estimatedTokens: number
  inspecting?: boolean
  parseError?: string
}

function createFileAttachmentId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `file_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`
  }
  return `file_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

export function extractFileExtension(fileName: string): string {
  const base = fileName.trim().split(/[\\/]/).pop() || ''
  const dotIdx = base.lastIndexOf('.')
  if (dotIdx <= 0) return ''
  return base.slice(dotIdx).toLowerCase()
}

export function extractFileBaseName(filePathOrName: string): string {
  return filePathOrName.trim().split(/[\\/]/).pop() || filePathOrName.trim()
}

export function classifyClientFileCategory(fileName: string): LocalFileCategory {
  const ext = extractFileExtension(fileName)
  if (SPREADSHEET_EXTS.has(ext)) return 'spreadsheet'
  if (ext === '.pdf') return 'pdf'
  if (ext === '.docx') return 'word'
  if (ext === '.pptx') return 'presentation'
  if (DATA_EXTS.has(ext)) return 'data'
  if (TEXT_EXTS.has(ext)) return 'text'
  if (CODE_EXTS.has(ext)) return 'code'
  return 'text'
}

export function validateSupportedDocumentName(
  fileName: string,
): { supported: true; ext: string; category: LocalFileCategory } | { supported: false; reason: string } {
  const ext = extractFileExtension(fileName)
  if (ext === '.doc' || ext === '.ppt') {
    return {
      supported: false,
      reason: `暂不支持旧版二进制 ${ext}，请另存为 ${ext}x 后上传`,
    }
  }
  if (BLOCKED_BINARY_EXTS.has(ext)) {
    return {
      supported: false,
      reason: `暂不支持 ${ext} 类型的可执行、媒体或压缩包文件`,
    }
  }
  return {
    supported: true,
    ext: ext || '.txt',
    category: classifyClientFileCategory(fileName),
  }
}

export function resolveNativeFilePath(file: File): string {
  const api = typeof window !== 'undefined' ? window.erjCodeAPI : undefined
  if (api?.getPathForFile) {
    const resolved = api.getPathForFile(file)
    if (resolved?.trim()) return resolved.trim()
  }
  const legacyPath = (file as File & { path?: string }).path
  return typeof legacyPath === 'string' ? legacyPath.trim() : ''
}

/**
 * 将混合输入文件列表分流为图片通道与通用文档/文本通道
 */
export function partitionIncomingFiles(files: File[]): {
  imageFiles: File[]
  documentFiles: File[]
  rejected: Array<{ name: string; reason: string }>
} {
  const imageFiles: File[] = []
  const documentFiles: File[] = []
  const rejected: Array<{ name: string; reason: string }> = []

  for (const file of files) {
    if (normalizeImageMime(file.type, file.name) || isWorkspaceImagePath(file.name)) {
      imageFiles.push(file)
      continue
    }
    const check = validateSupportedDocumentName(file.name)
    if (!check.supported) {
      rejected.push({ name: file.name, reason: check.reason })
      continue
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      rejected.push({
        name: file.name,
        reason: `超过单文件 20 MB 上限（${formatByteSize(file.size)}）`,
      })
      continue
    }
    documentFiles.push(file)
  }

  return { imageFiles, documentFiles, rejected }
}

/**
 * 将原生文件选择框返回的路径列表分流为图片路径与通用文档路径
 */
export function partitionIncomingPaths(paths: string[]): {
  imagePaths: string[]
  documentPaths: string[]
  rejected: Array<{ name: string; reason: string }>
} {
  const imagePaths: string[] = []
  const documentPaths: string[] = []
  const rejected: Array<{ name: string; reason: string }> = []

  for (const rawPath of paths) {
    const name = extractFileBaseName(rawPath)
    if (isWorkspaceImagePath(name)) {
      imagePaths.push(rawPath)
      continue
    }
    const check = validateSupportedDocumentName(name)
    if (!check.supported) {
      rejected.push({ name, reason: check.reason })
      continue
    }
    documentPaths.push(rawPath)
  }

  return { imagePaths, documentPaths, rejected }
}

export function validateDraftFileQuota(
  existing: DraftFileAttachment[],
  incomingCount = 1,
): { ok: true } | { ok: false; reason: string } {
  if (existing.length + incomingCount > MAX_FILES_PER_TURN) {
    return {
      ok: false,
      reason: `单轮最多附带 ${MAX_FILES_PER_TURN} 个文件`,
    }
  }
  return { ok: true }
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('无法读取文件内容'))
        return
      }
      const commaIdx = reader.result.indexOf(',')
      resolve(commaIdx >= 0 ? reader.result.slice(commaIdx + 1) : reader.result)
    }
    reader.onerror = () => reject(new Error(`读取文件 ${file.name} 失败`))
    reader.readAsDataURL(file)
  })
}

/**
 * 由浏览器 File 对象构造输入舱草稿（桌面端优先通过 sourcePath 零拷贝传递，避免大文件 Base64 卡顿）
 */
export async function buildDraftFileFromBrowserFile(
  file: File,
  source: LocalFileAttachmentSource,
): Promise<DraftFileAttachment> {
  const check = validateSupportedDocumentName(file.name)
  if (!check.supported) {
    throw new Error(check.reason)
  }
  if (file.size <= 0) {
    throw new Error(`文件「${file.name}」内容为空`)
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    throw new Error(`文件「${file.name}」超过单文件 20 MB 上限`)
  }

  const nativePath = resolveNativeFilePath(file)
  let dataBase64: string | undefined
  if (!nativePath) {
    if (file.size > MAX_IN_MEMORY_FALLBACK_BYTES) {
      throw new Error(`纯内存读取限制 8 MB 以内，请在桌面端拖放本地文件「${file.name}」`)
    }
    dataBase64 = await readFileAsBase64(file)
  }

  return {
    id: createFileAttachmentId(),
    name: file.name,
    ext: check.ext,
    mimeType: file.type || 'application/octet-stream',
    category: check.category,
    sizeBytes: file.size,
    source,
    ...(nativePath ? { sourcePath: nativePath } : {}),
    ...(dataBase64 ? { dataBase64 } : {}),
    summaryLabel: formatByteSize(file.size),
    estimatedTokens: Math.max(1, Math.min(9000, Math.ceil(file.size / 4))),
    inspecting: true,
  }
}

export function buildDraftFileFromNativePath(
  filePath: string,
  source: LocalFileAttachmentSource,
): DraftFileAttachment {
  const name = extractFileBaseName(filePath)
  const check = validateSupportedDocumentName(name)
  if (!check.supported) {
    throw new Error(check.reason)
  }
  return {
    id: createFileAttachmentId(),
    name,
    ext: check.ext,
    mimeType: 'application/octet-stream',
    category: check.category,
    sizeBytes: 0,
    source,
    sourcePath: filePath,
    summaryLabel: '解析中...',
    estimatedTokens: 0,
    inspecting: true,
  }
}

export function mergeInspectionIntoDraft(
  draft: DraftFileAttachment,
  inspected: DraftFileInspectionResult,
): DraftFileAttachment {
  return {
    ...draft,
    name: inspected.name || draft.name,
    ext: inspected.ext,
    mimeType: inspected.mimeType,
    category: inspected.category,
    sizeBytes: inspected.sizeBytes,
    summaryLabel: inspected.summaryLabel,
    sheetNames: inspected.sheetNames,
    pageCount: inspected.pageCount,
    lineCount: inspected.lineCount,
    encoding: inspected.encoding,
    estimatedTokens: inspected.estimatedTokens,
    inspecting: false,
    parseError: inspected.parseError,
  }
}

/**
 * 基于历史消息已落盘文件元数据创建可编辑草稿（用于撤回、行内编辑与跨会话复合粘贴）
 */
export function createDraftFromPersistedFile(
  meta: LocalFileAttachmentMeta,
  sessionContext: { sessionId: string; workspaceRoot: string },
  options?: { regenerateId?: boolean },
): DraftFileAttachment {
  return {
    id: options?.regenerateId ? createFileAttachmentId() : meta.id || createFileAttachmentId(),
    name: meta.name,
    ext: meta.ext || extractFileExtension(meta.name) || '.txt',
    mimeType: meta.mimeType,
    category: meta.category,
    sizeBytes: meta.sizeBytes,
    source: meta.source || 'picker',
    ...(meta.workspaceRelativePath
      ? { workspaceRelativePath: meta.workspaceRelativePath }
      : {}),
    existingSessionId: sessionContext.sessionId,
    existingWorkspaceRoot: sessionContext.workspaceRoot,
    existingAttachmentFileName: meta.attachmentFileName,
    summaryLabel: meta.summaryLabel || formatByteSize(meta.sizeBytes),
    sheetNames: meta.sheetNames,
    pageCount: meta.pageCount,
    lineCount: meta.lineCount,
    encoding: meta.encoding,
    estimatedTokens: meta.estimatedTokens ?? 0,
    inspecting: false,
    parseError: meta.parseError,
  }
}

export function toRuntimeFileInput(item: DraftFileAttachment): LocalFileAttachmentInput {
  return {
    id: item.id,
    name: item.name,
    mimeType: item.mimeType,
    sizeBytes: item.sizeBytes,
    source: item.source,
    ...(item.sourcePath ? { sourcePath: item.sourcePath } : {}),
    ...(item.dataBase64 ? { dataBase64: item.dataBase64 } : {}),
    ...(item.workspaceRelativePath
      ? { workspaceRelativePath: item.workspaceRelativePath }
      : {}),
    ...(item.existingSessionId ? { existingSessionId: item.existingSessionId } : {}),
    ...(item.existingWorkspaceRoot !== undefined
      ? { existingWorkspaceRoot: item.existingWorkspaceRoot }
      : {}),
    ...(item.existingAttachmentFileName
      ? { existingAttachmentFileName: item.existingAttachmentFileName }
      : {}),
  }
}
