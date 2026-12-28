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

/**
 * ERJ Code 桌面工作站远程控制面注册记录
 */
@Entity('code_remote_devices')
@Unique('UQ_code_remote_devices_user_key', ['userId', 'deviceKey'])
@Index('idx_code_remote_devices_user_heartbeat', ['userId', 'lastHeartbeatAt'])
export class CodeRemoteDevice {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({ name: 'userId' })
  user: User;

  @Column({ type: 'varchar', length: 120 })
  deviceKey: string;

  @Column({ type: 'varchar', length: 120 })
  deviceName: string;

  @Column({ type: 'varchar', length: 32, default: 'win32' })
  platform: string;

  @Column({ type: 'varchar', length: 32, default: '0.3.4' })
  appVersion: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  activeWorkspace: string | null;

  @Column({ type: 'boolean', default: true })
  isOnline: boolean;

  @Column({ type: 'boolean', default: true })
  imNotifyEnabled: boolean;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  lastHeartbeatAt: Date;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
