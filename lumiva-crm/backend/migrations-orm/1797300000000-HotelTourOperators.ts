import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Брони туроператоров → PMS: подключения (Sejour / Excel / письма), сопоставление кодов, журнал входящих ревизий,
 * связь бронь ↔ строка ТО; у брони — цена ТО для сверки, исходный ТО за агентством, примечание ТО.
 */
export class HotelTourOperators1797300000000 implements MigrationInterface {
  name = 'HotelTourOperators1797300000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE IF NOT EXISTS "hotel_to_connections" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
      "hotelId" uuid NOT NULL REFERENCES "hotels"("id") ON DELETE CASCADE,
      "provider" varchar(16) NOT NULL,
      "name" varchar(120) NOT NULL,
      "status" varchar(12) NOT NULL DEFAULT 'active',
      "mode" varchar(8) NOT NULL DEFAULT 'manual',
      "environment" varchar(12) NOT NULL DEFAULT 'production',
      "loginEnc" text NULL,
      "passwordEnc" text NULL,
      "externalHotelId" varchar(80) NULL,
      "externalHotelName" varchar(160) NULL,
      "settings" jsonb NOT NULL DEFAULT '{}',
      "lastPullAt" timestamptz NULL,
      "lastSuccessAt" timestamptz NULL,
      "lastError" text NULL,
      "failCount" integer NOT NULL DEFAULT 0,
      "backoffUntil" timestamptz NULL,
      "errorNotifiedAt" timestamptz NULL,
      "createdAt" timestamptz NOT NULL DEFAULT now(),
      "updatedAt" timestamptz NOT NULL DEFAULT now()
    )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_hotel_to_connections_hotel" ON "hotel_to_connections" ("tenantId", "hotelId")`);

    await q.query(`CREATE TABLE IF NOT EXISTS "hotel_to_mappings" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
      "connectionId" uuid NOT NULL REFERENCES "hotel_to_connections"("id") ON DELETE CASCADE,
      "kind" varchar(12) NOT NULL,
      "externalCode" varchar(160) NOT NULL,
      "externalName" varchar(255) NULL,
      "roomTypeId" uuid NULL REFERENCES "hotel_room_types"("id") ON DELETE SET NULL,
      "occupancyTypeId" uuid NULL REFERENCES "hotel_room_occupancy_types"("id") ON DELETE SET NULL,
      "boardType" varchar(8) NULL,
      "ratePlanId" uuid NULL REFERENCES "hotel_rate_plans"("id") ON DELETE SET NULL,
      "agencyId" uuid NULL REFERENCES "hotel_agencies"("id") ON DELETE SET NULL,
      "label" varchar(120) NULL,
      "ignored" boolean NOT NULL DEFAULT false,
      "seenCount" integer NOT NULL DEFAULT 0,
      "createdAt" timestamptz NOT NULL DEFAULT now(),
      "updatedAt" timestamptz NOT NULL DEFAULT now()
    )`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_hotel_to_mappings_code" ON "hotel_to_mappings" ("connectionId", "kind", "externalCode")`);

    await q.query(`CREATE TABLE IF NOT EXISTS "hotel_to_inbox" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
      "hotelId" uuid NOT NULL REFERENCES "hotels"("id") ON DELETE CASCADE,
      "connectionId" uuid NOT NULL REFERENCES "hotel_to_connections"("id") ON DELETE CASCADE,
      "externalKey" varchar(160) NOT NULL,
      "voucherNo" varchar(120) NULL,
      "externalAgency" varchar(255) NULL,
      "externalOperator" varchar(255) NULL,
      "kind" varchar(8) NOT NULL,
      "payloadRaw" jsonb NULL,
      "normalized" jsonb NOT NULL,
      "hash" varchar(64) NOT NULL,
      "state" varchar(16) NOT NULL DEFAULT 'pending',
      "blockers" jsonb NOT NULL DEFAULT '[]',
      "flags" jsonb NOT NULL DEFAULT '[]',
      "diff" jsonb NULL,
      "ourAmount" numeric(14,2) NULL,
      "error" text NULL,
      "sourceRef" varchar(255) NULL,
      "reservationId" uuid NULL REFERENCES "hotel_reservations"("id") ON DELETE SET NULL,
      "appliedAt" timestamptz NULL,
      "appliedBy" varchar(64) NULL,
      "ackedAt" timestamptz NULL,
      "receivedAt" timestamptz NOT NULL DEFAULT now(),
      "updatedAt" timestamptz NOT NULL DEFAULT now()
    )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_hotel_to_inbox_state" ON "hotel_to_inbox" ("tenantId", "hotelId", "state")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_hotel_to_inbox_key" ON "hotel_to_inbox" ("connectionId", "externalKey")`);

    await q.query(`CREATE TABLE IF NOT EXISTS "hotel_to_links" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
      "connectionId" uuid NOT NULL REFERENCES "hotel_to_connections"("id") ON DELETE CASCADE,
      "externalKey" varchar(160) NOT NULL,
      "reservationId" uuid NOT NULL REFERENCES "hotel_reservations"("id") ON DELETE CASCADE,
      "lastHash" varchar(64) NULL,
      "lastExternalStatus" varchar(16) NULL,
      "lastInboxId" uuid NULL,
      "confirmationStatus" varchar(12) NULL,
      "confirmationNote" text NULL,
      "confirmationSentAt" timestamptz NULL,
      "createdAt" timestamptz NOT NULL DEFAULT now(),
      "updatedAt" timestamptz NOT NULL DEFAULT now()
    )`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_hotel_to_links_key" ON "hotel_to_links" ("connectionId", "externalKey")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_hotel_to_links_res" ON "hotel_to_links" ("reservationId")`);

    await q.query(`ALTER TABLE "hotel_reservations" ADD COLUMN IF NOT EXISTS "externalAmount" numeric(14,2) NULL`);
    await q.query(`ALTER TABLE "hotel_reservations" ADD COLUMN IF NOT EXISTS "externalCurrency" varchar(3) NULL`);
    await q.query(`ALTER TABLE "hotel_reservations" ADD COLUMN IF NOT EXISTS "operatorName" varchar(120) NULL`);
    await q.query(`ALTER TABLE "hotel_reservations" ADD COLUMN IF NOT EXISTS "operatorNote" text NULL`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_hotel_reservations_voucher" ON "hotel_reservations" ("tenantId", "voucherNo") WHERE "voucherNo" IS NOT NULL`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS "IDX_hotel_reservations_voucher"`);
    for (const c of ['operatorNote', 'operatorName', 'externalCurrency', 'externalAmount']) {
      await q.query(`ALTER TABLE "hotel_reservations" DROP COLUMN IF EXISTS "${c}"`);
    }
    await q.query(`DROP TABLE IF EXISTS "hotel_to_links"`);
    await q.query(`DROP TABLE IF EXISTS "hotel_to_inbox"`);
    await q.query(`DROP TABLE IF EXISTS "hotel_to_mappings"`);
    await q.query(`DROP TABLE IF EXISTS "hotel_to_connections"`);
  }
}
