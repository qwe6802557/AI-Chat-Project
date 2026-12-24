import { UnauthorizedException } from '@nestjs/common';
import type {
  FilesService,
  GeneratedPresentationMeta,
} from '../../../files/files.service';
import type { PresentationSpec } from '../../types/presentation.types';
import type { PresentationRendererService } from '../presentation-renderer.service';
import { resolveThemePalette } from '../presentation-themes';
import { countInfographicSlides } from './spec-normalizer';

/** 已落盘演示文稿返回元数据 */
export interface SavedPresentationPayload {
  meta: GeneratedPresentationMeta;
  downloadUrl: string;
  previewUrl: string;
}

/** 统一校验当前请求是否携带已登录用户 ID */
export function requirePresentationUserId(userId?: string): string {
  if (!userId) {
    throw new UnauthorizedException('缺少用户身份信息');
  }
  return userId;
}

/** 构建新版本演示文稿摘要，供编辑/重绘/换肤服务共用 */
export function buildSavedPresentationSummary(
  saved: SavedPresentationPayload,
  spec: PresentationSpec,
  creditsCharged: number,
) {
  const theme = resolveThemePalette(spec.theme, spec.customAccentHex);
  const visualCount = spec.slides.filter((s) =>
    Boolean(s.visualAsset?.assetPath),
  ).length;
  const infographicCount = countInfographicSlides(spec.slides);

  return {
    presentationId: saved.meta.presentationId,
    artifactId: saved.meta.artifactId,
    version: saved.meta.version,
    title: saved.meta.title,
    subtitle: saved.meta.subtitle,
    theme: saved.meta.theme,
    themeLabel: theme.label,
    accentColor: theme.accent,
    ...(spec.customAccentHex ? { customAccentHex: spec.customAccentHex } : {}),
    ...(spec.visualMode ? { visualMode: spec.visualMode } : {}),
    visualCount,
    infographicCount,
    hasBrandLogo: Boolean(spec.brandKit?.logoAssetPath),
    ...(spec.brandKit?.logoId ? { brandLogoId: spec.brandKit.logoId } : {}),
    ...(spec.brandKit?.brandName ? { brandName: spec.brandKit.brandName } : {}),
    slideCount: saved.meta.slideCount,
    sizeBytes: saved.meta.sizeBytes,
    fileName: saved.meta.fileName,
    downloadUrl: saved.downloadUrl,
    previewUrl: saved.previewUrl,
    creditsCharged,
    createdAt: saved.meta.createdAt,
  };
}

/** 并行重渲染 PPTX 与 HTML 预览并落盘新版本 */
export async function renderAndSavePresentationVersion(
  deps: {
    filesService: FilesService;
    presentationRendererService: PresentationRendererService;
  },
  params: {
    userId: string;
    sessionId?: string | null;
    artifactId: string;
    version: number;
    presentationId: string;
    spec: PresentationSpec;
  },
): Promise<SavedPresentationPayload> {
  const [pptxBuffer, previewHtml] = await Promise.all([
    deps.presentationRendererService.renderPptxBuffer(params.spec),
    Promise.resolve(
      deps.presentationRendererService.renderPreviewHtml(params.spec),
    ),
  ]);

  return deps.filesService.saveGeneratedPresentation({
    presentationId: params.presentationId,
    artifactId: params.artifactId,
    userId: params.userId,
    sessionId: params.sessionId ?? undefined,
    spec: params.spec,
    pptxBuffer,
    previewHtml,
    version: params.version,
  });
}
