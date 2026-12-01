import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
  OneToMany,
} from 'typeorm';
import { AiModel } from './ai-model.entity';
import { EncryptedStringTransformer } from '../transformers/encrypted-string.transformer';

export type AiProviderAdapterType = 'builtin' | 'openai_compatible';

/**
 * AI供应商实体
 */
@Entity('ai_providers')
export class AiProvider {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /**
   * 供应商名称
   */
  @Column({ type: 'varchar', length: 100, unique: true })
  name: string;

  /**
   * 访问量统计
   */
  @Column({ type: 'bigint', default: 0 })
  accessCount: number;

  /**
   * 供应商描述（可选）
   */
  @Column({ type: 'text', nullable: true })
  description?: string;

  /**
   * 供应商官网URL（可选）
   */
  @Column({ type: 'varchar', length: 255, nullable: true })
  website?: string;

  /**
   * 适配器模式：builtin 为环境变量内置渠道，openai_compatible 为数据库动态接入渠道
   */
  @Column({ type: 'varchar', length: 32, default: 'builtin' })
  adapterType: AiProviderAdapterType;

  /**
   * 动态 OpenAI 兼容接口 Base URL
   */
  @Column({ type: 'varchar', length: 500, nullable: true })
  baseUrl?: string | null;

  /**
   * 对称加密保存的供应商 API Key，常规查询默认不选出
   */
  @Column({
    type: 'text',
    nullable: true,
    select: false,
    transformer: new EncryptedStringTransformer(),
  })
  apiKey?: string | null;

  /**
   * 是否启用
   */
  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  /**
   * 关联的AI模型列表
   */
  @OneToMany(() => AiModel, (aiModel) => aiModel.provider, {
    cascade: true, // 级联操作
  })
  models: AiModel[];

  /**
   * 创建时间
   */
  @CreateDateColumn()
  createdAt: Date;

  /**
   * 更新时间
   */
  @UpdateDateColumn()
  updatedAt: Date;
}
