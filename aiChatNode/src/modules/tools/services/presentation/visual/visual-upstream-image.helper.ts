import type { ConfigService } from '@nestjs/config';
import sharp from 'sharp';
import {
  MAX_DOWNLOAD_IMAGE_BYTES,
  MIN_VALID_IMAGE_BYTES,
  type ProviderAttemptSpec,
  type RemoteVisualProviderId,
} from './visual-storage-and-route.helper';

const DEFAULT_ZHIPU_BASE_URL = 'https://open.bigmodel.cn/api/paas/v4';
const DEFAULT_SILICONFLOW_BASE_URL = 'https://api.siliconflow.cn/v1';

/** 按供应商解析上游生图服务的地址与鉴权密钥 */
export function resolveVisualProviderCredentials(
  configService: ConfigService,
  provider: RemoteVisualProviderId,
): { baseUrl: string; apiKey: string } | null {
  if (provider === 'zhipu') {
    const apiKey = configService.get<string>('ZHIPU_API_KEY')?.trim();
    if (!apiKey) return null;
    const baseUrl = (
      configService.get<string>('ZHIPU_BASE_URL')?.trim() ||
      DEFAULT_ZHIPU_BASE_URL
    ).replace(/\/+$/, '');
    return { baseUrl, apiKey };
  }

  const apiKey = configService.get<string>('SILICONFLOW_API_KEY')?.trim();
  if (!apiKey) return null;
  const baseUrl = (
    configService.get<string>('SILICONFLOW_BASE_URL')?.trim() ||
    DEFAULT_SILICONFLOW_BASE_URL
  ).replace(/\/+$/, '');
  return { baseUrl, apiKey };
}

/** 调用上游文生图接口并下载原始图片字节（带硬超时中止与字节范围校验） */
export async function invokeAndDownloadVisualImage(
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

/** 裁除上游模型底部合规水印带（底部 7%），居中裁切至目标画幅并压缩为轻量化 MozJPEG */
export async function normalizeAndCompressVisualImage(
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
