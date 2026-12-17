import { ApiPropertyOptional, ApiProperty } from '@nestjs/swagger';
import {
  IsArray,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateApiKeyDto {
  @ApiProperty({
    description: '密钥名称（用于区分调用端）',
    example: 'Cursor IDE 开发',
  })
  @IsString()
  @IsNotEmpty({ message: '密钥名称不能为空' })
  @MaxLength(64, { message: '密钥名称最多 64 个字符' })
  name: string;

  @ApiPropertyOptional({ description: 'ISO 过期时间（留空表示长期有效）' })
  @IsOptional()
  @IsISO8601({}, { message: '过期时间必须是合法的 ISO8601 日期格式' })
  expiresAt?: string | null;

  @ApiPropertyOptional({
    description: '允许调用的模型 ID 白名单（留空或 null 表示允许全部激活模型）',
    type: [String],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  allowedModels?: string[] | null;

  @ApiPropertyOptional({ description: '每分钟最大请求数（RPM）', default: 60 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1200)
  rpmLimit?: number;

  @ApiPropertyOptional({
    description: '单 Key 累计积分预算上限（留空表示不单独封顶）',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100_000_000)
  creditLimit?: number | null;
}
