import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

const WORKSPACE_KEY_PATTERN = /^[a-z0-9_-]{4,64}$/i;

/**
 * 编码端首轮或按需召回云端记忆 DTO
 */
export class RecallCodeMemoryDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  query?: string;

  @IsOptional()
  @IsString()
  @Matches(WORKSPACE_KEY_PATTERN, {
    message:
      'workspaceKey 格式非法（仅允许 4~64 位字母、数字、下划线或连字符）',
  })
  workspaceKey?: string;

  @IsOptional()
  @IsBoolean()
  includeCoreProfile?: boolean = true;

  @IsOptional()
  @IsBoolean()
  includeGlobalChatMemory?: boolean = false;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  limit?: number = 6;
}

export class CodeMemoryDigestMessageDto {
  @IsIn(['user', 'assistant'])
  role: 'user' | 'assistant';

  @IsString()
  @IsNotEmpty()
  @MaxLength(1500)
  content: string;
}

/**
 * 编码端脱敏会话摘要投递记忆提取 DTO
 */
export class ExtractCodeMemoryDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  sessionId: string;

  @IsOptional()
  @IsString()
  @Matches(WORKSPACE_KEY_PATTERN, {
    message:
      'workspaceKey 格式非法（仅允许 4~64 位字母、数字、下划线或连字符）',
  })
  workspaceKey?: string;

  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(12)
  @ValidateNested({ each: true })
  @Type(() => CodeMemoryDigestMessageDto)
  messages: CodeMemoryDigestMessageDto[];

  @IsOptional()
  @IsBoolean()
  immediate?: boolean = false;
}
