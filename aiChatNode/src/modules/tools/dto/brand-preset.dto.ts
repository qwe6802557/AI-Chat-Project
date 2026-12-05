import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import type { PresentationThemeId } from '../types/presentation.types';
import { PRESENTATION_THEME_IDS } from './retheme-presentation.dto';

/**
 * 新建企业品牌预设方案 DTO
 */
export class CreateBrandPresetDto {
  @ApiProperty({
    description: '品牌方案名称（1~24 字）',
    example: '星澜科技 · 对外路演',
  })
  @IsString({ message: '方案名称必须是字符串' })
  @IsNotEmpty({ message: '请输入品牌方案名称' })
  @MaxLength(24, { message: '方案名称不能超过 24 个字符' })
  name: string;

  @ApiProperty({
    description: '绑定的商业演示主题 ID',
    enum: PRESENTATION_THEME_IDS,
    example: 'editorial_cobalt',
  })
  @IsIn(PRESENTATION_THEME_IDS, {
    message: 'theme 必须是合法的演示文稿主题 ID',
  })
  theme: PresentationThemeId;

  @ApiPropertyOptional({
    description: '可选自定义品牌主色（#RRGGBB）；留空或 null 表示沿用主题默认色',
    example: '#2563EB',
    nullable: true,
  })
  @IsOptional()
  @ValidateIf((_, value) => value !== null && value !== '')
  @IsString({ message: 'customAccentHex 必须是字符串' })
  @Matches(/^#?[0-9a-fA-F]{6}$/, {
    message: 'customAccentHex 必须是 6 位十六进制色值（如 #2563EB）',
  })
  customAccentHex?: string | null;

  @ApiPropertyOptional({
    description: '可选企业/团队署名（最多 32 字）',
    example: '星澜科技战略部',
    nullable: true,
  })
  @IsOptional()
  @ValidateIf((_, value) => value !== null && value !== '')
  @IsString({ message: 'brandName 必须是字符串' })
  @MaxLength(32, { message: '企业署名不能超过 32 个字符' })
  brandName?: string | null;

  @ApiPropertyOptional({
    description: '可选绑定的专属 Logo ID（须属于当前用户）',
    example: 'logo_a1b2c3d4e5f6',
    nullable: true,
  })
  @IsOptional()
  @ValidateIf((_, value) => value !== null && value !== '')
  @IsString({ message: 'logoId 必须是字符串' })
  @Matches(/^logo_[a-f0-9]{8,16}$/, {
    message: 'logoId 格式不合法',
  })
  logoId?: string | null;

  @ApiPropertyOptional({
    description: '是否设为默认品牌方案',
    default: false,
  })
  @IsOptional()
  @IsBoolean({ message: 'isDefault 必须是布尔值' })
  isDefault?: boolean;
}

/**
 * 更新企业品牌预设方案 DTO（字段按需增量更新；customAccentHex/brandName/logoId 传 null 或空串可清除）
 */
export class UpdateBrandPresetDto {
  @ApiPropertyOptional({
    description: '品牌方案名称（1~24 字）',
    example: '星澜科技 · 年度董事会',
  })
  @IsOptional()
  @IsString({ message: '方案名称必须是字符串' })
  @IsNotEmpty({ message: '方案名称不能为空' })
  @MaxLength(24, { message: '方案名称不能超过 24 个字符' })
  name?: string;

  @ApiPropertyOptional({
    description: '绑定的商业演示主题 ID',
    enum: PRESENTATION_THEME_IDS,
  })
  @IsOptional()
  @IsIn(PRESENTATION_THEME_IDS, {
    message: 'theme 必须是合法的演示文稿主题 ID',
  })
  theme?: PresentationThemeId;

  @ApiPropertyOptional({
    description: '可选自定义品牌主色（#RRGGBB）；传 null 或空字符串表示清除',
    nullable: true,
  })
  @IsOptional()
  @ValidateIf((_, value) => value !== null && value !== '')
  @IsString({ message: 'customAccentHex 必须是字符串' })
  @Matches(/^#?[0-9a-fA-F]{6}$/, {
    message: 'customAccentHex 必须是 6 位十六进制色值（如 #2563EB）',
  })
  customAccentHex?: string | null;

  @ApiPropertyOptional({
    description: '可选企业/团队署名（最多 32 字）；传 null 或空字符串表示清除',
    nullable: true,
  })
  @IsOptional()
  @ValidateIf((_, value) => value !== null && value !== '')
  @IsString({ message: 'brandName 必须是字符串' })
  @MaxLength(32, { message: '企业署名不能超过 32 个字符' })
  brandName?: string | null;

  @ApiPropertyOptional({
    description: '可选绑定的专属 Logo ID；传 null 或空字符串表示解绑 Logo',
    nullable: true,
  })
  @IsOptional()
  @ValidateIf((_, value) => value !== null && value !== '')
  @IsString({ message: 'logoId 必须是字符串' })
  @Matches(/^logo_[a-f0-9]{8,16}$/, {
    message: 'logoId 格式不合法',
  })
  logoId?: string | null;

  @ApiPropertyOptional({
    description: '是否设为默认品牌方案',
  })
  @IsOptional()
  @IsBoolean({ message: 'isDefault 必须是布尔值' })
  isDefault?: boolean;
}
