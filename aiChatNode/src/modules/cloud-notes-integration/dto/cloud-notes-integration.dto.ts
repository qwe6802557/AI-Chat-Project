import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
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

  @ApiPropertyOptional({
    description: '是否启用每周自动将 Memory Vault 热记忆蒸馏归档至云笔记',
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  distillEnabled?: boolean;

  @ApiPropertyOptional({
    description: '自动蒸馏周报的目标笔记本 ID（留空回退默认正式笔记本）',
  })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  distillNotebookId?: string | null;

  @ApiPropertyOptional({
    description: '自动蒸馏周报的目标文件夹名称（默认 AI 记忆周报）',
  })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  distillFolderName?: string;

  @ApiPropertyOptional({
    description: '每周触发日（0=周日 .. 6=周六，默认 0）',
    default: 0,
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(6)
  distillWeekday?: number;
}

export class TriggerCloudNotesDistillDto {
  @ApiPropertyOptional({
    description: '回溯统计天数（1-30，默认 7 天）',
    default: 7,
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(30)
  days?: number;

  @ApiPropertyOptional({
    description: '覆盖本次写入的目标笔记本 ID',
  })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  notebookId?: string;

  @ApiPropertyOptional({
    description: '覆盖本次写入的目标文件夹名',
  })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  folderName?: string;

  @ApiPropertyOptional({
    description: '仅生成预览 Markdown 而不写入云笔记',
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  dryRun?: boolean;

  @ApiPropertyOptional({
    description: '直写已确认预览的周报标题（仅在 dryRun=false 时生效）',
  })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  title?: string;

  @ApiPropertyOptional({
    description:
      '直写已确认预览的 Markdown 正文（仅在 dryRun=false 时生效，避免重复调用大模型）',
  })
  @IsOptional()
  @IsString()
  @MaxLength(180000)
  markdown?: string;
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
