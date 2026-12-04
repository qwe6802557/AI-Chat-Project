import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export type RevisualActionType = 'regenerate' | 'upload' | 'remove';
export type RevisualProviderPreference = 'auto' | 'siliconflow' | 'zhipu';

/**
 * 单页配图精修请求 DTO（支持 AI 改词重绘 / 本地图片上传替换 / 移除配图退回矢量）
 */
export class RevisualPresentationDto {
  @ApiProperty({
    description: '目标幻灯片页码下标（从 0 开始）',
    example: 2,
  })
  @Type(() => Number)
  @IsInt({ message: 'slideIndex 必须是整数' })
  @Min(0, { message: 'slideIndex 不能小于 0' })
  @Max(19, { message: 'slideIndex 不能大于 19' })
  slideIndex: number;

  @ApiProperty({
    description: '精修动作：regenerate（5 积分重绘）/ upload（0 积分上传替换）/ remove（0 积分移除退回矢量）',
    enum: ['regenerate', 'upload', 'remove'],
    example: 'regenerate',
  })
  @IsIn(['regenerate', 'upload', 'remove'], {
    message: 'action 必须是 regenerate、upload 或 remove',
  })
  action: RevisualActionType;

  @ApiPropertyOptional({
    description: '可选自定义画面描述（支持中英文，仅 regenerate 使用）',
    maxLength: 280,
  })
  @IsOptional()
  @IsString({ message: 'visualPrompt 必须是字符串' })
  @MaxLength(280, { message: 'visualPrompt 长度不能超过 280 字符' })
  visualPrompt?: string;

  @ApiPropertyOptional({
    description: '可选右侧图注文本（仅 image_text_split 生效，传空字符串可清除图注）',
    maxLength: 80,
  })
  @IsOptional()
  @IsString({ message: 'visualCaption 必须是字符串' })
  @MaxLength(80, { message: 'visualCaption 长度不能超过 80 字符' })
  visualCaption?: string;

  @ApiPropertyOptional({
    description: '可选生图模型引擎偏好：auto 自动双源 / siliconflow 硅基 Kolors / zhipu 智谱 CogView',
    enum: ['auto', 'siliconflow', 'zhipu'],
    default: 'auto',
  })
  @IsOptional()
  @IsIn(['auto', 'siliconflow', 'zhipu'], {
    message: 'providerPreference 必须是 auto、siliconflow 或 zhipu',
  })
  providerPreference?: RevisualProviderPreference;
}
