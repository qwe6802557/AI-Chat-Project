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

  it('supports GET editor-data and 0-credit lossless POST edit-slides with reordering and deletion', async () => {
    const baseSpec = {
      title: '2026 平台架构蓝图',
      subtitle: '初版副标题',
      theme: 'editorial_cobalt' as const,
      slides: [
        {
          layout: 'cover' as const,
          title: '2026 平台架构蓝图',
          subtitle: '初版副标题',
          speakerNotes: '开场致谢',
          visualAsset: {
            assetPath: 'presentations/visuals/ppt_x_s0.jpg',
            provider: 'siliconflow' as const,
            modelId: 'Kwai-Kolors/Kolors',
            aspectRatio: '3:4' as const,
            width: 960,
            height: 1280,
            promptHash: 'abc12345',
          },
        },
        {
          layout: 'funnel_flow' as const,
          title: '年度转化漏斗',
          funnel: {
            stages: [
              { label: '曝光', value: '10 万', numericValue: 100000 },
              { label: '签约', value: '2,560', numericValue: 2560 },
            ],
          },
          bullets: ['原洞察一'],
          takeaway: '原结论',
          speakerNotes: '漏斗讲稿',
        },
        {
          layout: 'summary' as const,
          title: '总结行动建议',
          bullets: ['建议 A', '建议 B'],
          speakerNotes: '总结讲稿',
        },
      ],
    };

    const loadMock = jest.fn().mockResolvedValue({
      meta: {
        presentationId: 'ppt_edit_1',
        artifactId: 'art_edit_1',
        sessionId: 'sess_1',
        version: 2,
        title: baseSpec.title,
      },
      spec: baseSpec,
    });
    const saveMock = jest.fn(async (payload) => ({
      meta: {
        presentationId: payload.presentationId,
        artifactId: payload.artifactId,
        version: payload.version,
        title: payload.spec.title,
        subtitle: payload.spec.subtitle,
        theme: payload.spec.theme,
        slideCount: payload.spec.slides.length,
        sizeBytes: payload.pptxBuffer.length,
        fileName: `${payload.spec.title}.pptx`,
        createdAt: '2026-12-05T15:30:00.000Z',
      },
      downloadUrl: '/files/generated/ppt_edit_2/download',
      previewUrl: '/files/generated/ppt_edit_2/preview',
    }));

    const editorController = new ToolsController(
      { listTools: jest.fn(), executeTool: jest.fn() } as any,
      {
        loadGeneratedPresentationSpec: loadMock,
        saveGeneratedPresentation: saveMock,
      } as any,
      {
        renderPptxBuffer: jest.fn().mockResolvedValue(Buffer.from('PK-edited')),
        renderPreviewHtml: jest.fn().mockReturnValue('<html>edited</html>'),
      } as any,
    );

    const editorData = await editorController.getPresentationEditorData(
      'ppt_edit_1',
      'user-1',
    );
    expect(editorData.totalSlides).toBe(3);
    expect(editorData.slides[1].layoutLabel).toBe('转化漏斗');
    expect(editorData.slides[1].hasStructuredData).toBe(true);
    expect(editorData.slides[0].hasVisual).toBe(true);

    // 调换第 2 页与第 1 页顺序、修改标题/要点/讲稿、删除第 3 页
    const edited = await editorController.editPresentationSlides(
      'ppt_edit_1',
      {
        title: '2026 平台架构蓝图（精修版）',
        slides: [
          {
            sourceIndex: 0,
            title: '2026 平台架构蓝图（精修版）',
            speakerNotes: '更新后的开场讲稿',
          },
          {
            sourceIndex: 1,
            title: '年度商业化增长漏斗（校准）',
            bullets: ['新洞察一', '新洞察二'],
            takeaway: '新结论',
            speakerNotes: '补充后的漏斗讲稿',
          },
        ],
      },
      'user-1',
    );

    expect(edited.presentation.version).toBe(3);
    expect(edited.presentation.slideCount).toBe(2);
    expect(edited.presentation.creditsCharged).toBe(0);
    expect(edited.presentation.visualCount).toBe(1);
    expect(edited.presentation.infographicCount).toBe(1);

    const savedSpec = saveMock.mock.calls[0][0].spec;
    expect(savedSpec.slides[0].visualAsset?.assetPath).toBe(
      'presentations/visuals/ppt_x_s0.jpg',
    );
    expect(savedSpec.slides[1].funnel?.stages).toHaveLength(2);
    expect(savedSpec.slides[1].bullets).toEqual(['新洞察一', '新洞察二']);
    expect(savedSpec.slides[1].speakerNotes).toBe('补充后的漏斗讲稿');

    // 越界 sourceIndex 拒绝
    await expect(
      editorController.editPresentationSlides(
        'ppt_edit_1',
        { slides: [{ sourceIndex: 9, title: '非法页' }] },
        'user-1',
      ),
    ).rejects.toThrow('无效的源页码');
  });

  it('delegates multi-brand preset CRUD and scoped logo uploads to PresentationBrandService', async () => {
    const uploadLogoMock = jest.fn().mockResolvedValue({
      logoId: 'logo_abcdef123456',
      assetPath: 'presentations/brands/user-1/logo_abcdef123456.png',
      tone: 'dark',
      width: 240,
      height: 80,
      updatedAt: '2026-12-05T08:00:00.000Z',
      previewDataUri: 'data:image/png;base64,abc',
    });
    const listPresetsMock = jest.fn().mockResolvedValue({
      presets: [],
      maxPresets: 8,
      currentLogo: null,
    });
    const createPresetMock = jest.fn().mockResolvedValue({
      preset: {
        id: 'preset_aabbccddeeff',
        name: '星澜蓝',
        theme: 'editorial_cobalt',
        isDefault: true,
        logo: null,
        createdAt: '2026-12-05T08:00:00.000Z',
        updatedAt: '2026-12-05T08:00:00.000Z',
      },
      presets: [],
    });
    const updatePresetMock = jest.fn().mockResolvedValue({
      preset: {
        id: 'preset_aabbccddeeff',
        name: '星澜鎏金',
        theme: 'obsidian_gold',
        isDefault: true,
        logo: null,
        createdAt: '2026-12-05T08:00:00.000Z',
        updatedAt: '2026-12-05T08:01:00.000Z',
      },
      presets: [],
    });
    const deletePresetMock = jest.fn().mockResolvedValue({
      deleted: true,
      presets: [],
    });

    const brandController = new ToolsController(
      mockRegistry,
      mockFiles,
      mockRenderer,
      undefined,
      undefined,
      {
        uploadUserBrandLogo: uploadLogoMock,
        listUserBrandPresets: listPresetsMock,
        createUserBrandPreset: createPresetMock,
        updateUserBrandPreset: updatePresetMock,
        deleteUserBrandPreset: deletePresetMock,
      } as unknown as PresentationBrandService,
    );

    await brandController.uploadBrandLogo(
      { buffer: Buffer.from('png') } as Express.Multer.File,
      'preset',
      'user-1',
    );
    expect(uploadLogoMock).toHaveBeenCalledWith(
      'user-1',
      expect.any(Object),
      { setAsCurrent: false },
    );

    const listed = await brandController.listBrandPresets('user-1');
    expect(listed.maxPresets).toBe(8);

    const created = await brandController.createBrandPreset(
      { name: '星澜蓝', theme: 'editorial_cobalt', isDefault: true },
      'user-1',
    );
    expect(created.message).toContain('星澜蓝');

    const updated = await brandController.updateBrandPreset(
      'preset_aabbccddeeff',
      { name: '星澜鎏金', theme: 'obsidian_gold' },
      'user-1',
    );
    expect(updated.message).toContain('星澜鎏金');

    const deleted = await brandController.deleteBrandPreset(
      'preset_aabbccddeeff',
      'user-1',
    );
    expect(deleted.deleted).toBe(true);
  });

  it('forwards authenticated user context on executeTool and serves presentation list/themes/delete endpoints', async () => {
    const executeMock = jest.fn().mockResolvedValue({
      id: 'exec-1',
      name: 'generate_presentation',
      title: 'PPT 生成引擎',
      callType: 'user_preset',
      args: {},
      result: { status: 'success', output: {}, durationMs: 12 },
      createdAt: '2026-12-21T00:00:00.000Z',
    });
    const listMock = jest.fn().mockResolvedValue([
      {
        presentationId: 'ppt_list_1',
        artifactId: 'ppt_list_1',
        version: 1,
        title: '季度复盘',
        theme: 'editorial_cobalt',
        slideCount: 8,
        sizeBytes: 12345,
        fileName: '季度复盘.pptx',
        downloadUrl: '/files/generated/ppt_list_1/download?signature=abc',
        previewUrl: '/files/generated/ppt_list_1/preview?signature=abc',
        createdAt: '2026-12-21T00:00:00.000Z',
      },
    ]);
    const deleteMock = jest
      .fn()
      .mockResolvedValue({ deleted: true, presentationId: 'ppt_list_1' });

    const pptController = new ToolsController(
      { listTools: jest.fn(), executeTool: executeMock } as any,
      {
        listGeneratedPresentations: listMock,
        deleteGeneratedPresentation: deleteMock,
      } as any,
      {} as any,
    );

    await pptController.executeTool(
      {
        name: 'generate_presentation',
        args: { mode: 'create' },
        sessionId: 'sess-1',
        toolCallId: 'call-1',
        pptStyle: { theme: 'obsidian_slate', visualMode: 'editorial' },
      },
      'user-42',
    );
    expect(executeMock).toHaveBeenCalledWith(
      'generate_presentation',
      { mode: 'create' },
      {
        userId: 'user-42',
        sessionId: 'sess-1',
        toolCallId: 'call-1',
        pptStyle: { theme: 'obsidian_slate', visualMode: 'editorial' },
      },
    );

    const themes = pptController.listPresentationThemes();
    expect(themes.length).toBeGreaterThanOrEqual(8);
    expect(themes.some((t) => t.id === 'editorial_cobalt')).toBe(true);

    const listed = await pptController.listPresentations('user-42', '20');
    expect(listMock).toHaveBeenCalledWith('user-42', 20);
    expect(listed.total).toBe(1);
    expect(listed.items[0]?.themeLabel).toBe('建筑画廊蓝');

    const del = await pptController.deletePresentation('ppt_list_1', 'user-42');
    expect(deleteMock).toHaveBeenCalledWith('ppt_list_1', 'user-42');
    expect(del.deleted).toBe(true);
  });
});
