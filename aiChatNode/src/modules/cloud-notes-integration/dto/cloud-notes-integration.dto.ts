import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import type { CloudNotesStorageType } from '../entities/user-cloud-notes-binding.entity';

export class UpsertCloudNotesBindingDto {
  @ApiProperty({
    description: '云笔记站点根地址（例如 https://notes.yanggenbwebsite.site）',
    example: 'https://notes.yanggenbwebsite.site',
  })
  @IsString()
  @MinLength(8)
  @MaxLength(255)
  baseUrl: string;

  @ApiPropertyOptional({
    description:
      '云笔记个人访问令牌（cn_pat_*；编辑已有绑定时留空表示保留原密钥）',
  })
  @IsOptional()
  @IsString()
  @MaxLength(256)
  patToken?: string;

  @ApiPropertyOptional({
    description: '默认转存正式笔记的目标笔记本 ID',
  })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  defaultNotebookId?: string | null;

  @ApiPropertyOptional({
    description: '随心记默认存储类型（默认 permanent 永久保留）',
    enum: ['temp', 'permanent'],
    default: 'permanent',
  })
  @IsOptional()
  @IsIn(['temp', 'permanent'])
  defaultStorageType?: CloudNotesStorageType;

  @ApiPropertyOptional({
    description: '是否启用云笔记联动（含 IM 渠道指令拦截）',
    default: true,
  })
  @IsOptional()
  @IsBoolean()
  isEnabled?: boolean;
}

export class PushToCloudNotesDto {
  @ApiPropertyOptional({
    description: '沉淀目标类型：quick_memo（随心记）或 note（正式笔记）',
    enum: ['quick_memo', 'note'],
    default: 'quick_memo',
  })
  @IsOptional()
  @IsIn(['quick_memo', 'note'])
  target?: 'quick_memo' | 'note';

  @ApiProperty({
    description: '待沉淀的 Markdown 正文内容',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(180000)
  content: string;

  @ApiPropertyOptional({
    description: '存为正式笔记时的标题（留空将自动从正文提炼）',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional({
    description:
      '存为正式笔记时的目标笔记本 ID（留空优先使用默认绑定或云笔记默认本）',
  })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  notebookId?: string;

  @ApiPropertyOptional({
    description: '存入随心记时的存储类型（覆盖绑定默认值）',
    enum: ['temp', 'permanent'],
  })
  @IsOptional()
  @IsIn(['temp', 'permanent'])
  storageType?: CloudNotesStorageType;

  @ApiPropertyOptional({
    description:
      '幂等客户端键（如 erj_msg_<messageId>，防止重复点击产生多条条目）',
  })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  clientId?: string;

  @ApiPropertyOptional({
    description: '来源元信息（用于拼接标准来源脚注）',
  })
  @IsOptional()
  @IsObject()
  sourceMeta?: {
    source?: string;
    sessionId?: string;
    messageId?: string;
    model?: string;
    channelType?: string;
  };
}
