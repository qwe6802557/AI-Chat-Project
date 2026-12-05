import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

/**
 * 单页文案与演讲词微调项（基于 sourceIndex 无损保留原页图表、表格、信息图与配图资产）
 */
export class EditSlidePatchItemDto {
  @ApiProperty({
    description: '原演示文稿中的源页下标（从 0 开始，支持调序与删页）',
    example: 0,
  })
  @Type(() => Number)
  @IsInt({ message: 'sourceIndex 必须是整数' })
  @Min(0, { message: 'sourceIndex 不能小于 0' })
  @Max(19, { message: 'sourceIndex 不能大于 19' })
  sourceIndex: number;

  @ApiPropertyOptional({ description: '顶部眉标 / 章节短签', maxLength: 32 })
  @IsOptional()
  @IsString({ message: 'kicker 必须是字符串' })
  @MaxLength(32, { message: 'kicker 长度不能超过 32 字符' })
  kicker?: string;

  @ApiProperty({ description: '页面主标题', maxLength: 120 })
  @IsString({ message: 'title 必须是字符串' })
  @MaxLength(120, { message: 'title 长度不能超过 120 字符' })
  title: string;

  @ApiPropertyOptional({ description: '页面副标题', maxLength: 120 })
  @IsOptional()
  @IsString({ message: 'subtitle 必须是字符串' })
  @MaxLength(120, { message: 'subtitle 长度不能超过 120 字符' })
  subtitle?: string;

  @ApiPropertyOptional({
    description: '页面要点列表（最多 6 条）',
    type: [String],
  })
  @IsOptional()
  @IsArray({ message: 'bullets 必须是字符串数组' })
  @ArrayMaxSize(6, { message: 'bullets 最多 6 条' })
  @IsString({ each: true, message: 'bullets 每项必须是字符串' })
  @MaxLength(140, { each: true, message: '单条要点长度不能超过 140 字符' })
  bullets?: string[];

  @ApiPropertyOptional({ description: '底部核心结论横幅', maxLength: 160 })
  @IsOptional()
  @IsString({ message: 'takeaway 必须是字符串' })
  @MaxLength(160, { message: 'takeaway 长度不能超过 160 字符' })
  takeaway?: string;

  @ApiPropertyOptional({ description: '左下角数据来源注脚', maxLength: 80 })
  @IsOptional()
  @IsString({ message: 'sourceNote 必须是字符串' })
  @MaxLength(80, { message: 'sourceNote 长度不能超过 80 字符' })
  sourceNote?: string;

  @ApiPropertyOptional({ description: '金句页引语署名', maxLength: 64 })
  @IsOptional()
  @IsString({ message: 'quoteAuthor 必须是字符串' })
  @MaxLength(64, { message: 'quoteAuthor 长度不能超过 64 字符' })
  quoteAuthor?: string;

  @ApiPropertyOptional({ description: '图文页右侧视觉图注', maxLength: 80 })
  @IsOptional()
  @IsString({ message: 'visualCaption 必须是字符串' })
  @MaxLength(80, { message: 'visualCaption 长度不能超过 80 字符' })
  visualCaption?: string;

  @ApiPropertyOptional({ description: '逐页演讲者备注（写入 .pptx 原生备注并在提词台展示）', maxLength: 420 })
  @IsOptional()
  @IsString({ message: 'speakerNotes 必须是字符串' })
  @MaxLength(420, { message: 'speakerNotes 长度不能超过 420 字符' })
  speakerNotes?: string;
}

/**
 * 0 积分多页在线微调与讲稿保存请求 DTO
 */
export class EditPresentationSlidesDto {
  @ApiPropertyOptional({ description: '整份演示文稿标题', maxLength: 80 })
  @IsOptional()
  @IsString({ message: 'title 必须是字符串' })
  @MaxLength(80, { message: 'title 长度不能超过 80 字符' })
  title?: string;

  @ApiPropertyOptional({ description: '整份演示文稿副标题', maxLength: 120 })
  @IsOptional()
  @IsString({ message: 'subtitle 必须是字符串' })
  @MaxLength(120, { message: 'subtitle 长度不能超过 120 字符' })
  subtitle?: string;

  @ApiProperty({
    description: '微调并排序后的页面列表（至少保留 1 页，最多 20 页）',
    type: [EditSlidePatchItemDto],
  })
  @IsArray({ message: 'slides 必须是数组' })
  @ArrayMinSize(1, { message: '演示文稿至少需要保留 1 页' })
  @ArrayMaxSize(20, { message: '演示文稿最多支持 20 页' })
  @ValidateNested({ each: true })
  @Type(() => EditSlidePatchItemDto)
  slides: EditSlidePatchItemDto[];
}
