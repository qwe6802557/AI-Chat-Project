import {
  Body,
  Controller,
  Get,
  Post,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ExecuteToolDto } from './dto/execute-tool.dto';
import { ToolRegistryService } from './tools.registry.service';
import type { ToolExecutionRecord, ToolMetadata } from './types/tools.types';

/**
 * 通用工具插件中心控制器（仅负责工具元数据查询与插件执行）
 */
@ApiTags('插件工具中心')
@Controller('tools')
export class ToolsController {
  constructor(private readonly toolRegistryService: ToolRegistryService) {}

  /** 获取所有可用工具插件列表 */
  @Get('list')
  @ApiOperation({ summary: '获取所有可用工具插件列表' })
  @ApiResponse({ status: 200, description: '获取成功' })
  listTools(): ToolMetadata[] {
    return this.toolRegistryService.listTools();
  }

  /** 单独执行工具（透传当前登录用户身份与可选 PPT 视觉偏好） */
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
}
