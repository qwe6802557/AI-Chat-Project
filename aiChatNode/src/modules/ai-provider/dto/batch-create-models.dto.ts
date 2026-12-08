import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import type { AiModelPlazaMeta } from '../types/model-plaza.types';

/**
 * 批量导入上游模型的单项定义
 */
export class BatchCreateModelItemDto {
  @ApiProperty({ description: '站内展示名称', example: 'GLM-5.4' })
  @MaxLength(100, { message: '模型名称不能超过100个字符' })
  @IsString({ message: '模型名称必须是字符串' })
  @IsNotEmpty({ message: '模型名称不能为空' })
  modelName: string;

  @ApiProperty({ description: '站内唯一标识', example: 'qiniu/glm-5.4' })
  @MaxLength(100, { message: '模型ID不能超过100个字符' })
  @IsString({ message: '模型ID必须是字符串' })
  @IsNotEmpty({ message: '模型ID不能为空' })
  modelId: string;

  @ApiProperty({
    description: '上游真实调用模型ID（撞名改别名时填写）',
    required: false,
  })
  @IsOptional()
  @MaxLength(120, { message: '上游模型ID不能超过120个字符' })
  @IsString({ message: '上游模型ID必须是字符串' })
  upstreamModelId?: string;

  @ApiProperty({
    description: '模型类型',
    default: 'chat',
    required: false,
  })
  @IsOptional()
  @IsIn(['chat', 'image', 'video', 'voice'], {
    message: '模型类型仅支持 chat, image, video 或 voice',
  })
  category?: 'chat' | 'image' | 'video' | 'voice';

  @ApiProperty({ description: '是否支持视觉图像输入', required: false })
  @IsOptional()
  @IsBoolean({ message: 'supportsVision必须是布尔值' })
  supportsVision?: boolean;

  @ApiProperty({ description: '是否支持深度思考展示', required: false })
  @IsOptional()
  @IsBoolean({ message: 'supportsReasoning必须是布尔值' })
  supportsReasoning?: boolean;

  @ApiProperty({ description: '单次预占积分上限', required: false })
  @IsOptional()
  @IsNumber({}, { message: '积分消耗必须是数字' })
  @Min(0, { message: '积分消耗不能为负数' })
  creditCost?: number;

  @ApiProperty({ description: '输入消耗倍率', required: false })
  @IsOptional()
  @IsNumber({}, { message: '输入价格必须是数字' })
  @Min(0, { message: '输入价格不能为负数' })
  inputPrice?: number;

  @ApiProperty({ description: '输出消耗倍率', required: false })
  @IsOptional()
  @IsNumber({}, { message: '输出价格必须是数字' })
  @Min(0, { message: '输出价格不能为负数' })
  outputPrice?: number;

  @ApiProperty({ description: '上下文窗口长度', required: false })
  @IsOptional()
  @IsNumber({}, { message: '上下文长度必须是数字' })
  @Min(0, { message: '上下文长度不能为负数' })
  contextLength?: number;

  @ApiProperty({ description: '最大输出长度', required: false })
  @IsOptional()
  @IsNumber({}, { message: '最大输出不能为负数' })
  @Min(0, { message: '最大输出不能为负数' })
  maxOutput?: number;

  @ApiProperty({ description: '排序权重', required: false })
  @IsOptional()
  @IsNumber({}, { message: '排序权重必须是数字' })
  sortOrder?: number;

  @ApiProperty({ description: '模型描述', required: false })
  @IsOptional()
  @IsString({ message: '描述必须是字符串' })
  description?: string;

  @ApiProperty({ description: '模型广场扩展元数据', required: false })
  @IsOptional()
  @IsObject({ message: 'plazaMeta 必须是对象' })
  plazaMeta?: AiModelPlazaMeta | null;
}

/**
 * 批量导入上游模型请求 DTO
 */
export class BatchCreateModelsDto {
  @ApiProperty({ description: '所属供应商 UUID' })
  @IsUUID('4', { message: '供应商ID必须是有效的UUID' })
  @IsNotEmpty({ message: '供应商ID不能为空' })
  providerId: string;

  @ApiProperty({ type: [BatchCreateModelItemDto] })
  @IsArray({ message: '导入模型列表必须是数组' })
  @ArrayMinSize(1, { message: '至少勾选导入一个模型' })
  @ValidateNested({ each: true })
  @Type(() => BatchCreateModelItemDto)
  models: BatchCreateModelItemDto[];
}
