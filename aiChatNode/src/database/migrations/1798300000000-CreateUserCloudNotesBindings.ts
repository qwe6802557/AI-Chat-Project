import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateUserCloudNotesBindings1798300000000
  implements MigrationInterface
{
  name = 'CreateUserCloudNotesBindings1798300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "user_cloud_notes_bindings" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "userId" uuid NOT NULL,
        "baseUrl" varchar(255) NOT NULL,
        "patToken" text NOT NULL,
        "patPrefix" varchar(32) NOT NULL,
        "defaultNotebookId" varchar(64) NULL,
        "defaultStorageType" varchar(16) NOT NULL DEFAULT 'permanent',
        "isEnabled" boolean NOT NULL DEFAULT true,
        "lastVerifiedAt" timestamptz NULL,
        "lastSyncedAt" timestamptz NULL,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_user_cloud_notes_bindings_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_user_cloud_notes_bindings_userId" UNIQUE ("userId"),
        CONSTRAINT "FK_user_cloud_notes_bindings_userId" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE
      );
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TABLE IF EXISTS "user_cloud_notes_bindings";
    `);
  }
}
