import { MigrationInterface, QueryRunner } from 'typeorm';

/** plata by mono для оплаты тарифа (2026-11-22). */
export class MonoBilling1799200000000 implements MigrationInterface {
  name = 'MonoBilling1799200000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "platform_settings" ADD COLUMN IF NOT EXISTS "monoToken" text`);
    await q.query(`ALTER TABLE "platform_settings" ADD COLUMN IF NOT EXISTS "monoCurrency" varchar(3) NOT NULL DEFAULT 'UAH'`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "platform_settings" DROP COLUMN IF EXISTS "monoToken"`);
    await q.query(`ALTER TABLE "platform_settings" DROP COLUMN IF EXISTS "monoCurrency"`);
  }
}
