import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Logger,
  Optional,
  Param,
  Patch,
  Post,
  Query,
  UnauthorizedException,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { randomUUID } from 'node:crypto';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CreditsService } from '../credits/credits.service';
import {
  CreditBusinessType,
  DEFAULT_PPT_REVISUAL_CREDIT_COST,
} from '../credits/types/credits.types';
import { FilesService } from '../files/files.service';
import {
  CreateBrandPresetDto,
  UpdateBrandPresetDto,
} from './dto/brand-preset.dto';
import { EditPresentationSlidesDto } from './dto/edit-presentation-slides.dto';
import { ExecuteToolDto } from './dto/execute-tool.dto';
import { RethemePresentationDto } from './dto/retheme-presentation.dto';
import { RevisualPresentationDto } from './dto/revisual-presentation.dto';
import { PresentationRendererService } from './services/presentation-renderer.service';
import {
  PRESENTATION_THEMES,
  resolveThemePalette,
} from './services/presentation-themes';
import {
  loadBrandLogoDataUriSync,
  PresentationBrandService,
} from './services/presentation/presentation-brand.service';
import {
  isVisualEligibleSlideLayout,
  loadVisualDataUriMapSync,
  PresentationVisualService,
  resolveSingleSlideSlotSpec,
} from './services/presentation/presentation-visual.service';
import {
  countInfographicSlides,
  hasStructuredSlideContent,
  mergeEditedPresentationSpec,
  SLIDE_LAYOUT_LABELS,
} from './services/presentation/spec-normalizer';
import { ToolRegistryService } from './tools.registry.service';
import type { PresentationBrandKit } from './types/presentation.types';
import type { ToolExecutionRecord, ToolMetadata } from './types/tools.types';

@ApiTags('插件工具中心')
@Controller('tools')
export class ToolsController {
  private readonly logger = new Logger(ToolsController.name);

  constructor(
    private readonly toolRegistryService: ToolRegistryService,
    private readonly filesService: FilesService,
    private readonly presentationRendererService: PresentationRendererService,
    @Optional()
    private readonly creditsService?: CreditsService,
    @Optional()
    private readonly presentationVisualService?: PresentationVisualService,
    @Optional()
    private readonly presentationBrandService?: PresentationBrandService,
  ) {}

  /**
   * 获取所有可用工具插件列表
   */
  @Get('list')
  @ApiOperation({ summary: '获取所有可用工具插件列表' })
  @ApiResponse({ status: 200, description: '获取成功' })
  listTools(): ToolMetadata[] {
    return this.toolRegistryService.listTools();
  }

  /**
   * 单独执行工具（透传当前登录用户身份与可选 PPT 视觉偏好）
   */
  @Post('execute')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: '执行指定工具插件' })
  @ApiResponse({ status: 200, description: '执行完成' })
  async executeTool(
    @Body() body: ExecuteToolDto,
    @CurrentUser('id') userId?: string,
  ): Promise<ToolExecutionRecord> {
    if (!userId) {
      throw new UnauthorizedException('缺少用户身份信息');
    }
    return this.toolRegistryService.executeTool(body.name, body.args || {}, {
      userId,
      sessionId: body.sessionId,
      toolCallId: body.toolCallId,
      pptStyle: body.pptStyle,
    });
  }

  /**
   * 获取后端内置 PPT 引擎主题色板元数据
   */
  @Get('presentations/themes')
  @ApiOperation({ summary: '获取 PPT 引擎内置商业主题色板列表' })
  listPresentationThemes() {
    return Object.values(PRESENTATION_THEMES).map((theme) => ({
      id: theme.id,
      label: theme.label,
      description: theme.description,
      canvasBg: theme.canvasBg,
      surfaceBg: theme.surfaceBg,
      accent: theme.accent,
      coverBg: theme.coverBg,
      coverAccent: theme.coverAccent,
      isDark: theme.isDark,
    }));
  }

  /**
   * 获取当前用户已生成的 PPT 演示文稿列表（附带有效签名访问链接）
   */
  @Get('presentations')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: '获取当前用户的已生成 PPT 列表' })
  async listPresentations(
    @CurrentUser('id') userId?: string,
    @Query('limit') limitRaw?: string,
  ) {
    if (!userId) {
      throw new UnauthorizedException('缺少用户身份信息');
    }
    const parsedLimit = limitRaw ? Number(limitRaw) : 50;
    const limit = Number.isFinite(parsedLimit) ? parsedLimit : 50;
    const rawItems = await this.filesService.listGeneratedPresentations(
      userId,
      limit,
    );
    const items = rawItems.map((item) => {
      const theme = resolveThemePalette(item.theme, item.customAccentHex);
      return {
        presentationId: item.presentationId,
        artifactId: item.artifactId || item.presentationId,
        version: item.version || 1,
        title: item.title,
        subtitle: item.subtitle,
        theme: item.theme,
        themeLabel: theme.label,
        accentColor: theme.accent,
        ...(item.customAccentHex
          ? { customAccentHex: item.customAccentHex }
          : {}),
        slideCount: item.slideCount,
        sizeBytes: item.sizeBytes,
        fileName: item.fileName,
        downloadUrl: item.downloadUrl,
        previewUrl: item.previewUrl,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
      };
    });
    return {
      items,
      total: items.length,
    };
  }

  /**
   * 删除当前用户指定的演示文稿
   */
  @Delete('presentations/:id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: '删除当前用户的指定演示文稿' })
  async deletePresentation(
    @Param('id') id: string,
    @CurrentUser('id') userId?: string,
  ) {
    if (!userId) {
      throw new UnauthorizedException('缺少用户身份信息');
    }
    return this.filesService.deleteGeneratedPresentation(id, userId);
  }

  /**
   * 获取当前用户已上传的企业品牌 Logo 元数据与预览
   */
  @Get('presentations/brand-logo')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: '获取当前用户的 PPT 企业品牌 Logo' })
  async getBrandLogo(@CurrentUser('id') userId?: string) {
    if (!userId) {
      throw new UnauthorizedException('缺少用户身份信息');
    }
    const brandLogo = this.presentationBrandService
      ? await this.presentationBrandService.getUserBrandLogo(userId)
      : null;
    return { brandLogo };
  }

  /**
   * 上传并清洗当前用户的企业品牌 Logo（透明 PNG ≤320px + 自动测算明暗对比度）
   */
  @Post('presentations/brand-logo')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 2 * 1024 * 1024 },
    }),
  )
  @ApiOperation({ summary: '上传企业品牌 Logo（支持 PNG/JPG/WebP/SVG，≤2MB）' })
  async uploadBrandLogo(
    @UploadedFile() file: Express.Multer.File,
    @Query('scope') scope?: string,
    @CurrentUser('id') userId?: string,
  ) {
    if (!userId) {
      throw new UnauthorizedException('缺少用户身份信息');
    }
    if (!this.presentationBrandService) {
      throw new BadRequestException('品牌资产服务尚未就绪');
    }
    if (!file) {
      throw new BadRequestException('请选择需要上传的企业 Logo 图片');
    }
    const brandLogo = await this.presentationBrandService.uploadUserBrandLogo(
      userId,
      file,
      { setAsCurrent: scope !== 'preset' },
    );
    return {
      brandLogo,
      message: '企业品牌 Logo 已保存并完成深浅对比度适配',
    };
  }

  /**
   * 删除当前用户快捷槽位的企业品牌 Logo（不影响已保存的多套品牌方案）
   */
  @Delete('presentations/brand-logo')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: '删除当前用户的 PPT 企业品牌 Logo' })
  async deleteBrandLogo(@CurrentUser('id') userId?: string) {
    if (!userId) {
      throw new UnauthorizedException('缺少用户身份信息');
    }
    if (!this.presentationBrandService) {
      return { deleted: false };
    }
    return this.presentationBrandService.deleteUserBrandLogo(userId);
  }

  /**
   * 获取当前用户全部企业品牌预设方案（含专属 Logo 预览与配额上限）
   */
  @Get('presentations/brand-presets')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: '获取当前用户的 PPT 多套企业品牌方案' })
  async listBrandPresets(@CurrentUser('id') userId?: string) {
    if (!userId) {
      throw new UnauthorizedException('缺少用户身份信息');
    }
    if (!this.presentationBrandService) {
      return { presets: [], maxPresets: 8, currentLogo: null };
    }
    return this.presentationBrandService.listUserBrandPresets(userId);
  }

  /**
   * 新建企业品牌预设方案（单用户最多 8 套）
   */
  @Post('presentations/brand-presets')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: '新建 PPT 企业品牌方案' })
  async createBrandPreset(
    @Body() dto: CreateBrandPresetDto,
    @CurrentUser('id') userId?: string,
  ) {
    if (!userId) {
      throw new UnauthorizedException('缺少用户身份信息');
    }
    if (!this.presentationBrandService) {
      throw new BadRequestException('品牌资产服务尚未就绪');
    }
    const result = await this.presentationBrandService.createUserBrandPreset(
      userId,
      dto,
    );
    return {
      ...result,
      message: `已保存品牌方案「${result.preset.name}」`,
    };
  }

  /**
   * 更新企业品牌预设方案（重命名、更换主题/主色/署名、绑定或解绑 Logo、设为默认）
   */
  @Patch('presentations/brand-presets/:presetId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: '更新 PPT 企业品牌方案' })
  async updateBrandPreset(
    @Param('presetId') presetId: string,
    @Body() dto: UpdateBrandPresetDto,
    @CurrentUser('id') userId?: string,
  ) {
    if (!userId) {
      throw new UnauthorizedException('缺少用户身份信息');
    }
    if (!this.presentationBrandService) {
      throw new BadRequestException('品牌资产服务尚未就绪');
    }
    const result = await this.presentationBrandService.updateUserBrandPreset(
      userId,
      presetId,
      dto,
    );
    return {
      ...result,
      message: `已更新品牌方案「${result.preset.name}」`,
    };
  }

  /**
   * 删除指定企业品牌预设方案并安全回收孤儿 Logo
   */
  @Delete('presentations/brand-presets/:presetId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: '删除 PPT 企业品牌方案' })
  async deleteBrandPreset(
    @Param('presetId') presetId: string,
    @CurrentUser('id') userId?: string,
  ) {
    if (!userId) {
      throw new UnauthorizedException('缺少用户身份信息');
    }
    if (!this.presentationBrandService) {
      return { deleted: false, presets: [] };
    }
    const result = await this.presentationBrandService.deleteUserBrandPreset(
      userId,
      presetId,
    );
    return {
      ...result,
      message: '已删除企业品牌方案',
    };
  }

  /**
   * 获取整套 PPT 全部页面的轻量编辑数据（供 0 积分文案与讲稿微调工作室抽屉使用）
   */
  @Get('presentations/:id/editor-data')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: '获取已生成 PPT 的全片轻量文案与演讲词编辑数据' })
  async getPresentationEditorData(
    @Param('id') id: string,
    @CurrentUser('id') userId?: string,
  ) {
    if (!userId) {
      throw new UnauthorizedException('缺少用户身份信息');
    }

    const loaded = await this.filesService.loadGeneratedPresentationSpec(
      id,
      userId,
    );
    const theme = resolveThemePalette(
      loaded.spec.theme,
      loaded.spec.customAccentHex,
    );

    return {
      presentationId: loaded.meta.presentationId,
      artifactId: loaded.meta.artifactId || loaded.meta.presentationId,
      version: loaded.meta.version || 1,
      title: loaded.spec.title,
      subtitle: loaded.spec.subtitle || '',
      theme: loaded.spec.theme,
      themeLabel: theme.label,
      totalSlides: loaded.spec.slides.length,
      slides: loaded.spec.slides.map((slide, slideIndex) => ({
        slideIndex,
        layout: slide.layout,
        layoutLabel: SLIDE_LAYOUT_LABELS[slide.layout] || slide.layout,
        kicker: slide.kicker || '',
        title: slide.title,
        subtitle: slide.subtitle || '',
        bullets: slide.bullets ? [...slide.bullets] : [],
        takeaway: slide.takeaway || '',
        sourceNote: slide.sourceNote || '',
        quoteAuthor: slide.quoteAuthor || '',
        visualCaption: slide.visualCaption || '',
        speakerNotes: slide.speakerNotes || '',
        hasVisual: Boolean(slide.visualAsset?.assetPath),
        hasStructuredData: hasStructuredSlideContent(slide),
      })),
    };
  }

  /**
   * 0 积分多页在线文案/演讲词微调与调序删页（无损保留图表、信息图与配图，毫秒级同步重渲染 .pptx 与 .html）
   */
  @Post('presentations/:id/edit-slides')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: '0 积分在线微调 PPT 文案、演讲词与页面顺序并同步重渲染' })
  @ApiResponse({ status: 201, description: '在线微调保存完成并返回新版本演示文稿（0 积分）' })
  async editPresentationSlides(
    @Param('id') id: string,
    @Body() dto: EditPresentationSlidesDto,
    @CurrentUser('id') userId?: string,
  ) {
    if (!userId) {
      throw new UnauthorizedException('缺少用户身份信息');
    }

    const loaded = await this.filesService.loadGeneratedPresentationSpec(
      id,
      userId,
    );
    const updatedSpec = mergeEditedPresentationSpec(loaded.spec, {
      title: dto.title,
      subtitle: dto.subtitle,
      slides: dto.slides,
    });

    const presentationId = `ppt_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const artifactId = loaded.meta.artifactId || loaded.meta.presentationId;
    const version = (loaded.meta.version || 1) + 1;

    const [pptxBuffer, previewHtml] = await Promise.all([
      this.presentationRendererService.renderPptxBuffer(updatedSpec),
      Promise.resolve(
        this.presentationRendererService.renderPreviewHtml(updatedSpec),
      ),
    ]);

    const saved = await this.filesService.saveGeneratedPresentation({
      presentationId,
      artifactId,
      userId,
      sessionId: loaded.meta.sessionId ?? undefined,
      spec: updatedSpec,
      pptxBuffer,
      previewHtml,
      version,
    });

    const theme = resolveThemePalette(
      updatedSpec.theme,
      updatedSpec.customAccentHex,
    );
    const visualCount = updatedSpec.slides.filter((s) =>
      Boolean(s.visualAsset?.assetPath),
    ).length;
    const infographicCount = countInfographicSlides(updatedSpec.slides);

    const presentation = {
      presentationId: saved.meta.presentationId,
      artifactId: saved.meta.artifactId,
      version: saved.meta.version,
      title: saved.meta.title,
      subtitle: saved.meta.subtitle,
      theme: saved.meta.theme,
      themeLabel: theme.label,
      accentColor: theme.accent,
      ...(updatedSpec.customAccentHex
        ? { customAccentHex: updatedSpec.customAccentHex }
        : {}),
      ...(updatedSpec.visualMode ? { visualMode: updatedSpec.visualMode } : {}),
      visualCount,
      infographicCount,
      hasBrandLogo: Boolean(updatedSpec.brandKit?.logoAssetPath),
      ...(updatedSpec.brandKit?.logoId
        ? { brandLogoId: updatedSpec.brandKit.logoId }
        : {}),
      ...(updatedSpec.brandKit?.brandName
        ? { brandName: updatedSpec.brandKit.brandName }
        : {}),
      slideCount: saved.meta.slideCount,
      sizeBytes: saved.meta.sizeBytes,
      fileName: saved.meta.fileName,
      downloadUrl: saved.downloadUrl,
      previewUrl: saved.previewUrl,
      creditsCharged: 0,
      createdAt: saved.meta.createdAt,
    };

    return {
      presentation,
      message: `已保存页面文案与讲稿微调（v${presentation.version}，共 ${presentation.slideCount} 页，消耗 0 积分）`,
    };
  }

  /**
   * 获取指定演示文稿的可精修视觉页摘要（用于单页配图精修工作室抽屉）
   */
  @Get('presentations/:id/slides-summary')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: '获取已生成 PPT 的可精修视觉页摘要与品牌信息' })
  async getPresentationSlidesSummary(
    @Param('id') id: string,
    @CurrentUser('id') userId?: string,
  ) {
    if (!userId) {
      throw new UnauthorizedException('缺少用户身份信息');
    }

    const loaded = await this.filesService.loadGeneratedPresentationSpec(
      id,
      userId,
    );
    const visualDataUris = loadVisualDataUriMapSync(loaded.spec);
    const brandLogoDataUri = loadBrandLogoDataUriSync(loaded.spec.brandKit);

    const visualSlides = loaded.spec.slides
      .map((slide, slideIndex) => {
        if (!isVisualEligibleSlideLayout(slide.layout)) {
          return null;
        }
        const slotSpec = resolveSingleSlideSlotSpec(slide);
        return {
          slideIndex,
          layout: slide.layout,
          title: slide.title,
          subtitle: slide.subtitle,
          visualPrompt: slide.visualPrompt || '',
          visualCaption: slide.visualCaption || '',
          hasVisual: Boolean(visualDataUris.get(slideIndex)),
          previewDataUri: visualDataUris.get(slideIndex) || null,
          provider: slide.visualAsset?.provider || null,
          modelId: slide.visualAsset?.modelId || null,
          aspectRatio: slotSpec?.aspectRatio || '3:4',
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    return {
      presentationId: loaded.meta.presentationId,
      artifactId: loaded.meta.artifactId || loaded.meta.presentationId,
      version: loaded.meta.version || 1,
      title: loaded.spec.title,
      theme: loaded.spec.theme,
      visualMode: loaded.spec.visualMode || 'editorial',
      totalSlides: loaded.spec.slides.length,
      revisualCreditCost: DEFAULT_PPT_REVISUAL_CREDIT_COST,
      brandKit: loaded.spec.brandKit
        ? {
            logoId: loaded.spec.brandKit.logoId || null,
            brandName: loaded.spec.brandKit.brandName || '',
            logoTone: loaded.spec.brandKit.logoTone || 'balanced',
            previewDataUri: brandLogoDataUri,
          }
        : null,
      slides: visualSlides,
    };
  }

  /**
   * 单页配图精修（regenerate 消耗 5 积分失败全额退还；upload 与 remove 消耗 0 积分）
   */
  @Post('presentations/:id/revisual')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 8 * 1024 * 1024 },
    }),
  )
  @ApiOperation({ summary: '单页配图精修（AI 改词重绘 / 本地上传替换 / 移除退回矢量）' })
  @ApiResponse({ status: 201, description: '单页配图精修完成并返回新版本演示文稿' })
  async revisualPresentationSlide(
    @Param('id') id: string,
    @Body() dto: RevisualPresentationDto,
    @UploadedFile() file: Express.Multer.File | undefined,
    @CurrentUser('id') userId?: string,
  ) {
    if (!userId) {
      throw new UnauthorizedException('缺少用户身份信息');
    }
    if (!this.presentationVisualService) {
      throw new BadRequestException('配图引擎服务尚未就绪');
    }

    const loaded = await this.filesService.loadGeneratedPresentationSpec(
      id,
      userId,
    );
    const targetSlide = loaded.spec.slides[dto.slideIndex];
    if (!targetSlide) {
      throw new BadRequestException(`未找到第 ${dto.slideIndex + 1} 页幻灯片`);
    }
    if (!isVisualEligibleSlideLayout(targetSlide.layout)) {
      throw new BadRequestException(
        '数据、图表、表格与路线图页受纯净排版保护，不支持挂载或重绘配图',
      );
    }

    if (dto.action === 'upload' && !file?.buffer) {
      throw new BadRequestException('请上传需要替换的图片文件（PNG/JPG/WebP）');
    }

    const presentationId = `ppt_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const artifactId = loaded.meta.artifactId || loaded.meta.presentationId;
    const version = (loaded.meta.version || 1) + 1;
    const isRegenerate = dto.action === 'regenerate';
    const chargeId = `revisual_${presentationId}`;
    let creditsCharged = 0;

    // 1. 仅 AI 重绘预扣 5 积分（本地上传替换与移除完全免费）
    if (isRegenerate && this.creditsService) {
      await this.creditsService.deductDirectCredits({
        userId,
        amount: DEFAULT_PPT_REVISUAL_CREDIT_COST,
        businessType: CreditBusinessType.PPT_GENERATION,
        businessId: chargeId,
        remark: `PPT 单页配图重绘：${loaded.spec.title}（第 ${dto.slideIndex + 1} 页）`,
      });
      creditsCharged = DEFAULT_PPT_REVISUAL_CREDIT_COST;
    }

    // 2. 执行单页视觉更新 + 双轨重渲染 + 落盘；若重绘失败立即全额退还 5 积分
    try {
      let updatedSpec = loaded.spec;

      if (dto.action === 'regenerate') {
        const res =
          await this.presentationVisualService.regenerateSingleSlideVisual({
            spec: loaded.spec,
            slideIndex: dto.slideIndex,
            presentationId,
            customPrompt: dto.visualPrompt,
            customCaption: dto.visualCaption,
            providerPreference: dto.providerPreference || 'auto',
          });
        updatedSpec = res.spec;
      } else if (dto.action === 'upload') {
        const res =
          await this.presentationVisualService.saveUploadedSlideVisual({
            spec: loaded.spec,
            slideIndex: dto.slideIndex,
            presentationId,
            fileBuffer: file!.buffer,
            mimetype: file!.mimetype,
            originalname: file!.originalname,
            customCaption: dto.visualCaption,
          });
        updatedSpec = res.spec;
      } else {
        const nextSlides = loaded.spec.slides.map((s) => ({ ...s }));
        const cleanedSlide = { ...nextSlides[dto.slideIndex] };
        delete cleanedSlide.visualAsset;
        if (typeof dto.visualCaption === 'string') {
          const trimmed = dto.visualCaption.trim().slice(0, 80);
          if (trimmed) {
            cleanedSlide.visualCaption = trimmed;
          } else {
            delete cleanedSlide.visualCaption;
          }
        }
        nextSlides[dto.slideIndex] = cleanedSlide;
        updatedSpec = { ...loaded.spec, slides: nextSlides };
      }

      const [pptxBuffer, previewHtml] = await Promise.all([
        this.presentationRendererService.renderPptxBuffer(updatedSpec),
        Promise.resolve(
          this.presentationRendererService.renderPreviewHtml(updatedSpec),
        ),
      ]);

      const saved = await this.filesService.saveGeneratedPresentation({
        presentationId,
        artifactId,
        userId,
        sessionId: loaded.meta.sessionId ?? undefined,
        spec: updatedSpec,
        pptxBuffer,
        previewHtml,
        version,
      });

      const theme = resolveThemePalette(
        updatedSpec.theme,
        updatedSpec.customAccentHex,
      );
      const visualDataUris = loadVisualDataUriMapSync(updatedSpec);
      const visualCount = updatedSpec.slides.filter((s) =>
        Boolean(s.visualAsset?.assetPath),
      ).length;
      const infographicCount = countInfographicSlides(updatedSpec.slides);
      const updatedSlideSpec = updatedSpec.slides[dto.slideIndex];

      const presentation = {
        presentationId: saved.meta.presentationId,
        artifactId: saved.meta.artifactId,
        version: saved.meta.version,
        title: saved.meta.title,
        subtitle: saved.meta.subtitle,
        theme: saved.meta.theme,
        themeLabel: theme.label,
        accentColor: theme.accent,
        ...(updatedSpec.customAccentHex
          ? { customAccentHex: updatedSpec.customAccentHex }
          : {}),
        ...(updatedSpec.visualMode
          ? { visualMode: updatedSpec.visualMode }
          : {}),
        visualCount,
        infographicCount,
        hasBrandLogo: Boolean(updatedSpec.brandKit?.logoAssetPath),
        ...(updatedSpec.brandKit?.logoId
          ? { brandLogoId: updatedSpec.brandKit.logoId }
          : {}),
        ...(updatedSpec.brandKit?.brandName
          ? { brandName: updatedSpec.brandKit.brandName }
          : {}),
        slideCount: saved.meta.slideCount,
        sizeBytes: saved.meta.sizeBytes,
        fileName: saved.meta.fileName,
        downloadUrl: saved.downloadUrl,
        previewUrl: saved.previewUrl,
        creditsCharged,
        createdAt: saved.meta.createdAt,
      };

      const actionLabel =
        dto.action === 'regenerate'
          ? `已重绘第 ${dto.slideIndex + 1} 页配图（v${presentation.version}，消耗 ${creditsCharged} 积分）`
          : dto.action === 'upload'
            ? `已用本地图片替换第 ${dto.slideIndex + 1} 页配图（v${presentation.version}，消耗 0 积分）`
            : `已移除第 ${dto.slideIndex + 1} 页配图并恢复纯净矢量版式（v${presentation.version}，消耗 0 积分）`;

      return {
        presentation,
        updatedSlide: {
          slideIndex: dto.slideIndex,
          layout: updatedSlideSpec.layout,
          title: updatedSlideSpec.title,
          visualPrompt: updatedSlideSpec.visualPrompt || '',
          visualCaption: updatedSlideSpec.visualCaption || '',
          hasVisual: Boolean(visualDataUris.get(dto.slideIndex)),
          previewDataUri: visualDataUris.get(dto.slideIndex) || null,
          provider: updatedSlideSpec.visualAsset?.provider || null,
          modelId: updatedSlideSpec.visualAsset?.modelId || null,
        },
        message: actionLabel,
      };
    } catch (err: unknown) {
      if (creditsCharged > 0 && this.creditsService) {
        try {
          await this.creditsService.refundDirectCredits({
            userId,
            amount: creditsCharged,
            businessType: CreditBusinessType.PPT_GENERATION,
            businessId: chargeId,
            remark: `PPT 单页配图重绘失败全额退还：${loaded.spec.title}`,
          });
        } catch (refundErr: unknown) {
          this.logger.error(
            `单页重绘退还积分失败: ${refundErr instanceof Error ? refundErr.message : String(refundErr)}`,
          );
        }
      }
      const reason = err instanceof Error ? err.message : '单页配图精修失败';
      throw new BadRequestException(
        creditsCharged > 0
          ? `${reason}（${creditsCharged} 积分已全额退还）`
          : reason,
      );
    }
  }

  /**
   * 免费毫秒级一键换肤重渲染（不调用 LLM、不扣积分，同步支持 0 积分加印或撤除企业品牌 Logo）
   */
  @Post('presentations/:id/retheme')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: '免费一键切换已生成 PPT 的视觉主题、品牌主色与企业 Logo' })
  @ApiResponse({ status: 201, description: '换肤重渲染完成（0 积分）' })
  async rethemePresentation(
    @Param('id') id: string,
    @Body() dto: RethemePresentationDto,
    @CurrentUser('id') userId?: string,
  ) {
    if (!userId) {
      throw new UnauthorizedException('缺少用户身份信息');
    }

    const loaded = await this.filesService.loadGeneratedPresentationSpec(
      id,
      userId,
    );

    let updateBrandKit: PresentationBrandKit | null | undefined = undefined;
    if (dto.brandLogoId !== undefined || dto.brandName !== undefined) {
      const nextLogoId =
        dto.brandLogoId !== undefined
          ? dto.brandLogoId
          : (loaded.spec.brandKit?.logoId ?? null);
      const nextBrandName =
        dto.brandName !== undefined
          ? dto.brandName
          : (loaded.spec.brandKit?.brandName ?? null);

      const resolved = this.presentationBrandService
        ? await this.presentationBrandService.resolveBrandKitForUser(userId, {
            brandLogoId: nextLogoId,
            brandName: nextBrandName,
          })
        : nextBrandName
          ? { brandName: nextBrandName.trim().slice(0, 32) }
          : undefined;
      updateBrandKit = resolved ?? null;
    }

    const updatedSpec = this.presentationRendererService.applyPatch(
      loaded.spec,
      {
        updateTheme: dto.theme,
        ...(dto.customAccentHex !== undefined
          ? { updateCustomAccentHex: dto.customAccentHex }
          : {}),
        ...(updateBrandKit !== undefined ? { updateBrandKit } : {}),
      },
    );

    const presentationId = `ppt_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const artifactId = loaded.meta.artifactId || loaded.meta.presentationId;
    const version = (loaded.meta.version || 1) + 1;

    const [pptxBuffer, previewHtml] = await Promise.all([
      this.presentationRendererService.renderPptxBuffer(updatedSpec),
      Promise.resolve(
        this.presentationRendererService.renderPreviewHtml(updatedSpec),
      ),
    ]);

    const saved = await this.filesService.saveGeneratedPresentation({
      presentationId,
      artifactId,
      userId,
      sessionId: loaded.meta.sessionId ?? undefined,
      spec: updatedSpec,
      pptxBuffer,
      previewHtml,
      version,
    });

    const theme = resolveThemePalette(
      updatedSpec.theme,
      updatedSpec.customAccentHex,
    );
    const visualCount = updatedSpec.slides.filter((s) =>
      Boolean(s.visualAsset?.assetPath),
    ).length;
    const infographicCount = countInfographicSlides(updatedSpec.slides);
    const presentation = {
      presentationId: saved.meta.presentationId,
      artifactId: saved.meta.artifactId,
      version: saved.meta.version,
      title: saved.meta.title,
      subtitle: saved.meta.subtitle,
      theme: saved.meta.theme,
      themeLabel: theme.label,
      accentColor: theme.accent,
      ...(updatedSpec.customAccentHex
        ? { customAccentHex: updatedSpec.customAccentHex }
        : {}),
      ...(updatedSpec.visualMode ? { visualMode: updatedSpec.visualMode } : {}),
      visualCount,
      infographicCount,
      hasBrandLogo: Boolean(updatedSpec.brandKit?.logoAssetPath),
      ...(updatedSpec.brandKit?.logoId
        ? { brandLogoId: updatedSpec.brandKit.logoId }
        : {}),
      ...(updatedSpec.brandKit?.brandName
        ? { brandName: updatedSpec.brandKit.brandName }
        : {}),
      slideCount: saved.meta.slideCount,
      sizeBytes: saved.meta.sizeBytes,
      fileName: saved.meta.fileName,
      downloadUrl: saved.downloadUrl,
      previewUrl: saved.previewUrl,
      creditsCharged: 0,
      createdAt: saved.meta.createdAt,
    };

    return {
      presentation,
      message: `已免费切换为「${theme.label}」（v${presentation.version}，消耗 0 积分）`,
    };
  }
}
