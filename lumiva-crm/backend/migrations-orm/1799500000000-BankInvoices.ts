import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Оплата по счёту для компаний (2026-11-23): счёт-оферта на расчётный счёт ФОП, подтверждение оплаты в pl1,
 * акт оказанных услуг. Счёт — та же billing_invoices (provider = 'bank'), плюс реквизиты покупателя и сроки.
 */
export class BankInvoices1799500000000 implements MigrationInterface {
  name = 'BankInvoices1799500000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "billing_invoices"
      ADD COLUMN IF NOT EXISTS "plan" varchar(32),
      ADD COLUMN IF NOT EXISTS "months" int,
      ADD COLUMN IF NOT EXISTS "buyer" jsonb,
      ADD COLUMN IF NOT EXISTS "seller" jsonb,
      ADD COLUMN IF NOT EXISTS "rate" numeric(12,4),
      ADD COLUMN IF NOT EXISTS "dueAt" timestamptz,
      ADD COLUMN IF NOT EXISTS "graceFrom" timestamptz,
      ADD COLUMN IF NOT EXISTS "graceUntil" timestamptz,
      ADD COLUMN IF NOT EXISTS "prevActiveUntil" timestamptz,
      ADD COLUMN IF NOT EXISTS "paymentNote" varchar(300)`);
    await q.query(`CREATE INDEX IF NOT EXISTS "idx_billing_invoices_bank_pending" ON "billing_invoices" ("createdAt" DESC) WHERE "provider" = 'bank'`);
    await q.query(`ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "billing_requisites" jsonb`);
    await q.query(`ALTER TABLE "billing_price_catalog" ADD COLUMN IF NOT EXISTS "bankRequisites" jsonb NOT NULL DEFAULT '{}'::jsonb`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "billing_price_catalog" DROP COLUMN IF EXISTS "bankRequisites"`);
    await q.query(`ALTER TABLE "tenants" DROP COLUMN IF EXISTS "billing_requisites"`);
    await q.query(`DROP INDEX IF EXISTS "idx_billing_invoices_bank_pending"`);
    await q.query(`ALTER TABLE "billing_invoices"
      DROP COLUMN IF EXISTS "plan", DROP COLUMN IF EXISTS "months", DROP COLUMN IF EXISTS "buyer", DROP COLUMN IF EXISTS "seller",
      DROP COLUMN IF EXISTS "rate", DROP COLUMN IF EXISTS "dueAt", DROP COLUMN IF EXISTS "graceFrom", DROP COLUMN IF EXISTS "graceUntil",
      DROP COLUMN IF EXISTS "prevActiveUntil", DROP COLUMN IF EXISTS "paymentNote"`);
  }
}
