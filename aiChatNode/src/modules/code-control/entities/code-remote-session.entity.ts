import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { User } from '../../user/entities/user.entity';
import { CodeRemoteDevice } from './code-remote-device.entity';

export type RemoteSessionMode = 'agent' | 'plan' | 'ask';
export type RemoteSessionStatus =
  | 'idle'
  | 'running'
  | 'awaiting_tool_approval'
  | 'awaiting_plan_approval'
  | 'done'
  | 'stopped'
  | 'error';

export interface RemoteChangedFileSummary {
  path: string;
  additions: number;
  deletions: number;
}

export interface RemoteBackgroundTaskSummary {
  taskId: string;
  command: string;
  status: string;
  isDaemon: boolean;
  durationMs: number;
}

export interface RemoteSessionSummaryPayload {
  latestSummary?: string;
  changedFiles?: RemoteChangedFileSummary[];
  backgroundTasks?: RemoteBackgroundTaskSummary[];
  terminalTail?: string;
  totalTokens?: number;
  chargedCredits?: number;
}

/**
 * ERJ Code 桌面端同步至云端控制面的活跃/历史编码会话快照
 */
@Entity('code_remote_sessions')
@Unique('UQ_code_remote_sessions_device_remote', [
  'deviceId',
  'remoteSessionId',
])
@Index('idx_code_remote_sessions_user_updated', ['userId', 'updatedAt'])
export class CodeRemoteSession {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({ name: 'userId' })
  user: User;

  @Column({ type: 'uuid' })
  deviceId: string;

  @ManyToOne(() => CodeRemoteDevice, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({ name: 'deviceId' })
  device: CodeRemoteDevice;

  @Column({ type: 'varchar', length: 120 })
  remoteSessionId: string;

  @Column({ type: 'varchar', length: 8 })
  shortCode: string;

  @Column({ type: 'varchar', length: 240 })
  title: string;

  @Column({ type: 'varchar', length: 500, default: '' })
  workspaceRoot: string;

  @Column({ type: 'varchar', length: 160, default: '' })
  projectName: string;

  @Column({ type: 'boolean', default: false })
  isSshRemote: boolean;

  @Column({ type: 'varchar', length: 16, default: 'agent' })
  mode: RemoteSessionMode;

  @Column({ type: 'varchar', length: 120, default: '' })
  modelId: string;

  @Column({ type: 'varchar', length: 32, default: 'running' })
  status: RemoteSessionStatus;

  @Column({ type: 'int', default: 0 })
  currentStep: number;

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  summaryPayload: RemoteSessionSummaryPayload;

  @Column({ type: 'text', nullable: true })
  lastError: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  startedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  finishedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
