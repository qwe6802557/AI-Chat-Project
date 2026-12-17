import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddUserApiKeysSupport1797700000000 implements MigrationInterface {
  name = 'AddUserApiKeysSupport1797700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "user_api_keys" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "userId" uuid NOT NULL,
        "name" varchar(64) NOT NULL,
        "keyHash" varchar(64) NOT NULL,
        "keyPrefix" varchar(32) NOT NULL,
        "isActive" boolean NOT NULL DEFAULT true,
        "expiresAt" timestamptz NULL,
        "allowedModels" jsonb NULL,
        "rpmLimit" integer NOT NULL DEFAULT 60,
        "creditLimit" integer NULL,
        "creditsUsed" integer NOT NULL DEFAULT 0,
        "totalPromptTokens" bigint NOT NULL DEFAULT 0,
        "totalCompletionTokens" bigint NOT NULL DEFAULT 0,
        "requestCount" integer NOT NULL DEFAULT 0,
        "lastUsedAt" timestamptz NULL,
        "lastUsedIp" varchar(64) NULL,
        "revokedAt" timestamptz NULL,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_user_api_keys_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_user_api_keys_keyHash" UNIQUE ("keyHash"),
        CONSTRAINT "FK_user_api_keys_userId" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE
      );
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_user_api_keys_user_created"
      ON "user_api_keys" ("userId", "createdAt" DESC);
    `);

    await queryRunner.query(`
      ALTER TABLE "agent_traces"
      ADD COLUMN IF NOT EXISTS "apiKeyId" uuid NULL;
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_agent_traces_apikey_created"
      ON "agent_traces" ("apiKeyId", "createdAt" DESC);
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS "idx_agent_traces_apikey_created";
    `);
    await queryRunner.query(`
      ALTER TABLE "agent_traces"
      DROP COLUMN IF EXISTS "apiKeyId";
    `);
    await queryRunner.query(`
      DROP INDEX IF EXISTS "idx_user_api_keys_user_created";
    `);
    await queryRunner.query(`
      DROP TABLE IF EXISTS "user_api_keys";
    `);
  }
}
