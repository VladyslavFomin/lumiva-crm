import { MigrationInterface, QueryRunner } from 'typeorm';

/** Часовой пояс и рабочие часы компании (Настройки компании → Основное). null — прежнее поведение. */
export class CompanyTime1798100000000 implements MigrationInterface {
  name = 'CompanyTime1798100000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "timezone" varchar(64) NULL, ADD COLUMN IF NOT EXISTS "workingHours" jsonb NULL`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "tenants" DROP COLUMN IF EXISTS "timezone", DROP COLUMN IF EXISTS "workingHours"`);
  }
}
