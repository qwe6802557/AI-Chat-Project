import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

const intTransformer = {
  to: (value: number | null | undefined) =>
    value === null || value === undefined ? null : Math.trunc(value),
  from: (value: string | number | null | undefined) =>
    value === null || value === undefined ? null : Number(value),
};

const nonNullIntTransformer = {
  to: (value: number | null | undefined) => Math.max(0, Math.trunc(value ?? 0)),
  from: (value: string | number | null | undefined) =>
    Math.max(0, Number(value ?? 0)),
};

/**
 * 多租户个人 OpenAI 网关 API Key 实体（仅存 SHA-256 哈希，不存明文）
 */
@Entity('user_api_keys')
@Index('idx_user_api_keys_user_created', ['userId', 'createdAt'])
export class UserApiKey {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @Column({ type: 'varchar', length: 64 })
  name: string;

  @Column({ type: 'varchar', length: 64, unique: true })
  keyHash: string;

  @Column({ type: 'varchar', length: 32 })
  keyPrefix: string;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  expiresAt: Date | null;

  @Column({ type: 'jsonb', nullable: true })
  allowedModels: string[] | null;

  @Column({ type: 'int', default: 60, transformer: nonNullIntTransformer })
  rpmLimit: number;

  @Column({ type: 'int', nullable: true, transformer: intTransformer })
  creditLimit: number | null;

  @Column({ type: 'int', default: 0, transformer: nonNullIntTransformer })
  creditsUsed: number;

  @Column({ type: 'bigint', default: 0, transformer: nonNullIntTransformer })
  totalPromptTokens: number;

  @Column({ type: 'bigint', default: 0, transformer: nonNullIntTransformer })
  totalCompletionTokens: number;

  @Column({ type: 'int', default: 0, transformer: nonNullIntTransformer })
  requestCount: number;

  @Column({ type: 'timestamptz', nullable: true })
  lastUsedAt: Date | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  lastUsedIp: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  revokedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
