import { BadRequestException } from '@nestjs/common';

const BLOCKED_HOSTS = new Set([
  '0.0.0.0',
  '169.254.169.254',
  'metadata.google.internal',
  '100.100.100.200',
]);

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/**
 * 判断 IPv4 地址是否属于私有内网网段（防 SSRF）
 */
function isPrivateIpv4(hostname: string): boolean {
  const match = hostname.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!match) {
    return false;
  }

  const octets = match.slice(1).map((item) => Number(item));
  if (octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return true;
  }

  const [a, b] = octets;
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 169 && b === 254) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

/**
 * 校验并规范化动态 OpenAI 兼容接口 Base URL（去除末尾斜杠）
 */
export function normalizeAndValidateBaseUrl(rawUrl: string): string {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!trimmed) {
    throw new BadRequestException('接口地址 Base URL 不能为空');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new BadRequestException('接口地址 Base URL 格式无效');
  }

  const hostname = parsed.hostname.toLowerCase();
  const isLoopback = LOOPBACK_HOSTS.has(hostname);

  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopback)) {
    throw new BadRequestException(
      '接口地址仅支持 HTTPS 协议（本地联调仅限 http://127.0.0.1 或 http://localhost）',
    );
  }

  if (parsed.username || parsed.password) {
    throw new BadRequestException('接口地址禁止包含内联认证信息');
  }

  if (BLOCKED_HOSTS.has(hostname) || (!isLoopback && isPrivateIpv4(hostname))) {
    throw new BadRequestException('出于安全限制，不允许配置内网或云元数据地址');
  }

  const normalizedPathname = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${normalizedPathname}`;
}
