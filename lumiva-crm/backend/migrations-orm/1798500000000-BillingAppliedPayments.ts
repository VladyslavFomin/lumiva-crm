import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Журнал применённых платежей платформенного биллинга (тариф / слоты ИИ-офиса / докупки).
 * Раньше идемпотентность сравнивала платёж только с ПОСЛЕДНИМ применённым — повтор старого
 * callback/confirm (A, B, A, B…) снова продлевал тариф или начислял кредиты. Теперь каждый
 * платёж применяется ровно один раз: ключ — PRIMARY KEY.
 * Сразу заносим уже применённые платежи из старых «последний платёж»-колонок.
 */
export class BillingAppliedPayments1798500000000 implements MigrationInterface {
  name = 'BillingAppliedPayments1798500000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "billing_applied_payments" (
        "key" varchar(300) PRIMARY KEY,
        "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
        "createdAt" timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`
      INSERT INTO "billing_applied_payments" ("key", "tenantId")
      SELECT 'plan:' || "lastBillingSessionId", id FROM tenants WHERE COALESCE("lastBillingSessionId", '') <> ''
      UNION ALL
      SELECT 'aux:stripe:' || "stripeAuxLastSessionId", id FROM tenants WHERE COALESCE("stripeAuxLastSessionId", '') <> ''
      UNION ALL
      SELECT 'slots:' || ai_office_last_payment, id FROM tenants WHERE COALESCE(ai_office_last_payment, '') <> ''
      ON CONFLICT ("key") DO NOTHING`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "billing_applied_payments"`);
  }
}
