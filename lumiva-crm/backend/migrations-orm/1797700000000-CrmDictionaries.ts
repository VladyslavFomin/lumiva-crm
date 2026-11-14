import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Настройки компании: справочники (статусы лидов со своими «выиграно/проиграно», причины проигрыша,
 * подписи статусов продаж), правила обязательности (tenants.crm_rules) и причина проигрыша у лида.
 * Встроенные статусы лидов сидируются для каждой компании — ключи те же, что уже лежат в leads.status,
 * поэтому на выкладке ничего не меняется.
 */
export class CrmDictionaries1797700000000 implements MigrationInterface {
  name = 'CrmDictionaries1797700000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE IF NOT EXISTS "crm_dictionary_items" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
      "dictionary" varchar(32) NOT NULL,
      "key" varchar(48) NOT NULL,
      "label" varchar(80) NULL,
      "color" varchar(16) NOT NULL DEFAULT '#777777',
      "order" integer NOT NULL DEFAULT 0,
      "isBuiltIn" boolean NOT NULL DEFAULT false,
      "outcome" varchar(8) NULL,
      "hidden" boolean NOT NULL DEFAULT false,
      "createdAt" timestamptz NOT NULL DEFAULT now(),
      "updatedAt" timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "UQ_crm_dictionary_item" UNIQUE ("tenantId", "dictionary", "key")
    )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_crm_dictionary_items_dict" ON "crm_dictionary_items" ("tenantId", "dictionary", "order")`);

    await q.query(`ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "crm_rules" jsonb NULL`);
    await q.query(`ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "lostReason" varchar(48) NULL`);
    await q.query(`ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "lostReasonNote" text NULL`);

    // встроенные статусы лидов — для всех компаний (цвета как были зашиты в канбане лидов)
    await q.query(`
      INSERT INTO "crm_dictionary_items" ("tenantId", "dictionary", "key", "color", "order", "isBuiltIn", "outcome")
      SELECT t.id, 'lead_status', s.key, s.color, s.ord, true, s.outcome
      FROM "tenants" t
      CROSS JOIN (VALUES
        ('new', '#3b82f6', 0, NULL),
        ('in_progress', '#22c55e', 1, NULL),
        ('waiting', '#f59e0b', 2, NULL),
        ('won', '#10b981', 3, 'won'),
        ('lost', '#ef4444', 4, 'lost')
      ) AS s(key, color, ord, outcome)
      ON CONFLICT ("tenantId", "dictionary", "key") DO NOTHING
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "leads" DROP COLUMN IF EXISTS "lostReasonNote"`);
    await q.query(`ALTER TABLE "leads" DROP COLUMN IF EXISTS "lostReason"`);
    await q.query(`ALTER TABLE "tenants" DROP COLUMN IF EXISTS "crm_rules"`);
    await q.query(`DROP TABLE IF EXISTS "crm_dictionary_items"`);
  }
}
