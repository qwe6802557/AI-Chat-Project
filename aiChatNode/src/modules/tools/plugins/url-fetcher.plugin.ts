import { Injectable } from '@nestjs/common';
import type {
  IToolPlugin,
  ToolExecutionResult,
  ToolMetadata,
  ToolRiskEvaluation,
} from '../types/tools.types';
import {
  assertSafePublicUrl,
  evaluateUrlSsrfSyntax,
  type DnsLookupAllFn,
} from '../utils/ssrf-guard.util';

const ALLOWED_TEXT_CONTENT_TYPES = [
  'text/',
  'application/json',
  'application/xhtml+xml',
  'application/xml',
  'application/rss+xml',
  'application/atom+xml',
];

@Injectable()
export class UrlFetcherPlugin implements IToolPlugin {
  private readonly maxTextLength = 40000;
  private readonly maxResponseBytes = 2 * 1024 * 1024;
  private readonly maxRedirects = 3;
  private readonly timeoutMs = 8000;
  private dnsLookup?: DnsLookupAllFn;

  readonly metadata: ToolMetadata = {
    id: 'url_fetcher',
    name: 'url_fetcher',
    title: '网页阅读器',
    description:
      '抓取指定 HTTP/HTTPS 网页内容，提取正文文字、标题与结构化排版内容',
    icon: 'link',
    category: 'network',
    supportsPresetMode: true,
    supportsFunctionCall: true,
    riskLevel: 'medium',
    parametersSchema: {
      type: 'object',
      properties: {
        url: {
          type: 'string',
          description: '待抓取的网页完整 URL 地址，以 http:// 或 https:// 开头',
        },
      },
      required: ['url'],
    },
  };

  /**
   * 注入自定义 DNS 解析器（供单元测试覆盖 DNS Rebinding 场景）
   */
  setDnsLookupForTest(fn?: DnsLookupAllFn): void {
    this.dnsLookup = fn;
  }

  /**
   * 动态评估目标地址风险（拦截 SSRF 及内网敏感地址）
   */
  evaluateRisk(args: Record<string, any>): ToolRiskEvaluation {
    const rawUrl = typeof args.url === 'string' ? args.url.trim() : '';
    if (!rawUrl) {
      return { level: 'low', requiresApproval: false };
    }

    const check = evaluateUrlSsrfSyntax(rawUrl);
    if (check.blocked) {
      return {
        level: 'high',
        requiresApproval: true,
        reason: `${check.reason}，存在内网穿透与 SSRF 风险`,
      };
    }

    return {
      level: 'medium',
      requiresApproval: false,
    };
  }

  async execute(args: Record<string, any>): Promise<ToolExecutionResult> {
    const startTime = Date.now();
    const rawUrl = typeof args.url === 'string' ? args.url.trim() : '';

    if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
      return {
        status: 'error',
        output: null,
        error: '请提供有效的 HTTP/HTTPS 网页地址',
        durationMs: Date.now() - startTime,
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      let currentUrl = rawUrl;
      let response: Response | null = null;

      for (let hop = 0; hop <= this.maxRedirects; hop++) {
        await assertSafePublicUrl(currentUrl, this.dnsLookup);

        const res = await fetch(currentUrl, {
          signal: controller.signal,
          redirect: 'manual',
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            Accept:
              'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8',
          },
        });

        if (res.status >= 300 && res.status < 400) {
          const location = res.headers.get('location');
          if (!location) {
            throw new Error(
              `网页重定向缺少 Location 响应头 (HTTP ${res.status})`,
            );
          }
          if (hop >= this.maxRedirects) {
            throw new Error(
              `网页重定向次数超过安全上限 (${this.maxRedirects} 次)`,
            );
          }
          currentUrl = new URL(location, currentUrl).toString();
          continue;
        }

        response = res;
        break;
      }

      if (!response || !response.ok) {
        const statusInfo = response
          ? `HTTP ${response.status} ${response.statusText}`
          : '无有效响应';
        throw new Error(`网页抓取失败: ${statusInfo}`);
      }

      const contentType = (
        response.headers.get('content-type') || ''
      ).toLowerCase();
      if (
        contentType &&
        !ALLOWED_TEXT_CONTENT_TYPES.some((prefix) =>
          contentType.includes(prefix),
        ) &&
        !contentType.includes('+json') &&
        !contentType.includes('+xml')
      ) {
        await response.body?.cancel().catch(() => {});
        throw new Error(
          `不支持抓取非文本资源类型 (${contentType.split(';')[0]})`,
        );
      }

      const contentLength = Number(response.headers.get('content-length') || 0);
      if (
        Number.isFinite(contentLength) &&
        contentLength > this.maxResponseBytes
      ) {
        await response.body?.cancel().catch(() => {});
        throw new Error(
          `目标网页响应体积超过安全上限 (${Math.round(this.maxResponseBytes / 1024 / 1024)}MB)`,
        );
      }

      const html = await this.readBodyWithByteLimit(
        response,
        this.maxResponseBytes,
      );
      const extractedText = this.cleanHtml(html);
      const title = this.extractTitle(html) || currentUrl;
      const durationMs = Date.now() - startTime;

      return {
        status: 'success',
        output: {
          url: currentUrl,
          title,
          content: extractedText.slice(0, this.maxTextLength),
          length: extractedText.length,
        },
        rawOutput: `# ${title}\n\n${extractedText.slice(0, this.maxTextLength)}`,
        durationMs,
      };
    } catch (error: any) {
      return {
        status: 'error',
        output: null,
        error: error.message || '网页抓取超时或网络阻断',
        durationMs: Date.now() - startTime,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * 按字节上限流式读取响应正文，防止超大响应体撑爆 V8 堆内存
   */
  private async readBodyWithByteLimit(
    response: Response,
    maxBytes: number,
  ): Promise<string> {
    if (!response.body || typeof response.body.getReader !== 'function') {
      const text = await response.text();
      if (Buffer.byteLength(text, 'utf8') > maxBytes) {
        throw new Error(
          `目标网页响应体积超过安全上限 (${Math.round(maxBytes / 1024 / 1024)}MB)`,
        );
      }
      return text;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    const parts: string[] = [];
    let totalBytes = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > maxBytes) {
            await reader.cancel().catch(() => {});
            throw new Error(
              `目标网页响应体积超过安全上限 (${Math.round(maxBytes / 1024 / 1024)}MB)`,
            );
          }
          parts.push(decoder.decode(value, { stream: true }));
        }
      }
      parts.push(decoder.decode());
      return parts.join('');
    } finally {
      reader.releaseLock();
    }
  }

  /**
   * 清理 HTML 提取纯文本正文
   */
  private cleanHtml(html: string): string {
    return html
      .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
      .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '')
      .replace(/<nav\b[^<]*(?:(?!<\/nav>)<[^<]*)*<\/nav>/gi, '')
      .replace(/<footer\b[^<]*(?:(?!<\/footer>)<[^<]*)*<\/footer>/gi, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&amp;/gi, '&')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /**
   * 提取网页标题
   */
  private extractTitle(html: string): string {
    const match = html.match(/<title[^>]*>([^<]+)<\/title>/i);
    return match ? match[1].trim() : '';
  }
}
