import { MigrationInterface, QueryRunner } from 'typeorm';

/** Поиск клиентов, этап 2 (2026-11-25): оценка соответствия профилю и кто нашёл (ИИ-агент поиска лидов). */
export class ProspectingAgent1799700000000 implements MigrationInterface {
  name = 'ProspectingAgent1799700000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "prospects"
      ADD COLUMN IF NOT EXISTS "fit" varchar(8),
      ADD COLUMN IF NOT EXISTS "skipReason" varchar(40),
      ADD COLUMN IF NOT EXISTS "foundByAgentId" uuid`);
    await q.query(`CREATE INDEX IF NOT EXISTS "idx_prospects_agent_day" ON "prospects" ("foundByAgentId", "createdAt") WHERE "foundByAgentId" IS NOT NULL`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS "idx_prospects_agent_day"`);
    await q.query(`ALTER TABLE "prospects" DROP COLUMN IF EXISTS "fit", DROP COLUMN IF EXISTS "skipReason", DROP COLUMN IF EXISTS "foundByAgentId"`);
  }
}
