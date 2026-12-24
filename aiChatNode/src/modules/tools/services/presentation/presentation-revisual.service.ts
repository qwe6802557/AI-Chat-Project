import {
  BadRequestException,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { CreditsService } from '../../../credits/credits.service';
import {
  CreditBusinessType,
  DEFAULT_PPT_REVISUAL_CREDIT_COST,
} from '../../../credits/types/credits.types';
import { FilesService } from '../../../files/files.service';
import type { RevisualPresentationDto } from '../../dto/revisual-presentation.dto';
import { PresentationRendererService } from '../presentation-renderer.service';
import { loadBrandLogoDataUriSync } from './presentation-brand.service';
import {
  isVisualEligibleSlideLayout,
  loadVisualDataUriMapSync,
  PresentationVisualService,
  resolveSingleSlideSlotSpec,
} from './presentation-visual.service';
import {
  buildSavedPresentationSummary,
  renderAndSavePresentationVersion,
  requirePresentationUserId,
} from './presentation-workbench.helper';

/**
 * PPT 单页配图精修服务
 * 负责可精修视觉页摘要查询，以及 AI 重绘（5 积分预扣失败退还）、本地上传替换与移除配图
 */
@Injectable()
export class PresentationRevisualService {
  private readonly logger = new Logger(PresentationRevisualService.name);

  constructor(
    private readonly filesService: FilesService,
    private readonly presentationRendererService: PresentationRendererService,
    @Optional()
    private readonly creditsService?: CreditsService,
    @Optional()
    private readonly presentationVisualService?: PresentationVisualService,
  ) {}

  /** 获取指定演示文稿的可精修视觉页摘要 */
  async getPresentationSlidesSummary(id: string, userId?: string) {
    const uid = requirePresentationUserId(userId);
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
    const uid = requirePresentationUserId(userId);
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

      const saved = await renderAndSavePresentationVersion(
        {
          filesService: this.filesService,
          presentationRendererService: this.presentationRendererService,
        },
        {
          userId: uid,
          sessionId: loaded.meta.sessionId,
          artifactId,
          version,
          presentationId,
          spec: updatedSpec,
        },
      );

      const visualDataUris = loadVisualDataUriMapSync(updatedSpec);
      const updatedSlideSpec = updatedSpec.slides[dto.slideIndex];
      const presentation = buildSavedPresentationSummary(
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
}
