import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes } from 'node:crypto';
import * as fsSync from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import sharp from 'sharp';
import type {
  PresentationSlideSpec,
  PresentationSpec,
  SlideVisualAsset,
} from '../../types/presentation.types';
import {
  composeVisualPrompt,
  computeVisualPromptHash,
  planVisualSlots,
  type VisualSlotPlan,
} from './visual-prompt.builder';
import {
  DEFAULT_SLOT_TIMEOUT_MS,
  getPresentationVisualsRootDir,
  isVisualEligibleSlideLayout,
  loadVisualDataUriMapSync,
  PER_PROVIDER_MAX_CONCURRENCY,
  ProviderSemaphore,
  resolveSingleSlideSlotSpec,
  resolveSlideVisualPathsMap,
  resolveVisualAbsolutePath,
  resolveVisualProviderRoute,
  type HydrateVisualsOptions,
  type HydrateVisualsResult,
  type RemoteVisualProviderId,
  type VisualProviderPreference,
} from './visual/visual-storage-and-route.helper';
import {
  invokeAndDownloadVisualImage,
  normalizeAndCompressVisualImage,
  resolveVisualProviderCredentials,
} from './visual/visual-upstream-image.helper';

export {
  getPresentationVisualsRootDir,
  isVisualEligibleSlideLayout,
  loadVisualDataUriMapSync,
  resolveSingleSlideSlotSpec,
  resolveSlideVisualPathsMap,
  resolveVisualAbsolutePath,
  resolveVisualProviderRoute,
  type HydrateVisualsOptions,
  type HydrateVisualsResult,
  type VisualProviderPreference,
};

const ALLOWED_UPLOAD_VISUAL_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
]);
const MAX_UPLOAD_VISUAL_BYTES = 8 * 1024 * 1024;

/**
 * PPT 专属跨供应商并发配图引擎
 * 承担槽位规划复用、单页 AI 重绘、本地图片上传替换与主备渠道容错编排
 */
@Injectable()
export class PresentationVisualService {
  private readonly logger = new Logger(PresentationVisualService.name);
  private readonly providerSemaphores: Record<
    RemoteVisualProviderId,
    ProviderSemaphore
  > = {
    zhipu: new ProviderSemaphore(PER_PROVIDER_MAX_CONCURRENCY),
    siliconflow: new ProviderSemaphore(PER_PROVIDER_MAX_CONCURRENCY),
  };

  constructor(private readonly configService: ConfigService) {}

  /** 为演示文稿 Spec 批量补全或复用定制配图资产 */
  async hydrateSpecVisuals(
    spec: PresentationSpec,
    presentationId: string,
    options?: HydrateVisualsOptions,
  ): Promise<HydrateVisualsResult> {
    const mode = spec.visualMode ?? 'editorial';
    const nextSlides = spec.slides.map((slide) => ({ ...slide }));

    if (mode === 'none') {
      nextSlides.forEach((slide) => {
        delete slide.visualAsset;
      });
      return {
        spec: { ...spec, visualMode: 'none', slides: nextSlides },
        generatedCount: 0,
        reusedCount: 0,
        failedCount: 0,
        totalVisualCount: 0,
      };
    }

    const slots = planVisualSlots({ ...spec, visualMode: mode });
    const plannedIndexSet = new Set(slots.map((s) => s.slideIndex));

    nextSlides.forEach((slide, idx) => {
      if (!plannedIndexSet.has(idx)) {
        delete slide.visualAsset;
      }
    });

    if (slots.length === 0) {
      return {
        spec: { ...spec, visualMode: mode, slides: nextSlides },
        generatedCount: 0,
        reusedCount: 0,
        failedCount: 0,
        totalVisualCount: 0,
      };
    }

    const visualsDir = getPresentationVisualsRootDir();
    await fs.mkdir(visualsDir, { recursive: true });

    let reusedCount = 0;
    const pendingSlots: VisualSlotPlan[] = [];

    for (const slot of slots) {
      const existing = nextSlides[slot.slideIndex]?.visualAsset;
      const existingAbsPath = resolveVisualAbsolutePath(existing?.assetPath);
      if (
        existing &&
        existing.promptHash === slot.promptHash &&
        existingAbsPath &&
        fsSync.existsSync(existingAbsPath)
      ) {
        reusedCount += 1;
        continue;
      }
      pendingSlots.push(slot);
    }

    let generatedCount = 0;
    let failedCount = 0;
    const slotTimeoutMs = options?.slotTimeoutMs ?? DEFAULT_SLOT_TIMEOUT_MS;

    if (pendingSlots.length > 0) {
      const settled = await Promise.allSettled(
        pendingSlots.map((slot) =>
          this.generateAndPersistSlotVisual(
            slot,
            presentationId,
            visualsDir,
            slotTimeoutMs,
          ),
        ),
      );

      settled.forEach((outcome, i) => {
        const slot = pendingSlots[i];
        if (outcome.status === 'fulfilled' && outcome.value) {
          nextSlides[slot.slideIndex] = {
            ...nextSlides[slot.slideIndex],
            visualAsset: outcome.value,
          };
          generatedCount += 1;
        } else {
          delete nextSlides[slot.slideIndex].visualAsset;
          failedCount += 1;
          const reason =
            outcome.status === 'rejected'
              ? outcome.reason instanceof Error
                ? outcome.reason.message
                : String(outcome.reason)
              : '未返回可用配图';
          this.logger.warn(
            `PPT 配图槽位 s${slot.slideIndex} (${slot.role}) 生成降级为矢量版式: ${reason}`,
          );
        }
      });
    }

    const totalVisualCount = nextSlides.filter((s) =>
      Boolean(s.visualAsset?.assetPath),
    ).length;

    return {
      spec: {
        ...spec,
        visualMode: mode,
        slides: nextSlides,
      },
      generatedCount,
      reusedCount,
      failedCount,
      totalVisualCount,
    };
  }

  /** 单页 AI 精修重绘（失败直接抛错以便上层退还积分） */
  async regenerateSingleSlideVisual(params: {
    spec: PresentationSpec;
    slideIndex: number;
    presentationId: string;
    customPrompt?: string;
    customCaption?: string;
    providerPreference?: VisualProviderPreference;
    slotTimeoutMs?: number;
  }): Promise<{ spec: PresentationSpec; asset: SlideVisualAsset }> {
    const { spec, slideIndex, presentationId } = params;
    const targetSlide = spec.slides[slideIndex];
    if (!targetSlide) {
      throw new BadRequestException(`未找到第 ${slideIndex + 1} 页幻灯片`);
    }
    const slotMeta = resolveSingleSlideSlotSpec(targetSlide);
    if (!slotMeta) {
      throw new BadRequestException(
        '当前版式为数据/图表/结构化信息页，已开启纯净排版保护，不支持挂载 AI 配图',
      );
    }

    const nextSlides = spec.slides.map((s) => ({ ...s }));
    const editedSlide: PresentationSlideSpec = { ...nextSlides[slideIndex] };

    if (typeof params.customPrompt === 'string') {
      const cleanedPrompt = params.customPrompt
        .replace(/[\r\n]+/g, ' ')
        .trim()
        .slice(0, 280);
      if (cleanedPrompt) {
        editedSlide.visualPrompt = cleanedPrompt;
      }
    }
    if (typeof params.customCaption === 'string') {
      const cleanedCaption = params.customCaption
        .replace(/[\r\n]+/g, ' ')
        .trim()
        .slice(0, 80);
      if (cleanedCaption) {
        editedSlide.visualCaption = cleanedCaption;
      } else {
        delete editedSlide.visualCaption;
      }
    }

    const composedPrompt = composeVisualPrompt({
      slide: editedSlide,
      deck: spec,
      role: slotMeta.role,
    });
    // 附加随机微盐，确保点击“换一张”即使未改词也生成独立资产文件
    const freshSalt = randomBytes(4).toString('hex');
    const promptHash = computeVisualPromptHash(
      `${composedPrompt}|${freshSalt}`,
      slotMeta.aspectRatio,
      slotMeta.role,
    );

    const visualsDir = getPresentationVisualsRootDir();
    await fs.mkdir(visualsDir, { recursive: true });

    const asset = await this.generateAndPersistSlotVisual(
      {
        slideIndex,
        role: slotMeta.role,
        aspectRatio: slotMeta.aspectRatio,
        targetWidth: slotMeta.targetWidth,
        targetHeight: slotMeta.targetHeight,
        composedPrompt,
        promptHash,
      },
      presentationId,
      visualsDir,
      params.slotTimeoutMs ?? DEFAULT_SLOT_TIMEOUT_MS,
      params.providerPreference ?? 'auto',
    );

    editedSlide.visualAsset = asset;
    nextSlides[slideIndex] = editedSlide;

    const nextVisualMode =
      spec.visualMode === 'none'
        ? targetSlide.layout === 'section_divider'
          ? 'showcase'
          : 'editorial'
        : spec.visualMode || 'editorial';

    return {
      spec: {
        ...spec,
        visualMode: nextVisualMode,
        slides: nextSlides,
      },
      asset,
    };
  }

  /** 单页本地图片上传替换（0 积分，保留用户原图完整构图） */
  async saveUploadedSlideVisual(params: {
    spec: PresentationSpec;
    slideIndex: number;
    presentationId: string;
    fileBuffer: Buffer;
    mimetype?: string;
    originalname?: string;
    customCaption?: string;
  }): Promise<{ spec: PresentationSpec; asset: SlideVisualAsset }> {
    const { spec, slideIndex, presentationId, fileBuffer } = params;
    const targetSlide = spec.slides[slideIndex];
    if (!targetSlide) {
      throw new BadRequestException(`未找到第 ${slideIndex + 1} 页幻灯片`);
    }
    const slotMeta = resolveSingleSlideSlotSpec(targetSlide);
    if (!slotMeta) {
      throw new BadRequestException(
        '当前版式为数据/图表/结构化信息页，已开启纯净排版保护，不支持替换配图',
      );
    }
    if (!fileBuffer || fileBuffer.length === 0) {
      throw new BadRequestException('请上传有效的替换图片文件');
    }
    if (fileBuffer.length > MAX_UPLOAD_VISUAL_BYTES) {
      throw new BadRequestException('单页替换图片体积不能超过 8 MB');
    }

    const mime = (params.mimetype || '').toLowerCase();
    const ext = path.extname(params.originalname || '').toLowerCase();
    const allowed =
      ALLOWED_UPLOAD_VISUAL_MIMES.has(mime) ||
      ['.png', '.jpg', '.jpeg', '.webp'].includes(ext);
    if (!allowed) {
      throw new BadRequestException('仅支持 PNG、JPG 或 WebP 格式图片');
    }

    let optimizedJpeg: Buffer;
    try {
      optimizedJpeg = await sharp(fileBuffer)
        .rotate()
        .resize(slotMeta.targetWidth, slotMeta.targetHeight, {
          fit: 'cover',
          position: 'centre',
        })
        .jpeg({ quality: 86, mozjpeg: true })
        .toBuffer();
    } catch {
      throw new BadRequestException('图片解码失败，请上传未损坏的图片文件');
    }

    const visualsDir = getPresentationVisualsRootDir();
    await fs.mkdir(visualsDir, { recursive: true });

    const hash = createHash('sha256')
      .update(optimizedJpeg)
      .digest('hex')
      .slice(0, 16);
    const safePresId =
      presentationId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'ppt';
    const fileName = `${safePresId}_s${slideIndex}_u${hash.slice(0, 8)}.jpg`;
    await fs.writeFile(path.join(visualsDir, fileName), optimizedJpeg);

    const asset: SlideVisualAsset = {
      assetPath: `presentations/visuals/${fileName}`,
      provider: 'upload',
      modelId: 'user-upload',
      aspectRatio: slotMeta.aspectRatio,
      width: slotMeta.targetWidth,
      height: slotMeta.targetHeight,
      promptHash: hash,
    };

    const nextSlides = spec.slides.map((s) => ({ ...s }));
    const editedSlide: PresentationSlideSpec = {
      ...nextSlides[slideIndex],
      visualAsset: asset,
    };
    if (typeof params.customCaption === 'string') {
      const cleanedCaption = params.customCaption
        .replace(/[\r\n]+/g, ' ')
        .trim()
        .slice(0, 80);
      if (cleanedCaption) {
        editedSlide.visualCaption = cleanedCaption;
      } else {
        delete editedSlide.visualCaption;
      }
    }
    nextSlides[slideIndex] = editedSlide;

    const nextVisualMode =
      spec.visualMode === 'none'
        ? targetSlide.layout === 'section_divider'
          ? 'showcase'
          : 'editorial'
        : spec.visualMode || 'editorial';

    return {
      spec: {
        ...spec,
        visualMode: nextVisualMode,
        slides: nextSlides,
      },
      asset,
    };
  }

  /** 为单个槽位执行主备供应商生图、下载压缩与隔离落盘 */
  private async generateAndPersistSlotVisual(
    slot: VisualSlotPlan,
    presentationId: string,
    visualsDir: string,
    slotTimeoutMs: number,
    providerPreference: VisualProviderPreference = 'auto',
  ): Promise<SlideVisualAsset> {
    const deadlineAt = Date.now() + slotTimeoutMs;
    const route = resolveVisualProviderRoute(
      slot.aspectRatio,
      providerPreference,
    );
    const errors: string[] = [];

    for (const attempt of route) {
      const remainingMs = deadlineAt - Date.now();
      if (remainingMs <= 800) {
        errors.push(`${attempt.provider}: 剩余超时预算不足`);
        break;
      }

      const credentials = resolveVisualProviderCredentials(
        this.configService,
        attempt.provider,
      );
      if (!credentials) {
        errors.push(`${attempt.provider}: 未配置 API Key`);
        continue;
      }

      try {
        const rawImageBuffer = await this.providerSemaphores[
          attempt.provider
        ].run(() =>
          invokeAndDownloadVisualImage(
            attempt,
            credentials,
            slot.composedPrompt,
            Math.max(1500, remainingMs),
          ),
        );

        const optimizedJpeg = await normalizeAndCompressVisualImage(
          rawImageBuffer,
          slot.targetWidth,
          slot.targetHeight,
        );

        const safePresId =
          presentationId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'ppt';
        const fileName = `${safePresId}_s${slot.slideIndex}_${slot.promptHash.slice(0, 8)}.jpg`;
        const absPath = path.join(visualsDir, fileName);
        await fs.writeFile(absPath, optimizedJpeg);

        return {
          assetPath: `presentations/visuals/${fileName}`,
          provider: attempt.provider,
          modelId: attempt.modelId,
          aspectRatio: slot.aspectRatio,
          width: slot.targetWidth,
          height: slot.targetHeight,
          promptHash: slot.promptHash,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`${attempt.provider}(${attempt.modelId}): ${msg}`);
      }
    }

    throw new Error(errors.join(' | ') || '全部免费生图渠道均不可用');
  }
}
