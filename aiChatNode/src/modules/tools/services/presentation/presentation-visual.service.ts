import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as fsSync from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import sharp from 'sharp';
import type {
  PresentationSpec,
  SlideVisualAsset,
  VisualAspectRatio,
  VisualProviderId,
} from '../../types/presentation.types';
import {
  planVisualSlots,
  type VisualSlotPlan,
} from './visual-prompt.builder';

const VISUAL_ASSET_RELATIVE_PATTERN =
  /^presentations\/visuals\/[a-zA-Z0-9_-]{6,120}\.jpg$/;

const DEFAULT_ZHIPU_BASE_URL = 'https://open.bigmodel.cn/api/paas/v4';
const DEFAULT_SILICONFLOW_BASE_URL = 'https://api.siliconflow.cn/v1';

const ZHIPU_MODEL_ID = 'cogview-3-flash';
const SILICONFLOW_MODEL_ID = 'Kwai-Kolors/Kolors';

const PER_PROVIDER_MAX_CONCURRENCY = 2;
const DEFAULT_SLOT_TIMEOUT_MS = 20_000;
const MIN_VALID_IMAGE_BYTES = 1024;
const MAX_DOWNLOAD_IMAGE_BYTES = 20 * 1024 * 1024;

interface ProviderAttemptSpec {
  provider: VisualProviderId;
  modelId: string;
  requestSize: string;
}

export interface HydrateVisualsOptions {
  /** 单张配图整体硬超时（默认 20000ms），单测可覆盖为更小值 */
  slotTimeoutMs?: number;
}

export interface HydrateVisualsResult {
  spec: PresentationSpec;
  generatedCount: number;
  reusedCount: number;
  failedCount: number;
  totalVisualCount: number;
}

/**
 * 轻量异步信号量，用于限制单供应商并发数，避免触发上游限流
 */
class ProviderSemaphore {
  private active = 0;
  private readonly queue: Array<() => void> = [];

  constructor(private readonly maxConcurrency: number) {}

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.active >= this.maxConcurrency) {
      await new Promise<void>((resolve) => {
        this.queue.push(resolve);
      });
    }
    this.active += 1;
    try {
      return await task();
    } finally {
      this.active -= 1;
      const next = this.queue.shift();
      if (next) {
        next();
      }
    }
  }
}

/**
 * 获取 PPT 专属配图隔离根目录（uploads/presentations/visuals）
 */
export function getPresentationVisualsRootDir(): string {
  const configured = process.env.UPLOAD_DIR?.trim();
  const root = configured ? configured : 'uploads';
  return path.resolve(process.cwd(), root, 'presentations', 'visuals');
}

/**
 * 安全校验并将资产相对路径解析为磁盘绝对路径（防路径穿越）
 */
export function resolveVisualAbsolutePath(assetPath?: string): string | null {
  if (!assetPath || !VISUAL_ASSET_RELATIVE_PATTERN.test(assetPath)) {
    return null;
  }
  const uploadRoot = path.resolve(
    process.cwd(),
    process.env.UPLOAD_DIR?.trim() || 'uploads',
  );
  const visualsRoot = path.resolve(uploadRoot, 'presentations', 'visuals');
  const resolved = path.resolve(uploadRoot, ...assetPath.split('/'));
  const rel = path.relative(visualsRoot, resolved);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    return null;
  }
  return resolved;
}

/**
 * 为 PptxGenJS 构建「页码索引 -> 有效磁盘绝对路径」映射，缺失文件自动忽略以触发优雅降级
 */
export function resolveSlideVisualPathsMap(
  spec: PresentationSpec,
): Map<number, string> {
  const result = new Map<number, string>();
  if (spec.visualMode === 'none') {
    return result;
  }
  spec.slides.forEach((slide, idx) => {
    const absPath = resolveVisualAbsolutePath(slide.visualAsset?.assetPath);
    if (absPath && fsSync.existsSync(absPath)) {
      result.set(idx, absPath);
    }
  });
  return result;
}

/**
 * 同步读取已落盘的压缩 JPEG 配图并编码为 Data URI 供离线 HTML 放映器内联
 * - 保持 PresentationRendererService.renderPreviewHtml 同步签名不变，同时零成本支撑 retheme 一键换肤复用
 */
export function loadVisualDataUriMapSync(
  spec: PresentationSpec,
): Map<number, string> {
  const result = new Map<number, string>();
  if (spec.visualMode === 'none') {
    return result;
  }
  spec.slides.forEach((slide, idx) => {
    const absPath = resolveVisualAbsolutePath(slide.visualAsset?.assetPath);
    if (!absPath) return;
    try {
      if (!fsSync.existsSync(absPath)) return;
      const buf = fsSync.readFileSync(absPath);
      if (buf.length >= MIN_VALID_IMAGE_BYTES) {
        result.set(idx, `data:image/jpeg;base64,${buf.toString('base64')}`);
      }
    } catch {
      // 单张读取失败不影响整份演示文稿预览，自动降级为几何矢量装饰
    }
  });
  return result;
}

/**
 * 根据画幅返回主备供应商路由表
 * - 16:9 章节宽幅底图：主 智谱 cogview-3-flash (1344x768) -> 备 硅基流动 Kolors (1024x1024 居中裁切)
 * - 3:4 / 1:1 封面与图文卡：主 硅基流动 Kolors (960x1280 / 1024x1024) -> 备 智谱 cogview-3-flash (864x1152 / 1024x1024)
 */
export function resolveVisualProviderRoute(
  aspectRatio: VisualAspectRatio,
): ProviderAttemptSpec[] {
  if (aspectRatio === '16:9') {
    return [
      {
        provider: 'zhipu',
        modelId: ZHIPU_MODEL_ID,
        requestSize: '1344x768',
      },
      {
        provider: 'siliconflow',
        modelId: SILICONFLOW_MODEL_ID,
        requestSize: '1024x1024',
      },
    ];
  }
  if (aspectRatio === '1:1') {
    return [
      {
        provider: 'siliconflow',
        modelId: SILICONFLOW_MODEL_ID,
        requestSize: '1024x1024',
      },
      {
        provider: 'zhipu',
        modelId: ZHIPU_MODEL_ID,
        requestSize: '1024x1024',
      },
    ];
  }
  return [
    {
      provider: 'siliconflow',
      modelId: SILICONFLOW_MODEL_ID,
      requestSize: '960x1280',
    },
    {
      provider: 'zhipu',
      modelId: ZHIPU_MODEL_ID,
      requestSize: '864x1152',
    },
  ];
}

/**
 * PPT 专属跨供应商并发配图引擎
 * - 独立于用户图片工作台（不写 image_generations 表，不额外扣费）
 * - 跨供应商主备容错 + 单图 20s 硬超时 + sharp 居中裁切与 MozJPEG 压缩 + 零失败优雅降级
 */
@Injectable()
export class PresentationVisualService {
  private readonly logger = new Logger(PresentationVisualService.name);
  private readonly providerSemaphores: Record<
    VisualProviderId,
    ProviderSemaphore
  > = {
    zhipu: new ProviderSemaphore(PER_PROVIDER_MAX_CONCURRENCY),
    siliconflow: new ProviderSemaphore(PER_PROVIDER_MAX_CONCURRENCY),
  };

  constructor(private readonly configService: ConfigService) {}

  /**
   * 为演示文稿 Spec 批量补全或复用定制配图资产
   */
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

    // 清理不在当前档位配图槽位内的旧资产引用（例如从 showcase 降级到 editorial）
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

  /**
   * 为单个槽位执行主备供应商生图 + 下载 + sharp 居中裁切压缩 + 隔离落盘
   */
  private async generateAndPersistSlotVisual(
    slot: VisualSlotPlan,
    presentationId: string,
    visualsDir: string,
    slotTimeoutMs: number,
  ): Promise<SlideVisualAsset> {
    const deadlineAt = Date.now() + slotTimeoutMs;
    const route = resolveVisualProviderRoute(slot.aspectRatio);
    const errors: string[] = [];

    for (const attempt of route) {
      const remainingMs = deadlineAt - Date.now();
      if (remainingMs <= 800) {
        errors.push(`${attempt.provider}: 剩余超时预算不足`);
        break;
      }

      const credentials = this.resolveProviderCredentials(attempt.provider);
      if (!credentials) {
        errors.push(`${attempt.provider}: 未配置 API Key`);
        continue;
      }

      try {
        const rawImageBuffer = await this.providerSemaphores[
          attempt.provider
        ].run(() =>
          this.invokeAndDownloadImage(
            attempt,
            credentials,
            slot.composedPrompt,
            Math.max(1500, remainingMs),
          ),
        );

        const optimizedJpeg = await this.normalizeAndCompressImage(
          rawImageBuffer,
          slot.targetWidth,
          slot.targetHeight,
        );

        const safePresId = presentationId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'ppt';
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

  private resolveProviderCredentials(
    provider: VisualProviderId,
  ): { baseUrl: string; apiKey: string } | null {
    if (provider === 'zhipu') {
      const apiKey = this.configService.get<string>('ZHIPU_API_KEY')?.trim();
      if (!apiKey) return null;
      const baseUrl = (
        this.configService.get<string>('ZHIPU_BASE_URL')?.trim() ||
        DEFAULT_ZHIPU_BASE_URL
      ).replace(/\/+$/, '');
      return { baseUrl, apiKey };
    }

    const apiKey = this.configService
      .get<string>('SILICONFLOW_API_KEY')
      ?.trim();
    if (!apiKey) return null;
    const baseUrl = (
      this.configService.get<string>('SILICONFLOW_BASE_URL')?.trim() ||
      DEFAULT_SILICONFLOW_BASE_URL
    ).replace(/\/+$/, '');
    return { baseUrl, apiKey };
  }

  private async invokeAndDownloadImage(
    attempt: ProviderAttemptSpec,
    credentials: { baseUrl: string; apiKey: string },
    prompt: string,
    timeoutMs: number,
  ): Promise<Buffer> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const endpoint = `${credentials.baseUrl}/images/generations`;
      const payload =
        attempt.provider === 'zhipu'
          ? {
              model: attempt.modelId,
              prompt,
              size: attempt.requestSize,
            }
          : {
              model: attempt.modelId,
              prompt,
              image_size: attempt.requestSize,
              batch_size: 1,
            };

      const genRes = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${credentials.apiKey}`,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      if (!genRes.ok) {
        const errSnippet = (await genRes.text().catch(() => '')).slice(0, 180);
        throw new Error(`HTTP ${genRes.status} ${errSnippet}`.trim());
      }

      const json = (await genRes.json()) as {
        data?: Array<{ url?: string; b64_json?: string }>;
        images?: Array<{ url?: string }>;
      };

      const b64 = json.data?.[0]?.b64_json;
      if (b64) {
        const decoded = Buffer.from(b64, 'base64');
        if (decoded.length < MIN_VALID_IMAGE_BYTES) {
          throw new Error('上游返回的 Base64 图片字节异常过小');
        }
        return decoded;
      }

      const imageUrl = json.images?.[0]?.url || json.data?.[0]?.url;
      if (!imageUrl || !/^https?:\/\//i.test(imageUrl)) {
        throw new Error('上游响应缺少有效的图片 URL');
      }

      const imgRes = await fetch(imageUrl, {
        method: 'GET',
        signal: controller.signal,
      });
      if (!imgRes.ok) {
        throw new Error(`下载上游图片失败 HTTP ${imgRes.status}`);
      }

      const arrayBuf = await imgRes.arrayBuffer();
      const buffer = Buffer.from(arrayBuf);
      if (
        buffer.length < MIN_VALID_IMAGE_BYTES ||
        buffer.length > MAX_DOWNLOAD_IMAGE_BYTES
      ) {
        throw new Error(`图片体积异常 (${buffer.length} bytes)`);
      }
      return buffer;
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error(`单图生成超时 (${timeoutMs}ms)`);
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * 使用 sharp 裁除上游模型底部合规水印带（底部 7%），再居中裁切至目标画幅并编码为轻量化 MozJPEG（quality: 82）
   */
  private async normalizeAndCompressImage(
    rawBuffer: Buffer,
    targetWidth: number,
    targetHeight: number,
  ): Promise<Buffer> {
    const meta = await sharp(rawBuffer).metadata();
    let pipeline = sharp(rawBuffer);

    if (
      typeof meta.width === 'number' &&
      typeof meta.height === 'number' &&
      meta.width >= 200 &&
      meta.height >= 200
    ) {
      const safeHeight = Math.max(100, Math.floor(meta.height * 0.93));
      pipeline = pipeline.extract({
        left: 0,
        top: 0,
        width: meta.width,
        height: safeHeight,
      });
    }

    return pipeline
      .resize(targetWidth, targetHeight, {
        fit: 'cover',
        position: 'centre',
      })
      .jpeg({
        quality: 82,
        mozjpeg: true,
      })
      .toBuffer();
  }
}
