import { ApiProperty } from '@nestjs/swagger';
import {
  IsOptional,
  IsString,
  MaxLength,
  IsUrl,
  IsBoolean,
  IsNumber,
  IsIn,
  Min,
} from 'class-validator';
import type { AiProviderAdapterType } from '../entities/ai-provider.entity';

/**
 * 更新AI供应商 DTO
 */
export class UpdateProviderDto {
  /**
   * 供应商名称
   */
  @ApiProperty({
    description: '供应商名称',
    example: 'OpenAI',
    required: false,
  })
  @IsOptional()
  @MaxLength(100, { message: '供应商名称不能超过100个字符' })
  @IsString({ message: '供应商名称必须是字符串' })
  name?: string;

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
   * 访问量
   */
  @ApiProperty({
    description: '访问量统计',
    example: 1000,
    required: false,
  })
  @IsOptional()
  @Min(0, { message: '访问量不能为负数' })
  @IsNumber({}, { message: '访问量必须是数字' })
  accessCount?: number;

  /**
   * 适配器模式
   */
  @ApiProperty({
    description: '适配器模式：builtin 或 openai_compatible',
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
    required: false,
  })
  @IsOptional()
  @IsString({ message: 'Base URL 必须是字符串' })
  @MaxLength(500, { message: 'Base URL 不能超过500个字符' })
  baseUrl?: string;

  /**
   * 动态接口密钥（留空表示保持原有密钥）
   */
  @ApiProperty({
    description: '供应商 API Key，编辑时留空则保持原有密钥不变',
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
    required: false,
  })
  @IsOptional()
  @IsBoolean({ message: '启用状态必须是布尔值' })
  isActive?: boolean;
}
