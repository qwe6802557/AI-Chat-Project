import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

/**
 * 桌面编码 Agent 推理消息 DTO（支持 tool_calls 与 tool 回传）
 */
export class CodeCompletionMessageDto {
  @ApiProperty({
    description: '消息角色',
    enum: ['system', 'user', 'assistant', 'tool'],
  })
  @IsIn(['system', 'user', 'assistant', 'tool'])
  role: 'system' | 'user' | 'assistant' | 'tool';

  @ApiPropertyOptional({ description: '文本或多模态内容数组' })
  @IsOptional()
  @Transform(({ obj }) => (obj as Record<string, unknown>)?.content, {
    toClassOnly: true,
  })
  content?: string | Array<Record<string, unknown>> | null;

  @ApiPropertyOptional({ description: '工具或发言者名称' })
  @IsOptional()
  @IsString()
  name?: string;

  @ApiPropertyOptional({ description: '工具调用回传关联 ID' })
  @IsOptional()
  @IsString()
  tool_call_id?: string;

  @ApiPropertyOptional({ description: '助手发起的工具调用列表' })
  @IsOptional()
  @IsArray()
  @Transform(({ obj }) => (obj as Record<string, unknown>)?.tool_calls, {
    toClassOnly: true,
  })
  tool_calls?: Array<Record<string, unknown>>;
}

/**
 * 桌面编码 Agent 流式推理请求 DTO
 */
export class CreateCodeCompletionDto {
  @ApiProperty({ description: '模型标识 ID', example: 'qiniu/conatus-free' })
  @IsString()
  @IsNotEmpty()
  model: string;

  @ApiProperty({
    description: '客户端幂等请求 ID（最大 64 字符，防重复扣费）',
    example: 'cg_a1b2c3d4e5f60718293a4b5c_s1',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  clientRequestId: string;

  @ApiPropertyOptional({ description: '本地任务会话 UUID（可选）' })
  @IsOptional()
  @IsUUID()
  sessionId?: string;

  @ApiProperty({
    description: '完整对话上下文消息数组',
    type: [CodeCompletionMessageDto],
  })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CodeCompletionMessageDto)
  messages: CodeCompletionMessageDto[];

  @ApiPropertyOptional({ description: '本地工具 Function Calling Schema 列表' })
  @IsOptional()
  @IsArray()
  @Transform(({ obj }) => (obj as Record<string, unknown>)?.tools, {
    toClassOnly: true,
  })
  tools?: Array<Record<string, unknown>>;

  @ApiPropertyOptional({ description: '工具选择策略' })
  @IsOptional()
  @Transform(({ obj }) => (obj as Record<string, unknown>)?.toolChoice, {
    toClassOnly: true,
  })
  toolChoice?: 'auto' | 'none' | 'required' | Record<string, unknown>;

  @ApiPropertyOptional({ description: '采样温度 (0-2)' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(2)
  temperature?: number;

  @ApiPropertyOptional({ description: '最大输出 Token 上限' })
  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(65536)
  maxTokens?: number;

  @ApiPropertyOptional({
    description: '推理思考力度档位（auto 跟随模型默认）',
    enum: ['auto', 'low', 'medium', 'high', 'max'],
  })
  @IsOptional()
  @IsIn(['auto', 'low', 'medium', 'high', 'max'])
  reasoningEffort?: 'auto' | 'low' | 'medium' | 'high' | 'max';

  @ApiPropertyOptional({ description: '显式 Prompt Cache 断点提示' })
  @IsOptional()
  @Transform(({ obj }) => (obj as Record<string, unknown>)?.promptCacheHint, {
    toClassOnly: true,
  })
  promptCacheHint?: {
    enabled?: boolean;
    stablePrefixEndIndex?: number;
  };
}
