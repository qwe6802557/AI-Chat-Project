import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAiModelPlazaMeta1796400000000 implements MigrationInterface {
  name = 'AddAiModelPlazaMeta1796400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "ai_models"
      ADD COLUMN IF NOT EXISTS "plazaMeta" jsonb NULL;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "ai_models"
      DROP COLUMN IF EXISTS "plazaMeta";
    `);
  }
}
