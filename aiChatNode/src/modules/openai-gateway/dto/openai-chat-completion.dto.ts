import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsDefined,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

/**
 * 兼容 OpenAI 格式的消息体（支持纯文本、多模态数组及工具调用上下文）
 */
export class OpenAiChatMessageDto {
  @ApiProperty({
    description: '角色 (system, user, assistant, tool)',
    example: 'user',
    enum: ['system', 'user', 'assistant', 'tool'],
  })
  @IsString()
  role: string;

  @ApiPropertyOptional({
    description:
      '消息正文（纯文本、多模态内容块数组，或在 tool_calls 场景下为 null）',
    example: '你好',
  })
  @IsOptional()
  content?: string | Array<Record<string, unknown>> | null;

  @ApiPropertyOptional({ description: '工具或参与者名称' })
  @IsOptional()
  @IsString()
  name?: string;

  @ApiPropertyOptional({ description: 'Tool 角色回复关联的 tool_call_id' })
  @IsOptional()
  @IsString()
  tool_call_id?: string;

  @ApiPropertyOptional({ description: 'Assistant 发起的工具调用列表' })
  @IsOptional()
  @IsArray()
  tool_calls?: Array<Record<string, unknown>>;
}

/**
 * 兼容 OpenAI 的 chat.completions 请求体 DTO
 */
export class OpenAiChatCompletionDto {
  @ApiPropertyOptional({
    description:
      '模型名称或别名（如 glm-4-flash、deepseek-r1、z-ai/glm-5.4 等）',
    example: 'glm-4-flash',
  })
  @IsOptional()
  @IsString()
  model?: string;

  @ApiProperty({
    description: '上下文消息列表',
    type: [OpenAiChatMessageDto],
  })
  @IsDefined()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => OpenAiChatMessageDto)
  messages: OpenAiChatMessageDto[];

  @ApiPropertyOptional({
    description: '是否启用 SSE 流式推流',
    example: false,
  })
  @IsOptional()
  @IsBoolean()
  stream?: boolean;

  @ApiPropertyOptional({
    description: '流式附加选项（如 { include_usage: true }）',
  })
  @IsOptional()
  @IsObject()
  stream_options?: { include_usage?: boolean };

  @ApiPropertyOptional({
    description: '随机性采样温度 (0-2)',
    example: 0.7,
  })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(2)
  temperature?: number;

  @ApiPropertyOptional({
    description: '最大 Token 限制',
    example: 2048,
  })
  @IsOptional()
  @IsNumber()
  @Min(1)
  max_tokens?: number;

  @ApiPropertyOptional({
    description: '核采样概率阈值',
    example: 1.0,
  })
  @IsOptional()
  @IsNumber()
  top_p?: number;

  @ApiPropertyOptional({
    description: 'OpenAI 函数/工具声明列表',
    type: 'array',
  })
  @IsOptional()
  @IsArray()
  tools?: Array<Record<string, unknown>>;

  @ApiPropertyOptional({
    description: '工具调用策略（auto / none / required / 指定函数）',
  })
  @IsOptional()
  tool_choice?: unknown;

  @ApiPropertyOptional({
    description:
      '是否在响应中附加推理过程字段（reasoning_content），默认关闭保持纯正文',
  })
  @IsOptional()
  @IsBoolean()
  include_reasoning?: boolean;
}
