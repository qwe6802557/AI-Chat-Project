import {
  BadGatewayException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';

export interface CloudNotesDestinationNotebook {
  id: string;
  name: string;
  isDefault: boolean;
}

export interface CloudNotesRagCitation {
  citationIndex: number;
  chunkId: string;
  noteId: string;
  noteTitle: string;
  notebookName: string;
  headerPath: string;
  content: string;
  similarity: number;
  score: number;
}

export interface CloudNotesGraphLinkSummary {
  id: string;
  title: string;
  notebookId?: string | null;
  notebookName: string;
  summary?: string;
  snippet?: string;
}

export interface CloudNotesGraphContextResponse {
  note: {
    id: string;
    title: string;
    notebookId: string | null;
    notebookName: string;
    content: string;
    contentVersion: number;
    updatedAt?: string;
    outlinkCount: number;
    backlinkCount: number;
    unresolvedLinks: string[];
  };
  outlinks: CloudNotesGraphLinkSummary[];
  backlinks: CloudNotesGraphLinkSummary[];
  unresolvedBacklinks?: CloudNotesGraphLinkSummary[];
}

export interface CloudNotesUpsertNoteResponse {
  action: 'created' | 'appended' | 'overwritten';
  note: {
    _id?: string;
    id?: string;
    title: string;
  };
  notebook: { id: string; name: string };
  folder: { id: string; name: string } | null;
}

export interface CloudNotesApiEnvelope<T> {
  code?: number;
  message?: string;
  data?: T;
}

const PRIVATE_IPV4_RE =
  /^(127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[0-1])\.)/;
const REQUEST_TIMEOUT_MS = 12000;

export function buildPatMaskedPrefix(rawToken: string): string {
  const clean = rawToken.trim();
  if (clean.length <= 16) {
    return `${clean.slice(0, 10)}***`;
  }
  return `${clean.slice(0, 13)}...${clean.slice(-4)}`;
}

/**
 * 校验并规范化云笔记站点根地址；生产环境拦截私有内网地址以防 SSRF
 */
export function normalizeAndValidateCloudNotesBaseUrl(
  rawUrl: string,
  allowPrivateHosts = process.env.NODE_ENV !== 'production',
): string {
  const trimmed = String(rawUrl || '')
    .trim()
    .replace(/\/+$/, '');
  if (!trimmed) {
    throw new BadRequestException('请填写云笔记站点地址');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new BadRequestException(
      '云笔记站点地址格式不正确，请输入完整的 http(s):// 地址',
    );
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new BadRequestException('云笔记站点地址仅支持 http 或 https 协议');
  }

  const hostname = parsed.hostname.toLowerCase();
  const isPrivateHost =
    hostname === 'localhost' ||
    hostname === '::1' ||
    hostname === '[::1]' ||
    hostname.endsWith('.local') ||
    PRIVATE_IPV4_RE.test(hostname);

  if (isPrivateHost && !allowPrivateHosts) {
    throw new BadRequestException('生产环境不允许绑定内网或本机私有地址');
  }

  // 去掉误填的尾部 /api，统一保留站点根地址
  const normalizedPath = parsed.pathname
    .replace(/\/+$/, '')
    .replace(/\/api$/i, '');
  return `${parsed.origin}${normalizedPath}`;
}

/**
 * 解析实际服务端请求基址：当绑定地址命中同机公网域名且配置了内网回环地址时，自动走回环直连
 */
export function resolveCloudNotesApiBase(
  bindingBaseUrl: string,
  options?: { publicDomain?: string; internalUrl?: string },
): string {
  const cleanBase = bindingBaseUrl.trim().replace(/\/+$/, '');
  const publicDomain = (options?.publicDomain || '').trim().replace(/\/+$/, '');
  const internalUrl = (options?.internalUrl || '').trim().replace(/\/+$/, '');

  if (publicDomain && internalUrl) {
    try {
      if (new URL(cleanBase).origin === new URL(publicDomain).origin) {
        return internalUrl.replace(/\/api$/i, '');
      }
    } catch {
      // 忽略无效域名配置，保持使用绑定地址
    }
  }

  // 公网通过 Nginx /api 反代访问；直连本地 3001 后端时路由挂在根路径
  const parsed = new URL(cleanBase);
  const isLocalDirectBackend =
    (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost') &&
    parsed.port === '3001';
  return isLocalDirectBackend ? cleanBase : `${cleanBase}/api`;
}

/**
 * 向云笔记发起带 PAT 鉴权的 JSON HTTP 请求，并统一转换 401/403/413/网络错误
 */
export async function requestCloudNotesApi<T>(params: {
  apiBase: string;
  path: string;
  method: 'GET' | 'POST';
  patToken: string;
  body?: Record<string, unknown>;
  timeoutMs?: number;
}): Promise<T> {
  const url = `${params.apiBase.replace(/\/+$/, '')}${params.path}`;
  let response: Response;
  try {
    response = await fetch(url, {
      method: params.method,
      headers: {
        Authorization: `Bearer ${params.patToken.trim()}`,
        'Content-Type': 'application/json',
      },
      body: params.body ? JSON.stringify(params.body) : undefined,
      signal: AbortSignal.timeout(params.timeoutMs ?? REQUEST_TIMEOUT_MS),
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new BadGatewayException(
      `无法连接云笔记服务，请检查站点地址与网络: ${msg}`,
    );
  }

  const rawText = await response.text().catch(() => '');
  let parsed: CloudNotesApiEnvelope<T> | null = null;
  if (rawText) {
    try {
      parsed = JSON.parse(rawText) as CloudNotesApiEnvelope<T>;
    } catch {
      parsed = null;
    }
  }

  const remoteMsg =
    parsed?.message || rawText.slice(0, 180) || `HTTP ${response.status}`;

  // 上游云笔记 PAT 失效统一映射为 400，避免前端拦截器误判为 ERJ Chat 自身会话 401 而强制登出
  if (response.status === 401) {
    throw new BadRequestException(
      `云笔记访问令牌已失效或被吊销，请重新签发并绑定（${remoteMsg}）`,
    );
  }
  if (response.status === 403) {
    throw new ForbiddenException(`云笔记访问令牌权限不足：${remoteMsg}`);
  }
  if (
    response.status === 400 ||
    response.status === 404 ||
    response.status === 413
  ) {
    throw new BadRequestException(`云笔记拒绝写入：${remoteMsg}`);
  }
  if (
    !response.ok ||
    (parsed && parsed.code !== undefined && parsed.code !== 200)
  ) {
    throw new BadGatewayException(`云笔记接口调用异常：${remoteMsg}`);
  }

  return (parsed?.data ?? (parsed as unknown)) as T;
}
