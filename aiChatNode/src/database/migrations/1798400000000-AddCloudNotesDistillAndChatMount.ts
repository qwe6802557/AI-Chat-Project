import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCloudNotesDistillAndChatMount1798400000000
  implements MigrationInterface
{
  name = 'AddCloudNotesDistillAndChatMount1798400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "chat_sessions"
      ADD COLUMN IF NOT EXISTS "useCloudNotes" boolean NOT NULL DEFAULT false;
    `);

    await queryRunner.query(`
      ALTER TABLE "user_cloud_notes_bindings"
      ADD COLUMN IF NOT EXISTS "distillEnabled" boolean NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS "distillNotebookId" varchar(64) NULL,
      ADD COLUMN IF NOT EXISTS "distillFolderName" varchar(64) NOT NULL DEFAULT 'AI 记忆周报',
      ADD COLUMN IF NOT EXISTS "distillWeekday" smallint NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS "lastDistilledAt" timestamptz NULL,
      ADD COLUMN IF NOT EXISTS "lastDistilledNoteId" varchar(64) NULL,
      ADD COLUMN IF NOT EXISTS "lastDistilledTitle" varchar(160) NULL;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "user_cloud_notes_bindings"
      DROP COLUMN IF EXISTS "lastDistilledTitle",
      DROP COLUMN IF EXISTS "lastDistilledNoteId",
      DROP COLUMN IF EXISTS "lastDistilledAt",
      DROP COLUMN IF EXISTS "distillWeekday",
      DROP COLUMN IF EXISTS "distillFolderName",
      DROP COLUMN IF EXISTS "distillNotebookId",
      DROP COLUMN IF EXISTS "distillEnabled";
    `);

    await queryRunner.query(`
      ALTER TABLE "chat_sessions"
      DROP COLUMN IF EXISTS "useCloudNotes";
    `);
  }
}
