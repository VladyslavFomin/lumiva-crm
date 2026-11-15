import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Настройки документов компании (одна строка на компанию — esign_sequence_counters):
 * формат номера {CONTRACT_NO} ({N}, {YYYY}, {YY}, {MM}), число цифр, ежегодный сброс,
 * налог и срок действия КП по умолчанию. По умолчанию формат '{N}' и 7 цифр — номера как раньше.
 */
export class DocumentSettings1798000000000 implements MigrationInterface {
  name = 'DocumentSettings1798000000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "esign_sequence_counters"
      ADD COLUMN IF NOT EXISTS "numberFormat" varchar(64) NOT NULL DEFAULT '{N}',
      ADD COLUMN IF NOT EXISTS "padDigits" integer NOT NULL DEFAULT 7,
      ADD COLUMN IF NOT EXISTS "resetYearly" boolean NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS "seqYear" integer NULL,
      ADD COLUMN IF NOT EXISTS "defaultTaxPercent" numeric(5,2) NULL,
      ADD COLUMN IF NOT EXISTS "quoteValidDays" integer NULL`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "esign_sequence_counters"
      DROP COLUMN IF EXISTS "numberFormat", DROP COLUMN IF EXISTS "padDigits", DROP COLUMN IF EXISTS "resetYearly",
      DROP COLUMN IF EXISTS "seqYear", DROP COLUMN IF EXISTS "defaultTaxPercent", DROP COLUMN IF EXISTS "quoteValidDays"`);
  }
}
