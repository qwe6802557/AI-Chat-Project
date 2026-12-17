import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class UpdateApiKeyDto {
  @ApiPropertyOptional({ description: '密钥名称' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  name?: string;

  @ApiPropertyOptional({ description: '启用/禁用状态' })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({
    description: 'ISO 过期时间（传入 null 取消过期限制）',
  })
  @IsOptional()
  @IsISO8601({}, { message: '过期时间必须是合法的 ISO8601 日期格式' })
  expiresAt?: string | null;

  @ApiPropertyOptional({
    description: '模型白名单（null 或空数组表示放开全部激活模型）',
    type: [String],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  allowedModels?: string[] | null;

  @ApiPropertyOptional({ description: '单分钟请求上限（RPM）' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1200)
  rpmLimit?: number;

  @ApiPropertyOptional({
    description: '累计积分上限（null 表示取消单 Key 上限）',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100_000_000)
  creditLimit?: number | null;
}
