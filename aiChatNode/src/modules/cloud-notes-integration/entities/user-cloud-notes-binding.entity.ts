import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { EncryptedStringTransformer } from '../../ai-provider/transformers/encrypted-string.transformer';

export type CloudNotesStorageType = 'temp' | 'permanent';

/**
 * 用户绑定的囧人云笔记外部集成凭据实体（PAT 采用 AES-256-GCM 密文落库）
 */
@Entity('user_cloud_notes_bindings')
@Index('UQ_user_cloud_notes_bindings_userId', ['userId'], { unique: true })
export class UserCloudNotesBinding {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', unique: true })
  userId: string;

  @Column({ type: 'varchar', length: 255 })
  baseUrl: string;

  @Column({
    type: 'text',
    transformer: new EncryptedStringTransformer(),
  })
  patToken: string;

  @Column({ type: 'varchar', length: 32 })
  patPrefix: string;

  @Column({ type: 'varchar', length: 64, nullable: true })
  defaultNotebookId: string | null;

  @Column({ type: 'varchar', length: 16, default: 'permanent' })
  defaultStorageType: CloudNotesStorageType;

  @Column({ type: 'boolean', default: true })
  isEnabled: boolean;

  @Column({ type: 'boolean', default: false })
  distillEnabled: boolean;

  @Column({ type: 'varchar', length: 64, nullable: true })
  distillNotebookId: string | null;

  @Column({ type: 'varchar', length: 64, default: 'AI 记忆周报' })
  distillFolderName: string;

  @Column({ type: 'smallint', default: 0 })
  distillWeekday: number;

  @Column({ type: 'timestamptz', nullable: true })
  lastDistilledAt: Date | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  lastDistilledNoteId: string | null;

  @Column({ type: 'varchar', length: 160, nullable: true })
  lastDistilledTitle: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  lastVerifiedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  lastSyncedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
