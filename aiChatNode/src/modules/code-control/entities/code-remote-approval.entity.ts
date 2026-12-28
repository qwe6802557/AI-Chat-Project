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
import { CodeRemoteSession } from './code-remote-session.entity';

export type RemoteApprovalType = 'tool' | 'plan';
export type RemoteApprovalRiskLevel = 'low' | 'medium' | 'high' | 'critical';
export type RemoteApprovalStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'revise_requested'
  | 'expired'
  | 'cancelled';
export type RemoteDecisionSource = 'mobile' | 'im' | 'desktop';

/**
 * 待远程裁决的高危工具或 Plan 架构蓝图审批单
 */
@Entity('code_remote_approvals')
@Unique('UQ_code_remote_approvals_device_client', [
  'deviceId',
  'clientApprovalId',
])
@Index('idx_code_remote_approvals_user_status_created', [
  'userId',
  'status',
  'createdAt',
])
export class CodeRemoteApproval {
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

  @Column({ type: 'uuid' })
  sessionRecordId: string;

  @ManyToOne(() => CodeRemoteSession, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({ name: 'sessionRecordId' })
  session: CodeRemoteSession;

  @Column({ type: 'varchar', length: 120 })
  remoteSessionId: string;

  @Column({ type: 'varchar', length: 120 })
  clientApprovalId: string;

  @Column({ type: 'varchar', length: 8 })
  shortCode: string;

  @Column({ type: 'varchar', length: 16 })
  approvalType: RemoteApprovalType;

  @Column({ type: 'varchar', length: 120, nullable: true })
  toolName: string | null;

  @Column({ type: 'varchar', length: 240 })
  title: string;

  @Column({ type: 'varchar', length: 16, default: 'high' })
  riskLevel: RemoteApprovalRiskLevel;

  @Column({ type: 'text', nullable: true })
  riskReason: string | null;

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  payload: Record<string, unknown>;

  @Column({ type: 'varchar', length: 24, default: 'pending' })
  status: RemoteApprovalStatus;

  @Column({ type: 'varchar', length: 16, nullable: true })
  decidedBySource: RemoteDecisionSource | null;

  @Column({ type: 'text', nullable: true })
  decisionNote: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  decidedAt: Date | null;

  @Column({ type: 'timestamptz' })
  expiresAt: Date;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
