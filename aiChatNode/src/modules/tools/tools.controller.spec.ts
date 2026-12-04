import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import type { CreditsService } from '../credits/credits.service';
import {
  CreditBusinessType,
  DEFAULT_PPT_REVISUAL_CREDIT_COST,
} from '../credits/types/credits.types';
import type { FilesService } from '../files/files.service';
import type { PresentationRendererService } from './services/presentation-renderer.service';
import type { PresentationBrandService } from './services/presentation/presentation-brand.service';
import type { PresentationVisualService } from './services/presentation/presentation-visual.service';
import { ToolsController } from './tools.controller';
import type { ToolRegistryService } from './tools.registry.service';

describe('ToolsController (rethemePresentation)', () => {
  const loadSpecMock = jest.fn();
  const saveMock = jest.fn();
  const applyPatchMock = jest.fn();
  const renderPptxMock = jest.fn();
  const renderHtmlMock = jest.fn();

  const mockRegistry = {
    listTools: jest.fn(),
    executeTool: jest.fn(),
  } as unknown as ToolRegistryService;

  const mockFiles = {
    loadGeneratedPresentationSpec: loadSpecMock,
    saveGeneratedPresentation: saveMock,
  } as unknown as FilesService;

  const mockRenderer = {
    applyPatch: applyPatchMock,
    renderPptxBuffer: renderPptxMock,
    renderPreviewHtml: renderHtmlMock,
  } as unknown as PresentationRendererService;

  let controller: ToolsController;

  beforeEach(() => {
    jest.clearAllMocks();
    controller = new ToolsController(mockRegistry, mockFiles, mockRenderer);
  });

  it('re-renders presentation with 0 credits and increments version while keeping artifactId', async () => {
    loadSpecMock.mockResolvedValue({
      meta: {
        presentationId: 'ppt_v1',
        artifactId: 'ppt_v1',
        userId: 'user-1',
        sessionId: 'sess-1',
        version: 1,
      },
      spec: {
        title: 'Q3 经营复盘',
        theme: 'editorial_cobalt',
        slides: [{ layout: 'cover', title: 'Q3 经营复盘' }],
      },
    });
    applyPatchMock.mockReturnValue({
      title: 'Q3 经营复盘',
      theme: 'terracotta_atelier',
      customAccentHex: '#0EA5E9',
      slides: [{ layout: 'cover', title: 'Q3 经营复盘' }],
    });
    renderPptxMock.mockResolvedValue(Buffer.from('PK-rethemed'));
    renderHtmlMock.mockReturnValue('<html>rethemed</html>');
    saveMock.mockImplementation(async (payload) => ({
      meta: {
        presentationId: payload.presentationId,
        artifactId: payload.artifactId,
        userId: payload.userId,
        sessionId: payload.sessionId,
        title: payload.spec.title,
        theme: payload.spec.theme,
        customAccentHex: payload.spec.customAccentHex,
        slideCount: 1,
        sizeBytes: payload.pptxBuffer.length,
        fileName: 'Q3 经营复盘.pptx',
        version: payload.version,
        createdAt: '2026-12-04T12:00:00.000Z',
        updatedAt: '2026-12-04T12:00:00.000Z',
      },
      downloadUrl: `/files/generated/${payload.presentationId}/download?sig=1`,
      previewUrl: `/files/generated/${payload.presentationId}/preview?sig=1`,
    }));

    const result = await controller.rethemePresentation(
      'ppt_v1',
      { theme: 'terracotta_atelier', customAccentHex: '#0EA5E9' },
      'user-1',
    );

    expect(loadSpecMock).toHaveBeenCalledWith('ppt_v1', 'user-1');
    expect(applyPatchMock).toHaveBeenCalledWith(expect.any(Object), {
      updateTheme: 'terracotta_atelier',
      updateCustomAccentHex: '#0EA5E9',
    });
    expect(result.presentation.artifactId).toBe('ppt_v1');
    expect(result.presentation.version).toBe(2);
    expect(result.presentation.creditsCharged).toBe(0);
    expect(result.presentation.theme).toBe('terracotta_atelier');
    expect(result.presentation.themeLabel).toBe('暖陶艺术建筑');
    expect(result.presentation.customAccentHex).toBe('#0EA5E9');
    expect(result.message).toContain('0 积分');
  });

  it('rejects unauthenticated or non-owner retheme requests', async () => {
    await expect(
      controller.rethemePresentation('ppt_v1', { theme: 'obsidian_gold' }, ''),
    ).rejects.toThrow(UnauthorizedException);

    loadSpecMock.mockRejectedValue(
      new BadRequestException('无权访问或修改该演示文稿'),
    );
    await expect(
      controller.rethemePresentation(
        'ppt_v1',
        { theme: 'obsidian_gold' },
        'other-user',
      ),
    ).rejects.toThrow('无权访问或修改该演示文稿');
  });

  it('handles revisual regenerate with 5-credit deduction/refund, 0-credit remove, and rejects data slides', async () => {
    const deductMock = jest.fn().mockResolvedValue({ remaining: 1995 });
    const refundMock = jest.fn().mockResolvedValue({ remaining: 2000 });
    const regenMock = jest.fn();
    const uploadSlideMock = jest.fn();
    const resolveBrandMock = jest.fn();

    const fullController = new ToolsController(
      mockRegistry,
      mockFiles,
      mockRenderer,
      {
        deductDirectCredits: deductMock,
        refundDirectCredits: refundMock,
      } as unknown as CreditsService,
      {
        regenerateSingleSlideVisual: regenMock,
        saveUploadedSlideVisual: uploadSlideMock,
      } as unknown as PresentationVisualService,
      {
        resolveBrandKitForUser: resolveBrandMock,
        getUserBrandLogo: jest.fn(),
        uploadUserBrandLogo: jest.fn(),
        deleteUserBrandLogo: jest.fn(),
      } as unknown as PresentationBrandService,
    );

    const baseSpec = {
      title: '战略蓝图',
      theme: 'obsidian_gold',
      visualMode: 'showcase',
      slides: [
        { layout: 'cover', title: '封面', visualPrompt: 'gold monolith' },
        { layout: 'kpi_grid', title: '核心数据页', kpis: [{ label: '营收', value: '100万' }] },
        { layout: 'image_text_split', title: '协同中枢', bullets: ['A'] },
      ],
    };

    loadSpecMock.mockResolvedValue({
      meta: { presentationId: 'ppt_v1', artifactId: 'ppt_v1', userId: 'user-1', version: 1 },
      spec: baseSpec,
    });

    // 1. 摘要仅返回可配图视觉页（排除 kpi_grid）
    const summary = await fullController.getPresentationSlidesSummary('ppt_v1', 'user-1');
    expect(summary.slides.map((s) => s.slideIndex)).toEqual([0, 2]);
    expect(summary.revisualCreditCost).toBe(5);

    // 2. 数据页（kpi_grid）严禁重绘且不扣积分
    await expect(
      fullController.revisualPresentationSlide(
        'ppt_v1',
        { slideIndex: 1, action: 'regenerate' },
        undefined,
        'user-1',
      ),
    ).rejects.toThrow(BadRequestException);
    expect(deductMock).not.toHaveBeenCalled();

    // 3. AI 单页重绘成功：预扣 5 积分并返回 v2
    regenMock.mockResolvedValueOnce({
      spec: {
        ...baseSpec,
        slides: baseSpec.slides.map((s, idx) =>
          idx === 2
            ? {
                ...s,
                visualPrompt: '新画面描述',
                visualAsset: {
                  assetPath: 'presentations/visuals/ppt_v2_s2_12345678.jpg',
                  provider: 'zhipu',
                  modelId: 'cogview-3-flash',
                  aspectRatio: '3:4',
                  width: 960,
                  height: 1280,
                  promptHash: '1234567890abcdef',
                },
              }
            : s,
        ),
      },
      asset: {},
    });
    renderPptxMock.mockResolvedValue(Buffer.from('PK-revisual'));
    renderHtmlMock.mockReturnValue('<html>revisual</html>');
    saveMock.mockImplementation(async (payload) => ({
      meta: {
        presentationId: payload.presentationId,
        artifactId: payload.artifactId,
        userId: payload.userId,
        title: payload.spec.title,
        theme: payload.spec.theme,
        slideCount: payload.spec.slides.length,
        sizeBytes: payload.pptxBuffer.length,
        fileName: '战略蓝图.pptx',
        version: payload.version,
        createdAt: '2026-12-05T06:55:00.000Z',
      },
      downloadUrl: `/files/generated/${payload.presentationId}/download`,
      previewUrl: `/files/generated/${payload.presentationId}/preview`,
    }));

    const regenRes = await fullController.revisualPresentationSlide(
      'ppt_v1',
      {
        slideIndex: 2,
        action: 'regenerate',
        visualPrompt: '新画面描述',
        providerPreference: 'zhipu',
      },
      undefined,
      'user-1',
    );
    expect(deductMock).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        amount: DEFAULT_PPT_REVISUAL_CREDIT_COST,
        businessType: CreditBusinessType.PPT_GENERATION,
      }),
    );
    expect(refundMock).not.toHaveBeenCalled();
    expect(regenRes.presentation.version).toBe(2);
    expect(regenRes.presentation.creditsCharged).toBe(5);

    // 4. AI 重绘失败时自动全额退还 5 积分
    regenMock.mockRejectedValueOnce(new Error('上游生图超时'));
    await expect(
      fullController.revisualPresentationSlide(
        'ppt_v1',
        { slideIndex: 2, action: 'regenerate' },
        undefined,
        'user-1',
      ),
    ).rejects.toThrow('5 积分已全额退还');
    expect(refundMock).toHaveBeenCalledTimes(1);

    // 5. 移除配图消耗 0 积分
    deductMock.mockClear();
    const removeRes = await fullController.revisualPresentationSlide(
      'ppt_v1',
      { slideIndex: 2, action: 'remove' },
      undefined,
      'user-1',
    );
    expect(deductMock).not.toHaveBeenCalled();
    expect(removeRes.presentation.creditsCharged).toBe(0);
  });
});
