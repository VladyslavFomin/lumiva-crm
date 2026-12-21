import { MigrationInterface, QueryRunner } from 'typeorm';

/** Цепочки касаний (sequences) и лиды в них (sequence_enrollments). */
export class Sequences1800200000000 implements MigrationInterface {
  name = 'Sequences1800200000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "sequences" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
        "name" varchar(255) NOT NULL,
        "description" text NULL,
        "isActive" boolean NOT NULL DEFAULT true,
        "steps" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "settings" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "createdBy" uuid NULL,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_sequences" PRIMARY KEY ("id")
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_sequences_tenant_active" ON "sequences" ("tenantId", "isActive")`);

    await q.query(`
      CREATE TABLE IF NOT EXISTS "sequence_enrollments" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
        "sequenceId" uuid NOT NULL REFERENCES "sequences"("id") ON DELETE CASCADE,
        "leadId" uuid NOT NULL REFERENCES "leads"("id") ON DELETE CASCADE,
        "status" varchar(32) NOT NULL DEFAULT 'active',
        "currentStep" integer NOT NULL DEFAULT 0,
        "nextRunAt" timestamptz NULL,
        "lockedUntil" timestamptz NULL,
        "attempts" integer NOT NULL DEFAULT 0,
        "stopReason" varchar(64) NULL,
        "lastError" text NULL,
        "enrolledVia" varchar(32) NOT NULL DEFAULT 'manual',
        "enrolledBy" uuid NULL,
        "history" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "finishedAt" timestamptz NULL,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_sequence_enrollments" PRIMARY KEY ("id")
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_seq_enr_tenant_seq_status" ON "sequence_enrollments" ("tenantId", "sequenceId", "status")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_seq_enr_tenant_lead" ON "sequence_enrollments" ("tenantId", "leadId")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_seq_enr_due" ON "sequence_enrollments" ("nextRunAt") WHERE "status" = 'active'`);
    // один «живой» проход лида по цепочке: защита от двойного добавления при гонке запросов
    await q.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_seq_enr_live"
        ON "sequence_enrollments" ("sequenceId", "leadId")
        WHERE "status" IN ('active', 'waiting_task', 'paused')
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "sequence_enrollments"`);
    await q.query(`DROP TABLE IF EXISTS "sequences"`);
  }
}
