import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import type { FilesService } from '../files/files.service';
import type { PresentationRendererService } from './services/presentation-renderer.service';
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
});
