import path from 'node:path';

export type AttachmentCategory = 'image' | 'pdf' | 'document';

export interface UploadedImageResult {
  id: string;
  url: string;
  name: string;
  mime: string;
  sizeBytes: number;
  width?: number | null;
  height?: number | null;
  category: AttachmentCategory;
  charCount?: number | null;
  extractedText?: string | null;
  truncated?: boolean;
}

export type AllowedImageMimeType =
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp'
  | 'image/gif'
  | 'image/bmp';

export type UploadFileKind = 'image' | 'pdf' | 'docx' | 'spreadsheet' | 'text';

export interface UserSpreadsheetAttachmentRecord {
  id: string;
  originalName: string;
  storageMime: string;
  absolutePath: string;
  sizeBytes: number;
  createdAt: Date;
}

export interface GeneratedPresentationMeta {
  presentationId: string;
  artifactId: string;
  userId: string;
  sessionId?: string | null;
  title: string;
  subtitle?: string;
  theme: string;
  customAccentHex?: string;
  slideCount: number;
  sizeBytes: number;
  fileName: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/** 附件上传与解析统一限制常量 */
export const FILE_LIMITS = {
  MAX_FILES: 6,
  MAX_FILE_SIZE_BYTES: 10 * 1024 * 1024,
  MAX_IMAGE_DIMENSION: 2048,
  MAX_EXTRACTED_TEXT_CHARS: 30000,
  TRUNCATE_HEAD_CHARS: 24000,
  TRUNCATE_TAIL_CHARS: 6000,
  ORPHAN_ATTACHMENT_TTL_MS: 24 * 60 * 60 * 1000,
  ORPHAN_CLEANUP_INTERVAL_MS: 60 * 60 * 1000,
  ORPHAN_CLEANUP_BATCH_SIZE: 100,
} as const;

export const ALLOWED_SPREADSHEET_EXTENSIONS = ['.xlsx', '.xls'] as const;

export const ALLOWED_SPREADSHEET_MIME_TYPES = [
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
] as const;

export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/bmp',
] as const;

export const ALLOWED_TEXT_EXTENSIONS = [
  '.txt',
  '.md',
  '.markdown',
  '.csv',
  '.json',
  '.xml',
  '.yaml',
  '.yml',
  '.log',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.vue',
  '.py',
  '.dart',
  '.java',
  '.go',
  '.rs',
  '.c',
  '.cpp',
  '.h',
  '.sql',
  '.sh',
  '.html',
  '.css',
  '.scss',
] as const;

export const ALLOWED_DOCUMENT_EXTENSIONS = [
  '.pdf',
  '.docx',
  ...ALLOWED_SPREADSHEET_EXTENSIONS,
  ...ALLOWED_TEXT_EXTENSIONS,
] as const;

/** 判定上传文件的语义类别（拒绝 .env 等敏感密钥文件） */
export function resolveUploadFileKind(
  mimetype: string,
  originalName: string,
): UploadFileKind | null {
  const normalizedMime = (mimetype || '').toLowerCase().trim();
  const baseName = path.basename(originalName || '').toLowerCase();
  const ext = path.extname(originalName || '').toLowerCase();

  if (/^\.env(\..+)?$/i.test(baseName) || ext === '.env') {
    return null;
  }

  if (
    (ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(normalizedMime)
  ) {
    return 'image';
  }

  if (ext === '.pdf' || normalizedMime === 'application/pdf') {
    return 'pdf';
  }

  if (
    ext === '.docx' ||
    normalizedMime ===
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return 'docx';
  }

  if (
    (ALLOWED_SPREADSHEET_EXTENSIONS as readonly string[]).includes(ext) ||
    (ALLOWED_SPREADSHEET_MIME_TYPES as readonly string[]).includes(
      normalizedMime,
    )
  ) {
    return 'spreadsheet';
  }

  if (
    (ALLOWED_TEXT_EXTENSIONS as readonly string[]).includes(ext) ||
    normalizedMime.startsWith('text/') ||
    normalizedMime === 'application/json' ||
    normalizedMime === 'application/xml' ||
    normalizedMime === 'application/javascript' ||
    normalizedMime === 'application/typescript'
  ) {
    return 'text';
  }

  return null;
}

/** 判定文件是否属于允许上传的类型 */
export function isSupportedUploadFile(
  mimetype: string,
  originalName: string,
): boolean {
  return resolveUploadFileKind(mimetype, originalName) !== null;
}

/** 映射存储 MIME 与扩展名到前端展示附件分类 */
export function resolveAttachmentCategory(
  storageMime: string,
  originalName?: string,
): AttachmentCategory {
  const mime = (storageMime || '').toLowerCase();
  const ext = path.extname(originalName || '').toLowerCase();
  if (mime.startsWith('image/')) return 'image';
  if (mime === 'application/pdf' || ext === '.pdf') return 'pdf';
  return 'document';
}

/** 类型守卫：判定 MIME 是否属于允许处理的图片类型 */
export function isAllowedImageMimeType(
  mime: string,
): mime is AllowedImageMimeType {
  return (ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(mime);
}

/** 修复 multipart 上传场景下的 Latin-1 中文文件名乱码 */
export function normalizeOriginalFilename(rawName: string): string {
  if (!rawName) return 'unnamed';
  const isLatin1Range = [...rawName].every(
    (ch) => (ch.codePointAt(0) ?? 0) <= 0xff,
  );
  if (!isLatin1Range) return rawName;

  const decoded = Buffer.from(rawName, 'latin1').toString('utf8');
  if (!decoded.includes('\ufffd') && decoded !== rawName) {
    return decoded;
  }
  return rawName;
}
