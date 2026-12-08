import { ApiProperty } from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

/**
 * 更新当前用户个性化模型广场偏好 DTO
 */
export class UpdateModelPreferencesDto {
  @ApiProperty({
    description: '用户启用的对话模型有序列表（数组顺序即对话下拉展示顺序）',
    required: false,
    type: [String],
    example: ['qiniu/conatus-free', 'minimax/minimax-m4', 'z-ai/glm-5.4'],
  })
  @IsOptional()
  @IsArray({ message: 'enabledChatModelIds 必须是字符串数组' })
  @IsString({ each: true, message: 'enabledChatModelIds 元素必须是字符串' })
  @MaxLength(120, { each: true, message: '单个模型ID不能超过120个字符' })
  enabledChatModelIds?: string[];

  @ApiProperty({
    description: '非对话模态（生图/视频/语音）中用户手动停用的模型 ID 列表',
    required: false,
    type: [String],
    example: [],
  })
  @IsOptional()
  @IsArray({ message: 'disabledOtherModelIds 必须是字符串数组' })
  @IsString({ each: true, message: 'disabledOtherModelIds 元素必须是字符串' })
  @MaxLength(120, { each: true, message: '单个模型ID不能超过120个字符' })
  disabledOtherModelIds?: string[];

  @ApiProperty({
    description: '是否一键恢复系统默认推荐的 6 款对话模型与顺序',
    required: false,
    default: false,
  })
  @IsOptional()
  @IsBoolean({ message: 'resetToDefault 必须是布尔值' })
  resetToDefault?: boolean;
}
