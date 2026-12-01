import { ApiProperty } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsString,
  MaxLength,
  IsOptional,
  IsUrl,
  IsBoolean,
  IsIn,
} from 'class-validator';
import type { AiProviderAdapterType } from '../entities/ai-provider.entity';

/**
 * 创建AI供应商 DTO
 */
export class CreateProviderDto {
  /**
   * 供应商名称
   */
  @ApiProperty({
    description: '供应商名称（唯一）',
    example: 'OpenAI',
    maxLength: 100,
  })
  @MaxLength(100, { message: '供应商名称不能超过100个字符' })
  @IsString({ message: '供应商名称必须是字符串' })
  @IsNotEmpty({ message: '供应商名称不能为空' })
  name: string;

  /**
   * 供应商描述
   */
  @ApiProperty({
    description: '供应商描述',
    example: '智能研究公司',
    required: false,
  })
  @IsOptional()
  @IsString({ message: '描述必须是字符串' })
  description?: string;

  /**
   * 供应商官网
   */
  @ApiProperty({
    description: '供应商官网URL',
    example: 'https://openai.com',
    required: false,
  })
  @IsOptional()
  @IsUrl({}, { message: '请输入有效的URL地址' })
  website?: string;

  /**
   * 适配器模式
   */
  @ApiProperty({
    description: '适配器模式：builtin 或 openai_compatible',
    example: 'openai_compatible',
    default: 'builtin',
    required: false,
  })
  @IsOptional()
  @IsIn(['builtin', 'openai_compatible'], {
    message: 'adapterType 仅支持 builtin 或 openai_compatible',
  })
  adapterType?: AiProviderAdapterType;

  /**
   * 动态接口 Base URL
   */
  @ApiProperty({
    description: 'OpenAI 兼容接口 Base URL',
    example: 'https://api.qnaigc.com/v1',
    required: false,
  })
  @IsOptional()
  @IsString({ message: 'Base URL 必须是字符串' })
  @MaxLength(500, { message: 'Base URL 不能超过500个字符' })
  baseUrl?: string;

  /**
   * 动态接口密钥
   */
  @ApiProperty({
    description: '供应商 API Key（入库前自动对称加密）',
    required: false,
  })
  @IsOptional()
  @IsString({ message: 'API Key 必须是字符串' })
  @MaxLength(1000, { message: 'API Key 长度不能超过1000个字符' })
  apiKey?: string;

  /**
   * 是否启用
   */
  @ApiProperty({
    description: '是否启用该供应商',
    example: true,
    default: true,
    required: false,
  })
  @IsOptional()
  @IsBoolean({ message: '启用状态必须是布尔值' })
  isActive?: boolean;
}
