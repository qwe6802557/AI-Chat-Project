import { resolveApiAssetUrl } from '@/utils/common'
import type { ToolCallItem } from '@/interface/chat'
import type {
  PresentationThemeId,
  PresentationVisualMode,
} from '@/interface/presentation'

export interface PresentationDeliveryItem {
  key: string
  status: 'success' | 'refunded' | 'failed'
  presentationId: string
  artifactId: string
  version: number
  title: string
  subtitle?: string
  theme?: PresentationThemeId
  themeLabel?: string
  accentColor?: string
  customAccentHex?: string
  visualMode?: PresentationVisualMode
  visualCount?: number
  infographicCount?: number
  hasBrandLogo?: boolean
  brandLogoId?: string
  brandName?: string
  slideCount?: number
  sizeBytes?: number
  fileName?: string
  downloadUrl?: string
  previewUrl?: string
  creditsCharged?: number
  freeActionLabel?: string
  creditsRefunded?: number
  errorMessage?: string
}

const previewHtmlCache = new Map<string, string>()

/**
 * 从实时流式 (tool.output) 或历史持久化 (tool.result.output) 中提取 PPT 交付记录
 */
export function extractPresentationDeliveries(
  toolCalls?: ToolCallItem[] | null,
): PresentationDeliveryItem[] {
  if (!toolCalls || toolCalls.length === 0) return []

  const items: PresentationDeliveryItem[] = []
  for (const tool of toolCalls) {
    if (tool.name !== 'generate_presentation') continue
    const rawOutput = (tool.output ?? tool.result?.output) as Record<string, unknown> | undefined
    const presentation = rawOutput?.presentation as Record<string, unknown> | undefined

    if (presentation && typeof presentation.presentationId === 'string') {
      items.push({
        key: tool.id || presentation.presentationId,
        status: 'success',
        presentationId: presentation.presentationId,
        artifactId:
          typeof presentation.artifactId === 'string'
            ? presentation.artifactId
            : presentation.presentationId,
        version: Number(presentation.version || 1),
        title: String(presentation.title || '演示文稿'),
        subtitle:
          typeof presentation.subtitle === 'string' ? presentation.subtitle : undefined,
        theme:
          typeof presentation.theme === 'string'
            ? (presentation.theme as PresentationThemeId)
            : undefined,
        themeLabel:
          typeof presentation.themeLabel === 'string' ? presentation.themeLabel : undefined,
        accentColor:
          typeof presentation.accentColor === 'string' ? presentation.accentColor : undefined,
        customAccentHex:
          typeof presentation.customAccentHex === 'string'
            ? presentation.customAccentHex
            : undefined,
        visualMode:
          presentation.visualMode === 'none' ||
          presentation.visualMode === 'editorial' ||
          presentation.visualMode === 'showcase'
            ? presentation.visualMode
            : undefined,
        visualCount:
          typeof presentation.visualCount === 'number' ? presentation.visualCount : undefined,
        infographicCount:
          typeof presentation.infographicCount === 'number'
            ? presentation.infographicCount
            : undefined,
        hasBrandLogo: Boolean(presentation.hasBrandLogo),
        brandLogoId:
          typeof presentation.brandLogoId === 'string' ? presentation.brandLogoId : undefined,
        brandName:
          typeof presentation.brandName === 'string' ? presentation.brandName : undefined,
        slideCount:
          typeof presentation.slideCount === 'number' ? presentation.slideCount : undefined,
        sizeBytes:
          typeof presentation.sizeBytes === 'number' ? presentation.sizeBytes : undefined,
        fileName:
          typeof presentation.fileName === 'string' ? presentation.fileName : undefined,
        downloadUrl:
          typeof presentation.downloadUrl === 'string' ? presentation.downloadUrl : undefined,
        previewUrl:
          typeof presentation.previewUrl === 'string' ? presentation.previewUrl : undefined,
        creditsCharged:
          typeof presentation.creditsCharged === 'number'
            ? presentation.creditsCharged
            : undefined,
      })
      continue
    }

    const isFailed =
      tool.status === 'failed' ||
      tool.status === 'error' ||
      tool.result?.status === 'error'
    if (isFailed) {
      const refunded =
        typeof rawOutput?.creditsRefunded === 'number' ? rawOutput.creditsRefunded : 0
      items.push({
        key: tool.id || `ppt-err-${items.length}`,
        status: refunded > 0 ? 'refunded' : 'failed',
        presentationId: '',
        artifactId: '',
        version: 1,
        title:
          typeof rawOutput?.title === 'string' && rawOutput.title
            ? rawOutput.title
            : '演示文稿生成未完成',
        creditsRefunded: refunded,
        errorMessage:
          tool.error ||
          (typeof tool.result?.error === 'string' ? tool.result.error : '') ||
          (typeof rawOutput?.reason === 'string' ? rawOutput.reason : '') ||
          '演示文稿渲染异常',
      })
    }
  }
  return items
}

/**
 * 拉取并缓存同源 16:9 演示文稿 HTML（用于右侧 ArtifactWorkspace 实时放映）
 */
export async function fetchPresentationPreviewHtml(previewUrl: string): Promise<string> {
  const resolved = resolveApiAssetUrl(previewUrl)
  const cached = previewHtmlCache.get(resolved)
  if (cached) return cached

  const res = await fetch(resolved)
  if (!res.ok) {
    throw new Error(`加载演示稿预览失败 (${res.status})`)
  }
  const html = await res.text()
  previewHtmlCache.set(resolved, html)
  return html
}
