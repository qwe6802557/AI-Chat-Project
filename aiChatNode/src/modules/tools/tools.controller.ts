import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { FilesService } from '../files/files.service';
import { RethemePresentationDto } from './dto/retheme-presentation.dto';
import { PresentationRendererService } from './services/presentation-renderer.service';
import { resolveThemePalette } from './services/presentation-themes';
import { ToolRegistryService } from './tools.registry.service';
import type { ToolExecutionRecord, ToolMetadata } from './types/tools.types';

@ApiTags('插件工具中心')
@Controller('tools')
export class ToolsController {
  constructor(
    private readonly toolRegistryService: ToolRegistryService,
    private readonly filesService: FilesService,
    private readonly presentationRendererService: PresentationRendererService,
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
   * 单独执行工具
   */
  @Post('execute')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: '执行指定工具插件' })
  @ApiResponse({ status: 200, description: '执行完成' })
  async executeTool(
    @Body() body: { name: string; args: Record<string, any> },
  ): Promise<ToolExecutionRecord> {
    return this.toolRegistryService.executeTool(body.name, body.args || {});
  }

  /**
   * 免费毫秒级一键换肤重渲染（不调用 LLM、不扣积分，校验演示文稿归属权）
   */
  @Post('presentations/:id/retheme')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: '免费一键切换已生成 PPT 的视觉主题与品牌主色' })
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
    const updatedSpec = this.presentationRendererService.applyPatch(
      loaded.spec,
      {
        updateTheme: dto.theme,
        ...(dto.customAccentHex !== undefined
          ? { updateCustomAccentHex: dto.customAccentHex }
          : {}),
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
