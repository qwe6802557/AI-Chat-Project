import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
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
  ValidateNested,
} from 'class-validator';
import type {
  RemoteApprovalRiskLevel,
  RemoteApprovalType,
} from '../entities/code-remote-approval.entity';
import type {
  RemoteSessionMode,
  RemoteSessionStatus,
} from '../entities/code-remote-session.entity';

export const REMOTE_SESSION_MODES: RemoteSessionMode[] = [
  'agent',
  'plan',
  'ask',
];

export const REMOTE_SESSION_STATUSES: RemoteSessionStatus[] = [
  'idle',
  'running',
  'awaiting_tool_approval',
  'awaiting_plan_approval',
  'done',
  'stopped',
  'error',
];

export const REMOTE_APPROVAL_TYPES: RemoteApprovalType[] = ['tool', 'plan'];
export const REMOTE_RISK_LEVELS: RemoteApprovalRiskLevel[] = [
  'low',
  'medium',
  'high',
  'critical',
];

export class ChangedFileSummaryDto {
  @IsString()
  @MinLength(1)
  @MaxLength(400)
  path: string;

  @IsInt()
  @Min(0)
  @Max(1_000_000)
  additions: number;

  @IsInt()
  @Min(0)
  @Max(1_000_000)
  deletions: number;
}

export class BackgroundTaskSummaryDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  taskId: string;

  @IsString()
  @MaxLength(400)
  command: string;

  @IsString()
  @MaxLength(32)
  status: string;

  @IsBoolean()
  isDaemon: boolean;

  @IsInt()
  @Min(0)
  durationMs: number;
}

export class SessionSummaryPayloadDto {
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  latestSummary?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ChangedFileSummaryDto)
  changedFiles?: ChangedFileSummaryDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => BackgroundTaskSummaryDto)
  backgroundTasks?: BackgroundTaskSummaryDto[];

  @IsOptional()
  @IsString()
  @MaxLength(4096)
  terminalTail?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  totalTokens?: number;

  @IsOptional()
  @Min(0)
  chargedCredits?: number;
}

export class DesktopHeartbeatDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  deviceKey: string;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  deviceName: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  platform?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  appVersion?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  activeWorkspace?: string;

  @IsOptional()
  @IsBoolean()
  imNotifyEnabled?: boolean;
}

export class SyncRemoteSessionDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  deviceKey: string;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  remoteSessionId: string;

  @IsString()
  @MinLength(1)
  @MaxLength(240)
  title: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  workspaceRoot?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  projectName?: string;

  @IsOptional()
  @IsBoolean()
  isSshRemote?: boolean;

  @IsIn(REMOTE_SESSION_MODES)
  mode: RemoteSessionMode;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  modelId?: string;

  @IsIn(REMOTE_SESSION_STATUSES)
  status: RemoteSessionStatus;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10000)
  currentStep?: number;

  @IsOptional()
  @ValidateNested()
  @Type(() => SessionSummaryPayloadDto)
  summaryPayload?: SessionSummaryPayloadDto;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  lastError?: string;
}

export class CreateRemoteApprovalDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  deviceKey: string;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  remoteSessionId: string;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  clientApprovalId: string;

  @IsIn(REMOTE_APPROVAL_TYPES)
  approvalType: RemoteApprovalType;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  toolName?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(240)
  title: string;

  @IsOptional()
  @IsIn(REMOTE_RISK_LEVELS)
  riskLevel?: RemoteApprovalRiskLevel;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  riskReason?: string;

  @IsObject()
  payload: Record<string, unknown>;

  @IsOptional()
  @IsInt()
  @Min(30)
  @Max(86400)
  ttlSeconds?: number;
}

export class AckRemoteCommandDto {
  @IsBoolean()
  applied: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  message?: string;
}

export class DecideRemoteApprovalDto {
  @IsIn(['approved', 'rejected', 'revise_requested'])
  decision: 'approved' | 'rejected' | 'revise_requested';

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  executorModelId?: string;

  @IsOptional()
  @IsBoolean()
  trustReadonlyCommands?: boolean;
}

export class SteerRemoteSessionDto {
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  message: string;
}

export class UpdateImTargetDto {
  @IsOptional()
  @IsBoolean()
  isEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  notifyOnComplete?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  label?: string;
}
