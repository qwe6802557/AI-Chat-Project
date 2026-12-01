import { ApiProperty } from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

/**
 * 动态供应商连通性测试请求 DTO（支持按已有供应商ID或未保存表单参数测试）
 */
export class TestProviderConnectionDto {
  @ApiProperty({
    description: '已有供应商 ID（编辑态留空 apiKey 时将复用已存密钥）',
    required: false,
  })
  @IsOptional()
  @IsUUID('4', { message: '供应商ID必须是有效的UUID' })
  providerId?: string;

  @ApiProperty({
    description: 'OpenAI 兼容接口 Base URL',
    example: 'https://api.qnaigc.com/v1',
    required: false,
  })
  @IsOptional()
  @IsString({ message: 'Base URL 必须是字符串' })
  @MaxLength(500, { message: 'Base URL 不能超过500个字符' })
  baseUrl?: string;

  @ApiProperty({
    description: '接口调用密钥',
    required: false,
  })
  @IsOptional()
  @IsString({ message: 'API Key 必须是字符串' })
  @MaxLength(1000, { message: 'API Key 长度过长' })
  apiKey?: string;
}
