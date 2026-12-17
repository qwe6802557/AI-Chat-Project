import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

export type MemoryCategory = 'fact' | 'preference' | 'decision' | 'todo';
export type MemorySource = 'chat' | 'code';

/**
 * 跨会话日常工作情境记忆实体（Layer 2）
 */
// 向量列 embedding 由原生 SQL vector(1024) 读写，关闭同步避免 TypeORM 覆盖列类型
@Entity('agent_daily_memories', { synchronize: false })
@Index('idx_agent_daily_memories_user_id', ['userId'])
@Index('idx_agent_daily_memories_date_key', ['dateKey'])
@Index('idx_agent_daily_memories_category', ['category'])
@Index('idx_agent_daily_memories_session_id', ['sessionId'])
@Index('idx_agent_daily_memories_user_source_scope', [
  'userId',
  'source',
  'workspaceKey',
])
export class AgentDailyMemory {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @Column({ type: 'uuid', nullable: true })
  sessionId: string | null;

  @Column({ type: 'varchar', length: 16 })
  dateKey: string;

  @Column({ type: 'varchar', length: 32, default: 'fact' })
  category: MemoryCategory;

  @Column({ type: 'varchar', length: 16, default: 'chat' })
  source: MemorySource;

  @Column({ type: 'varchar', length: 64, nullable: true })
  workspaceKey: string | null;

  @Column({ type: 'text' })
  content: string;

  @Column({ type: 'boolean', default: false })
  isArchived: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
