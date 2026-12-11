import { promises as dns } from 'node:dns';
import * as net from 'node:net';

export type DnsLookupAllFn = (
  hostname: string,
) => Promise<Array<{ address: string; family: number }>>;

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'metadata.google.internal',
  'metadata.tencentyun.com',
  'metadata.aliyun.com',
  'instance-data',
]);

const BLOCKED_HOSTNAME_SUFFIXES = [
  '.localhost',
  '.local',
  '.internal',
  '.lan',
  '.home.arpa',
];

/**
 * 判断主机名是否命中本地或云厂商元数据黑名单
 */
export function isBlockedHostname(rawHost: string): boolean {
  const host = rawHost.trim().toLowerCase().replace(/\.$/, '');
  if (!host) return true;
  if (BLOCKED_HOSTNAMES.has(host)) return true;
  return BLOCKED_HOSTNAME_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

/**
 * 判断 IPv4 是否属于回环、私有网段、链路本地（云元数据 169.254.x.x）、CGNAT 或保留段
 */
export function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.');
  if (parts.length !== 4) return true;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;

  const [a, b, c] = nums as [number, number, number, number];
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT / 云内网)
  if (a === 127) return true; // 127.0.0.0/8
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (Link-Local / 云元数据)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // 192.0.0.0/24, 192.0.2.0/24
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15
  if (a === 198 && b === 51 && c === 100) return true; // 198.51.100.0/24
  if (a === 203 && b === 0 && c === 113) return true; // 203.0.113.0/24
  if (a >= 224) return true; // 224.0.0.0/4 组播 & 240.0.0.0/4 保留/广播
  return false;
}

/**
 * 提取 IPv4-mapped IPv6（兼容点分 ::ffff:127.0.0.1 与 WHATWG URL 归一化 ::ffff:7f00:1）
 */
function extractEmbeddedIpv4FromIpv6(normalizedV6: string): string | null {
  const dottedMatch = normalizedV6.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (dottedMatch?.[1]) {
    return dottedMatch[1];
  }
  const hexMatch = normalizedV6.match(
    /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i,
  );
  if (hexMatch?.[1] && hexMatch?.[2]) {
    const hi = parseInt(hexMatch[1], 16);
    const lo = parseInt(hexMatch[2], 16);
    return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
  }
  return null;
}

/**
 * 判断 IPv4 / IPv6 地址是否属于内网、回环、元数据或保留地址
 */
export function isPrivateOrReservedIp(rawIp: string): boolean {
  const clean =
    rawIp
      .trim()
      .replace(/^\[|\]$/g, '')
      .split('%')[0] || '';
  if (!clean) return true;

  const version = net.isIP(clean);
  if (version === 4) {
    return isPrivateOrReservedIpv4(clean);
  }
  if (version !== 6) {
    return true;
  }

  const lower = clean.toLowerCase();
  if (
    lower === '::' ||
    lower === '::1' ||
    lower === '0:0:0:0:0:0:0:1' ||
    lower === '0:0:0:0:0:0:0:0'
  ) {
    return true;
  }

  const embeddedV4 = extractEmbeddedIpv4FromIpv6(lower);
  if (embeddedV4) {
    return isPrivateOrReservedIpv4(embeddedV4);
  }

  // fc00::/7 (Unique Local), fe80::/10 (Link-Local), ff00::/8 (Multicast)
  if (/^(fc|fd)/i.test(lower)) return true;
  if (/^fe[89ab]/i.test(lower)) return true;
  if (/^ff/i.test(lower)) return true;

  return false;
}

/**
 * 同步静态 URL 风险预检（识别显式私有 IP、十进制/八进制归一化 IP、IPv6 映射与内网域名）
 */
export function evaluateUrlSsrfSyntax(rawUrl: string): {
  blocked: boolean;
  host?: string;
  reason?: string;
} {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { blocked: true, reason: '无效的 URL 地址格式' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      blocked: true,
      host: parsed.hostname,
      reason: `仅允许 HTTP/HTTPS 协议，拒绝 ${parsed.protocol}`,
    };
  }

  if (parsed.username || parsed.password) {
    return {
      blocked: true,
      host: parsed.hostname,
      reason: '禁止在抓取 URL 中携带认证凭据',
    };
  }

  const unbracketedHost = parsed.hostname.replace(/^\[|\]$/g, '');
  if (isBlockedHostname(unbracketedHost)) {
    return {
      blocked: true,
      host: unbracketedHost,
      reason: `目标主机 (${unbracketedHost}) 属于本地或受保护元数据域名`,
    };
  }

  if (
    net.isIP(unbracketedHost) !== 0 &&
    isPrivateOrReservedIp(unbracketedHost)
  ) {
    return {
      blocked: true,
      host: unbracketedHost,
      reason: `目标 IP (${unbracketedHost}) 指向内网、回环或云元数据受保护网段`,
    };
  }

  return { blocked: false, host: unbracketedHost };
}

const defaultDnsLookupAll: DnsLookupAllFn = async (hostname: string) => {
  return dns.lookup(hostname, { all: true, verbatim: true });
};

/**
 * 运行时强制公网安全校验（含真实 DNS 解析校验，防御 DNS Rebinding 与 302 跳转内网穿透）
 */
export async function assertSafePublicUrl(
  rawUrl: string,
  lookupFn: DnsLookupAllFn = defaultDnsLookupAll,
): Promise<URL> {
  const syntax = evaluateUrlSsrfSyntax(rawUrl);
  if (syntax.blocked) {
    throw new Error(`SSRF 安全拦截: ${syntax.reason}`);
  }

  const parsed = new URL(rawUrl);
  const host = parsed.hostname.replace(/^\[|\]$/g, '');

  if (net.isIP(host) === 0) {
    let records: Array<{ address: string; family: number }>;
    try {
      records = await lookupFn(host);
    } catch {
      throw new Error(`无法解析目标域名: ${host}`);
    }

    if (!records || records.length === 0) {
      throw new Error(`域名未返回有效解析记录: ${host}`);
    }

    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        throw new Error(
          `SSRF 安全拦截: 域名 ${host} 解析到受保护内网/本地地址 (${rec.address})`,
        );
      }
    }
  }

  return parsed;
}
