import { MigrationInterface, QueryRunner } from 'typeorm';

/** Места пользователей сверх тарифа + телефония предоплатой на месяц (2026-11-22). */
export class UserSeatsTelephonyPrepaid1799300000000 implements MigrationInterface {
  name = 'UserSeatsTelephonyPrepaid1799300000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "user_extra_seats" int NOT NULL DEFAULT 0`);
    await q.query(`ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "user_seats_until" timestamptz`);
    await q.query(`ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "user_seats_last_payment" varchar(200)`);
    await q.query(`ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "telephony_until" timestamptz`);
  }

  public async down(q: QueryRunner): Promise<void> {
    for (const c of ['user_extra_seats', 'user_seats_until', 'user_seats_last_payment', 'telephony_until']) {
      await q.query(`ALTER TABLE "tenants" DROP COLUMN IF EXISTS "${c}"`);
    }
  }
}
