import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsOptional,
  IsString,
  Matches,
  ValidateIf,
} from 'class-validator';
import type { PresentationThemeId } from '../types/presentation.types';

export const PRESENTATION_THEME_IDS: readonly PresentationThemeId[] = [
  'editorial_cobalt',
  'obsidian_slate',
  'emerald_finance',
  'warm_sand',
  'obsidian_gold',
  'midnight_ocean',
  'crimson_research',
  'terracotta_atelier',
] as const;

/**
 * 免费毫秒级一键换肤请求 DTO
 */
export class RethemePresentationDto {
  @ApiProperty({
    description: '目标演示文稿主题 ID',
    enum: PRESENTATION_THEME_IDS,
    example: 'obsidian_gold',
  })
  @IsIn(PRESENTATION_THEME_IDS, {
    message: 'theme 必须是合法的演示文稿主题 ID',
  })
  theme: PresentationThemeId;

  @ApiPropertyOptional({
    description: '可选自定义品牌主色（#RRGGBB）；传 null 或空字符串表示恢复主题默认色板',
    example: '#0EA5E9',
    nullable: true,
  })
  @IsOptional()
  @ValidateIf((_, value) => value !== null && value !== '')
  @IsString({ message: 'customAccentHex 必须是字符串' })
  @Matches(/^#?[0-9a-fA-F]{6}$/, {
    message: 'customAccentHex 必须是 6 位十六进制色值（如 #0EA5E9）',
  })
  customAccentHex?: string | null;

  @ApiPropertyOptional({
    description: '可选绑定企业品牌 Logo ID；传 null 或空字符串表示撤除品牌 Logo',
    nullable: true,
  })
  @IsOptional()
  @ValidateIf((_, value) => value !== null && value !== '')
  @IsString({ message: 'brandLogoId 必须是字符串' })
  brandLogoId?: string | null;

  @ApiPropertyOptional({
    description: '可选企业/团队署名；传 null 或空字符串表示清除企业署名',
    nullable: true,
  })
  @IsOptional()
  @ValidateIf((_, value) => value !== null && value !== '')
  @IsString({ message: 'brandName 必须是字符串' })
  brandName?: string | null;
}
