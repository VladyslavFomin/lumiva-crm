import { MigrationInterface, QueryRunner } from 'typeorm';

export class GooglePlacesControls1800000000000 implements MigrationInterface {
  name = 'GooglePlacesControls1800000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "google_places_usage_events" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "scopeId" varchar(64) NOT NULL,
        "tenantId" uuid,
        "userId" varchar(128) NOT NULL,
        "source" varchar(32) NOT NULL,
        "apiVersion" varchar(8) NOT NULL,
        "method" varchar(16) NOT NULL,
        "fieldMask" text NOT NULL,
        "skuNames" text[] NOT NULL,
        "estimatedCostUsd" numeric(12, 6) NOT NULL,
        "status" varchar(16) NOT NULL DEFAULT 'reserved',
        "createdAt" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_google_places_usage_scope_method"
      ON "google_places_usage_events" ("scopeId", "method", "createdAt")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_google_places_usage_user_method"
      ON "google_places_usage_events" ("scopeId", "userId", "method", "createdAt")
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "google_places_budgets" (
        "scopeId" varchar(64) NOT NULL,
        "periodYm" varchar(7) NOT NULL,
        "spentUsd" numeric(12, 6) NOT NULL DEFAULT 0,
        "warningSentAt" timestamptz,
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY ("scopeId", "periodYm")
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "google_places_search_cache" (
        "cacheKey" varchar(64) PRIMARY KEY,
        "scopeId" varchar(64) NOT NULL,
        "response" jsonb NOT NULL,
        "expiresAt" timestamptz NOT NULL,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_google_places_search_cache_expiry"
      ON "google_places_search_cache" ("expiresAt")
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "google_places_request_locks" (
        "lockKey" varchar(128) PRIMARY KEY,
        "ownerToken" uuid NOT NULL,
        "lockedUntil" timestamptz NOT NULL
      )
    `);
    await queryRunner.query(`
      ALTER TABLE "prospects"
      ADD COLUMN IF NOT EXISTS "gDetailsFetchedAt" timestamptz,
      ADD COLUMN IF NOT EXISTS "gLat" double precision,
      ADD COLUMN IF NOT EXISTS "gLng" double precision
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "prospects"
      DROP COLUMN IF EXISTS "gDetailsFetchedAt",
      DROP COLUMN IF EXISTS "gLat",
      DROP COLUMN IF EXISTS "gLng"
    `);
    await queryRunner.query(`DROP TABLE IF EXISTS "google_places_request_locks"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "google_places_search_cache"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "google_places_budgets"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "google_places_usage_events"`);
  }
}
