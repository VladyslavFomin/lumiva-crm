import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Бренд-кит SMM (content-brand.service.ts): логотип, шрифты, цвета и раскладка для бренд-накладки
 * на картинки постов. Одна строка на тенанта.
 */
export class ContentBrandKits1798600000000 implements MigrationInterface {
  name = 'ContentBrandKits1798600000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "content_brand_kits" (
        "tenantId" uuid PRIMARY KEY REFERENCES "tenants"("id") ON DELETE CASCADE,
        "enabled" boolean NOT NULL DEFAULT false,
        "layout" varchar(16) NOT NULL DEFAULT 'auto',
        "logoUrl" text,
        "headingFont" varchar(80),
        "textFont" varchar(80),
        "fontFile" text,
        "colors" jsonb NOT NULL DEFAULT '{}',
        "kicker" varchar(60),
        "updatedAt" timestamptz NOT NULL DEFAULT now()
      )`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "content_brand_kits"`);
  }
}
