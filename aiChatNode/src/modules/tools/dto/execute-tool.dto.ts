import { IsObject, IsOptional, IsString, MaxLength } from 'class-validator';
import type { PptStylePreference } from '../types/presentation.types';

/**
 * 单独执行后端工具插件的请求体
 */
export class ExecuteToolDto {
  @IsString()
  @MaxLength(80)
  name!: string;

  @IsOptional()
  @IsObject()
  args?: Record<string, any>;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  sessionId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  toolCallId?: string;

  @IsOptional()
  @IsObject()
  pptStyle?: PptStylePreference;
}
