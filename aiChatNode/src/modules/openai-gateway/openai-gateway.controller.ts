import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Optional,
  Param,
  Post,
  Req,
  Res,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { OpenAiChatCompletionDto } from './dto/openai-chat-completion.dto';
import { OpenAiEmbeddingDto } from './dto/openai-embedding.dto';
import {
  GatewayFactCheckDto,
  GatewayPresentationFromMarkdownDto,
  GatewaySpeechDto,
} from './dto/gateway-tools.dto';
import {
  GatewayAuthGuard,
  type GatewayRequest,
} from './guards/gateway-auth.guard';
import { OpenaiGatewayService } from './openai-gateway.service';
import { GatewayHeavyToolsService } from './services/gateway-heavy-tools.service';

@ApiTags('OpenAI 兼容统一网关')
@ApiBearerAuth()
@UseGuards(GatewayAuthGuard)
@Controller('v1')
export class OpenaiGatewayController {
  constructor(
    private readonly gatewayService: OpenaiGatewayService,
    @Optional() private readonly heavyToolsService?: GatewayHeavyToolsService,
  ) {}

  private requireHeavyTools(): GatewayHeavyToolsService {
    if (!this.heavyToolsService) {
      throw new ServiceUnavailableException('重型工具网关服务暂不可用');
    }
    return this.heavyToolsService;
  }

  @Get('models')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: '获取已激活的模型列表（自动按当前 Key 白名单过滤）',
  })
  async getModels(@Req() req?: GatewayRequest) {
    return this.gatewayService.getModelsList(req?.user);
  }

  @Get('usage')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: '查询当前 API Key 用量、预算限额及账户可用积分余额',
  })
  async getUsage(@Req() req?: GatewayRequest) {
    return this.gatewayService.getUsageSummary(req?.user);
  }

  @Post('chat/completions')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      '创建聊天补全（支持多模态、tools/tool_calls、SSE 流式 usage 与积分扣费）',
  })
  async createChatCompletion(
    @Body() dto: OpenAiChatCompletionDto,
    @Res() res: Response,
    @Req() req?: GatewayRequest,
  ) {
    if (dto.stream) {
      return this.gatewayService.handleStream(dto, res, req?.user);
    }

    const result = await this.gatewayService.handleNonStream(dto, req?.user);
    return res.json(result);
  }

  @Post('embeddings')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      '生成文本稠密语义向量（OpenAI 兼容，复用 BAAI/bge-m3 1024 维与双级缓存）',
  })
  async createEmbeddings(
    @Body() dto: OpenAiEmbeddingDto,
    @Req() req?: GatewayRequest,
  ) {
    return this.gatewayService.handleEmbeddings(dto, req?.user);
  }

  @Post('tools/presentations/from-markdown')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({
    summary: '提交 Markdown 笔记异步转 PPTX/HTML 演示稿任务',
  })
  async submitPresentationFromMarkdown(
    @Body() dto: GatewayPresentationFromMarkdownDto,
    @Req() req?: GatewayRequest,
  ) {
    return this.requireHeavyTools().submitPresentationJob(dto, req?.user);
  }

  @Get('tools/presentations/:jobId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: '轮询查询异步 PPT 演示稿生成状态与签名预览/下载链接',
  })
  async getPresentationJobStatus(
    @Param('jobId') jobId: string,
    @Req() req?: GatewayRequest,
  ) {
    return this.requireHeavyTools().getPresentationJobStatus(jobId, req?.user);
  }

  @Post('tools/fact-check')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: '基于实时联网检索对技术笔记执行事实核查并生成修订版 Markdown',
  })
  async factCheckMarkdown(@Body() dto: GatewayFactCheckDto) {
    return this.requireHeavyTools().factCheckMarkdown(dto);
  }

  @Post('audio/speech')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: '将笔记正文清洗/改编为播客讲稿并合成持久化 MP3 语音',
  })
  async createSpeechFromMarkdown(
    @Body() dto: GatewaySpeechDto,
    @Req() req?: GatewayRequest,
  ) {
    return this.requireHeavyTools().synthesizeSpeechFromMarkdown(
      dto,
      req?.user,
    );
  }
}
