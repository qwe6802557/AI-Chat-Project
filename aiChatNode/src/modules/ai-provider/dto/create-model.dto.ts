import { ApiProperty } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsString,
  IsUUID,
  IsNumber,
  Min,
  Max,
  IsOptional,
  IsBoolean,
  MaxLength,
  IsIn,
  IsObject,
} from 'class-validator';
import { DEFAULT_MODEL_BILLING_MODE } from '../../credits/types/credits.types';
import type { AiModelPlazaMeta } from '../types/model-plaza.types';

/**
 * 创建AI模型 DTO
 */
export class CreateModelDto {
  /**
   * 模型名称
   */
  @ApiProperty({
    description: '模型名称',
    example: 'GPT-4 Turbo',
  })
  @MaxLength(100, { message: '模型名称不能超过100个字符' })
  @IsString({ message: '模型名称必须是字符串' })
  @IsNotEmpty({ message: '模型名称不能为空' }) // 踩坑: TypeScript 装饰器的执行顺序是从下到上
  modelName: string;

  /**
   * 模型ID
   */
  @ApiProperty({
    description: '模型ID（用于API调用的唯一标识符）',
    example: 'gpt-4-turbo',
  })
  @MaxLength(100, { message: '模型ID不能超过100个字符' })
  @IsString({ message: '模型ID必须是字符串' })
  @IsNotEmpty({ message: '模型ID不能为空' })
  modelId: string;

  /**
   * 上游模型ID
   */
  @ApiProperty({
    description: '上游真实调用模型ID（不填默认使用 modelId）',
    example: 'GLM-5.4',
    required: false,
  })
  @IsOptional()
  @MaxLength(120, { message: '上游模型ID不能超过120个字符' })
  @IsString({ message: '上游模型ID必须是字符串' })
  upstreamModelId?: string | null;

  /**
   * 输入价格
   */
  @ApiProperty({
    description: '输入消耗倍率（按每千个 token 计）',
    example: 1.83,
    default: 0,
  })
  @IsOptional()
  @IsNumber({}, { message: '输入价格必须是数字' })
  @Min(0, { message: '输入价格不能为负数' })
  inputPrice?: number;

  /**
   * 输出价格
   */
  @ApiProperty({
    description: '输出消耗倍率（按每千个 token 计）',
    example: 7.32,
    default: 0,
  })
  @IsOptional()
  @Min(0, { message: '输出价格不能为负数' })
  @IsNumber({}, { message: '输出价格必须是数字' })
  outputPrice?: number;

  /**
   * 上下文长度
   */
  @ApiProperty({
    description: '上下文长度（支持的最大token数）',
    example: 128000,
    default: 0,
  })
  @IsOptional()
  @Min(0, { message: '上下文长度不能为负数' })
  @IsNumber({}, { message: '上下文长度必须是数字' })
  contextLength?: number;

  /**
   * 最大输出
   */
  @ApiProperty({
    description: '最大输出token数',
    example: 4096,
    default: 0,
  })
  @IsOptional()
  @Min(0, { message: '最大输出不能为负数' })
  @IsNumber({}, { message: '最大输出必须是数字' })
  maxOutput?: number;

  /**
   * 可用性百分比
   */
  @ApiProperty({
    description: '可用性百分比（0-100）',
    example: 99.9,
    default: 0,
    required: false,
  })
  @IsOptional()
  @Min(0, { message: '可用性不能小于0' })
  @Max(100, { message: '可用性不能大于100' })
  @IsNumber({}, { message: '可用性必须是数字' })
  availability?: number;

  /**
   * TPS
   */
  @ApiProperty({
    description: 'TPS（每秒处理的token数）',
    example: 1000,
    default: 0,
    required: false,
  })
  @IsOptional()
  @Min(0, { message: 'TPS不能为负数' })
  @IsNumber({}, { message: 'TPS必须是数字' })
  tps?: number;

  /**
   * 模型描述
   */
  @ApiProperty({
    description: '模型描述',
    example: 'GPT-4 Turbo是OpenAI最新的大语言模型',
    required: false,
  })
  @IsOptional()
  @IsString({ message: '描述必须是字符串' })
  description?: string;

  /**
   * 是否启用
   */
  @ApiProperty({
    description: '是否启用该模型',
    example: true,
    default: true,
    required: false,
  })
  @IsOptional()
  @IsBoolean({ message: '启用状态必须是布尔值' })
  isActive?: boolean;

  /**
   * 计费模式
   */
  @ApiProperty({
    description: '计费模式',
    example: DEFAULT_MODEL_BILLING_MODE,
    default: DEFAULT_MODEL_BILLING_MODE,
    required: false,
  })
  @IsOptional()
  @IsString({ message: '计费模式必须是字符串' })
  @IsIn([DEFAULT_MODEL_BILLING_MODE], {
    message: `当前仅支持 ${DEFAULT_MODEL_BILLING_MODE} 计费模式`,
  })
  billingMode?: string;

  /**
   * 单次请求预占积分上限
   */
  @ApiProperty({
    description: '单次请求预占积分上限，最终按实际 token 消耗结算',
    example: 100,
    default: 100,
    required: false,
  })
  @IsOptional()
  @IsNumber({}, { message: '积分消耗必须是数字' })
  @Min(0, { message: '积分消耗不能为负数' })
  creditCost?: number;

  /**
   * 排序权重（数值越小越靠前）
   */
  @ApiProperty({
    description: '排序权重（数值越小越靠前）',
    example: 1,
    default: 0,
    required: false,
  })
  @IsOptional()
  @IsNumber({}, { message: '排序权重必须是数字' })
  sortOrder?: number;

  /**
   * 模型类型
   */
  @ApiProperty({
    description: '模型类型：chat (对话), image (生图), video (视频), voice (语音)',
    example: 'chat',
    default: 'chat',
    required: false,
  })
  @IsOptional()
  @IsString({ message: '模型类型必须是字符串' })
  @IsIn(['chat', 'image', 'video', 'voice'], {
    message: '模型类型仅支持 chat, image, video 或 voice',
  })
  category?: 'chat' | 'image' | 'video' | 'voice';

  /**
   * 是否支持视觉理解
   */
  @ApiProperty({
    description: '是否支持多模态视觉理解',
    example: false,
    default: false,
    required: false,
  })
  @IsOptional()
  @IsBoolean({ message: 'supportsVision必须是布尔值' })
  supportsVision?: boolean;

  /**
   * 是否支持深度思考展示
   */
  @ApiProperty({
    description: '是否显式启用深度思考过程展示',
    example: false,
    default: false,
    required: false,
  })
  @IsOptional()
  @IsBoolean({ message: 'supportsReasoning必须是布尔值' })
  supportsReasoning?: boolean;

  /**
   * 模型广场扩展元数据
   */
  @ApiProperty({
    description: '模型广场扩展元数据（简名、原厂、标签与适用场景）',
    required: false,
  })
  @IsOptional()
  @IsObject({ message: 'plazaMeta 必须是对象' })
  plazaMeta?: AiModelPlazaMeta | null;

  /**
   * 供应商ID
   */
  @ApiProperty({
    description: '所属供应商的ID',
    example: '627d8c93-877d-486d-9bd1-9c1a3e9141e8',
  })
  @IsUUID('4', { message: '供应商ID必须是有效的UUID' })
  @IsNotEmpty({ message: '供应商ID不能为空' })
  providerId: string;
}
