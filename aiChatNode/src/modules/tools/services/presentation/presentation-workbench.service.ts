import { Injectable, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { FilesService } from '../../../files/files.service';
import type { EditPresentationSlidesDto } from '../../dto/edit-presentation-slides.dto';
import type { RethemePresentationDto } from '../../dto/retheme-presentation.dto';
import type { PresentationBrandKit } from '../../types/presentation.types';
import { PresentationRendererService } from '../presentation-renderer.service';
import {
  PRESENTATION_THEMES,
  resolveThemePalette,
} from '../presentation-themes';
import { PresentationBrandService } from './presentation-brand.service';
import {
  buildSavedPresentationSummary,
  renderAndSavePresentationVersion,
  requirePresentationUserId,
} from './presentation-workbench.helper';
import {
  hasStructuredSlideContent,
  mergeEditedPresentationSpec,
  SLIDE_LAYOUT_LABELS,
} from './spec-normalizer';

/**
 * PPT 演示文稿工作台应用服务
 * 收敛主题查询、列表管理、0 积分在线文案微调与一键换肤重渲染逻辑
 */
@Injectable()
export class PresentationWorkbenchService {
  constructor(
    private readonly filesService: FilesService,
    private readonly presentationRendererService: PresentationRendererService,
    @Optional()
    private readonly presentationBrandService?: PresentationBrandService,
  ) {}

  /** 获取后端内置 PPT 引擎主题色板元数据 */
  listPresentationThemes() {
    return Object.values(PRESENTATION_THEMES).map((theme) => ({
      id: theme.id,
      label: theme.label,
      description: theme.description,
      canvasBg: theme.canvasBg,
      surfaceBg: theme.surfaceBg,
      accent: theme.accent,
      coverBg: theme.coverBg,
      coverAccent: theme.coverAccent,
      isDark: theme.isDark,
    }));
  }

  /** 获取当前用户已生成的 PPT 演示文稿列表 */
  async listPresentations(userId?: string, limitRaw?: string) {
    const uid = requirePresentationUserId(userId);
    const parsedLimit = limitRaw ? Number(limitRaw) : 50;
    const limit = Number.isFinite(parsedLimit) ? parsedLimit : 50;
    const rawItems = await this.filesService.listGeneratedPresentations(
      uid,
      limit,
    );
    const items = rawItems.map((item) => {
      const theme = resolveThemePalette(item.theme, item.customAccentHex);
      return {
        presentationId: item.presentationId,
        artifactId: item.artifactId || item.presentationId,
        version: item.version || 1,
        title: item.title,
        subtitle: item.subtitle,
        theme: item.theme,
        themeLabel: theme.label,
        accentColor: theme.accent,
        ...(item.customAccentHex
          ? { customAccentHex: item.customAccentHex }
          : {}),
        slideCount: item.slideCount,
        sizeBytes: item.sizeBytes,
        fileName: item.fileName,
        downloadUrl: item.downloadUrl,
        previewUrl: item.previewUrl,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
      };
    });
    return {
      items,
      total: items.length,
    };
  }

  /** 删除当前用户指定的演示文稿 */
  async deletePresentation(id: string, userId?: string) {
    const uid = requirePresentationUserId(userId);
    return this.filesService.deleteGeneratedPresentation(id, uid);
  }

  /** 获取整套 PPT 全部页面的轻量编辑数据 */
  async getPresentationEditorData(id: string, userId?: string) {
    const uid = requirePresentationUserId(userId);
    const loaded = await this.filesService.loadGeneratedPresentationSpec(
      id,
      uid,
    );
    const theme = resolveThemePalette(
      loaded.spec.theme,
      loaded.spec.customAccentHex,
    );

    return {
      presentationId: loaded.meta.presentationId,
      artifactId: loaded.meta.artifactId || loaded.meta.presentationId,
      version: loaded.meta.version || 1,
      title: loaded.spec.title,
      subtitle: loaded.spec.subtitle || '',
      theme: loaded.spec.theme,
      themeLabel: theme.label,
      totalSlides: loaded.spec.slides.length,
      slides: loaded.spec.slides.map((slide, slideIndex) => ({
        slideIndex,
        layout: slide.layout,
        layoutLabel: SLIDE_LAYOUT_LABELS[slide.layout] || slide.layout,
        kicker: slide.kicker || '',
        title: slide.title,
        subtitle: slide.subtitle || '',
        bullets: slide.bullets ? [...slide.bullets] : [],
        takeaway: slide.takeaway || '',
        sourceNote: slide.sourceNote || '',
        quoteAuthor: slide.quoteAuthor || '',
        visualCaption: slide.visualCaption || '',
        speakerNotes: slide.speakerNotes || '',
        hasVisual: Boolean(slide.visualAsset?.assetPath),
        hasStructuredData: hasStructuredSlideContent(slide),
      })),
    };
  }

  /** 0 积分多页在线文案/演讲词微调与调序删页 */
  async editPresentationSlides(
    id: string,
    dto: EditPresentationSlidesDto,
    userId?: string,
  ) {
    const uid = requirePresentationUserId(userId);
    const loaded = await this.filesService.loadGeneratedPresentationSpec(
      id,
      uid,
    );
    const updatedSpec = mergeEditedPresentationSpec(loaded.spec, {
      title: dto.title,
      subtitle: dto.subtitle,
      slides: dto.slides,
    });

    const presentationId = `ppt_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const saved = await renderAndSavePresentationVersion(
      {
        filesService: this.filesService,
        presentationRendererService: this.presentationRendererService,
      },
      {
        userId: uid,
        sessionId: loaded.meta.sessionId,
        artifactId: loaded.meta.artifactId || loaded.meta.presentationId,
        version: (loaded.meta.version || 1) + 1,
        presentationId,
        spec: updatedSpec,
      },
    );

    const presentation = buildSavedPresentationSummary(saved, updatedSpec, 0);
    return {
      presentation,
      message: `已保存页面文案与讲稿微调（v${presentation.version}，共 ${presentation.slideCount} 页，消耗 0 积分）`,
    };
  }

  /** 免费毫秒级一键换肤重渲染（同步支持加印或撤除企业品牌 Logo） */
  async rethemePresentation(
    id: string,
    dto: RethemePresentationDto,
    userId?: string,
  ) {
    const uid = requirePresentationUserId(userId);
    const loaded = await this.filesService.loadGeneratedPresentationSpec(
      id,
      uid,
    );

    let updateBrandKit: PresentationBrandKit | null | undefined = undefined;
    if (dto.brandLogoId !== undefined || dto.brandName !== undefined) {
      const nextLogoId =
        dto.brandLogoId !== undefined
          ? dto.brandLogoId
          : (loaded.spec.brandKit?.logoId ?? null);
      const nextBrandName =
        dto.brandName !== undefined
          ? dto.brandName
          : (loaded.spec.brandKit?.brandName ?? null);

      const resolved = this.presentationBrandService
        ? await this.presentationBrandService.resolveBrandKitForUser(uid, {
            brandLogoId: nextLogoId,
            brandName: nextBrandName,
          })
        : nextBrandName
          ? { brandName: nextBrandName.trim().slice(0, 32) }
          : undefined;
      updateBrandKit = resolved ?? null;
    }

    const updatedSpec = this.presentationRendererService.applyPatch(
      loaded.spec,
      {
        updateTheme: dto.theme,
        ...(dto.customAccentHex !== undefined
          ? { updateCustomAccentHex: dto.customAccentHex }
          : {}),
        ...(updateBrandKit !== undefined ? { updateBrandKit } : {}),
      },
    );

    const presentationId = `ppt_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const saved = await renderAndSavePresentationVersion(
      {
        filesService: this.filesService,
        presentationRendererService: this.presentationRendererService,
      },
      {
        userId: uid,
        sessionId: loaded.meta.sessionId,
        artifactId: loaded.meta.artifactId || loaded.meta.presentationId,
        version: (loaded.meta.version || 1) + 1,
        presentationId,
        spec: updatedSpec,
      },
    );

    const theme = resolveThemePalette(
      updatedSpec.theme,
      updatedSpec.customAccentHex,
    );
    const presentation = buildSavedPresentationSummary(saved, updatedSpec, 0);

    return {
      presentation,
      message: `已免费切换为「${theme.label}」（v${presentation.version}，消耗 0 积分）`,
    };
  }
}
