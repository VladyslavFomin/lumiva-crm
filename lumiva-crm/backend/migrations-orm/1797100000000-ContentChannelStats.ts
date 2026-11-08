import { MigrationInterface, QueryRunner } from 'typeorm';

/** Дневные снимки подписчиков каналов публикаций (/marketing/smm → Каналы, Аналитика · Подписчики). */
export class ContentChannelStats1797100000000 implements MigrationInterface {
  name = 'ContentChannelStats1797100000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "content_channel_stats" (
        "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
        "channel_id" uuid NOT NULL REFERENCES "content_channels"("id") ON DELETE CASCADE,
        "day" date NOT NULL,
        "followers" integer NOT NULL,
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY ("channel_id", "day")
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_content_channel_stats_tenant_day" ON "content_channel_stats" ("tenant_id", "day")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "content_channel_stats"`);
  }
}
