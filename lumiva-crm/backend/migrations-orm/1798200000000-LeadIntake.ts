import { MigrationInterface, QueryRunner } from 'typeorm';

/** Приём новых лидов: правила по источнику (статус, ответственный, распределение) и счётчики очереди «по кругу». */
export class LeadIntake1798200000000 implements MigrationInterface {
  name = 'LeadIntake1798200000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "leadIntake" jsonb NULL, ADD COLUMN IF NOT EXISTS "leadIntakeTurns" jsonb NULL`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "tenants" DROP COLUMN IF EXISTS "leadIntake", DROP COLUMN IF EXISTS "leadIntakeTurns"`);
  }
}
