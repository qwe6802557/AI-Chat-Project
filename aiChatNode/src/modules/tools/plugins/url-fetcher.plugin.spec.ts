import { UrlFetcherPlugin } from './url-fetcher.plugin';
import {
  evaluateUrlSsrfSyntax,
  isPrivateOrReservedIp,
} from '../utils/ssrf-guard.util';

describe('UrlFetcherPlugin & SSRF Guard P0 安全加固', () => {
  let plugin: UrlFetcherPlugin;
  const originalFetch = global.fetch;

  beforeEach(() => {
    plugin = new UrlFetcherPlugin();
  });

  afterEach(() => {
    plugin.setDnsLookupForTest(undefined);
    global.fetch = originalFetch;
  });

  it('识别并拦截回环、十进制畸形 IP、IPv4 映射 IPv6、CGNAT 与云元数据地址', () => {
    expect(evaluateUrlSsrfSyntax('http://127.0.0.1:8000/v1').blocked).toBe(
      true,
    );
    expect(evaluateUrlSsrfSyntax('http://2130706433/admin').blocked).toBe(true);
    expect(
      evaluateUrlSsrfSyntax('http://[::ffff:127.0.0.1]:3000/').blocked,
    ).toBe(true);
    expect(
      evaluateUrlSsrfSyntax('http://169.254.169.254/latest/meta-data/').blocked,
    ).toBe(true);
    expect(evaluateUrlSsrfSyntax('http://169.254.0.23/').blocked).toBe(true);
    expect(
      evaluateUrlSsrfSyntax('http://metadata.tencentyun.com/').blocked,
    ).toBe(true);
    expect(evaluateUrlSsrfSyntax('http://100.64.10.5/').blocked).toBe(true);
    expect(evaluateUrlSsrfSyntax('file:///etc/passwd').blocked).toBe(true);
    expect(isPrivateOrReservedIp('93.184.216.34')).toBe(false);

    const risk = plugin.evaluateRisk({
      url: 'http://[::ffff:127.0.0.1]:8000/v1',
    });
    expect(risk.level).toBe('high');
    expect(risk.requiresApproval).toBe(true);
  });

  it('拦截 DNS Rebinding（公网域名解析出私有 IP 时拒绝发起 HTTP 请求）', async () => {
    const fetchSpy = jest.fn();
    global.fetch = fetchSpy as unknown as typeof fetch;

    plugin.setDnsLookupForTest(() =>
      Promise.resolve([{ address: '10.12.0.5', family: 4 }]),
    );

    const res = await plugin.execute({
      url: 'https://rebind-attack.example.com/data',
    });
    expect(res.status).toBe('error');
    expect(res.error).toContain('SSRF 安全拦截');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('拦截 302 重定向内网穿透（公网 URL 跳转至 127.0.0.1:8000 时在第二跳前阻断）', async () => {
    plugin.setDnsLookupForTest(() =>
      Promise.resolve([{ address: '93.184.216.34', family: 4 }]),
    );

    const fetchSpy = jest.fn().mockResolvedValueOnce(
      new Response(null, {
        status: 302,
        headers: { Location: 'http://127.0.0.1:8000/v1/models' },
      }),
    );
    global.fetch = fetchSpy as unknown as typeof fetch;

    const res = await plugin.execute({ url: 'https://short.example.com/jump' });
    expect(res.status).toBe('error');
    expect(res.error).toContain('SSRF 安全拦截');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('拒绝非文本二进制响应并在无 Content-Length 的超大流式响应超过 2MB 时立即熔断', async () => {
    plugin.setDnsLookupForTest(() =>
      Promise.resolve([{ address: '93.184.216.34', family: 4 }]),
    );

    // 1) 二进制 Content-Type 拦截
    global.fetch = jest.fn().mockResolvedValueOnce(
      new Response('binary', {
        status: 200,
        headers: { 'Content-Type': 'application/octet-stream' },
      }),
    ) as unknown as typeof fetch;

    const binRes = await plugin.execute({
      url: 'https://cdn.example.com/archive.bin',
    });
    expect(binRes.status).toBe('error');
    expect(binRes.error).toContain('不支持抓取非文本资源类型');

    // 2) 超 2MB 无 Content-Length 流式大包熔断（模拟 20MB 无限流，读取至 >2MB 立即 cancel 终止）
    let chunkCount = 0;
    let streamCancelled = false;
    const oneMbChunk = new Uint8Array(1024 * 1024).fill(65);
    const hugeStream = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunkCount += 1;
        if (chunkCount <= 20) {
          controller.enqueue(oneMbChunk);
        } else {
          controller.close();
        }
      },
      cancel() {
        streamCancelled = true;
      },
    });

    global.fetch = jest.fn().mockResolvedValueOnce(
      new Response(hugeStream, {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      }),
    ) as unknown as typeof fetch;

    const oomRes = await plugin.execute({
      url: 'https://large.example.com/infinite.html',
    });
    expect(oomRes.status).toBe('error');
    expect(oomRes.error).toContain('超过安全上限 (2MB)');
    expect(streamCancelled).toBe(true);
    expect(chunkCount).toBeLessThanOrEqual(4);
  });

  it('合法公网 HTML 网页正常提取标题与清洗后正文', async () => {
    plugin.setDnsLookupForTest(() =>
      Promise.resolve([{ address: '93.184.216.34', family: 4 }]),
    );
    global.fetch = jest.fn().mockResolvedValueOnce(
      new Response(
        '<html><head><title>ERJ 技术文档</title></head><body><script>alert(1)</script><p>核心架构说明</p></body></html>',
        {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        },
      ),
    ) as unknown as typeof fetch;

    const okRes = await plugin.execute({
      url: 'https://docs.example.com/arch',
    });
    expect(okRes.status).toBe('success');
    expect((okRes.output as { title: string; content: string }).title).toBe(
      'ERJ 技术文档',
    );
    expect(
      (okRes.output as { title: string; content: string }).content,
    ).toContain('核心架构说明');
    expect(
      (okRes.output as { title: string; content: string }).content,
    ).not.toContain('alert(1)');
  });
});
