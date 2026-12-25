import * as fsSync from 'node:fs';
import * as path from 'node:path';
import type {
  PresentationSlideSpec,
  PresentationSpec,
  SlideLayoutType,
  VisualAspectRatio,
} from '../../../types/presentation.types';
import {
  DATA_VISUAL_BANNED_LAYOUTS,
  type VisualSlotRole,
} from '../visual-prompt.builder';

export type RemoteVisualProviderId = 'zhipu' | 'siliconflow';
export type VisualProviderPreference = 'auto' | RemoteVisualProviderId;

export interface ProviderAttemptSpec {
  provider: RemoteVisualProviderId;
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

export const MIN_VALID_IMAGE_BYTES = 1024;
export const MAX_DOWNLOAD_IMAGE_BYTES = 20 * 1024 * 1024;
export const DEFAULT_SLOT_TIMEOUT_MS = 20_000;
export const PER_PROVIDER_MAX_CONCURRENCY = 2;

const VISUAL_ASSET_RELATIVE_PATTERN =
  /^presentations\/visuals\/[a-zA-Z0-9_-]{6,120}\.jpg$/;
const ZHIPU_MODEL_ID = 'cogview-3-flash';
const SILICONFLOW_MODEL_ID = 'Kwai-Kolors/Kolors';

/** 轻量异步信号量，用于限制单供应商并发数，避免触发上游限流 */
export class ProviderSemaphore {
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

/** 判断页面版式是否允许配置视觉配图（数据/图表/表格/时间轴页严禁配图） */
export function isVisualEligibleSlideLayout(layout: SlideLayoutType): boolean {
  if (DATA_VISUAL_BANNED_LAYOUTS.has(layout)) {
    return false;
  }
  return (
    layout === 'cover' ||
    layout === 'image_text_split' ||
    layout === 'section_divider'
  );
}

/** 解析单页对应的槽位角色与标准裁切画幅 */
export function resolveSingleSlideSlotSpec(slide: PresentationSlideSpec): {
  role: VisualSlotRole;
  aspectRatio: VisualAspectRatio;
  targetWidth: number;
  targetHeight: number;
} | null {
  if (!isVisualEligibleSlideLayout(slide.layout)) {
    return null;
  }
  if (slide.layout === 'section_divider') {
    return {
      role: 'section_backdrop',
      aspectRatio: '16:9',
      targetWidth: 1344,
      targetHeight: 768,
    };
  }
  return {
    role: slide.layout === 'cover' ? 'cover_frame' : 'editorial_card',
    aspectRatio: '3:4',
    targetWidth: 960,
    targetHeight: 1280,
  };
}

/** 获取 PPT 专属配图隔离根目录（uploads/presentations/visuals） */
export function getPresentationVisualsRootDir(): string {
  const configured = process.env.UPLOAD_DIR?.trim();
  const root = configured ? configured : 'uploads';
  return path.resolve(process.cwd(), root, 'presentations', 'visuals');
}

/** 安全校验并将资产相对路径解析为磁盘绝对路径（防路径穿越） */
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

/** 为 PptxGenJS 构建「页码索引 -> 有效磁盘绝对路径」映射 */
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

/** 同步读取已落盘的压缩 JPEG 配图并编码为 Data URI 供离线 HTML 放映器内联 */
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

/** 根据画幅与偏好返回主备供应商路由表 */
export function resolveVisualProviderRoute(
  aspectRatio: VisualAspectRatio,
  preference: VisualProviderPreference = 'auto',
): ProviderAttemptSpec[] {
  const defaultRoute: ProviderAttemptSpec[] =
    aspectRatio === '16:9'
      ? [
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
        ]
      : aspectRatio === '1:1'
        ? [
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
          ]
        : [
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

  if (preference === 'auto') {
    return defaultRoute;
  }
  const preferred = defaultRoute.filter((item) => item.provider === preference);
  const fallback = defaultRoute.filter((item) => item.provider !== preference);
  return [...preferred, ...fallback];
}
