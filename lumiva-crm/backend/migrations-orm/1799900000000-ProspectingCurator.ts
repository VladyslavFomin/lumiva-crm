import { MigrationInterface, QueryRunner } from 'typeorm';

/** Поиск клиентов, этап 4 (2026-11-25): куратор отдела проверяет письма, автопауза рассылки, команды отделу. */
export class ProspectingCurator1799900000000 implements MigrationInterface {
  name = 'ProspectingCurator1799900000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "prospect_messages"
      ADD COLUMN IF NOT EXISTS "curatorVerdict" varchar(12),
      ADD COLUMN IF NOT EXISTS "curatorComment" text,
      ADD COLUMN IF NOT EXISTS "revision" int NOT NULL DEFAULT 0`);
    await q.query(`ALTER TABLE "prospect_outreach"
      ADD COLUMN IF NOT EXISTS "curatorApproves" boolean NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS "lastCommandAt" timestamptz`);
    await q.query(`ALTER TABLE "prospects"
      ADD COLUMN IF NOT EXISTS "curatorNote" text,
      ADD COLUMN IF NOT EXISTS "draftRevision" int NOT NULL DEFAULT 0`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "prospects" DROP COLUMN IF EXISTS "curatorNote", DROP COLUMN IF EXISTS "draftRevision"`);
    await q.query(`ALTER TABLE "prospect_outreach" DROP COLUMN IF EXISTS "curatorApproves", DROP COLUMN IF EXISTS "lastCommandAt"`);
    await q.query(`ALTER TABLE "prospect_messages" DROP COLUMN IF EXISTS "curatorVerdict", DROP COLUMN IF EXISTS "curatorComment", DROP COLUMN IF EXISTS "revision"`);
  }
}
