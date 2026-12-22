import type { LocalFileCategory } from '../../electron/ipc/protocol'
import {
  createDraftFromPersistedFile,
  type DraftFileAttachment,
} from './file-attachment'
import {
  createDraftFromResolvedAttachment,
  normalizeImageMime,
  type DraftImageAttachment,
} from './image-attachment'

export const ERJ_MESSAGE_CLIP_ATTR = 'data-erj-message-clip'
export const ERJ_IMAGE_CLIP_ATTR = 'data-erj-img'
export const ERJ_FILE_CLIP_ATTR = 'data-erj-file'

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function dataUrlToBlob(dataUrl: string, fallbackMime = 'image/png'): Blob {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/i)
  const mime = match?.[1] || fallbackMime
  const b64 = (match?.[2] || '').trim()
  const binary = atob(b64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i)
  }
  return new Blob([bytes], { type: mime })
}

/**
 * Electron nativeImage.createFromDataURL 稳定支持 PNG/JPEG；WebP/GIF 先转 PNG 确保系统原生位图槽非空
 */
async function ensureNativeClipboardImageDataUrl(
  dataUrl: string,
  mimeType?: string,
): Promise<string> {
  const normalized = normalizeImageMime(mimeType)
  if (normalized === 'image/png' || normalized === 'image/jpeg') {
    return dataUrl
  }
  if (
    typeof window === 'undefined' ||
    typeof document === 'undefined' ||
    typeof Image === 'undefined' ||
    (typeof navigator !== 'undefined' && /HappyDOM|jsdom/i.test(navigator.userAgent))
  ) {
    return dataUrl
  }
  return await new Promise<string>((resolve) => {
    const img = new Image()
    let settled = false
    const finish = (value: string) => {
      if (settled) return
      settled = true
      resolve(value)
    }
    const timer = setTimeout(() => finish(dataUrl), 3000)
    img.onload = () => {
      clearTimeout(timer)
      if (img.naturalWidth <= 0 || img.naturalHeight <= 0) {
        finish(dataUrl)
        return
      }
      try {
        const canvas = document.createElement('canvas')
        canvas.width = img.naturalWidth
        canvas.height = img.naturalHeight
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          finish(dataUrl)
          return
        }
        ctx.drawImage(img, 0, 0)
        const pngUrl = canvas.toDataURL('image/png')
        finish(pngUrl.startsWith('data:image/png') ? pngUrl : dataUrl)
      } catch {
        finish(dataUrl)
      }
    }
    img.onerror = () => {
      clearTimeout(timer)
      finish(dataUrl)
    }
    img.src = dataUrl
  })
}

function decodeMetaAttr(raw: string | null): string {
  const trimmed = raw?.trim() || ''
  if (!trimmed) return ''
  try {
    return decodeURIComponent(trimmed)
  } catch {
    return trimmed
  }
}

/**
 * 构建包含结构化图片与文件元数据的富文本剪贴板 HTML（供 ERJ Code 无损多图/多文件粘贴与外部富文本编辑器共用）
 */
export function buildMessageClipboardHtml(
  text: string,
  images: DraftImageAttachment[],
  files: DraftFileAttachment[] = [],
): string {
  const parts: string[] = []
  for (const img of images) {
    if (!img.previewDataUrl.startsWith('data:image/')) continue
    const wsAttr = img.workspaceRelativePath
      ? ` data-workspace-path="${escapeHtml(encodeURIComponent(img.workspaceRelativePath))}"`
      : ''
    parts.push(
      `<img ${ERJ_IMAGE_CLIP_ATTR}="1" data-name="${escapeHtml(encodeURIComponent(img.name))}" data-mime="${escapeHtml(img.mimeType)}" data-width="${img.width}" data-height="${img.height}"${wsAttr} src="${escapeHtml(img.previewDataUrl)}" alt="${escapeHtml(img.name)}" />`,
    )
  }
  for (const file of files) {
    const attrs = [
      `${ERJ_FILE_CLIP_ATTR}="1"`,
      `data-name="${escapeHtml(encodeURIComponent(file.name))}"`,
      `data-ext="${escapeHtml(encodeURIComponent(file.ext))}"`,
      `data-mime="${escapeHtml(encodeURIComponent(file.mimeType || 'application/octet-stream'))}"`,
      `data-category="${escapeHtml(file.category)}"`,
      `data-size="${file.sizeBytes}"`,
      `data-summary="${escapeHtml(encodeURIComponent(file.summaryLabel || ''))}"`,
      `data-tokens="${file.estimatedTokens || 0}"`,
    ]
    if (file.existingSessionId) {
      attrs.push(`data-session-id="${escapeHtml(encodeURIComponent(file.existingSessionId))}"`)
    }
    if (file.existingWorkspaceRoot !== undefined) {
      attrs.push(
        `data-workspace-root="${escapeHtml(encodeURIComponent(file.existingWorkspaceRoot))}"`,
      )
    }
    if (file.existingAttachmentFileName) {
      attrs.push(
        `data-attachment-file="${escapeHtml(encodeURIComponent(file.existingAttachmentFileName))}"`,
      )
    }
    if (file.sourcePath) {
      attrs.push(`data-source-path="${escapeHtml(encodeURIComponent(file.sourcePath))}"`)
    }
    parts.push(`<span ${attrs.join(' ')}>${escapeHtml(file.name)}</span>`)
  }
  if (text.length > 0) {
    parts.push(`<p style="white-space:pre-wrap">${escapeHtml(text)}</p>`)
  }
  return `<div ${ERJ_MESSAGE_CLIP_ATTR}="1">${parts.join('')}</div>`
}

/**
 * 识别并提取 ERJ Code 复合复制写入的图片与文件附件清单；非本应用复合格式返回 null
 */
export function parseErjClipboardPayload(
  html: string,
): { images: DraftImageAttachment[]; files: DraftFileAttachment[] } | null {
  if (!html || !html.includes(ERJ_MESSAGE_CLIP_ATTR)) return null
  if (typeof DOMParser === 'undefined') return null
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const root = doc.querySelector(`[${ERJ_MESSAGE_CLIP_ATTR}="1"]`)
    if (!root) return null

    const imgEls = Array.from(root.querySelectorAll(`img[${ERJ_IMAGE_CLIP_ATTR}="1"]`))
    const restoredImages: DraftImageAttachment[] = []
    for (const el of imgEls) {
      const src = el.getAttribute('src')?.trim() || ''
      if (!src.startsWith('data:image/')) continue
      const name =
        decodeMetaAttr(el.getAttribute('data-name')) || `clipboard-${Date.now().toString(36)}.png`
      const mime = normalizeImageMime(el.getAttribute('data-mime'), name) || 'image/png'
      const width = Number.parseInt(el.getAttribute('data-width') || '0', 10) || 0
      const height = Number.parseInt(el.getAttribute('data-height') || '0', 10) || 0
      const workspaceRelativePath =
        decodeMetaAttr(el.getAttribute('data-workspace-path')) || undefined

      restoredImages.push(
        createDraftFromResolvedAttachment(
          {
            id: '',
            name,
            mimeType: mime,
            sizeBytes: 0,
            width,
            height,
            source: 'paste',
            workspaceRelativePath,
          },
          src,
          { regenerateId: true },
        ),
      )
    }

    const fileEls = Array.from(root.querySelectorAll(`[${ERJ_FILE_CLIP_ATTR}="1"]`))
    const restoredFiles: DraftFileAttachment[] = []
    for (const el of fileEls) {
      const name = decodeMetaAttr(el.getAttribute('data-name'))
      if (!name) continue
      const ext = decodeMetaAttr(el.getAttribute('data-ext')) || '.txt'
      const mimeType = decodeMetaAttr(el.getAttribute('data-mime')) || 'application/octet-stream'
      const category = (el.getAttribute('data-category')?.trim() || 'text') as LocalFileCategory
      const sizeBytes = Number.parseInt(el.getAttribute('data-size') || '0', 10) || 0
      const summaryLabel = decodeMetaAttr(el.getAttribute('data-summary')) || ''
      const estimatedTokens = Number.parseInt(el.getAttribute('data-tokens') || '0', 10) || 0
      const sessionId = decodeMetaAttr(el.getAttribute('data-session-id'))
      const workspaceRoot = decodeMetaAttr(el.getAttribute('data-workspace-root'))
      const attachmentFileName = decodeMetaAttr(el.getAttribute('data-attachment-file'))
      const sourcePath = decodeMetaAttr(el.getAttribute('data-source-path'))

      if (sessionId && attachmentFileName) {
        restoredFiles.push(
          createDraftFromPersistedFile(
            {
              id: '',
              name,
              ext,
              mimeType,
              category,
              sizeBytes,
              attachmentFileName,
              source: 'paste',
              summaryLabel,
              estimatedTokens,
            },
            { sessionId, workspaceRoot },
            { regenerateId: true },
          ),
        )
      } else if (sourcePath) {
        restoredFiles.push({
          id: `file_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
          name,
          ext,
          mimeType,
          category,
          sizeBytes,
          source: 'paste',
          sourcePath,
          summaryLabel,
          estimatedTokens,
          inspecting: false,
        })
      }
    }

    if (restoredImages.length === 0 && restoredFiles.length === 0) {
      return null
    }
    return { images: restoredImages, files: restoredFiles }
  } catch {
    return null
  }
}

/**
 * 识别并提取 ERJ Code 复合复制写入的 HTML 图片列表；非本应用复合格式返回 null
 */
export function parseErjClipboardHtml(html: string): DraftImageAttachment[] | null {
  const payload = parseErjClipboardPayload(html)
  if (!payload || payload.images.length === 0) return null
  return payload.images
}

/**
 * 将用户消息（纯文 / 图片 / 通用文件 / 混合）以多格式复合方式写入系统剪贴板
 */
export async function writeMessageToClipboard(params: {
  text: string
  images?: DraftImageAttachment[]
  files?: DraftFileAttachment[]
}): Promise<{ hasText: boolean; imageCount: number; fileCount: number }> {
  const text = params.text || ''
  const images = (params.images || []).filter((img) =>
    img.previewDataUrl.startsWith('data:image/'),
  )
  const files = params.files || []
  const hasText = text.length > 0

  if (images.length === 0 && files.length === 0) {
    if (!hasText) {
      throw new Error('没有可复制的消息内容')
    }
    if (typeof window !== 'undefined' && window.erjCodeAPI?.writeRichClipboard) {
      const ok = await window.erjCodeAPI.writeRichClipboard({ text })
      if (ok) return { hasText: true, imageCount: 0, fileCount: 0 }
    }
    await navigator.clipboard.writeText(text)
    return { hasText: true, imageCount: 0, fileCount: 0 }
  }

  const html = buildMessageClipboardHtml(text, images, files)
  const fallbackPlain =
    hasText
      ? text
      : files.map((f) => `[文件: ${f.name}]`).join(' ')
  const firstNativeUrl =
    images.length > 0
      ? await ensureNativeClipboardImageDataUrl(images[0].previewDataUrl, images[0].mimeType)
      : undefined

  if (typeof window !== 'undefined' && window.erjCodeAPI?.writeRichClipboard) {
    const ok = await window.erjCodeAPI.writeRichClipboard({
      ...(fallbackPlain ? { text: fallbackPlain } : {}),
      html,
      ...(firstNativeUrl ? { imageDataUrl: firstNativeUrl } : {}),
    })
    if (ok) {
      return { hasText, imageCount: images.length, fileCount: files.length }
    }
  }

  if (
    typeof ClipboardItem !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.clipboard?.write === 'function'
  ) {
    const items: Record<string, Blob> = {
      'text/html': new Blob([html], { type: 'text/html' }),
    }
    if (images.length > 0) {
      const pngDataUrl = await ensureNativeClipboardImageDataUrl(
        images[0].previewDataUrl,
        'image/webp',
      )
      items['image/png'] = dataUrlToBlob(pngDataUrl, 'image/png')
    }
    if (fallbackPlain) {
      items['text/plain'] = new Blob([fallbackPlain], { type: 'text/plain' })
    }
    await navigator.clipboard.write([new ClipboardItem(items)])
    return { hasText, imageCount: images.length, fileCount: files.length }
  }

  if (fallbackPlain) {
    await navigator.clipboard.writeText(fallbackPlain)
    return { hasText: true, imageCount: 0, fileCount: 0 }
  }
  throw new Error('当前环境不支持复制附件到剪贴板')
}

/**
 * 将单张图片以纯净原生位图写入系统剪贴板（不附带文字，适配微信/QQ/设计工具直接出图）
 */
export async function writeSingleImageToClipboard(
  dataUrl: string,
  mimeType?: string,
): Promise<void> {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) {
    throw new Error('图片数据无效，无法复制')
  }
  const nativeUrl = await ensureNativeClipboardImageDataUrl(dataUrl, mimeType)

  if (typeof window !== 'undefined' && window.erjCodeAPI?.writeRichClipboard) {
    const ok = await window.erjCodeAPI.writeRichClipboard({
      imageDataUrl: nativeUrl,
    })
    if (ok) return
  }

  if (
    typeof ClipboardItem !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.clipboard?.write === 'function'
  ) {
    const pngUrl = await ensureNativeClipboardImageDataUrl(dataUrl, 'image/webp')
    await navigator.clipboard.write([
      new ClipboardItem({ 'image/png': dataUrlToBlob(pngUrl, 'image/png') }),
    ])
    return
  }

  throw new Error('当前环境不支持复制图片')
}
