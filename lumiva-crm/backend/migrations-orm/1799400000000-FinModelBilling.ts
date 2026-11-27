import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Цены и списания по финмодели (2026-11-22, md/billing_finmodel_plan.md): прайс с переопределениями из pl1,
 * позиции подписки компании, счета, лимиты ИИ в штуках, автосписание mono.
 */
export class FinModelBilling1799400000000 implements MigrationInterface {
  name = 'FinModelBilling1799400000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE IF NOT EXISTS "billing_price_catalog" (
      "id" int PRIMARY KEY DEFAULT 1,
      "overrides" jsonb NOT NULL DEFAULT '{}'::jsonb,
      "monoAutopay" boolean NOT NULL DEFAULT false,
      "updatedBy" varchar(255),
      "updatedAt" timestamptz NOT NULL DEFAULT now()
    )`);
    await q.query(`INSERT INTO "billing_price_catalog" ("id") VALUES (1) ON CONFLICT DO NOTHING`);

    await q.query(`CREATE TABLE IF NOT EXISTS "billing_subscription_items" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
      "itemKey" varchar(40) NOT NULL,
      "source" varchar(8) NOT NULL DEFAULT 'paid',
      "quantity" int NOT NULL DEFAULT 1,
      "nextQuantity" int,
      "note" varchar(300),
      "createdAt" timestamptz NOT NULL DEFAULT now(),
      "updatedAt" timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "uq_billing_item" UNIQUE ("tenantId", "itemKey", "source")
    )`);

    await q.query(`CREATE TABLE IF NOT EXISTS "billing_invoices" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
      "number" serial,
      "kind" varchar(16) NOT NULL,
      "period" varchar(8),
      "lines" jsonb NOT NULL DEFAULT '[]'::jsonb,
      "subtotalEurCents" int NOT NULL DEFAULT 0,
      "discountEurCents" int NOT NULL DEFAULT 0,
      "totalEurCents" int NOT NULL DEFAULT 0,
      "chargedMinor" int,
      "currency" varchar(3),
      "provider" varchar(16),
      "ref" varchar(200),
      "autopay" boolean NOT NULL DEFAULT false,
      "status" varchar(16) NOT NULL DEFAULT 'pending',
      "periodFrom" timestamptz,
      "periodTo" timestamptz,
      "createdAt" timestamptz NOT NULL DEFAULT now(),
      "paidAt" timestamptz
    )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "idx_billing_invoices_tenant" ON "billing_invoices" ("tenantId", "createdAt" DESC)`);
    await q.query(`CREATE INDEX IF NOT EXISTS "idx_billing_invoices_ref" ON "billing_invoices" ("ref")`);

    await q.query(`CREATE TABLE IF NOT EXISTS "ai_unit_usage" (
      "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
      "periodYm" varchar(7) NOT NULL,
      "unit" varchar(24) NOT NULL,
      "used" int NOT NULL DEFAULT 0,
      "extra" int NOT NULL DEFAULT 0,
      PRIMARY KEY ("tenantId", "periodYm", "unit")
    )`);

    const cols: Array<[string, string]> = [
      ['billing_period', `varchar(8) NOT NULL DEFAULT 'month'`],
      ['billing_discount_pct', `int NOT NULL DEFAULT 0`],
      ['billing_discount_until', `timestamptz`],
      ['billing_discount_note', `varchar(200)`],
      ['autopay_enabled', `boolean NOT NULL DEFAULT true`],
      ['mono_wallet_id', `varchar(64)`],
      ['mono_card_token', `text`],
      ['mono_card_mask', `varchar(32)`],
      ['renewal_reminded_for', `timestamptz`],
      ['renewal_last_attempt_at', `timestamptz`],
      ['renewal_attempts', `int NOT NULL DEFAULT 0`],
      ['ai_items_budget_cents', `int NOT NULL DEFAULT 0`],
      ['trial_emails_sent', `int NOT NULL DEFAULT 0`],
      // индивидуальная цена тарифа из pl1 (Ultimate «по запросу»), € в месяц
      ['custom_plan_month_eur', `numeric(10,2)`],
    ];
    for (const [c, t] of cols) await q.query(`ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "${c}" ${t}`);

    // Перенос существующих компаний (не на триале): всё, что у них уже есть или входило в тариф по старым
    // правилам, становится подарком — после перехода на финмодель ничего не выключается и не ставится на паузу.
    const gift = async (key: string, qtySql: string, where: string) => {
      await q.query(`
        INSERT INTO billing_subscription_items ("tenantId", "itemKey", "source", "quantity", "note")
        SELECT t.id, '${key}', 'gift', ${qtySql}, 'перенос на финмодель 2026-11-22'
          FROM tenants t
         WHERE t.trial_ends_at IS NULL AND (${where}) AND (${qtySql}) > 0
        ON CONFLICT ("tenantId", "itemKey", "source") DO NOTHING`);
    };
    const comp = (k: string) => `COALESCE(t."enabledComponents"->>'${k}', '') = 'true'`;
    await gift('pms', '1', comp('hotels'));
    await gift('bookings', '1', comp('bookings'));
    await gift('reviews', '1', comp('hotels_reviews'));
    await gift('smm', '1', `${comp('marketing_smm')} OR t."enabledComponents"->>'marketing_smm' IS NULL`);
    await gift('client_accounts', '1', `${comp('client_accounts')} AND t.plan NOT IN ('enterprise', 'ultimate')`);
    // ИИ-отделы: раньше входило 3 (Enterprise) / 5 (Ultimate) — дарим не меньше, чем было и чем создано
    await gift(
      'ai_department',
      `GREATEST((SELECT count(*) FROM ai_departments d WHERE d.tenant_id = t.id)::int,
                CASE t.plan WHEN 'ultimate' THEN 5 WHEN 'enterprise' THEN 3 ELSE 0 END)`,
      'true',
    );
    // ИИ-сотрудники: раньше входило 1/2/3/5, теперь 1 в тарифе — разницу (и уже созданных сверх) дарим
    await gift(
      'ai_employee',
      `GREATEST((SELECT count(*) FROM ai_agents a WHERE a.tenant_id = t.id AND a.status <> 'disabled' AND a.department_id IS NULL)::int,
                CASE t.plan WHEN 'ultimate' THEN 5 WHEN 'enterprise' THEN 3 WHEN 'professional' THEN 2 WHEN 'standard' THEN 1 ELSE 0 END) - 1`,
      'true',
    );
    // производные поля (как billing-sync.ts для подарков: бессрочно)
    await q.query(`
      UPDATE tenants t SET
        ai_office_extra_slots = g.quantity, ai_office_slots_until = '2100-01-01'
        FROM billing_subscription_items g
       WHERE g."tenantId" = t.id AND g."itemKey" = 'ai_department' AND g."source" = 'gift'`);
    await q.query(`
      UPDATE tenants t SET
        ai_employee_extra_slots = g.quantity, ai_employee_slots_until = '2100-01-01'
        FROM billing_subscription_items g
       WHERE g."tenantId" = t.id AND g."itemKey" = 'ai_employee' AND g."source" = 'gift'`);
  }

  public async down(q: QueryRunner): Promise<void> {
    for (const t of ['ai_unit_usage', 'billing_invoices', 'billing_subscription_items', 'billing_price_catalog']) {
      await q.query(`DROP TABLE IF EXISTS "${t}"`);
    }
    for (const c of ['billing_period', 'billing_discount_pct', 'billing_discount_until', 'billing_discount_note', 'autopay_enabled', 'mono_wallet_id', 'mono_card_token', 'mono_card_mask', 'renewal_reminded_for', 'renewal_last_attempt_at', 'renewal_attempts', 'ai_items_budget_cents', 'trial_emails_sent', 'custom_plan_month_eur']) {
      await q.query(`ALTER TABLE "tenants" DROP COLUMN IF EXISTS "${c}"`);
    }
  }
}
