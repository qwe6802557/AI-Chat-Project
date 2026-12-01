import { ApiProperty } from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

/**
 * 从动态供应商拉取上游模型列表请求 DTO
 */
export class FetchProviderModelsDto {
  @ApiProperty({
    description: '供应商 ID',
    required: false,
  })
  @IsOptional()
  @IsUUID('4', { message: '供应商ID必须是有效的UUID' })
  providerId?: string;

  @ApiProperty({
    description: '临时覆盖的 Base URL',
    required: false,
  })
  @IsOptional()
  @IsString({ message: 'Base URL 必须是字符串' })
  @MaxLength(500, { message: 'Base URL 不能超过500个字符' })
  baseUrl?: string;

  @ApiProperty({
    description: '临时覆盖的 API Key',
    required: false,
  })
  @IsOptional()
  @IsString({ message: 'API Key 必须是字符串' })
  @MaxLength(1000, { message: 'API Key 长度过长' })
  apiKey?: string;
}
