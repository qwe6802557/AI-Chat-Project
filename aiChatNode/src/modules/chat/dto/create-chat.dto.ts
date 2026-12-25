import { ApiProperty } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsString,
  IsUUID,
  IsOptional,
  IsArray,
  IsNumber,
  Min,
  Max,
  MaxLength,
  IsBoolean,
  IsIn,
  Matches,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { PRESENTATION_THEME_IDS } from '../../tools/dto/retheme-presentation.dto';
import type {
  PresentationDensity,
  PresentationThemeId,
  PresentationVisualMode,
} from '../../tools/types/presentation.types';

/**
 * PPT 视觉风格与排版偏好 DTO（随聊天请求透传给演示文稿生成指令）
 */
export class PptStylePreferenceDto {
  @ApiProperty({
    description: '首选演示文稿主题 ID',
    enum: PRESENTATION_THEME_IDS,
    required: false,
  })
  @IsOptional()
  @IsIn(PRESENTATION_THEME_IDS, { message: 'pptStyle.theme 必须是合法的主题 ID' })
  theme?: PresentationThemeId;

  @ApiProperty({
    description: '可选自定义品牌主色（#RRGGBB）',
    example: '#0EA5E9',
    required: false,
  })
  @IsOptional()
  @ValidateIf((_, value) => value !== null && value !== '')
  @IsString({ message: 'pptStyle.customAccentHex 必须是字符串' })
  @Matches(/^#?[0-9a-fA-F]{6}$/, {
    message: 'pptStyle.customAccentHex 必须是 6 位十六进制色值',
  })
  customAccentHex?: string;

  @ApiProperty({
    description: '信息密度（executive 高管精简 / detailed 深度研报）',
    enum: ['executive', 'detailed'],
    required: false,
  })
  @IsOptional()
  @IsIn(['executive', 'detailed'], {
    message: 'pptStyle.density 必须是 executive 或 detailed',
  })
  density?: PresentationDensity;

  @ApiProperty({
    description: '是否为每页生成演讲者备注',
    required: false,
  })
  @IsOptional()
  @IsBoolean({ message: 'pptStyle.includeSpeakerNotes 必须是布尔值' })
  includeSpeakerNotes?: boolean;

  @ApiProperty({
    description: 'AI 配图视觉档位（none 纯矢量 / editorial 精装 / showcase 画报）',
    enum: ['none', 'editorial', 'showcase'],
    required: false,
  })
  @IsOptional()
  @IsIn(['none', 'editorial', 'showcase'], {
    message: 'pptStyle.visualMode 必须是 none、editorial 或 showcase',
  })
  visualMode?: PresentationVisualMode;

  @ApiProperty({
    description: '可选已上传企业品牌 Logo ID',
    required: false,
  })
  @IsOptional()
  @IsString({ message: 'pptStyle.brandLogoId 必须是字符串' })
  @MaxLength(40, { message: 'pptStyle.brandLogoId 长度不能超过 40 字符' })
  brandLogoId?: string;

  @ApiProperty({
    description: '可选企业/团队署名（印制于封面与内页页脚）',
    required: false,
  })
  @IsOptional()
  @IsString({ message: 'pptStyle.brandName 必须是字符串' })
  @MaxLength(32, { message: 'pptStyle.brandName 长度不能超过 32 字符' })
  brandName?: string;
}

/**
 * 文件数据 DTO（用于多模态输入）
 */
export class FileDataDto {
  @ApiProperty({
    description: '文件 Base64 数据（包含 data:xxx;base64, 前缀）',
    example: 'data:image/jpeg;base64,/9j/4AAQSkZJRg...',
  })
  @IsNotEmpty({ message: '文件数据不能为空' })
  @IsString({ message: '文件数据必须是字符串' })
  base64: string;

  @ApiProperty({
    description: '文件 MIME 类型',
    example: 'image/jpeg',
  })
  @IsNotEmpty({ message: '文件类型不能为空' })
  @IsString({ message: '文件类型必须是字符串' })
  type: string;

  @ApiProperty({
    description: '文件名',
    example: 'photo.jpg',
  })
  @IsNotEmpty({ message: '文件名不能为空' })
  @IsString({ message: '文件名必须是字符串' })
  name: string;

  @IsOptional()
  @IsString()
  extractedText?: string | null;

  @IsOptional()
  @IsNumber()
  charCount?: number | null;
}

export class CreateChatDto {
  /**
   * 用户 ID
   */
  @ApiProperty({
    description: '用户 ID（UUID 格式）',
    example: '627d8c93-877d-486d-9bd1-9c1a3e9141e8',
    format: 'uuid',
    required: false,
  })
  @IsOptional()
  @IsUUID('4', { message: '用户 ID 格式不正确' })
  userId?: string;

  /**
   * 会话 ID（可选，如果不提供则自动创建新会话）
   */
  @ApiProperty({
    description: '会话 ID（可选，不提供则自动创建新会话）',
    example: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
    required: false,
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID('4', { message: '会话 ID 格式不正确' })
  sessionId?: string;

  /**
   * 用户消息内容
   */
  @ApiProperty({
    description: '用户消息内容',
    example: '你好，请介绍一下 NestJS 框架',
    minLength: 1,
  })
  @IsNotEmpty({ message: '消息内容不能为空' })
  @IsString({ message: '消息内容必须是字符串' })
  message: string;

  /**
   * 客户端请求ID
   * - 用于防止重复扣费
   */
  @ApiProperty({
    description: '客户端请求ID（用于幂等控制）',
    example: '9e03cb8b-0dd0-4f68-b0af-fce4c8821f0d',
    required: false,
  })
  @IsOptional()
  @IsString({ message: '客户端请求ID必须是字符串' })
  @MaxLength(64, { message: '客户端请求ID长度不能超过64' })
  clientRequestId?: string;

  /**
   * 对话历史（可选）
   */
  @ApiProperty({
    description: '对话历史（可选，用于提供上下文）',
    example: [
      { role: 'user', content: '你好' },
      { role: 'assistant', content: '你好！有什么可以帮助你的吗？' },
    ],
    required: false,
    type: 'array',
    items: {
      type: 'object',
      properties: {
        role: { type: 'string', enum: ['user', 'assistant', 'system'] },
        content: { type: 'string' },
      },
    },
  })
  @IsOptional()
  @IsArray({ message: '对话历史必须是数组' })
  history?: Array<{
    role: 'user' | 'assistant' | 'system';
    content: string;
  }>;

  /**
   * 模型名称（可选）
   */
  @ApiProperty({
    description: '模型名称',
    example: 'GLM-5',
    required: false,
    default: 'GLM-5',
  })
  @IsOptional()
  @IsString({ message: '模型名称必须是字符串' })
  model?: string;

  /**
   * 温度参数（可选，0-2）
   */
  @ApiProperty({
    description: '温度参数（控制随机性，0-2 之间）',
    example: 0.7,
    required: false,
    minimum: 0,
    maximum: 2,
    default: 0.7,
  })
  @IsOptional()
  @IsNumber({}, { message: '温度参数必须是数字' })
  @Min(0, { message: '温度参数最小值为0' })
  @Max(2, { message: '温度参数最大值为2' })
  temperature?: number;

  /**
   * 最大 token 数（可选）
   */
  @ApiProperty({
    description: '最大 token 数',
    example: 1000,
    required: false,
    minimum: 1,
    default: 1000,
  })
  @IsOptional()
  @IsNumber({}, { message: '最大token数必须是数字' })
  @Min(1, { message: '最大token数最小值为1' })
  maxTokens?: number;

  /**
   * 是否使用流式响应（可选）
   */
  @ApiProperty({
    description: '是否使用流式响应',
    example: false,
    required: false,
    default: false,
  })
  @IsOptional()
  @IsBoolean({ message: '流式响应标志必须是布尔值' })
  stream?: boolean;

  /**
   * 客户端断开 HTTP 连接时是否在服务端保持后台继续执行（默认 true，显式停止请调用 cancel 接口）
   */
  @ApiProperty({
    description: '断连保活标志（默认 true，切换会话或刷新页面不中断后台生成）',
    example: true,
    required: false,
    default: true,
  })
  @IsOptional()
  @IsBoolean({ message: '断连保活标志必须是布尔值' })
  detachOnDisconnect?: boolean;

  /**
   * 附件文件列表（可选，用于多模态输入）
   */
  @ApiProperty({
    description: '旧版内联附件字段（已废弃，主链路请改用 fileIds）',
    example: [
      {
        base64: 'data:image/jpeg;base64,/9j/4AAQSkZJRg...',
        type: 'image/jpeg',
        name: 'photo.jpg',
      },
    ],
    required: false,
    type: [FileDataDto],
    deprecated: true,
  })
  @IsOptional()
  @IsArray({ message: '文件列表必须是数组' })
  @ValidateNested({ each: true })
  @Type(() => FileDataDto)
  files?: FileDataDto[];

  /**
   * 已上传的附件 ID
   */
  @ApiProperty({
    description: '已上传的附件ID列表（推荐使用）',
    example: ['a1b2c3d4-e5f6-7890-abcd-ef1234567890'],
    required: false,
    type: [String],
  })
  @IsOptional()
  @IsArray({ message: 'fileIds必须是数组' })
  @IsUUID('4', { each: true, message: 'fileIds 中包含非法 UUID' })
  fileIds?: string[];

  /**
   * 是否开启联网搜索
   */
  @ApiProperty({
    description: '是否开启联网搜索',
    example: false,
    required: false,
    default: false,
  })
  @IsOptional()
  @IsBoolean({ message: 'webSearch 必须是布尔值' })
  webSearch?: boolean;

  /**
   * 启用的插件工具列表（可选）
   */
  @ApiProperty({
    description: '启用的插件工具列表',
    example: ['code_interpreter', 'calculator'],
    required: false,
    type: [String],
  })
  @IsOptional()
  @IsArray({ message: 'enabledTools 必须是数组' })
  @IsString({ each: true, message: 'enabledTools 元素必须是字符串' })
  enabledTools?: string[];

  /**
   * 关联检索的知识库 ID 列表（可选，启用 RAG 知识库问答）
   */
  @ApiProperty({
    description: '关联检索的知识库 ID 列表',
    example: ['b94b0f90-1234-4567-89ab-cdef01234567'],
    required: false,
    type: [String],
  })
  @IsOptional()
  @IsArray({ message: 'knowledgeBaseIds 必须是数组' })
  @IsUUID('4', { each: true, message: 'knowledgeBaseIds 元素必须是 UUID' })
  knowledgeBaseIds?: string[];

  /**
   * 是否开启实时挂载个人囧人云笔记（1024 维语义检索 + 双链图谱深读）
   */
  @ApiProperty({
    description: '是否挂载个人云笔记实时检索',
    example: false,
    required: false,
  })
  @IsOptional()
  @IsBoolean({ message: 'useCloudNotes 必须是布尔值' })
  useCloudNotes?: boolean;

  /**
   * 指定对话使用的智能体角色 ID（含 Swarm 团队角色）
   */
  @ApiProperty({
    description: '智能体角色 ID（可选）',
    required: false,
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID('4', { message: 'roleId 必须是合法 UUID' })
  roleId?: string;

  /**
   * 指定对话触发的已发布 DAG 工作流 ID
   */
  @ApiProperty({
    description: '已发布 DAG 工作流 ID（可选）',
    required: false,
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID('4', { message: 'workflowId 必须是合法 UUID' })
  workflowId?: string;

  /**
   * PPT 视觉风格偏好（可选，前端快捷定制器选择后随消息透传，用户自然语言指令优先级更高）
   */
  @ApiProperty({
    description: 'PPT 视觉风格偏好（主题、自定义品牌色、信息密度、演讲者备注开关）',
    required: false,
    type: PptStylePreferenceDto,
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => PptStylePreferenceDto)
  pptStyle?: PptStylePreferenceDto;
}

