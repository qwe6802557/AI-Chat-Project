import {
  Column,
  CreateDateColumn,
  Entity,
  Generated,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from '../../user/entities/user.entity';
import { CodeRemoteDevice } from './code-remote-device.entity';

export type RemoteCommandType =
  | 'decide_approval'
  | 'approve_plan'
  | 'revise_plan'
  | 'reject_plan'
  | 'steer_session'
  | 'stop_session';
export type RemoteCommandSource = 'mobile' | 'im';
export type RemoteCommandStatus = 'queued' | 'acked' | 'expired';

/**
 * 发往桌面端 ERJ Code 的有序可靠下行控制指令
 */
@Entity('code_remote_commands')
@Index('idx_code_remote_commands_device_seq', ['deviceId', 'seq'])
export class CodeRemoteCommand {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  // PostgreSQL BIGSERIAL 由 pg 驱动以字符串返回，避免大整数精度丢失
  @Column({ type: 'bigint' })
  @Generated('increment')
  seq: string;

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

  @Column({ type: 'varchar', length: 32 })
  commandType: RemoteCommandType;

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  payload: Record<string, unknown>;

  @Column({ type: 'varchar', length: 16 })
  source: RemoteCommandSource;

  @Column({ type: 'varchar', length: 16, default: 'queued' })
  status: RemoteCommandStatus;

  @Column({ type: 'jsonb', nullable: true })
  ackResult: Record<string, unknown> | null;

  @Column({ type: 'timestamptz', nullable: true })
  ackedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
