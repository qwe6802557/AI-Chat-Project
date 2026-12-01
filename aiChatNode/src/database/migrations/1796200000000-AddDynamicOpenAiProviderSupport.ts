import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddDynamicOpenAiProviderSupport1796200000000
  implements MigrationInterface
{
  name = 'AddDynamicOpenAiProviderSupport1796200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "ai_providers"
      ADD COLUMN IF NOT EXISTS "adapterType" varchar(32) NOT NULL DEFAULT 'builtin',
      ADD COLUMN IF NOT EXISTS "baseUrl" varchar(500) NULL,
      ADD COLUMN IF NOT EXISTS "apiKey" text NULL;
    `);

    await queryRunner.query(`
      ALTER TABLE "ai_models"
      ADD COLUMN IF NOT EXISTS "upstreamModelId" varchar(120) NULL,
      ADD COLUMN IF NOT EXISTS "supportsReasoning" boolean NOT NULL DEFAULT false;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "ai_models"
      DROP COLUMN IF EXISTS "supportsReasoning",
      DROP COLUMN IF EXISTS "upstreamModelId";
    `);

    await queryRunner.query(`
      ALTER TABLE "ai_providers"
      DROP COLUMN IF EXISTS "apiKey",
      DROP COLUMN IF EXISTS "baseUrl",
      DROP COLUMN IF EXISTS "adapterType";
    `);
  }
}
