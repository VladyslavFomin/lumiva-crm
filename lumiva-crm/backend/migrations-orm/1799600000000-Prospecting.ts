import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Поиск клиентов для компаний-клиентов (md/prospecting_plan.md, 2026-11-25).
 * Папки Страна → Город → Тип бизнеса, компании по Google placeId (навсегда храним только placeId; данные
 * Google — кэш с gCachedAt, стирается через 30 дней), стоп-лист отписавшихся, месячный учёт квоты.
 */
export class Prospecting1799600000000 implements MigrationInterface {
  name = 'Prospecting1799600000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE IF NOT EXISTS "prospect_folders" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
      "country" varchar(120) NOT NULL,
      "city" varchar(160) NOT NULL,
      "businessType" varchar(160) NOT NULL,
      "searchStatus" varchar(16) NOT NULL DEFAULT 'idle',
      "searchError" text,
      "lastAdded" int NOT NULL DEFAULT 0,
      "lastSearchAt" timestamptz,
      "createdBy" uuid,
      "createdAt" timestamptz NOT NULL DEFAULT now(),
      "updatedAt" timestamptz NOT NULL DEFAULT now()
    )`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "uq_prospect_folders_key"
      ON "prospect_folders" ("tenantId", lower("country"), lower("city"), lower("businessType"))`);

    await q.query(`CREATE TABLE IF NOT EXISTS "prospects" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
      "folderId" uuid NOT NULL REFERENCES "prospect_folders"("id") ON DELETE CASCADE,
      "placeId" varchar(300) NOT NULL,
      "email" varchar(320),
      "emailStatus" varchar(16) NOT NULL DEFAULT 'pending',
      "status" varchar(20) NOT NULL DEFAULT 'new',
      "note" text,
      "leadId" uuid,
      "gName" text,
      "gAddress" text,
      "gPhone" varchar(80),
      "gWebsite" text,
      "gMapsUrl" text,
      "gRating" numeric(3,2),
      "gRatingsTotal" int,
      "gCachedAt" timestamptz,
      "createdAt" timestamptz NOT NULL DEFAULT now(),
      "updatedAt" timestamptz NOT NULL DEFAULT now()
    )`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "uq_prospects_place" ON "prospects" ("tenantId", "placeId")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "idx_prospects_folder" ON "prospects" ("folderId", "status")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "idx_prospects_gcache" ON "prospects" ("gCachedAt") WHERE "gCachedAt" IS NOT NULL`);

    await q.query(`CREATE TABLE IF NOT EXISTS "prospect_unsubscribes" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
      "email" varchar(320) NOT NULL,
      "createdAt" timestamptz NOT NULL DEFAULT now()
    )`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "uq_prospect_unsubscribes" ON "prospect_unsubscribes" ("tenantId", lower("email"))`);

    await q.query(`CREATE TABLE IF NOT EXISTS "prospect_usage" (
      "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
      "periodYm" varchar(7) NOT NULL,
      "found" int NOT NULL DEFAULT 0,
      "emailsSent" int NOT NULL DEFAULT 0,
      PRIMARY KEY ("tenantId", "periodYm")
    )`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "prospect_usage"`);
    await q.query(`DROP TABLE IF EXISTS "prospect_unsubscribes"`);
    await q.query(`DROP TABLE IF EXISTS "prospects"`);
    await q.query(`DROP TABLE IF EXISTS "prospect_folders"`);
  }
}
