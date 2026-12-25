import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { OpenAiChatCompletionDto } from './dto/openai-chat-completion.dto';
import { OpenAiEmbeddingDto } from './dto/openai-embedding.dto';
import {
  GatewayAuthGuard,
  type GatewayRequest,
} from './guards/gateway-auth.guard';
import { OpenaiGatewayService } from './openai-gateway.service';

@ApiTags('OpenAI 兼容统一网关')
@ApiBearerAuth()
@UseGuards(GatewayAuthGuard)
@Controller('v1')
export class OpenaiGatewayController {
  constructor(private readonly gatewayService: OpenaiGatewayService) {}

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
}
