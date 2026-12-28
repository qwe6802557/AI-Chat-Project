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
import { ChannelConfig } from '../../channel/entities/channel-config.entity';
import { User } from '../../user/entities/user.entity';

/**
 * 经 6 位一次性配对码显式授权接收审批通知与下发控制指令的 IM 会话目标
 */
@Entity('code_remote_im_targets')
@Unique('UQ_code_remote_im_targets_instance_from', [
  'instanceId',
  'targetFromId',
])
@Index('idx_code_remote_im_targets_user_enabled', ['userId', 'isEnabled'])
export class CodeRemoteImTarget {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({ name: 'userId' })
  user: User;

  @Column({ type: 'uuid' })
  instanceId: string;

  @ManyToOne(() => ChannelConfig, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({ name: 'instanceId' })
  instance: ChannelConfig;

  @Column({ type: 'varchar', length: 50 })
  channelType: string;

  @Column({ type: 'varchar', length: 160 })
  targetFromId: string;

  @Column({ type: 'varchar', length: 120, nullable: true })
  label: string | null;

  @Column({ type: 'boolean', default: true })
  isEnabled: boolean;

  @Column({ type: 'boolean', default: true })
  notifyOnComplete: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  lastNotifiedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
