import type { ConfigService } from '@nestjs/config';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import sharp from 'sharp';
import type { PresentationSpec } from '../../types/presentation.types';
import {
  loadVisualDataUriMapSync,
  PresentationVisualService,
  resolveVisualAbsolutePath,
  resolveVisualProviderRoute,
} from './presentation-visual.service';

describe('PresentationVisualService', () => {
  const originalUploadDir = process.env.UPLOAD_DIR;
  const originalFetch = global.fetch;
  let tempDir: string;
  let samplePngBuffer: Buffer;
  let service: PresentationVisualService;

  const mockConfig = {
    get: jest.fn((key: string) => {
      if (key === 'ZHIPU_API_KEY') return 'test-zhipu-key';
      if (key === 'ZHIPU_BASE_URL') return 'https://mock-zhipu.test/v4';
      if (key === 'SILICONFLOW_API_KEY') return 'test-sf-key';
      if (key === 'SILICONFLOW_BASE_URL') return 'https://mock-sf.test/v1';
      return undefined;
    }),
  } as unknown as ConfigService;

  beforeAll(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ppt-visual-test-'));
    process.env.UPLOAD_DIR = tempDir;
    samplePngBuffer = await sharp({
      create: {
        width: 1024,
        height: 1024,
        channels: 3,
        background: { r: 37, g: 99, b: 235 },
      },
    })
      .png()
      .toBuffer();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    service = new PresentationVisualService(mockConfig);
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  afterAll(async () => {
    if (originalUploadDir === undefined) {
      delete process.env.UPLOAD_DIR;
    } else {
      process.env.UPLOAD_DIR = originalUploadDir;
    }
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('routes 16:9 to Zhipu primary and 3:4/1:1 to SiliconFlow primary', () => {
    expect(resolveVisualProviderRoute('16:9')[0]).toMatchObject({
      provider: 'zhipu',
      modelId: 'cogview-3-flash',
      requestSize: '1344x768',
    });
    expect(resolveVisualProviderRoute('3:4')[0]).toMatchObject({
      provider: 'siliconflow',
      modelId: 'Kwai-Kolors/Kolors',
      requestSize: '960x1280',
    });
    expect(resolveVisualProviderRoute('1:1')[0]).toMatchObject({
      provider: 'siliconflow',
      modelId: 'Kwai-Kolors/Kolors',
      requestSize: '1024x1024',
    });
  });

  it('rejects path traversal attempts in resolveVisualAbsolutePath', () => {
    expect(resolveVisualAbsolutePath('../secret.jpg')).toBeNull();
    expect(resolveVisualAbsolutePath('presentations/visuals/../../etc/passwd')).toBeNull();
    expect(resolveVisualAbsolutePath('images/user_gallery.jpg')).toBeNull();
    expect(
      resolveVisualAbsolutePath('presentations/visuals/ppt_demo01_s0_a1b2c3d4.jpg'),
    ).toContain(path.join('presentations', 'visuals', 'ppt_demo01_s0_a1b2c3d4.jpg'));
  });

  it('generates compressed JPEG visuals via dual-provider routing, falls back on primary error, and reuses cached visuals', async () => {
    const fetchMock = jest.fn(async (url: string | URL) => {
      const target = String(url);
      // 模拟硅基流动 3:4 首次失败，验证自动切换至智谱兜底
      if (target.startsWith('https://mock-sf.test/v1/images/generations')) {
        return new Response('rate limited', { status: 429 });
      }
      if (target.startsWith('https://mock-zhipu.test/v4/images/generations')) {
        return new Response(
          JSON.stringify({
            data: [{ url: 'https://cdn.mock.test/img.png' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (target === 'https://cdn.mock.test/img.png') {
        return new Response(new Uint8Array(samplePngBuffer), {
          status: 200,
          headers: { 'Content-Type': 'image/png' },
        });
      }
      throw new Error(`Unexpected URL: ${target}`);
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    const spec: PresentationSpec = {
      title: '双源配图容错验证',
      theme: 'editorial_cobalt',
      visualMode: 'showcase',
      slides: [
        {
          layout: 'cover',
          title: '双源配图容错验证',
          visualPrompt: 'cobalt architectural monolith',
        },
        {
          layout: 'section_divider',
          title: '核心章节',
          visualPrompt: 'quiet minimalist dark gallery',
        },
      ],
    };

    const firstPass = await service.hydrateSpecVisuals(spec, 'ppt_test001');
    expect(firstPass.generatedCount).toBe(2);
    expect(firstPass.reusedCount).toBe(0);
    expect(firstPass.failedCount).toBe(0);
    expect(firstPass.totalVisualCount).toBe(2);

    const coverAsset = firstPass.spec.slides[0].visualAsset!;
    const sectionAsset = firstPass.spec.slides[1].visualAsset!;
    expect(coverAsset.provider).toBe('zhipu'); // 硅基 429 后自动切智谱成功
    expect(coverAsset.width).toBe(960);
    expect(coverAsset.height).toBe(1280);
    expect(sectionAsset.provider).toBe('zhipu'); // 16:9 原生走智谱
    expect(sectionAsset.width).toBe(1344);
    expect(sectionAsset.height).toBe(768);

    // 验证落盘 JPEG 尺寸与 Data URI 内联读取
    const sectionAbs = resolveVisualAbsolutePath(sectionAsset.assetPath)!;
    const meta = await sharp(sectionAbs).metadata();
    expect(meta.format).toBe('jpeg');
    expect(meta.width).toBe(1344);
    expect(meta.height).toBe(768);

    const dataUris = loadVisualDataUriMapSync(firstPass.spec);
    expect(dataUris.size).toBe(2);
    expect(dataUris.get(0)).toMatch(/^data:image\/jpeg;base64,/);

    // 第二次调用（模拟 patch 未改文案或重渲染）：零网络请求直接复用磁盘资产
    fetchMock.mockClear();
    const secondPass = await service.hydrateSpecVisuals(
      firstPass.spec,
      'ppt_test002',
    );
    expect(secondPass.reusedCount).toBe(2);
    expect(secondPass.generatedCount).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('gracefully degrades without throwing when all upstream providers fail', async () => {
    const fetchMock = jest.fn(async () => new Response('upstream down', { status: 503 }));
    global.fetch = fetchMock as unknown as typeof fetch;

    const spec: PresentationSpec = {
      title: '全链路降级演练',
      theme: 'warm_sand',
      visualMode: 'editorial',
      slides: [
        { layout: 'cover', title: '封面' },
        { layout: 'image_text_split', title: '图文页', bullets: ['要点一'] },
      ],
    };

    const res = await service.hydrateSpecVisuals(spec, 'ppt_degrade01');
    expect(res.generatedCount).toBe(0);
    expect(res.failedCount).toBe(2);
    expect(res.totalVisualCount).toBe(0);
    expect(res.spec.slides[0].visualAsset).toBeUndefined();
    expect(res.spec.slides[1].visualAsset).toBeUndefined();
  });

  it('strips visuals and skips network calls when visualMode is none', async () => {
    const fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;

    const res = await service.hydrateSpecVisuals(
      {
        title: '纯矢量模式',
        theme: 'obsidian_slate',
        visualMode: 'none',
        slides: [
          {
            layout: 'cover',
            title: '纯矢量封面',
            visualAsset: {
              assetPath: 'presentations/visuals/ppt_old_s0_12345678.jpg',
              provider: 'siliconflow',
              modelId: 'Kwai-Kolors/Kolors',
              aspectRatio: '3:4',
              width: 960,
              height: 1280,
              promptHash: '1234567890abcdef',
            },
          },
        ],
      },
      'ppt_none01',
    );

    expect(res.totalVisualCount).toBe(0);
    expect(res.spec.slides[0].visualAsset).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('trims the bottom 7% edge band to remove upstream compliance watermarks before resizing', async () => {
    // 构造顶部纯深蓝 (16, 24, 48)、底部 6% 纯白 (255, 255, 255) 的模拟水印原图
    const topBand = await sharp({
      create: {
        width: 1000,
        height: 940,
        channels: 3,
        background: { r: 16, g: 24, b: 48 },
      },
    })
      .raw()
      .toBuffer();
    const bottomWatermarkBand = await sharp({
      create: {
        width: 1000,
        height: 60,
        channels: 3,
        background: { r: 255, g: 255, b: 255 },
      },
    })
      .raw()
      .toBuffer();
    const watermarkedPng = await sharp(
      Buffer.concat([topBand, bottomWatermarkBand]),
      { raw: { width: 1000, height: 1000, channels: 3 } },
    )
      .png()
      .toBuffer();

    const fetchMock = jest.fn(async (url: string | URL) => {
      const target = String(url);
      if (target.includes('/images/generations')) {
        return new Response(
          JSON.stringify({ images: [{ url: 'https://cdn.mock.test/wm.png' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(new Uint8Array(watermarkedPng), {
        status: 200,
        headers: { 'Content-Type': 'image/png' },
      });
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    const res = await service.hydrateSpecVisuals(
      {
        title: '水印裁切校验',
        theme: 'obsidian_gold',
        visualMode: 'editorial',
        slides: [{ layout: 'cover', title: '封面' }],
      },
      'ppt_wm001',
    );
    expect(res.generatedCount).toBe(1);
    const absPath = resolveVisualAbsolutePath(
      res.spec.slides[0].visualAsset?.assetPath,
    )!;
    const { data } = await sharp(absPath)
      .raw()
      .toBuffer({ resolveWithObject: true });
    // 检查右下角最后一行像素，白条水印应已被完整裁除（平均亮度 < 60）
    const lastRowOffset = (1280 - 1) * 960 * 3;
    const sampleR = data[lastRowOffset + (960 - 10) * 3];
    const sampleG = data[lastRowOffset + (960 - 10) * 3 + 1];
    const sampleB = data[lastRowOffset + (960 - 10) * 3 + 2];
    expect((sampleR + sampleG + sampleB) / 3).toBeLessThan(60);
  });

  it('supports single-slide regenerate with explicit providerPreference and 0-credit local upload without trimming bottom pixels', async () => {
    const calledUrls: string[] = [];
    const fetchMock = jest.fn(async (url: string | URL) => {
      const target = String(url);
      calledUrls.push(target);
      if (target.startsWith('https://mock-zhipu.test/v4/images/generations')) {
        return new Response(
          JSON.stringify({ data: [{ url: 'https://cdn.mock.test/zhipu-redraw.png' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (target === 'https://cdn.mock.test/zhipu-redraw.png') {
        return new Response(new Uint8Array(samplePngBuffer), {
          status: 200,
          headers: { 'Content-Type': 'image/png' },
        });
      }
      throw new Error(`Unexpected URL: ${target}`);
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    const spec: PresentationSpec = {
      title: '单页重绘测试',
      theme: 'obsidian_gold',
      visualMode: 'none',
      slides: [
        { layout: 'cover', title: '封面' },
        { layout: 'kpi_grid', title: '数据页', kpis: [{ label: 'A', value: '1' }] },
      ],
    };

    // 1. 指定 zhipu 偏好：即使 3:4 封面也优先直连智谱并自动激活 visualMode
    const redrawn = await service.regenerateSingleSlideVisual({
      spec,
      slideIndex: 0,
      presentationId: 'ppt_redraw01',
      customPrompt: '极简香槟金几何雕塑',
      providerPreference: 'zhipu',
    });
    expect(calledUrls[0]).toContain('mock-zhipu.test');
    expect(redrawn.asset.provider).toBe('zhipu');
    expect(redrawn.spec.visualMode).toBe('editorial');
    expect(redrawn.spec.slides[0].visualPrompt).toBe('极简香槟金几何雕塑');

    // 2. 数据页严禁重绘
    await expect(
      service.regenerateSingleSlideVisual({
        spec,
        slideIndex: 1,
        presentationId: 'ppt_redraw02',
      }),
    ).rejects.toThrow();

    // 3. 本地上传替换：保留完整构图、provider='upload'
    const uploaded = await service.saveUploadedSlideVisual({
      spec,
      slideIndex: 0,
      presentationId: 'ppt_upload01',
      fileBuffer: samplePngBuffer,
      mimetype: 'image/png',
      originalname: 'studio-photo.png',
    });
    expect(uploaded.asset.provider).toBe('upload');
    expect(uploaded.asset.modelId).toBe('user-upload');
    expect(uploaded.asset.width).toBe(960);
    expect(uploaded.asset.height).toBe(1280);
  });
});
