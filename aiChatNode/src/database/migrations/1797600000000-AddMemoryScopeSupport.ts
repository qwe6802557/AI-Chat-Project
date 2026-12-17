import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddMemoryScopeSupport1797600000000 implements MigrationInterface {
  name = 'AddMemoryScopeSupport1797600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "agent_daily_memories"
      ADD COLUMN IF NOT EXISTS "source" varchar(16) NOT NULL DEFAULT 'chat';
    `);
    await queryRunner.query(`
      ALTER TABLE "agent_daily_memories"
      ADD COLUMN IF NOT EXISTS "workspaceKey" varchar(64);
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_agent_daily_memories_user_source_scope"
      ON "agent_daily_memories" ("userId", "source", "workspaceKey", "createdAt" DESC);
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS "idx_agent_daily_memories_user_source_scope";
    `);
    await queryRunner.query(`
      ALTER TABLE "agent_daily_memories"
      DROP COLUMN IF EXISTS "workspaceKey";
    `);
    await queryRunner.query(`
      ALTER TABLE "agent_daily_memories"
      DROP COLUMN IF EXISTS "source";
    `);
  }
}
