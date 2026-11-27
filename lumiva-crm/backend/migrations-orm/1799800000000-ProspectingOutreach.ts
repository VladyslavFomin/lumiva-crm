import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Поиск клиентов, этап 3 (2026-11-25): рассылка предложений отделом продаж ИИ-офиса.
 * prospect_outreach — настройки рассылки на папку (сегмент), prospect_messages — каждое письмо цепочки
 * (черновик на согласовании → отправлено/ошибка/отклонено/отменено), шаг и даты касаний у компании.
 */
export class ProspectingOutreach1799800000000 implements MigrationInterface {
  name = 'ProspectingOutreach1799800000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE IF NOT EXISTS "prospect_outreach" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
      "folderId" uuid NOT NULL REFERENCES "prospect_folders"("id") ON DELETE CASCADE,
      "departmentId" uuid,
      "enabled" boolean NOT NULL DEFAULT false,
      "offer" text NOT NULL DEFAULT '',
      "language" varchar(8) NOT NULL DEFAULT 'auto',
      "steps" int[] NOT NULL DEFAULT '{0,4,9}',
      "approveFirst" int NOT NULL DEFAULT 10,
      "approvedCount" int NOT NULL DEFAULT 0,
      "dailyLimit" int NOT NULL DEFAULT 30,
      "lastError" varchar(60),
      "createdAt" timestamptz NOT NULL DEFAULT now(),
      "updatedAt" timestamptz NOT NULL DEFAULT now()
    )`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "uq_prospect_outreach_folder" ON "prospect_outreach" ("folderId")`);

    await q.query(`CREATE TABLE IF NOT EXISTS "prospect_messages" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
      "prospectId" uuid NOT NULL REFERENCES "prospects"("id") ON DELETE CASCADE,
      "folderId" uuid NOT NULL REFERENCES "prospect_folders"("id") ON DELETE CASCADE,
      "step" int NOT NULL,
      "toEmail" varchar(320) NOT NULL,
      "subject" varchar(300) NOT NULL,
      "body" text NOT NULL,
      "status" varchar(20) NOT NULL DEFAULT 'pending_approval',
      "fromEmail" varchar(320),
      "error" text,
      "approvedBy" uuid,
      "sentAt" timestamptz,
      "createdAt" timestamptz NOT NULL DEFAULT now(),
      "updatedAt" timestamptz NOT NULL DEFAULT now()
    )`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "uq_prospect_messages_step" ON "prospect_messages" ("prospectId", "step")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "idx_prospect_messages_status" ON "prospect_messages" ("tenantId", "status", "createdAt")`);

    await q.query(`ALTER TABLE "prospects"
      ADD COLUMN IF NOT EXISTS "outreachStep" int NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS "firstSentAt" timestamptz,
      ADD COLUMN IF NOT EXISTS "lastSentAt" timestamptz,
      ADD COLUMN IF NOT EXISTS "repliedAt" timestamptz`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "prospects" DROP COLUMN IF EXISTS "outreachStep", DROP COLUMN IF EXISTS "firstSentAt", DROP COLUMN IF EXISTS "lastSentAt", DROP COLUMN IF EXISTS "repliedAt"`);
    await q.query(`DROP TABLE IF EXISTS "prospect_messages"`);
    await q.query(`DROP TABLE IF EXISTS "prospect_outreach"`);
  }
}
