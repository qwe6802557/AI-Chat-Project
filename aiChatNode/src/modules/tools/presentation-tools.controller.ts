import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import {
  CreateBrandPresetDto,
  UpdateBrandPresetDto,
} from './dto/brand-preset.dto';
import { EditPresentationSlidesDto } from './dto/edit-presentation-slides.dto';
import { RethemePresentationDto } from './dto/retheme-presentation.dto';
import { RevisualPresentationDto } from './dto/revisual-presentation.dto';
import { PresentationBrandFacadeService } from './services/presentation/presentation-brand-facade.service';
import { PresentationRevisualService } from './services/presentation/presentation-revisual.service';
import { PresentationWorkbenchService } from './services/presentation/presentation-workbench.service';

/**
 * 演示文稿与品牌资产 HTTP 控制器（与 ToolsController 共享 /tools 路由前缀）
 */
@ApiTags('插件工具中心')
@Controller('tools')
export class PresentationToolsController {
  constructor(
    private readonly presentationWorkbenchService: PresentationWorkbenchService,
    private readonly presentationRevisualService: PresentationRevisualService,
    private readonly presentationBrandFacadeService: PresentationBrandFacadeService,
  ) {}

  @Get('presentations/themes')
  @ApiOperation({ summary: '获取 PPT 引擎内置商业主题色板列表' })
  listPresentationThemes() {
    return this.presentationWorkbenchService.listPresentationThemes();
  }

  @Get('presentations')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: '获取当前用户的已生成 PPT 列表' })
  listPresentations(
    @CurrentUser('id') userId?: string,
    @Query('limit') limitRaw?: string,
  ) {
    return this.presentationWorkbenchService.listPresentations(
      userId,
      limitRaw,
    );
  }

  @Delete('presentations/:id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: '删除当前用户的指定演示文稿' })
  deletePresentation(
    @Param('id') id: string,
    @CurrentUser('id') userId?: string,
  ) {
    return this.presentationWorkbenchService.deletePresentation(id, userId);
  }

  @Get('presentations/brand-logo')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: '获取当前用户的 PPT 企业品牌 Logo' })
  getBrandLogo(@CurrentUser('id') userId?: string) {
    return this.presentationBrandFacadeService.getBrandLogo(userId);
  }

  @Post('presentations/brand-logo')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 2 * 1024 * 1024 },
    }),
  )
  @ApiOperation({ summary: '上传企业品牌 Logo（支持 PNG/JPG/WebP/SVG，≤2MB）' })
  uploadBrandLogo(
    @UploadedFile() file: Express.Multer.File,
    @Query('scope') scope?: string,
    @CurrentUser('id') userId?: string,
  ) {
    return this.presentationBrandFacadeService.uploadBrandLogo(
      file,
      scope,
      userId,
    );
  }

  @Delete('presentations/brand-logo')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: '删除当前用户的 PPT 企业品牌 Logo' })
  deleteBrandLogo(@CurrentUser('id') userId?: string) {
    return this.presentationBrandFacadeService.deleteBrandLogo(userId);
  }

  @Get('presentations/brand-presets')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: '获取当前用户的 PPT 多套企业品牌方案' })
  listBrandPresets(@CurrentUser('id') userId?: string) {
    return this.presentationBrandFacadeService.listBrandPresets(userId);
  }

  @Post('presentations/brand-presets')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: '新建 PPT 企业品牌方案' })
  createBrandPreset(
    @Body() dto: CreateBrandPresetDto,
    @CurrentUser('id') userId?: string,
  ) {
    return this.presentationBrandFacadeService.createBrandPreset(dto, userId);
  }

  @Patch('presentations/brand-presets/:presetId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: '更新 PPT 企业品牌方案' })
  updateBrandPreset(
    @Param('presetId') presetId: string,
    @Body() dto: UpdateBrandPresetDto,
    @CurrentUser('id') userId?: string,
  ) {
    return this.presentationBrandFacadeService.updateBrandPreset(
      presetId,
      dto,
      userId,
    );
  }

  @Delete('presentations/brand-presets/:presetId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: '删除 PPT 企业品牌方案' })
  deleteBrandPreset(
    @Param('presetId') presetId: string,
    @CurrentUser('id') userId?: string,
  ) {
    return this.presentationBrandFacadeService.deleteBrandPreset(
      presetId,
      userId,
    );
  }

  @Get('presentations/:id/editor-data')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: '获取已生成 PPT 的全片轻量文案与演讲词编辑数据' })
  getPresentationEditorData(
    @Param('id') id: string,
    @CurrentUser('id') userId?: string,
  ) {
    return this.presentationWorkbenchService.getPresentationEditorData(
      id,
      userId,
    );
  }

  @Post('presentations/:id/edit-slides')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: '0 积分在线微调 PPT 文案、演讲词与页面顺序并同步重渲染',
  })
  @ApiResponse({
    status: 201,
    description: '在线微调保存完成并返回新版本演示文稿（0 积分）',
  })
  editPresentationSlides(
    @Param('id') id: string,
    @Body() dto: EditPresentationSlidesDto,
    @CurrentUser('id') userId?: string,
  ) {
    return this.presentationWorkbenchService.editPresentationSlides(
      id,
      dto,
      userId,
    );
  }

  @Get('presentations/:id/slides-summary')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: '获取已生成 PPT 的可精修视觉页摘要与品牌信息' })
  getPresentationSlidesSummary(
    @Param('id') id: string,
    @CurrentUser('id') userId?: string,
  ) {
    return this.presentationRevisualService.getPresentationSlidesSummary(
      id,
      userId,
    );
  }

  @Post('presentations/:id/revisual')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 8 * 1024 * 1024 },
    }),
  )
  @ApiOperation({
    summary: '单页配图精修（AI 改词重绘 / 本地上传替换 / 移除退回矢量）',
  })
  @ApiResponse({
    status: 201,
    description: '单页配图精修完成并返回新版本演示文稿',
  })
  revisualPresentationSlide(
    @Param('id') id: string,
    @Body() dto: RevisualPresentationDto,
    @UploadedFile() file: Express.Multer.File | undefined,
    @CurrentUser('id') userId?: string,
  ) {
    return this.presentationRevisualService.revisualPresentationSlide(
      id,
      dto,
      file,
      userId,
    );
  }

  @Post('presentations/:id/retheme')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: '免费一键切换已生成 PPT 的视觉主题、品牌主色与企业 Logo',
  })
  @ApiResponse({ status: 201, description: '换肤重渲染完成（0 积分）' })
  rethemePresentation(
    @Param('id') id: string,
    @Body() dto: RethemePresentationDto,
    @CurrentUser('id') userId?: string,
  ) {
    return this.presentationWorkbenchService.rethemePresentation(
      id,
      dto,
      userId,
    );
  }
}
