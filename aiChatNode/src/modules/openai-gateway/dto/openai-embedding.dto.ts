import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsDefined, IsIn, IsOptional, IsString } from 'class-validator';

/**
 * 兼容 OpenAI 规范的 /v1/embeddings 请求体 DTO
 */
export class OpenAiEmbeddingDto {
  @ApiPropertyOptional({
    description: '向量模型标识（当前网关统一路由至 BAAI/bge-m3 1024 维引擎）',
    example: 'BAAI/bge-m3',
  })
  @IsOptional()
  @IsString()
  model?: string;

  @ApiProperty({
    description: '待向量化的单条文本或文本数组（单批最多 64 条）',
    oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }],
  })
  @IsDefined()
  input: string | string[];

  @ApiPropertyOptional({
    description: '向量编码格式，当前支持 float',
    enum: ['float'],
    default: 'float',
  })
  @IsOptional()
  @IsString()
  @IsIn(['float'])
  encoding_format?: 'float';
}
