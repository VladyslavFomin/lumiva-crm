import { MigrationInterface, QueryRunner } from 'typeorm';

/** Начало недели и формат дат компании; округление итога в документах. null — прежнее поведение. */
export class CompanyFormats1798300000000 implements MigrationInterface {
  name = 'CompanyFormats1798300000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "weekStart" smallint NULL, ADD COLUMN IF NOT EXISTS "dateFormat" varchar(16) NULL`);
    await q.query(`ALTER TABLE "esign_sequence_counters" ADD COLUMN IF NOT EXISTS "totalRounding" varchar(8) NULL`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "tenants" DROP COLUMN IF EXISTS "weekStart", DROP COLUMN IF EXISTS "dateFormat"`);
    await q.query(`ALTER TABLE "esign_sequence_counters" DROP COLUMN IF EXISTS "totalRounding"`);
  }
}
