import { MigrationInterface, QueryRunner } from 'typeorm';

/** Доп. места ИИ-сотрудников (2026-11-22): цена в настройках платформы + поля тенанта (их же создаёт схема офиса). */
export class AiEmployeeSlots1799000000000 implements MigrationInterface {
  name = 'AiEmployeeSlots1799000000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "platform_settings" ADD COLUMN IF NOT EXISTS "aiEmployeeSlotEur" int`);
    await q.query(`ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "ai_employee_extra_slots" int NOT NULL DEFAULT 0`);
    await q.query(`ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "ai_employee_slots_until" timestamptz`);
    await q.query(`ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "ai_employee_last_payment" varchar(200)`);
    await q.query(`ALTER TABLE "ai_departments" ADD COLUMN IF NOT EXISTS "floor" int NOT NULL DEFAULT 0`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "platform_settings" DROP COLUMN IF EXISTS "aiEmployeeSlotEur"`);
  }
}
