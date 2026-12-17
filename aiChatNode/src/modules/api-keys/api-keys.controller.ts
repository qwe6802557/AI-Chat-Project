import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ApiKeysService } from './api-keys.service';
import { CreateApiKeyDto, UpdateApiKeyDto } from './dto';

@ApiTags('个人 API 密钥管理')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api-keys')
export class ApiKeysController {
  constructor(private readonly apiKeysService: ApiKeysService) {}

  private assertUserId(userId?: string): string {
    if (!userId) {
      throw new ForbiddenException('未授权，请先登录');
    }
    return userId;
  }

  @Get()
  @ApiOperation({ summary: '获取当前用户的个人 API Key 列表' })
  async listKeys(@CurrentUser('id') userId?: string) {
    return this.apiKeysService.listKeys(this.assertUserId(userId));
  }

  @Post()
  @ApiOperation({ summary: '创建新的个人 API Key（仅本次返回明文）' })
  async createKey(
    @Body() dto: CreateApiKeyDto,
    @CurrentUser('id') userId?: string,
  ) {
    return this.apiKeysService.createKey(this.assertUserId(userId), dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: '更新个人 API Key 的限额、模型白名单或启停状态' })
  async updateKey(
    @Param('id') id: string,
    @Body() dto: UpdateApiKeyDto,
    @CurrentUser('id') userId?: string,
  ) {
    return this.apiKeysService.updateKey(this.assertUserId(userId), id, dto);
  }

  @Post(':id/revoke')
  @ApiOperation({ summary: '立即吊销指定的个人 API Key' })
  async revokeKey(@Param('id') id: string, @CurrentUser('id') userId?: string) {
    return this.apiKeysService.revokeKey(this.assertUserId(userId), id);
  }

  @Delete(':id')
  @ApiOperation({ summary: '永久删除指定的个人 API Key' })
  async deleteKey(@Param('id') id: string, @CurrentUser('id') userId?: string) {
    return this.apiKeysService.deleteKey(this.assertUserId(userId), id);
  }

  @Get(':id/stats')
  @ApiOperation({ summary: '查询指定 API Key 的调用审计统计与近期网关 Trace' })
  async getKeyStats(
    @Param('id') id: string,
    @Query('days') days?: string,
    @CurrentUser('id') userId?: string,
  ) {
    const parsedDays = days ? Math.min(90, Math.max(1, Number(days) || 7)) : 7;
    return this.apiKeysService.getKeyStats(
      this.assertUserId(userId),
      id,
      parsedDays,
    );
  }
}
