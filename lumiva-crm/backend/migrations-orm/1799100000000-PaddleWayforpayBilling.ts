import { MigrationInterface, QueryRunner } from 'typeorm';

/** Paddle (MoR, международные тенанты) + WayForPay (Украина, UAH) для оплаты тарифа — 2026-11-22. */
export class PaddleWayforpayBilling1799100000000 implements MigrationInterface {
  name = 'PaddleWayforpayBilling1799100000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "platform_settings" ADD COLUMN IF NOT EXISTS "intlBillingProvider" varchar(16) NOT NULL DEFAULT 'stripe'`);
    await q.query(`ALTER TABLE "platform_settings" ADD COLUMN IF NOT EXISTS "paddleApiKey" text`);
    await q.query(`ALTER TABLE "platform_settings" ADD COLUMN IF NOT EXISTS "paddleClientToken" text`);
    await q.query(`ALTER TABLE "platform_settings" ADD COLUMN IF NOT EXISTS "paddleWebhookSecret" text`);
    await q.query(`ALTER TABLE "platform_settings" ADD COLUMN IF NOT EXISTS "paddleSandbox" boolean NOT NULL DEFAULT true`);
    await q.query(`ALTER TABLE "platform_settings" ADD COLUMN IF NOT EXISTS "wayforpayMerchantAccount" text`);
    await q.query(`ALTER TABLE "platform_settings" ADD COLUMN IF NOT EXISTS "wayforpaySecretKey" text`);
    await q.query(`ALTER TABLE "platform_settings" ADD COLUMN IF NOT EXISTS "wayforpayMerchantDomain" text`);
    await q.query(`ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "paddleCustomerId" text`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS "billing_provider_checkouts" (
        "ref" varchar(200) PRIMARY KEY,
        "provider" varchar(16) NOT NULL,
        "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
        "plan" varchar(32) NOT NULL,
        "period" varchar(16) NOT NULL,
        "purchaseType" varchar(32),
        "extraSlots" int,
        "meta" jsonb,
        "amountMinor" int NOT NULL,
        "currency" varchar(3) NOT NULL,
        "successUrl" text NOT NULL,
        "cancelUrl" text NOT NULL,
        "status" varchar(16) NOT NULL DEFAULT 'pending',
        "createdAt" timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_billing_provider_checkouts_tenant" ON "billing_provider_checkouts" ("tenantId")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "billing_provider_checkouts"`);
    await q.query(`ALTER TABLE "tenants" DROP COLUMN IF EXISTS "paddleCustomerId"`);
    for (const c of ['intlBillingProvider', 'paddleApiKey', 'paddleClientToken', 'paddleWebhookSecret', 'paddleSandbox', 'wayforpayMerchantAccount', 'wayforpaySecretKey', 'wayforpayMerchantDomain']) {
      await q.query(`ALTER TABLE "platform_settings" DROP COLUMN IF EXISTS "${c}"`);
    }
  }
}
