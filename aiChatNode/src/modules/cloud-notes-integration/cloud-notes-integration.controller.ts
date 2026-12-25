import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CloudNotesIntegrationService } from './cloud-notes-integration.service';
import {
  PushToCloudNotesDto,
  TriggerCloudNotesDistillDto,
  UpsertCloudNotesBindingDto,
} from './dto/cloud-notes-integration.dto';
import { CloudNotesMemoryDistillerService } from './services/cloud-notes-memory-distiller.service';

@ApiTags('外部集成 · 囧人云笔记联动')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('integrations/cloud-notes')
export class CloudNotesIntegrationController {
  constructor(
    private readonly integrationService: CloudNotesIntegrationService,
    private readonly distillerService: CloudNotesMemoryDistillerService,
  ) {}

  private assertUserId(userId?: string): string {
    if (!userId) {
      throw new ForbiddenException('未授权，请先登录');
    }
    return userId;
  }

  @Get()
  @ApiOperation({ summary: '获取当前用户的云笔记绑定状态（脱敏）' })
  async getBinding(@CurrentUser('id') userId?: string) {
    return this.integrationService.getBindingStatus(this.assertUserId(userId));
  }

  @Put()
  @ApiOperation({ summary: '校验 PAT 连通性并保存云笔记绑定配置' })
  async upsertBinding(
    @Body() dto: UpsertCloudNotesBindingDto,
    @CurrentUser('id') userId?: string,
  ) {
    return this.integrationService.upsertBinding(
      this.assertUserId(userId),
      dto,
    );
  }

  @Delete()
  @ApiOperation({ summary: '解除当前用户的云笔记绑定并清除凭据' })
  async unbind(@CurrentUser('id') userId?: string) {
    return this.integrationService.unbind(this.assertUserId(userId));
  }

  @Get('notebooks')
  @ApiOperation({ summary: '获取已绑定云笔记的非加密笔记本清单' })
  async listNotebooks(@CurrentUser('id') userId?: string) {
    const notebooks = await this.integrationService.listNotebooks(
      this.assertUserId(userId),
    );
    return { notebooks };
  }

  @Post('push')
  @ApiOperation({ summary: '一键将对话回答或文本推送至云笔记随心记或正式笔记' })
  async pushContent(
    @Body() dto: PushToCloudNotesDto,
    @CurrentUser('id') userId?: string,
  ) {
    return this.integrationService.pushContent(this.assertUserId(userId), dto);
  }

  @Post('distill')
  @ApiOperation({
    summary:
      '手动触发将近期 Memory Vault 情境记忆与高价值对话蒸馏为结构化周报并写入云笔记（支持 dryRun 预览）',
  })
  async triggerMemoryDistill(
    @Body() dto: TriggerCloudNotesDistillDto,
    @CurrentUser('id') userId?: string,
  ) {
    return this.distillerService.distillUserMemoryToCloudNotes(
      this.assertUserId(userId),
      dto,
    );
  }
}
