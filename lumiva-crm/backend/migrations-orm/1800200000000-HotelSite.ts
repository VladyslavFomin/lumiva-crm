import { MigrationInterface, QueryRunner } from 'typeorm';

/** Сайт отеля: ключ доступа, тексты, каталог (услуги, рестораны, афиша, мини-клуб), заявки с сайта, вход в клуб */
export class HotelSite1800200000000 implements MigrationInterface {
  name = 'HotelSite1800200000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "hotel_site_keys" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
        "hotelId" uuid NOT NULL REFERENCES "hotels"("id") ON DELETE CASCADE,
        "name" varchar(80) NOT NULL,
        "keyHash" char(64) NOT NULL,
        "prefix" varchar(16) NOT NULL,
        "suffix" varchar(8) NOT NULL,
        "scopes" text[] NOT NULL DEFAULT '{}',
        "allowedIps" text[] NOT NULL DEFAULT '{}',
        "expiresAt" timestamptz,
        "revokedAt" timestamptz,
        "lastUsedAt" timestamptz,
        "lastUsedIp" varchar(64),
        "browserSeenAt" timestamptz,
        "createdBy" uuid,
        "createdAt" timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_hotel_site_keys_hash" ON "hotel_site_keys" ("keyHash")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_hotel_site_keys_hotel" ON "hotel_site_keys" ("tenantId", "hotelId")`);

    await q.query(`
      CREATE TABLE IF NOT EXISTS "hotel_site_settings" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
        "hotelId" uuid NOT NULL REFERENCES "hotels"("id") ON DELETE CASCADE,
        "siteUrl" varchar(255),
        "bookingPrefix" varchar(6) NOT NULL DEFAULT 'RES',
        "content" jsonb NOT NULL DEFAULT '{}',
        "updatedAt" timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_hotel_site_settings_hotel" ON "hotel_site_settings" ("hotelId")`);

    await q.query(`
      CREATE TABLE IF NOT EXISTS "hotel_site_items" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
        "hotelId" uuid NOT NULL REFERENCES "hotels"("id") ON DELETE CASCADE,
        "section" varchar(20) NOT NULL,
        "parentId" uuid REFERENCES "hotel_site_items"("id") ON DELETE CASCADE,
        "name" varchar(255) NOT NULL,
        "shortText" varchar(500),
        "description" text,
        "hours" varchar(255),
        "place" varchar(255),
        "duration" varchar(80),
        "audience" varchar(120),
        "price" numeric(14,2),
        "priceNote" varchar(120),
        "perGuest" boolean NOT NULL DEFAULT false,
        "bookable" boolean NOT NULL DEFAULT false,
        "weekdays" smallint[] NOT NULL DEFAULT '{}',
        "times" text[] NOT NULL DEFAULT '{}',
        "capacity" integer,
        "photoUrl" varchar(512),
        "data" jsonb NOT NULL DEFAULT '{}',
        "active" boolean NOT NULL DEFAULT true,
        "sortOrder" integer NOT NULL DEFAULT 0,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_hotel_site_items_section" ON "hotel_site_items" ("tenantId", "hotelId", "section")`);

    await q.query(`
      CREATE TABLE IF NOT EXISTS "hotel_site_requests" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
        "hotelId" uuid NOT NULL REFERENCES "hotels"("id") ON DELETE CASCADE,
        "number" integer NOT NULL,
        "type" varchar(20) NOT NULL,
        "status" varchar(12) NOT NULL DEFAULT 'new',
        "itemId" uuid REFERENCES "hotel_site_items"("id") ON DELETE SET NULL,
        "title" varchar(255) NOT NULL,
        "reservationId" uuid REFERENCES "hotel_reservations"("id") ON DELETE SET NULL,
        "guestName" varchar(200),
        "phone" varchar(40),
        "email" varchar(200),
        "date" date,
        "time" varchar(5),
        "guests" integer NOT NULL DEFAULT 1,
        "amount" numeric(14,2) NOT NULL DEFAULT 0,
        "comment" text,
        "data" jsonb NOT NULL DEFAULT '{}',
        "reply" text,
        "repliedAt" timestamptz,
        "note" text,
        "decidedBy" uuid,
        "decidedAt" timestamptz,
        "folioLineId" uuid,
        "leadId" uuid,
        "guestRequestId" uuid,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_hotel_site_requests_list" ON "hotel_site_requests" ("tenantId", "hotelId", "status", "createdAt")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_hotel_site_requests_slot" ON "hotel_site_requests" ("itemId", "date")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_hotel_site_requests_reservation" ON "hotel_site_requests" ("reservationId")`);

    await q.query(`
      CREATE TABLE IF NOT EXISTS "hotel_site_logins" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
        "hotelId" uuid NOT NULL REFERENCES "hotels"("id") ON DELETE CASCADE,
        "email" varchar(200) NOT NULL,
        "codeHash" char(64) NOT NULL,
        "attempts" smallint NOT NULL DEFAULT 0,
        "expiresAt" timestamptz NOT NULL,
        "usedAt" timestamptz,
        "createdAt" timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_hotel_site_logins_email" ON "hotel_site_logins" ("hotelId", "email", "createdAt")`);

    // то, что сайт показывает о номере (описание, кровати, удобства по группам), и подписи к фото
    await q.query(`ALTER TABLE "hotel_room_types" ADD COLUMN IF NOT EXISTS "siteInfo" jsonb NOT NULL DEFAULT '{}'`);
    await q.query(`ALTER TABLE "hotel_photos" ADD COLUMN IF NOT EXISTS "caption" varchar(200)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "hotel_photos" DROP COLUMN IF EXISTS "caption"`);
    await q.query(`ALTER TABLE "hotel_room_types" DROP COLUMN IF EXISTS "siteInfo"`);
    for (const t of ['hotel_site_logins', 'hotel_site_requests', 'hotel_site_items', 'hotel_site_settings', 'hotel_site_keys']) await q.query(`DROP TABLE IF EXISTS "${t}"`);
  }
}
