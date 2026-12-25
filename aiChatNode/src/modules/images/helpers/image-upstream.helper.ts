import type { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { AiModel } from '../../ai-provider/entities/ai-model.entity';

export interface UpstreamImageItem {
  url?: string;
  b64_json?: string;
}

export interface UpstreamImageResponse {
  created?: number;
  data?: UpstreamImageItem[];
  images?: UpstreamImageItem[];
}

export type ImageUpstreamChannel =
  | 'zhipu'
  | 'siliconflow'
  | 'openai_compatible'
  | 'grok2api';

export interface ResolvedImageRoute {
  channel: ImageUpstreamChannel;
  baseUrl: string;
  apiKey?: string;
  upstreamModelId: string;
}

/** 按模型所属供应商解析生图上游地址与认证凭据 */
export function resolveImageUpstreamRoute(
  configService: ConfigService,
  modelId: string,
  model: AiModel | null,
): ResolvedImageRoute {
  const provider = model?.provider;
  const providerName = (provider?.name || '').trim().toLowerCase();
  const upstreamModelId = model?.upstreamModelId?.trim() || modelId;

  if (
    providerName === 'zhipu' ||
    modelId.toLowerCase().startsWith('cogview-') ||
    modelId.toLowerCase() === 'glm-image'
  ) {
    const baseUrl =
      provider?.baseUrl?.trim() ||
      configService.get<string>('ZHIPU_BASE_URL') ||
      'https://open.bigmodel.cn/api/paas/v4';
    const apiKey =
      provider?.apiKey?.trim() || configService.get<string>('ZHIPU_API_KEY');
    if (!apiKey) {
      throw new Error('智谱生图凭据未配置（ZHIPU_API_KEY）');
    }
    return { channel: 'zhipu', baseUrl, apiKey, upstreamModelId };
  }

  if (
    providerName === 'siliconflow' ||
    /^(Kwai-Kolors|Tongyi-MAI|Qwen|OpenMOSS-Team)\//i.test(modelId)
  ) {
    const baseUrl =
      provider?.baseUrl?.trim() ||
      configService.get<string>('SILICONFLOW_BASE_URL') ||
      'https://api.siliconflow.cn/v1';
    const apiKey =
      provider?.apiKey?.trim() ||
      configService.get<string>('SILICONFLOW_API_KEY');
    if (!apiKey) {
      throw new Error('硅基流动生图凭据未配置（SILICONFLOW_API_KEY）');
    }
    return { channel: 'siliconflow', baseUrl, apiKey, upstreamModelId };
  }

  if (
    provider?.adapterType === 'openai_compatible' ||
    providerName === 'qiniu'
  ) {
    const baseUrl =
      provider?.baseUrl?.trim() ||
      configService.get<string>('QINIU_BASE_URL') ||
      'https://api.qnaigc.com/v1';
    const apiKey =
      provider?.apiKey?.trim() || configService.get<string>('QINIU_API_KEY');
    if (!apiKey) {
      throw new Error(`供应商 ${provider?.name || 'Qiniu'} 生图凭据未配置`);
    }
    return { channel: 'openai_compatible', baseUrl, apiKey, upstreamModelId };
  }

  const baseUrl =
    configService.get<string>('IMAGE_API_BASE_URL') ||
    configService.get<string>('GROK2API_BASE_URL') ||
    'http://1.15.171.111:8000/v1';
  const apiKey =
    configService.get<string>('IMAGE_API_KEY') ||
    configService.get<string>('GROK2API_KEY') ||
    configService.get<string>('GROK2API_API_KEY');

  return { channel: 'grok2api', baseUrl, apiKey, upstreamModelId };
}

function mapZhipuImageSize(aspectRatio: string): string {
  switch (aspectRatio) {
    case '16:9':
      return '1344x768';
    case '9:16':
      return '768x1344';
    case '4:3':
    case '3:2':
      return '1152x864';
    case '3:4':
    case '2:3':
      return '864x1152';
    case '1:1':
    default:
      return '1024x1024';
  }
}

function mapOpenAiImageSize(aspectRatio: string): string {
  switch (aspectRatio) {
    case '16:9':
      return '1344x768';
    case '9:16':
      return '768x1344';
    case '4:3':
      return '1152x864';
    case '3:4':
      return '864x1152';
    case '3:2':
      return '1248x832';
    case '2:3':
      return '832x1248';
    case '1:1':
    default:
      return '1024x1024';
  }
}

function mapSiliconFlowImageSize(
  aspectRatio: string,
  upstreamModelId: string,
): string {
  if (upstreamModelId.toLowerCase().includes('kolors')) {
    switch (aspectRatio) {
      case '3:4':
        return '960x1280';
      case '2:3':
        return '768x1024';
      case '9:16':
        return '720x1280';
      case '1:1':
      case '16:9':
      case '3:2':
      case '4:3':
      default:
        return '1024x1024';
    }
  }
  return mapOpenAiImageSize(aspectRatio);
}

async function postJsonWithRetry(
  logger: Logger,
  upstreamUrl: string,
  headers: Record<string, string>,
  payload: Record<string, unknown>,
): Promise<UpstreamImageResponse> {
  let response = await fetch(upstreamUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  if (!response.ok && (response.status === 502 || response.status === 503)) {
    logger.warn(`上游返回 ${response.status}，将在 1.5 秒后自动重试一次...`);
    await new Promise((r) => setTimeout(r, 1500));
    response = await fetch(upstreamUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
  }

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`上游生图响应异常 (${response.status}): ${errorText}`);
  }

  return (await response.json()) as UpstreamImageResponse;
}

/** 按供应商协议组装载荷并拉取上游生图结果 */
export async function requestUpstreamImageItems(
  logger: Logger,
  route: ResolvedImageRoute,
  params: {
    prompt: string;
    numGenerations: number;
    aspectRatio: string;
    resolution: string;
    quality: string;
  },
): Promise<UpstreamImageItem[]> {
  const upstreamUrl = `${route.baseUrl.replace(/\/+$/, '')}/images/generations`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(route.apiKey ? { Authorization: `Bearer ${route.apiKey}` } : {}),
  };

  if (route.channel === 'siliconflow') {
    const payload = {
      model: route.upstreamModelId,
      prompt: params.prompt,
      image_size: mapSiliconFlowImageSize(
        params.aspectRatio,
        route.upstreamModelId,
      ),
      batch_size: params.numGenerations,
    };
    const resData = await postJsonWithRetry(
      logger,
      upstreamUrl,
      headers,
      payload,
    );
    return resData.images || resData.data || [];
  }

  if (route.channel === 'zhipu') {
    const size = mapZhipuImageSize(params.aspectRatio);
    const items: UpstreamImageItem[] = [];
    // 智谱 CogView 单次调用固定返回 1 张，按需循环补足目标张数
    for (let i = 0; i < params.numGenerations; i++) {
      const resData = await postJsonWithRetry(logger, upstreamUrl, headers, {
        model: route.upstreamModelId,
        prompt: params.prompt,
        size,
      });
      items.push(...(resData.data || []));
    }
    return items;
  }

  if (route.channel === 'openai_compatible') {
    const size = mapOpenAiImageSize(params.aspectRatio);
    const items: UpstreamImageItem[] = [];
    // 兼容仅支持单张直出的网关，按张数循环请求确保数量准确
    for (let i = 0; i < params.numGenerations; i++) {
      const resData = await postJsonWithRetry(logger, upstreamUrl, headers, {
        model: route.upstreamModelId,
        prompt: params.prompt,
        n: 1,
        size,
      });
      items.push(...(resData.data || resData.images || []));
    }
    return items;
  }

  const resData = await postJsonWithRetry(logger, upstreamUrl, headers, {
    model: route.upstreamModelId,
    prompt: params.prompt,
    n: params.numGenerations,
    aspect_ratio: params.aspectRatio,
    resolution: params.resolution,
    quality: params.quality,
    response_format: 'url',
  });
  return resData.data || [];
}

/** 将远端生图数据转存到本地磁盘，并返回站内媒体访问路径 */
export async function downloadAndSaveImageAsset(params: {
  uploadDir: string;
  taskId: string;
  index: number;
  item: UpstreamImageItem;
  baseUrl?: string;
}): Promise<string> {
  const { uploadDir, taskId, index, item, baseUrl } = params;
  await fs.mkdir(uploadDir, { recursive: true });

  const filename = `${taskId}_${index}.png`;
  const targetPath = path.join(uploadDir, filename);

  if (item.b64_json) {
    const buffer = Buffer.from(item.b64_json, 'base64');
    await fs.writeFile(targetPath, buffer);
  } else if (item.url) {
    let downloadUrl = item.url;
    if (baseUrl) {
      try {
        const upstreamOrigin = new URL(baseUrl).origin;
        const parsed = new URL(downloadUrl, upstreamOrigin);
        if (
          parsed.hostname === '127.0.0.1' ||
          parsed.hostname === 'localhost'
        ) {
          downloadUrl = `${upstreamOrigin}${parsed.pathname}${parsed.search}`;
        }
      } catch {
        // 忽略非法 URL，直接按原地址下载
      }
    }

    const res = await fetch(downloadUrl);
    if (!res.ok) {
      throw new Error(`无法下载远端图片: ${downloadUrl}`);
    }
    const arrayBuffer = await res.arrayBuffer();
    await fs.writeFile(targetPath, Buffer.from(arrayBuffer));
  } else {
    throw new Error('图片数据缺失 url 与 b64_json');
  }

  return `/images/media/${filename}`;
}
