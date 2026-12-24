import {
  BadRequestException,
  Injectable,
  Logger,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { CreditsService } from '../../../credits/credits.service';
import {
  CreditBusinessType,
  DEFAULT_PPT_REVISUAL_CREDIT_COST,
} from '../../../credits/types/credits.types';
import {
  FilesService,
  type GeneratedPresentationMeta,
} from '../../../files/files.service';
import type { EditPresentationSlidesDto } from '../../dto/edit-presentation-slides.dto';
import type { RethemePresentationDto } from '../../dto/retheme-presentation.dto';
import type { RevisualPresentationDto } from '../../dto/revisual-presentation.dto';
import type {
  PresentationBrandKit,
  PresentationSpec,
} from '../../types/presentation.types';
import { PresentationRendererService } from '../presentation-renderer.service';
import {
  PRESENTATION_THEMES,
  resolveThemePalette,
} from '../presentation-themes';
import {
  loadBrandLogoDataUriSync,
  PresentationBrandService,
} from './presentation-brand.service';
import {
  isVisualEligibleSlideLayout,
  loadVisualDataUriMapSync,
  PresentationVisualService,
  resolveSingleSlideSlotSpec,
} from './presentation-visual.service';
import {
  countInfographicSlides,
  hasStructuredSlideContent,
  mergeEditedPresentationSpec,
  SLIDE_LAYOUT_LABELS,
} from './spec-normalizer';

interface SavedPresentationPayload {
  meta: GeneratedPresentationMeta;
  downloadUrl: string;
  previewUrl: string;
}

/**
 * PPT 演示文稿工作台应用服务
 * 收敛主题查询、列表管理、0 积分在线文案微调、单页配图精修（含积分扣退）与一键换肤逻辑
 */
@Injectable()
export class PresentationWorkbenchService {
  private readonly logger = new Logger(PresentationWorkbenchService.name);

  constructor(
    private readonly filesService: FilesService,
    private readonly presentationRendererService: PresentationRendererService,
    @Optional()
    private readonly creditsService?: CreditsService,
    @Optional()
    private readonly presentationVisualService?: PresentationVisualService,
    @Optional()
    private readonly presentationBrandService?: PresentationBrandService,
  ) {}

  private requireUserId(userId?: string): string {
    if (!userId) {
      throw new UnauthorizedException('缺少用户身份信息');
    }
    return userId;
  }

  /** 构建新版本演示文稿摘要，消除编辑/重绘/换肤三处重复拼装 */
  private buildSavedPresentationSummary(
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
      ...(spec.customAccentHex
        ? { customAccentHex: spec.customAccentHex }
        : {}),
      ...(spec.visualMode ? { visualMode: spec.visualMode } : {}),
      visualCount,
      infographicCount,
      hasBrandLogo: Boolean(spec.brandKit?.logoAssetPath),
      ...(spec.brandKit?.logoId ? { brandLogoId: spec.brandKit.logoId } : {}),
      ...(spec.brandKit?.brandName
        ? { brandName: spec.brandKit.brandName }
        : {}),
      slideCount: saved.meta.slideCount,
      sizeBytes: saved.meta.sizeBytes,
      fileName: saved.meta.fileName,
      downloadUrl: saved.downloadUrl,
      previewUrl: saved.previewUrl,
      creditsCharged,
      createdAt: saved.meta.createdAt,
    };
  }

  private async renderAndSaveVersion(params: {
    userId: string;
    sessionId?: string | null;
    artifactId: string;
    version: number;
    presentationId: string;
    spec: PresentationSpec;
  }): Promise<SavedPresentationPayload> {
    const [pptxBuffer, previewHtml] = await Promise.all([
      this.presentationRendererService.renderPptxBuffer(params.spec),
      Promise.resolve(
        this.presentationRendererService.renderPreviewHtml(params.spec),
      ),
    ]);

    return this.filesService.saveGeneratedPresentation({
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
    const uid = this.requireUserId(userId);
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
    const uid = this.requireUserId(userId);
    return this.filesService.deleteGeneratedPresentation(id, uid);
  }

  /** 获取整套 PPT 全部页面的轻量编辑数据 */
  async getPresentationEditorData(id: string, userId?: string) {
    const uid = this.requireUserId(userId);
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
    const uid = this.requireUserId(userId);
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
    const saved = await this.renderAndSaveVersion({
      userId: uid,
      sessionId: loaded.meta.sessionId,
      artifactId: loaded.meta.artifactId || loaded.meta.presentationId,
      version: (loaded.meta.version || 1) + 1,
      presentationId,
      spec: updatedSpec,
    });

    const presentation = this.buildSavedPresentationSummary(
      saved,
      updatedSpec,
      0,
    );
    return {
      presentation,
      message: `已保存页面文案与讲稿微调（v${presentation.version}，共 ${presentation.slideCount} 页，消耗 0 积分）`,
    };
  }

  /** 获取指定演示文稿的可精修视觉页摘要 */
  async getPresentationSlidesSummary(id: string, userId?: string) {
    const uid = this.requireUserId(userId);
    const loaded = await this.filesService.loadGeneratedPresentationSpec(
      id,
      uid,
    );
    const visualDataUris = loadVisualDataUriMapSync(loaded.spec);
    const brandLogoDataUri = loadBrandLogoDataUriSync(loaded.spec.brandKit);

    const visualSlides = loaded.spec.slides
      .map((slide, slideIndex) => {
        if (!isVisualEligibleSlideLayout(slide.layout)) {
          return null;
        }
        const slotSpec = resolveSingleSlideSlotSpec(slide);
        return {
          slideIndex,
          layout: slide.layout,
          title: slide.title,
          subtitle: slide.subtitle,
          visualPrompt: slide.visualPrompt || '',
          visualCaption: slide.visualCaption || '',
          hasVisual: Boolean(visualDataUris.get(slideIndex)),
          previewDataUri: visualDataUris.get(slideIndex) || null,
          provider: slide.visualAsset?.provider || null,
          modelId: slide.visualAsset?.modelId || null,
          aspectRatio: slotSpec?.aspectRatio || '3:4',
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    return {
      presentationId: loaded.meta.presentationId,
      artifactId: loaded.meta.artifactId || loaded.meta.presentationId,
      version: loaded.meta.version || 1,
      title: loaded.spec.title,
      theme: loaded.spec.theme,
      visualMode: loaded.spec.visualMode || 'editorial',
      totalSlides: loaded.spec.slides.length,
      revisualCreditCost: DEFAULT_PPT_REVISUAL_CREDIT_COST,
      brandKit: loaded.spec.brandKit
        ? {
            logoId: loaded.spec.brandKit.logoId || null,
            brandName: loaded.spec.brandKit.brandName || '',
            logoTone: loaded.spec.brandKit.logoTone || 'balanced',
            previewDataUri: brandLogoDataUri,
          }
        : null,
      slides: visualSlides,
    };
  }

  /** 单页配图精修（regenerate 扣 5 积分失败退还；upload 与 remove 免费） */
  async revisualPresentationSlide(
    id: string,
    dto: RevisualPresentationDto,
    file: Express.Multer.File | undefined,
    userId?: string,
  ) {
    const uid = this.requireUserId(userId);
    if (!this.presentationVisualService) {
      throw new BadRequestException('配图引擎服务尚未就绪');
    }

    const loaded = await this.filesService.loadGeneratedPresentationSpec(
      id,
      uid,
    );
    const targetSlide = loaded.spec.slides[dto.slideIndex];
    if (!targetSlide) {
      throw new BadRequestException(`未找到第 ${dto.slideIndex + 1} 页幻灯片`);
    }
    if (!isVisualEligibleSlideLayout(targetSlide.layout)) {
      throw new BadRequestException(
        '数据、图表、表格与路线图页受纯净排版保护，不支持挂载或重绘配图',
      );
    }
    if (dto.action === 'upload' && !file?.buffer) {
      throw new BadRequestException('请上传需要替换的图片文件（PNG/JPG/WebP）');
    }

    const presentationId = `ppt_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const artifactId = loaded.meta.artifactId || loaded.meta.presentationId;
    const version = (loaded.meta.version || 1) + 1;
    const chargeId = `revisual_${presentationId}`;
    let creditsCharged = 0;

    if (dto.action === 'regenerate' && this.creditsService) {
      await this.creditsService.deductDirectCredits({
        userId: uid,
        amount: DEFAULT_PPT_REVISUAL_CREDIT_COST,
        businessType: CreditBusinessType.PPT_GENERATION,
        businessId: chargeId,
        remark: `PPT 单页配图重绘：${loaded.spec.title}（第 ${dto.slideIndex + 1} 页）`,
      });
      creditsCharged = DEFAULT_PPT_REVISUAL_CREDIT_COST;
    }

    try {
      let updatedSpec = loaded.spec;

      if (dto.action === 'regenerate') {
        const res =
          await this.presentationVisualService.regenerateSingleSlideVisual({
            spec: loaded.spec,
            slideIndex: dto.slideIndex,
            presentationId,
            customPrompt: dto.visualPrompt,
            customCaption: dto.visualCaption,
            providerPreference: dto.providerPreference || 'auto',
          });
        updatedSpec = res.spec;
      } else if (dto.action === 'upload') {
        const res =
          await this.presentationVisualService.saveUploadedSlideVisual({
            spec: loaded.spec,
            slideIndex: dto.slideIndex,
            presentationId,
            fileBuffer: file!.buffer,
            mimetype: file!.mimetype,
            originalname: file!.originalname,
            customCaption: dto.visualCaption,
          });
        updatedSpec = res.spec;
      } else {
        const nextSlides = loaded.spec.slides.map((s) => ({ ...s }));
        const cleanedSlide = { ...nextSlides[dto.slideIndex] };
        delete cleanedSlide.visualAsset;
        if (typeof dto.visualCaption === 'string') {
          const trimmed = dto.visualCaption.trim().slice(0, 80);
          if (trimmed) {
            cleanedSlide.visualCaption = trimmed;
          } else {
            delete cleanedSlide.visualCaption;
          }
        }
        nextSlides[dto.slideIndex] = cleanedSlide;
        updatedSpec = { ...loaded.spec, slides: nextSlides };
      }

      const saved = await this.renderAndSaveVersion({
        userId: uid,
        sessionId: loaded.meta.sessionId,
        artifactId,
        version,
        presentationId,
        spec: updatedSpec,
      });

      const visualDataUris = loadVisualDataUriMapSync(updatedSpec);
      const updatedSlideSpec = updatedSpec.slides[dto.slideIndex];
      const presentation = this.buildSavedPresentationSummary(
        saved,
        updatedSpec,
        creditsCharged,
      );

      const actionLabel =
        dto.action === 'regenerate'
          ? `已重绘第 ${dto.slideIndex + 1} 页配图（v${presentation.version}，消耗 ${creditsCharged} 积分）`
          : dto.action === 'upload'
            ? `已用本地图片替换第 ${dto.slideIndex + 1} 页配图（v${presentation.version}，消耗 0 积分）`
            : `已移除第 ${dto.slideIndex + 1} 页配图并恢复纯净矢量版式（v${presentation.version}，消耗 0 积分）`;

      return {
        presentation,
        updatedSlide: {
          slideIndex: dto.slideIndex,
          layout: updatedSlideSpec.layout,
          title: updatedSlideSpec.title,
          visualPrompt: updatedSlideSpec.visualPrompt || '',
          visualCaption: updatedSlideSpec.visualCaption || '',
          hasVisual: Boolean(visualDataUris.get(dto.slideIndex)),
          previewDataUri: visualDataUris.get(dto.slideIndex) || null,
          provider: updatedSlideSpec.visualAsset?.provider || null,
          modelId: updatedSlideSpec.visualAsset?.modelId || null,
        },
        message: actionLabel,
      };
    } catch (err: unknown) {
      if (creditsCharged > 0 && this.creditsService) {
        try {
          await this.creditsService.refundDirectCredits({
            userId: uid,
            amount: creditsCharged,
            businessType: CreditBusinessType.PPT_GENERATION,
            businessId: chargeId,
            remark: `PPT 单页配图重绘失败全额退还：${loaded.spec.title}`,
          });
        } catch (refundErr: unknown) {
          this.logger.error(
            `单页重绘退还积分失败: ${refundErr instanceof Error ? refundErr.message : String(refundErr)}`,
          );
        }
      }
      const reason = err instanceof Error ? err.message : '单页配图精修失败';
      throw new BadRequestException(
        creditsCharged > 0
          ? `${reason}（${creditsCharged} 积分已全额退还）`
          : reason,
      );
    }
  }

  /** 免费毫秒级一键换肤重渲染（同步支持加印或撤除企业品牌 Logo） */
  async rethemePresentation(
    id: string,
    dto: RethemePresentationDto,
    userId?: string,
  ) {
    const uid = this.requireUserId(userId);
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
    const saved = await this.renderAndSaveVersion({
      userId: uid,
      sessionId: loaded.meta.sessionId,
      artifactId: loaded.meta.artifactId || loaded.meta.presentationId,
      version: (loaded.meta.version || 1) + 1,
      presentationId,
      spec: updatedSpec,
    });

    const theme = resolveThemePalette(
      updatedSpec.theme,
      updatedSpec.customAccentHex,
    );
    const presentation = this.buildSavedPresentationSummary(
      saved,
      updatedSpec,
      0,
    );

    return {
      presentation,
      message: `已免费切换为「${theme.label}」（v${presentation.version}，消耗 0 积分）`,
    };
  }
}
