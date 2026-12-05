import { BadRequestException } from '@nestjs/common';
import { CreditBusinessType, DEFAULT_PPT_CREDIT_COST } from '../../credits/types/credits.types';
import type { CreditsService } from '../../credits/credits.service';
import type { FilesService } from '../../files/files.service';
import type { PresentationRendererService } from '../services/presentation-renderer.service';
import type { PresentationVisualService } from '../services/presentation/presentation-visual.service';
import { PresentationGeneratorPlugin } from './presentation-generator.plugin';

describe('PresentationGeneratorPlugin', () => {
  const deductMock = jest.fn();
  const refundMock = jest.fn();
  const saveMock = jest.fn();
  const loadSpecMock = jest.fn();
  const normalizeMock = jest.fn();
  const applyPatchMock = jest.fn();
  const renderPptxMock = jest.fn();
  const renderHtmlMock = jest.fn();

  const mockCredits = {
    deductDirectCredits: deductMock,
    refundDirectCredits: refundMock,
  } as unknown as CreditsService;

  const mockFiles = {
    saveGeneratedPresentation: saveMock,
    loadGeneratedPresentationSpec: loadSpecMock,
  } as unknown as FilesService;

  const mockRenderer = {
    normalizeAndValidateSpec: normalizeMock,
    applyPatch: applyPatchMock,
    renderPptxBuffer: renderPptxMock,
    renderPreviewHtml: renderHtmlMock,
  } as unknown as PresentationRendererService;

  let plugin: PresentationGeneratorPlugin;

  beforeEach(() => {
    jest.clearAllMocks();
    plugin = new PresentationGeneratorPlugin(
      mockRenderer,
      mockFiles,
      mockCredits,
    );
  });

  const sampleSpec = {
    title: 'Q3 经营复盘',
    theme: 'editorial_cobalt',
    slides: [{ layout: 'cover', title: 'Q3 经营复盘' }],
  };

  it('deducts 30 credits and saves dual-track artifacts on success', async () => {
    normalizeMock.mockReturnValue(sampleSpec);
    deductMock.mockResolvedValue({ remaining: 1970 });
    renderPptxMock.mockResolvedValue(Buffer.from('PK-pptx'));
    renderHtmlMock.mockReturnValue('<html>preview</html>');
    saveMock.mockResolvedValue({
      meta: {
        presentationId: 'ppt_abc12345',
        artifactId: 'ppt_abc12345',
        version: 1,
        title: 'Q3 经营复盘',
        theme: 'editorial_cobalt',
        slideCount: 1,
        sizeBytes: 7,
        fileName: 'Q3 经营复盘.pptx',
        createdAt: '2026-12-03T16:00:00.000Z',
      },
      downloadUrl: '/files/generated/ppt_abc12345/download?expires=1&signature=a',
      previewUrl: '/files/generated/ppt_abc12345/preview?expires=1&signature=b',
    });

    const result = await plugin.execute(
      { mode: 'create', spec: sampleSpec },
      { userId: 'user-1', sessionId: 'sess-1', toolCallId: 'call_1' },
    );

    expect(result.status).toBe('success');
    expect(deductMock).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        amount: DEFAULT_PPT_CREDIT_COST,
        businessType: CreditBusinessType.PPT_GENERATION,
        businessId: 'call_1',
      }),
    );
    expect(refundMock).not.toHaveBeenCalled();
    expect(result.output.presentation.creditsCharged).toBe(30);
    expect(result.output.presentation.downloadUrl).toContain('/download?');
  });

  it('blocks rendering without refund when credits are insufficient', async () => {
    normalizeMock.mockReturnValue(sampleSpec);
    deductMock.mockRejectedValue(
      new BadRequestException('积分不足，本次需要 30 积分，剩余 10 积分'),
    );

    const result = await plugin.execute(
      { mode: 'create', spec: sampleSpec },
      { userId: 'user-1', sessionId: 'sess-1' },
    );

    expect(result.status).toBe('error');
    expect(result.error).toContain('积分不足');
    expect(renderPptxMock).not.toHaveBeenCalled();
    expect(refundMock).not.toHaveBeenCalled();
  });

  it('automatically refunds 30 credits when rendering fails after deduction', async () => {
    normalizeMock.mockReturnValue(sampleSpec);
    deductMock.mockResolvedValue({ remaining: 1970 });
    renderPptxMock.mockRejectedValue(new Error('磁盘写入失败'));
    refundMock.mockResolvedValue({ remaining: 2000 });

    const result = await plugin.execute(
      { mode: 'create', spec: sampleSpec },
      { userId: 'user-1', sessionId: 'sess-1', toolCallId: 'call_fail' },
    );

    expect(result.status).toBe('error');
    expect(result.error).toContain('已全额退还 30 积分');
    expect(result.output.creditsRefunded).toBe(30);
    expect(refundMock).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        amount: 30,
        businessType: CreditBusinessType.PPT_GENERATION,
        businessId: 'call_fail',
      }),
    );
  });

  it('supports patch mode reusing artifactId and incrementing version', async () => {
    loadSpecMock.mockResolvedValue({
      meta: {
        presentationId: 'ppt_v1',
        artifactId: 'ppt_v1',
        version: 1,
      },
      spec: sampleSpec,
    });
    applyPatchMock.mockReturnValue({
      ...sampleSpec,
      theme: 'obsidian_slate',
    });
    deductMock.mockResolvedValue({ remaining: 1940 });
    renderPptxMock.mockResolvedValue(Buffer.from('PK-v2'));
    renderHtmlMock.mockReturnValue('<html>v2</html>');
    saveMock.mockImplementation(async (payload) => ({
      meta: {
        ...payload.spec,
        presentationId: payload.presentationId,
        artifactId: payload.artifactId,
        version: payload.version,
        slideCount: 1,
        sizeBytes: 5,
        fileName: 'Q3 经营复盘.pptx',
        createdAt: '2026-12-03T16:05:00.000Z',
      },
      downloadUrl: '/files/generated/v2/download',
      previewUrl: '/files/generated/v2/preview',
    }));

    const result = await plugin.execute(
      {
        mode: 'patch',
        basePresentationId: 'ppt_v1',
        patch: { updateTheme: 'obsidian_slate' },
      },
      { userId: 'user-1', sessionId: 'sess-1' },
    );

    expect(result.status).toBe('success');
    expect(result.output.presentation.artifactId).toBe('ppt_v1');
    expect(result.output.presentation.version).toBe(2);
    expect(result.output.presentation.themeLabel).toBe('深炭精密商务');
  });

  it('exposes explicit nested JSON schema properties for slides in create and patch modes', () => {
    const schema = plugin.metadata.parametersSchema as Record<string, any>;
    const slideProps = schema.properties.spec.properties.slides.items.properties;
    expect(slideProps.chart.properties.categories).toBeDefined();
    expect(slideProps.chart.properties.series.items.properties.values).toBeDefined();
    expect(slideProps.table.properties.headers).toBeDefined();
    expect(slideProps.columns.items.properties.points).toBeDefined();
    expect(slideProps.steps.items.properties.phase).toBeDefined();
    expect(slideProps.steps.items.properties.detail).toBeDefined();
    expect(
      schema.properties.patch.properties.appendSlides.items.properties.steps
        .properties,
    ).toBeUndefined();
    expect(
      schema.properties.patch.properties.appendSlides.items.properties.steps
        .items.properties.detail,
    ).toBeDefined();
    expect(schema.properties.spec.properties.theme.enum).toHaveLength(8);
    expect(slideProps.layout.enum).toHaveLength(16);
    expect(slideProps.layout.enum).toEqual(
      expect.arrayContaining([
        'image_text_split',
        'funnel_flow',
        'layered_architecture',
        'quadrant_matrix',
      ]),
    );
    expect(slideProps.funnel.properties.stages.items.properties.label).toBeDefined();
    expect(
      slideProps.architecture.properties.layers.items.properties.modules,
    ).toBeDefined();
    expect(slideProps.quadrant.properties.topRight.properties.items).toBeDefined();
    expect(slideProps.visualPrompt).toBeDefined();
    expect(slideProps.visualCaption).toBeDefined();
    expect(schema.properties.spec.properties.visualMode.enum).toEqual([
      'none',
      'editorial',
      'showcase',
    ]);
    expect(slideProps.kpis.items.properties.progress).toBeDefined();
    expect(slideProps.chart.properties.targetLine).toBeDefined();
    expect(slideProps.bentoItems.items.properties.metric).toBeDefined();
    expect(slideProps.quoteAuthor).toBeDefined();
    expect(slideProps.speakerNotes).toBeDefined();
    expect(schema.properties.spec.properties.customAccentHex).toBeDefined();
    expect(schema.properties.patch.properties.updateCustomAccentHex).toBeDefined();
    expect(schema.properties.patch.properties.updateVisualMode).toBeDefined();
  });

  it('propagates context.pptStyle.visualMode and hydrates visuals via PresentationVisualService', async () => {
    const hydrateMock = jest.fn(async (spec) => ({
      spec: {
        ...spec,
        slides: spec.slides.map((s: any, idx: number) =>
          idx === 0
            ? {
                ...s,
                visualAsset: {
                  assetPath: 'presentations/visuals/ppt_hydrated_s0_12345678.jpg',
                  provider: 'siliconflow',
                  modelId: 'Kwai-Kolors/Kolors',
                  aspectRatio: '3:4',
                  width: 960,
                  height: 1280,
                  promptHash: '1234567890abcdef',
                },
              }
            : s,
        ),
      },
      generatedCount: 1,
      reusedCount: 0,
      failedCount: 0,
      totalVisualCount: 1,
    }));

    const visualPlugin = new PresentationGeneratorPlugin(
      mockRenderer,
      mockFiles,
      mockCredits,
      { hydrateSpecVisuals: hydrateMock } as unknown as PresentationVisualService,
    );

    normalizeMock.mockImplementation((raw) => raw);
    deductMock.mockResolvedValue({ remaining: 1970 });
    renderPptxMock.mockResolvedValue(Buffer.from('PK-vis'));
    renderHtmlMock.mockReturnValue('<html>vis</html>');
    saveMock.mockImplementation(async (payload) => ({
      meta: {
        presentationId: payload.presentationId,
        artifactId: payload.artifactId,
        version: payload.version,
        title: payload.spec.title,
        theme: payload.spec.theme,
        slideCount: payload.spec.slides.length,
        sizeBytes: payload.pptxBuffer.length,
        fileName: 'Q3 经营复盘.pptx',
        createdAt: '2026-12-05T06:00:00.000Z',
      },
      downloadUrl: '/files/generated/vis/download',
      previewUrl: '/files/generated/vis/preview',
    }));

    const res = await visualPlugin.execute(
      { mode: 'create', spec: sampleSpec },
      {
        userId: 'user-1',
        sessionId: 'sess-1',
        toolCallId: 'call_vis_1',
        pptStyle: { visualMode: 'showcase' },
      },
    );

    expect(res.status).toBe('success');
    expect(normalizeMock).toHaveBeenCalledWith(
      expect.objectContaining({ visualMode: 'showcase' }),
    );
    expect(hydrateMock).toHaveBeenCalledTimes(1);
    expect(res.output.presentation.visualMode).toBe('showcase');
    expect(res.output.presentation.visualCount).toBe(1);
    expect(res.output.presentation.infographicCount).toBe(0);
    expect(res.output.message).toContain('含 1 张定制配图');
  });

  it('reports infographicCount in presentation metadata and summary message', async () => {
    normalizeMock.mockImplementation((raw) => raw);
    deductMock.mockResolvedValue({ remaining: 1970 });
    renderPptxMock.mockResolvedValue(Buffer.from('PK-info'));
    renderHtmlMock.mockReturnValue('<html>info</html>');
    saveMock.mockImplementation(async (payload) => ({
      meta: {
        presentationId: payload.presentationId,
        artifactId: payload.artifactId,
        version: payload.version,
        title: payload.spec.title,
        theme: payload.spec.theme,
        slideCount: payload.spec.slides.length,
        sizeBytes: payload.pptxBuffer.length,
        fileName: '战略蓝图.pptx',
        createdAt: '2026-12-05T08:00:00.000Z',
      },
      downloadUrl: '/files/generated/info/download',
      previewUrl: '/files/generated/info/preview',
    }));

    const res = await plugin.execute(
      {
        mode: 'create',
        spec: {
          title: '战略蓝图',
          theme: 'editorial_cobalt',
          slides: [
            { layout: 'cover', title: '战略蓝图' },
            {
              layout: 'funnel_flow',
              title: '转化漏斗',
              funnel: { stages: [{ label: '曝光' }, { label: '签约' }] },
            },
            {
              layout: 'layered_architecture',
              title: '平台架构',
              architecture: {
                layers: [
                  { name: '应用层', modules: [{ name: '工作台' }] },
                  { name: '底座层', modules: [{ name: '模型网关' }] },
                ],
              },
            },
          ],
        },
      },
      {
        userId: 'user-1',
        sessionId: 'sess-1',
        toolCallId: 'call_info_1',
      },
    );

    expect(res.status).toBe('success');
    expect(res.output.presentation.infographicCount).toBe(2);
    expect(res.output.message).toContain('含 2 页矢量信息图');
  });
});
