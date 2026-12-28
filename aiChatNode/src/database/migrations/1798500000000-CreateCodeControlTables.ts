import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateCodeControlTables1798500000000
  implements MigrationInterface
{
  name = 'CreateCodeControlTables1798500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "code_remote_devices" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "userId" uuid NOT NULL,
        "deviceKey" varchar(120) NOT NULL,
        "deviceName" varchar(120) NOT NULL,
        "platform" varchar(32) NOT NULL DEFAULT 'win32',
        "appVersion" varchar(32) NOT NULL DEFAULT '0.3.4',
        "activeWorkspace" varchar(500) NULL,
        "isOnline" boolean NOT NULL DEFAULT true,
        "imNotifyEnabled" boolean NOT NULL DEFAULT true,
        "lastHeartbeatAt" timestamptz NOT NULL DEFAULT now(),
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_code_remote_devices_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_code_remote_devices_user_key" UNIQUE ("userId", "deviceKey"),
        CONSTRAINT "FK_code_remote_devices_userId" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE
      );
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_code_remote_devices_user_heartbeat"
      ON "code_remote_devices" ("userId", "lastHeartbeatAt");
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "code_remote_sessions" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "userId" uuid NOT NULL,
        "deviceId" uuid NOT NULL,
        "remoteSessionId" varchar(120) NOT NULL,
        "shortCode" varchar(8) NOT NULL,
        "title" varchar(240) NOT NULL,
        "workspaceRoot" varchar(500) NOT NULL DEFAULT '',
        "projectName" varchar(160) NOT NULL DEFAULT '',
        "isSshRemote" boolean NOT NULL DEFAULT false,
        "mode" varchar(16) NOT NULL DEFAULT 'agent',
        "modelId" varchar(120) NOT NULL DEFAULT '',
        "status" varchar(32) NOT NULL DEFAULT 'running',
        "currentStep" int NOT NULL DEFAULT 0,
        "summaryPayload" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "lastError" text NULL,
        "startedAt" timestamptz NULL,
        "finishedAt" timestamptz NULL,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_code_remote_sessions_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_code_remote_sessions_device_remote" UNIQUE ("deviceId", "remoteSessionId"),
        CONSTRAINT "FK_code_remote_sessions_userId" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_code_remote_sessions_deviceId" FOREIGN KEY ("deviceId") REFERENCES "code_remote_devices"("id") ON DELETE CASCADE
      );
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_code_remote_sessions_user_updated"
      ON "code_remote_sessions" ("userId", "updatedAt");
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "code_remote_approvals" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "userId" uuid NOT NULL,
        "deviceId" uuid NOT NULL,
        "sessionRecordId" uuid NOT NULL,
        "remoteSessionId" varchar(120) NOT NULL,
        "clientApprovalId" varchar(120) NOT NULL,
        "shortCode" varchar(8) NOT NULL,
        "approvalType" varchar(16) NOT NULL,
        "toolName" varchar(120) NULL,
        "title" varchar(240) NOT NULL,
        "riskLevel" varchar(16) NOT NULL DEFAULT 'high',
        "riskReason" text NULL,
        "payload" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "status" varchar(24) NOT NULL DEFAULT 'pending',
        "decidedBySource" varchar(16) NULL,
        "decisionNote" text NULL,
        "decidedAt" timestamptz NULL,
        "expiresAt" timestamptz NOT NULL,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_code_remote_approvals_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_code_remote_approvals_device_client" UNIQUE ("deviceId", "clientApprovalId"),
        CONSTRAINT "FK_code_remote_approvals_userId" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_code_remote_approvals_deviceId" FOREIGN KEY ("deviceId") REFERENCES "code_remote_devices"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_code_remote_approvals_sessionRecordId" FOREIGN KEY ("sessionRecordId") REFERENCES "code_remote_sessions"("id") ON DELETE CASCADE
      );
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_code_remote_approvals_user_status_created"
      ON "code_remote_approvals" ("userId", "status", "createdAt");
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "code_remote_commands" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "seq" BIGSERIAL NOT NULL,
        "userId" uuid NOT NULL,
        "deviceId" uuid NOT NULL,
        "remoteSessionId" varchar(120) NOT NULL,
        "commandType" varchar(32) NOT NULL,
        "payload" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "source" varchar(16) NOT NULL,
        "status" varchar(16) NOT NULL DEFAULT 'queued',
        "ackResult" jsonb NULL,
        "ackedAt" timestamptz NULL,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_code_remote_commands_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_code_remote_commands_userId" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_code_remote_commands_deviceId" FOREIGN KEY ("deviceId") REFERENCES "code_remote_devices"("id") ON DELETE CASCADE
      );
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_code_remote_commands_device_seq"
      ON "code_remote_commands" ("deviceId", "seq");
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "code_remote_im_targets" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "userId" uuid NOT NULL,
        "instanceId" uuid NOT NULL,
        "channelType" varchar(50) NOT NULL,
        "targetFromId" varchar(160) NOT NULL,
        "label" varchar(120) NULL,
        "isEnabled" boolean NOT NULL DEFAULT true,
        "notifyOnComplete" boolean NOT NULL DEFAULT true,
        "lastNotifiedAt" timestamptz NULL,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_code_remote_im_targets_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_code_remote_im_targets_instance_from" UNIQUE ("instanceId", "targetFromId"),
        CONSTRAINT "FK_code_remote_im_targets_userId" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_code_remote_im_targets_instanceId" FOREIGN KEY ("instanceId") REFERENCES "channel_config"("id") ON DELETE CASCADE
      );
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_code_remote_im_targets_user_enabled"
      ON "code_remote_im_targets" ("userId", "isEnabled");
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "code_remote_im_targets";`);
    await queryRunner.query(`DROP TABLE IF EXISTS "code_remote_commands";`);
    await queryRunner.query(`DROP TABLE IF EXISTS "code_remote_approvals";`);
    await queryRunner.query(`DROP TABLE IF EXISTS "code_remote_sessions";`);
    await queryRunner.query(`DROP TABLE IF EXISTS "code_remote_devices";`);
  }
}
