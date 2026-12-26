import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import type {
  PresentationThemeId,
  PresentationVisualMode,
} from '../../tools/types/presentation.types';

const VALID_THEME_IDS: PresentationThemeId[] = [
  'editorial_cobalt',
  'obsidian_slate',
  'emerald_finance',
  'warm_sand',
  'obsidian_gold',
  'midnight_ocean',
  'crimson_research',
  'terracotta_atelier',
];

const VALID_VISUAL_MODES: PresentationVisualMode[] = [
  'none',
  'editorial',
  'showcase',
];

/**
 * 网关端点：从 Markdown 笔记异步生成原生 PPTX 与 16:9 HTML 演示稿
 */
export class GatewayPresentationFromMarkdownDto {
  @ApiProperty({ description: '笔记标题 / 演示稿主标题' })
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  title: string;

  @ApiProperty({ description: 'Markdown 笔记正文内容' })
  @IsString()
  @MinLength(10)
  @MaxLength(60000)
  markdown: string;

  @ApiPropertyOptional({
    description: 'PPT 视觉主题',
    enum: VALID_THEME_IDS,
    default: 'editorial_cobalt',
  })
  @IsOptional()
  @IsIn(VALID_THEME_IDS)
  theme?: PresentationThemeId;

  @ApiPropertyOptional({
    description: 'AI 配图档位（none 纯矢量 / editorial 精装 / showcase 画报）',
    enum: VALID_VISUAL_MODES,
    default: 'none',
  })
  @IsOptional()
  @IsIn(VALID_VISUAL_MODES)
  visualMode?: PresentationVisualMode;

  @ApiPropertyOptional({
    description: '期望页数（5-16 页，默认 8 页）',
    default: 8,
  })
  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(16)
  slideCount?: number;

  @ApiPropertyOptional({ description: '演讲者/作者署名' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  author?: string;
}

/**
 * 网关端点：联网事实核查与笔记增补修订
 */
export class GatewayFactCheckDto {
  @ApiProperty({ description: '待核查笔记标题' })
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  title: string;

  @ApiProperty({ description: '待核查 Markdown 正文' })
  @IsString()
  @MinLength(10)
  @MaxLength(40000)
  markdown: string;

  @ApiPropertyOptional({
    description:
      '重点核查方向（如：校验版本兼容性、补充 2026 年最新 API 变更）',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  focusPrompt?: string;

  @ApiPropertyOptional({
    description: '最多引用的联网参考源数量（2-8，默认 5）',
    default: 5,
  })
  @IsOptional()
  @IsInt()
  @Min(2)
  @Max(8)
  maxSources?: number;
}

/**
 * 网关端点：笔记转语音播客（兼容 OpenAI /v1/audio/speech 语义）
 */
export class GatewaySpeechDto {
  @ApiProperty({ description: '待合成的 Markdown 笔记正文或纯文本' })
  @IsString()
  @MinLength(2)
  @MaxLength(20000)
  input: string;

  @ApiPropertyOptional({ description: '笔记标题（用于播客开场白）' })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  title?: string;

  @ApiPropertyOptional({
    description: '神经网络发音人 ID（默认 zh-CN-XiaoxiaoNeural）',
    default: 'zh-CN-XiaoxiaoNeural',
  })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  voice?: string;

  @ApiPropertyOptional({
    description: '语速倍率（0.75-2.0，默认 1.0）',
    default: 1.0,
  })
  @IsOptional()
  @IsNumber()
  @Min(0.75)
  @Max(2.0)
  speed?: number;

  @ApiPropertyOptional({
    description: 'direct 极速清洗朗读 | podcast_script AI 改编播客讲稿',
    enum: ['direct', 'podcast_script'],
    default: 'direct',
  })
  @IsOptional()
  @IsIn(['direct', 'podcast_script'])
  mode?: 'direct' | 'podcast_script';
}
