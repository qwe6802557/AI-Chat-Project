import {
  Body,
  Controller,
  forwardRef,
  Get,
  Inject,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { AiProviderService } from './ai-provider.service';
import { CreateProviderDto } from './dto/create-provider.dto';
import { UpdateProviderDto } from './dto/update-provider.dto';
import { TestProviderConnectionDto } from './dto/test-provider-connection.dto';
import { FetchProviderModelsDto } from './dto/fetch-provider-models.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { UserRole } from '../user/entities/user.entity';
import { AIClientService } from '../chat/services/ai-client.service';

@ApiTags('AI供应商管理')
@ApiBearerAuth()
@Controller('ai-provider')
@UseGuards(JwtAuthGuard)
export class AiProviderController {
  constructor(
    private readonly providerService: AiProviderService,
    @Inject(forwardRef(() => AIClientService))
    private readonly aiClientService: AIClientService,
  ) {}

  /**
   * 创建供应商（仅管理员）
   */
  @Post('create')
  @UseGuards(RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: '创建AI供应商',
    description: '创建内置或动态 OpenAI 兼容供应商，API Key 落库加密且永不明文回传。',
  })
  @ApiBody({ type: CreateProviderDto })
  @ApiResponse({ status: 200, description: '创建成功' })
  @ApiResponse({ status: 400, description: '参数错误或供应商名称已存在' })
  @ApiResponse({ status: 401, description: '未授权，请先登录' })
  @ApiResponse({ status: 403, description: '无权限操作' })
  async create(@Body() createProviderDto: CreateProviderDto) {
    const created = await this.providerService.create(createProviderDto);
    return this.providerService.serializeAdminProvider(created, {
      isConfigured: this.aiClientService.isProviderConfigured(created),
      modelCount: 0,
    });
  }

  /**
   * 获取超管供应商管理列表（仅管理员，返回脱敏密钥掩码与配置状态）
   */
  @Get('admin-list')
  @UseGuards(RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: '获取供应商管理列表（超管）',
    description: '返回全部供应商及脱敏后的 API Key 状态、Base URL 与模型数量。',
  })
  @ApiResponse({ status: 200, description: '获取成功' })
  @ApiResponse({ status: 403, description: '无权限操作' })
  async findAllAdmin() {
    const providers = await this.providerService.findAllWithSecrets(true);
    return providers.map((provider) =>
      this.providerService.serializeAdminProvider(provider, {
        isConfigured: this.aiClientService.isProviderConfigured(provider),
        modelCount: provider.models?.length ?? 0,
      }),
    );
  }

  /**
   * 测试动态供应商连通性（支持未保存表单参数实时探测，仅管理员）
   */
  @Post('test-connection')
  @UseGuards(RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: '测试动态供应商连通性',
    description: '调用上游 GET /models 零 Token 探测连通性与可用模型总数。',
  })
  @ApiBody({ type: TestProviderConnectionDto })
  @ApiResponse({ status: 200, description: '测试完成' })
  async testConnection(@Body() dto: TestProviderConnectionDto) {
    return this.aiClientService.testProviderConnection(dto);
  }

  /**
   * 拉取动态供应商上游模型清单并标记站内冲突（仅管理员）
   */
  @Post('fetch-models')
  @UseGuards(RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: '拉取上游可用模型列表',
    description: '从动态 OpenAI 兼容供应商拉取 /models 列表，供后台勾选批量导入。',
  })
  @ApiBody({ type: FetchProviderModelsDto })
  @ApiResponse({ status: 200, description: '拉取成功' })
  async fetchModels(@Body() dto: FetchProviderModelsDto) {
    return this.aiClientService.fetchUpstreamProviderModels(dto);
  }

  /**
   * 获取所有供应商（普通用户脱敏公开视图）
   */
  @Get('list')
  @ApiOperation({
    summary: '获取供应商列表',
    description: '获取所有AI供应商基础信息（不含密钥和私有地址）。',
  })
  @ApiResponse({ status: 200, description: '获取成功' })
  @ApiResponse({ status: 401, description: '未授权，请先登录' })
  async findAll(@Query('includeModels') includeModels?: string) {
    const providers = await this.providerService.findAll(
      includeModels === 'true',
    );
    return providers.map((provider) =>
      this.providerService.serializePublicProvider(provider),
    );
  }

  /**
   * 获取单个供应商详情（脱敏公开视图）
   */
  @Get('detail')
  @ApiOperation({
    summary: '获取供应商详情',
    description: '根据ID获取AI供应商基础信息（不含密钥和私有地址）。',
  })
  @ApiResponse({ status: 200, description: '获取成功' })
  @ApiResponse({ status: 401, description: '未授权，请先登录' })
  @ApiResponse({ status: 404, description: '供应商不存在' })
  async findOne(
    @Query('id') id: string,
    @Query('includeModels') includeModels?: string,
  ) {
    const provider = await this.providerService.findOne(
      id,
      includeModels === 'true',
    );
    return this.providerService.serializePublicProvider(provider);
  }

  /**
   * 更新供应商（仅管理员）
   */
  @Post('update')
  @UseGuards(RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: '更新供应商',
    description: '根据ID更新AI供应商信息并清理适配器及健康检查缓存。【仅管理员】',
  })
  @ApiBody({ type: UpdateProviderDto })
  @ApiResponse({ status: 200, description: '更新成功' })
  @ApiResponse({ status: 401, description: '未授权，请先登录' })
  @ApiResponse({ status: 403, description: '无权限操作' })
  @ApiResponse({ status: 404, description: '供应商不存在' })
  async update(
    @Query('id') id: string,
    @Body() updateProviderDto: UpdateProviderDto,
  ) {
    const updated = await this.providerService.update(id, updateProviderDto);
    await this.aiClientService.invalidateProviderCache(id);
    return this.providerService.serializeAdminProvider(updated, {
      isConfigured: this.aiClientService.isProviderConfigured(updated),
      modelCount: updated.models?.length ?? 0,
    });
  }

  /**
   * 删除供应商（仅管理员）
   */
  @Post('delete')
  @UseGuards(RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: '删除供应商',
    description: '根据ID删除AI供应商（会级联删除关联的所有模型）。【仅管理员】',
  })
  @ApiResponse({ status: 200, description: '删除成功' })
  @ApiResponse({ status: 401, description: '未授权，请先登录' })
  @ApiResponse({ status: 403, description: '无权限操作' })
  @ApiResponse({ status: 404, description: '供应商不存在' })
  async remove(@Query('id') id: string) {
    await this.providerService.remove(id);
    await this.aiClientService.invalidateProviderCache(id);
    return { message: '删除成功' };
  }

  /**
   * 增加访问量
   */
  @Post('increment-access')
  @ApiOperation({
    summary: '增加供应商访问量',
    description: '供应商访问量计数器+1。【需登录】',
  })
  @ApiResponse({ status: 200, description: '访问量增加成功' })
  @ApiResponse({ status: 401, description: '未授权，请先登录' })
  async incrementAccessCount(@Query('id') id: string) {
    await this.providerService.incrementAccessCount(id);
    return { message: '访问量增加成功' };
  }
}
