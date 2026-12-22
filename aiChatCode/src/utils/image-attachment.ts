import type {
  LocalImageAttachmentInput,
  LocalImageAttachmentMeta,
  LocalImageAttachmentSource,
  LocalImageMimeType,
  WorkspaceImageFilePayload,
} from '../../electron/ipc/protocol'

export const MAX_IMAGES_PER_TURN = 4
export const MAX_IMAGE_EDGE_PX = 1920
/** PNG 截图在 700KB 以内且分辨率合规时直接无损保留，保障代码与报错小字像素锐度 */
export const PNG_PASSTHROUGH_MAX_BYTES = 700 * 1024
export const MAX_SINGLE_IMAGE_BYTES = 1.1 * 1024 * 1024
export const MAX_TOTAL_IMAGES_BASE64_CHARS = Math.floor(3.2 * 1024 * 1024)

const WORKSPACE_IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif)$/i

export interface DraftImageAttachment extends LocalImageAttachmentInput {
  previewDataUrl: string
}

/**
 * 判断工作区相对路径是否为支持视觉挂载的图片文件
 */
export function isWorkspaceImagePath(relativePath: string): boolean {
  return WORKSPACE_IMAGE_EXT_RE.test(relativePath.trim())
}

/**
 * 格式化字节体积为紧凑等宽展示文案（如 218 KB / 1.04 MB）
 */
export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${Math.round(bytes)} B`
  const kb = bytes / 1024
  if (kb < 1024) return `${Math.round(kb)} KB`
  return `${(kb / 1024).toFixed(2)} MB`
}

/**
 * 归一化图片 MIME 类型，非支持格式返回 null
 */
export function normalizeImageMime(
  rawMime?: string | null,
  fileName?: string,
): LocalImageMimeType | null {
  const mime = (rawMime || '').trim().toLowerCase()
  if (mime === 'image/png') return 'image/png'
  if (mime === 'image/jpeg' || mime === 'image/jpg') return 'image/jpeg'
  if (mime === 'image/webp') return 'image/webp'
  if (mime === 'image/gif') return 'image/gif'

  const lowerName = (fileName || '').trim().toLowerCase()
  if (lowerName.endsWith('.png')) return 'image/png'
  if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) return 'image/jpeg'
  if (lowerName.endsWith('.webp')) return 'image/webp'
  if (lowerName.endsWith('.gif')) return 'image/gif'
  return null
}

function createImageId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `img_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`
  }
  return `img_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result)
      else reject(new Error('无法读取图片内容'))
    }
    reader.onerror = () => reject(new Error('读取图片数据失败'))
    reader.readAsDataURL(blob)
  })
}

function parseDataUrlParts(dataUrl: string): {
  mimeType: LocalImageMimeType
  dataBase64: string
  sizeBytes: number
} {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/i)
  const mimeType = normalizeImageMime(match?.[1]) || 'image/png'
  const dataBase64 = (match?.[2] || '').trim()
  const padding = dataBase64.endsWith('==') ? 2 : dataBase64.endsWith('=') ? 1 : 0
  const sizeBytes = Math.max(0, Math.floor((dataBase64.length * 3) / 4) - padding)
  return { mimeType, dataBase64, sizeBytes }
}

/**
 * 轻量解析 PNG / GIF / JPEG / WebP 原始二进制头宽高（毫秒级零 DOM 解码）
 */
function readImageDimensionsFromBytes(
  bytes: Uint8Array,
  mimeType: LocalImageMimeType,
): { width: number; height: number } | null {
  if (mimeType === 'image/png' && bytes.length >= 24) {
    // PNG signature: 89 50 4E 47 0D 0A 1A 0A, IHDR width/height at offset 16..23
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      return { width: view.getUint32(16, false), height: view.getUint32(20, false) }
    }
  }
  if (mimeType === 'image/gif' && bytes.length >= 10) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    return { width: view.getUint16(6, true), height: view.getUint16(8, true) }
  }
  if (mimeType === 'image/jpeg' && bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) break
      const marker = bytes[offset + 1]
      const segmentLength = (bytes[offset + 2] << 8) | bytes[offset + 3]
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        const height = (bytes[offset + 5] << 8) | bytes[offset + 6]
        const width = (bytes[offset + 7] << 8) | bytes[offset + 8]
        return { width, height }
      }
      if (segmentLength < 2) break
      offset += 2 + segmentLength
    }
  }
  return null
}

function loadImageDimensions(
  dataUrl: string,
): Promise<{ image: HTMLImageElement; width: number; height: number } | null> {
  if (
    typeof window === 'undefined' ||
    typeof Image === 'undefined' ||
    (typeof navigator !== 'undefined' && /HappyDOM|jsdom/i.test(navigator.userAgent))
  ) {
    return Promise.resolve(null)
  }
  return new Promise((resolve) => {
    const img = new Image()
    let settled = false
    const finish = (val: { image: HTMLImageElement; width: number; height: number } | null) => {
      if (settled) return
      settled = true
      resolve(val)
    }
    const timer = setTimeout(() => finish(null), 4000)
    img.onload = () => {
      clearTimeout(timer)
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        finish({ image: img, width: img.naturalWidth, height: img.naturalHeight })
      } else {
        finish(null)
      }
    }
    img.onerror = () => {
      clearTimeout(timer)
      finish(null)
    }
    img.src = dataUrl
  })
}

function encodeCanvasBestQuality(
  img: HTMLImageElement,
  targetWidth: number,
  targetHeight: number,
  preferredMime: LocalImageMimeType,
): string | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = targetWidth
  canvas.height = targetHeight
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, 0, 0, targetWidth, targetHeight)

  // PNG 小分辨率高保真优先尝试 PNG，超限后渐进切至高画质 WebP / JPEG 保障文字清晰
  const attempts: Array<{ mime: string; quality?: number }> =
    preferredMime === 'image/png'
      ? [
          { mime: 'image/png' },
          { mime: 'image/webp', quality: 0.9 },
          { mime: 'image/webp', quality: 0.82 },
          { mime: 'image/webp', quality: 0.72 },
          { mime: 'image/jpeg', quality: 0.86 },
          { mime: 'image/jpeg', quality: 0.76 },
        ]
      : [
          { mime: 'image/webp', quality: 0.9 },
          { mime: 'image/webp', quality: 0.82 },
          { mime: 'image/jpeg', quality: 0.86 },
          { mime: 'image/jpeg', quality: 0.76 },
          { mime: 'image/jpeg', quality: 0.66 },
        ]

  let smallestDataUrl: string | null = null
  for (const attempt of attempts) {
    try {
      const candidate =
        attempt.quality !== undefined
          ? canvas.toDataURL(attempt.mime, attempt.quality)
          : canvas.toDataURL(attempt.mime)
      if (!candidate.startsWith('data:image/')) continue
      const parsed = parseDataUrlParts(candidate)
      if (!smallestDataUrl || candidate.length < smallestDataUrl.length) {
        smallestDataUrl = candidate
      }
      if (parsed.sizeBytes <= MAX_SINGLE_IMAGE_BYTES) {
        return candidate
      }
    } catch {
      // 某些运行环境可能不支持 webp 编码，继续尝试下一候选
    }
  }

  return smallestDataUrl
}

/**
 * 校验待发送草稿图片列表张数与总 Base64 体积上限
 */
export function validateDraftImageQuota(
  existing: DraftImageAttachment[],
  incoming?: DraftImageAttachment,
): { ok: true } | { ok: false; reason: string } {
  const nextList = incoming ? [...existing, incoming] : existing
  if (nextList.length > MAX_IMAGES_PER_TURN) {
    return {
      ok: false,
      reason: `单轮最多附带 ${MAX_IMAGES_PER_TURN} 张图片`,
    }
  }
  const totalBase64Chars = nextList.reduce(
    (sum, item) => sum + item.dataBase64.length,
    0,
  )
  if (totalBase64Chars > MAX_TOTAL_IMAGES_BASE64_CHARS) {
    return {
      ok: false,
      reason: '当前图片总体积超过 3.2MB 限额，请移除部分图片后重试',
    }
  }
  return { ok: true }
}

/**
 * 将本地 File/Blob 处理为符合网关体积与代码截图清晰度要求的草稿图片附件
 */
export async function processImageBlobToAttachment(
  blob: Blob,
  options: {
    name?: string
    source: LocalImageAttachmentSource
    workspaceRelativePath?: string
  },
): Promise<DraftImageAttachment> {
  const safeName =
    options.name?.trim() ||
    (blob instanceof File && blob.name ? blob.name : `screenshot-${Date.now().toString(36)}.png`)
  const mimeType = normalizeImageMime(blob.type, safeName)
  if (!mimeType) {
    throw new Error(`不支持的图片格式（${safeName}），仅支持 PNG、JPEG、WebP 或 GIF`)
  }
  if (blob.size <= 0) {
    throw new Error(`图片文件为空（${safeName}）`)
  }
  if (blob.size > 20 * 1024 * 1024) {
    throw new Error(`原图超过 20MB（${safeName}），请先裁剪或压缩`)
  }

  const rawDataUrl = await blobToDataUrl(blob)
  const rawParsed = parseDataUrlParts(rawDataUrl)
  const rawBytes = new Uint8Array(await blob.arrayBuffer())
  const headerDims = readImageDimensionsFromBytes(rawBytes, mimeType)

  let finalDataUrl = rawDataUrl
  let width = headerDims?.width ?? 0
  let height = headerDims?.height ?? 0

  const headerMaxEdge = headerDims ? Math.max(headerDims.width, headerDims.height) : 0
  const fastPassthroughPng =
    Boolean(headerDims) &&
    mimeType === 'image/png' &&
    headerMaxEdge <= MAX_IMAGE_EDGE_PX &&
    rawParsed.sizeBytes <= PNG_PASSTHROUGH_MAX_BYTES
  const fastPassthroughOther =
    Boolean(headerDims) &&
    mimeType !== 'image/png' &&
    headerMaxEdge <= MAX_IMAGE_EDGE_PX &&
    rawParsed.sizeBytes <= MAX_SINGLE_IMAGE_BYTES

  if (!fastPassthroughPng && !fastPassthroughOther) {
    const loaded = await loadImageDimensions(rawDataUrl)
    if (loaded) {
      width = loaded.width
      height = loaded.height
      const maxEdge = Math.max(loaded.width, loaded.height)
      const needsResize = maxEdge > MAX_IMAGE_EDGE_PX
      const canPassthroughPng =
        mimeType === 'image/png' && !needsResize && rawParsed.sizeBytes <= PNG_PASSTHROUGH_MAX_BYTES
      const canPassthroughOther =
        mimeType !== 'image/png' && !needsResize && rawParsed.sizeBytes <= MAX_SINGLE_IMAGE_BYTES

      if (!canPassthroughPng && !canPassthroughOther) {
        const scale = needsResize ? MAX_IMAGE_EDGE_PX / maxEdge : 1
        width = Math.max(1, Math.round(loaded.width * scale))
        height = Math.max(1, Math.round(loaded.height * scale))
        const encoded = encodeCanvasBestQuality(loaded.image, width, height, mimeType)
        if (encoded) {
          finalDataUrl = encoded
        }
      }
    }
  }

  const finalParsed = parseDataUrlParts(finalDataUrl)
  if (finalParsed.sizeBytes > MAX_SINGLE_IMAGE_BYTES) {
    throw new Error(
      `图片「${safeName}」压缩后仍为 ${formatByteSize(finalParsed.sizeBytes)}，超出单张 1.1MB 限额`,
    )
  }

  return {
    id: createImageId(),
    name: safeName,
    mimeType: finalParsed.mimeType,
    dataBase64: finalParsed.dataBase64,
    sizeBytes: finalParsed.sizeBytes,
    width,
    height,
    source: options.source,
    ...(options.workspaceRelativePath
      ? { workspaceRelativePath: options.workspaceRelativePath }
      : {}),
    previewDataUrl: finalDataUrl,
  }
}

/**
 * 将工作区读取到的原始图片载荷接入同一套高保真压缩与校验管线
 */
export async function processWorkspaceImagePayload(
  payload: WorkspaceImageFilePayload,
): Promise<DraftImageAttachment> {
  const binaryStr = atob(payload.dataBase64)
  const bytes = new Uint8Array(binaryStr.length)
  for (let i = 0; i < binaryStr.length; i += 1) {
    bytes[i] = binaryStr.charCodeAt(i)
  }
  const blob = new Blob([bytes], { type: payload.mimeType })
  return processImageBlobToAttachment(blob, {
    name: payload.name,
    source: 'workspace',
    workspaceRelativePath: payload.relativePath,
  })
}

/**
 * 基于已落盘附件元数据与 dataUrl 构建输入舱可编辑草稿对象（撤回、编辑、剪贴板共用）
 */
export function createDraftFromResolvedAttachment(
  meta: Pick<
    LocalImageAttachmentMeta,
    'id' | 'name' | 'mimeType' | 'sizeBytes' | 'width' | 'height' | 'source' | 'workspaceRelativePath'
  >,
  dataUrl: string,
  options?: { regenerateId?: boolean },
): DraftImageAttachment {
  const parsed = parseDataUrlParts(dataUrl)
  const resolvedMime = normalizeImageMime(meta.mimeType, meta.name) || parsed.mimeType
  return {
    id: options?.regenerateId ? createImageId() : meta.id || createImageId(),
    name: meta.name || `image-${Date.now().toString(36)}.png`,
    mimeType: resolvedMime,
    dataBase64: parsed.dataBase64,
    sizeBytes: meta.sizeBytes > 0 ? meta.sizeBytes : parsed.sizeBytes,
    width: meta.width || 0,
    height: meta.height || 0,
    source: meta.source || 'paste',
    ...(meta.workspaceRelativePath
      ? { workspaceRelativePath: meta.workspaceRelativePath }
      : {}),
    previewDataUrl: dataUrl,
  }
}

/**
 * 剥离仅前端预览用的字段，生成发送至 Runtime IPC 的纯图片输入载荷
 */
export function toRuntimeImageInput(
  item: DraftImageAttachment,
): LocalImageAttachmentInput {
  return {
    id: item.id,
    name: item.name,
    mimeType: item.mimeType,
    dataBase64: item.dataBase64,
    sizeBytes: item.sizeBytes,
    width: item.width,
    height: item.height,
    source: item.source,
    ...(item.workspaceRelativePath
      ? { workspaceRelativePath: item.workspaceRelativePath }
      : {}),
  }
}
