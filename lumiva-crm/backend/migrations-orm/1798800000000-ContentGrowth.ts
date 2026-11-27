import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Рост контента (2026-11-21): настройки рубрик и автопостов из событий, повтор лучших постов, ключ события
 * (один отзыв/товар — один пост), ссылка согласования для клиента, комментарии из соцсетей.
 * content_* старые таблицы — snake_case (новые колонки в их стиле), новые таблицы — camelCase.
 */
export class ContentGrowth1798800000000 implements MigrationInterface {
  name = 'ContentGrowth1798800000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "content_settings" (
        "tenantId" uuid PRIMARY KEY REFERENCES "tenants"("id") ON DELETE CASCADE,
        "rubrics" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "events" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "updatedAt" timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`ALTER TABLE content_posts ADD COLUMN IF NOT EXISTS recycled_from uuid`);
    await q.query(`ALTER TABLE content_posts ADD COLUMN IF NOT EXISTS event_key varchar(120)`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS content_posts_event_key_uq ON content_posts (tenant_id, event_key) WHERE event_key IS NOT NULL`);
    await q.query(`ALTER TABLE content_plans ADD COLUMN IF NOT EXISTS share_token varchar(64)`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS content_plans_share_token_uq ON content_plans (share_token) WHERE share_token IS NOT NULL`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS "content_comments" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
        "channelId" uuid NOT NULL,
        "variantId" uuid,
        "postId" uuid,
        "network" varchar(16) NOT NULL,
        "externalId" varchar(120) NOT NULL,
        "parentExternalId" varchar(120),
        "author" varchar(200),
        "text" text NOT NULL DEFAULT '',
        "commentedAt" timestamptz,
        "sentiment" varchar(8),
        "aiReply" text,
        "replyText" text,
        "repliedAt" timestamptz,
        "repliedBy" varchar(200),
        "status" varchar(12) NOT NULL DEFAULT 'new',
        "error" text,
        "createdAt" timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS content_comments_ext_uq ON "content_comments" ("channelId", "externalId")`);
    await q.query(`CREATE INDEX IF NOT EXISTS content_comments_tenant_idx ON "content_comments" ("tenantId", "status", "commentedAt")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "content_comments"`);
    await q.query(`DROP INDEX IF EXISTS content_plans_share_token_uq`);
    await q.query(`ALTER TABLE content_plans DROP COLUMN IF EXISTS share_token`);
    await q.query(`DROP INDEX IF EXISTS content_posts_event_key_uq`);
    await q.query(`ALTER TABLE content_posts DROP COLUMN IF EXISTS event_key`);
    await q.query(`ALTER TABLE content_posts DROP COLUMN IF EXISTS recycled_from`);
    await q.query(`DROP TABLE IF EXISTS "content_settings"`);
  }
}
