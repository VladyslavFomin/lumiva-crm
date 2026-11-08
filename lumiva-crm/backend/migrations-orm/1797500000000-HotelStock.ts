import { MigrationInterface, QueryRunner } from 'typeorm';

/** Склад и закупки F&B: справочник товаров, поставщики, склады, остатки, движения, заказы, документы, рецептуры */
export class HotelStock1797500000000 implements MigrationInterface {
  name = 'HotelStock1797500000000';

  public async up(q: QueryRunner): Promise<void> {
    const T = `"tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE`;
    await q.query(`CREATE TABLE IF NOT EXISTS "hotel_stock_settings" (
      "tenantId" uuid PRIMARY KEY REFERENCES "tenants"("id") ON DELETE CASCADE,
      "approvalMode" varchar(8) NOT NULL DEFAULT 'buyer',
      "approverUserIds" uuid[] NOT NULL DEFAULT '{}',
      "updatedAt" timestamptz NOT NULL DEFAULT now()
    )`);
    await q.query(`CREATE TABLE IF NOT EXISTS "hotel_stock_items" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), ${T},
      "name" varchar(200) NOT NULL, "sku" varchar(64) NULL, "unit" varchar(8) NOT NULL DEFAULT 'pcs',
      "category" varchar(12) NOT NULL DEFAULT 'food', "active" boolean NOT NULL DEFAULT true, "note" text NULL,
      "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now()
    )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_hotel_stock_items_name" ON "hotel_stock_items" ("tenantId", "name")`);
    await q.query(`CREATE TABLE IF NOT EXISTS "hotel_stock_suppliers" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), ${T},
      "name" varchar(200) NOT NULL, "taxId" varchar(32) NULL, "contact" varchar(160) NULL, "phone" varchar(40) NULL,
      "email" varchar(160) NULL, "note" text NULL, "active" boolean NOT NULL DEFAULT true,
      "createdAt" timestamptz NOT NULL DEFAULT now()
    )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_hotel_stock_suppliers_tenant" ON "hotel_stock_suppliers" ("tenantId")`);
    await q.query(`CREATE TABLE IF NOT EXISTS "hotel_warehouses" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), ${T},
      "hotelId" uuid NULL REFERENCES "hotels"("id") ON DELETE CASCADE,
      "outletId" uuid NULL REFERENCES "hotel_pos_outlets"("id") ON DELETE SET NULL,
      "kind" varchar(8) NOT NULL, "name" varchar(120) NOT NULL, "currency" varchar(3) NOT NULL DEFAULT 'EUR',
      "active" boolean NOT NULL DEFAULT true, "createdAt" timestamptz NOT NULL DEFAULT now()
    )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_hotel_warehouses_hotel" ON "hotel_warehouses" ("tenantId", "hotelId")`);
    await q.query(`CREATE TABLE IF NOT EXISTS "hotel_stock_balances" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), ${T},
      "warehouseId" uuid NOT NULL REFERENCES "hotel_warehouses"("id") ON DELETE CASCADE,
      "itemId" uuid NOT NULL REFERENCES "hotel_stock_items"("id") ON DELETE CASCADE,
      "qty" numeric(16,3) NOT NULL DEFAULT 0, "avgCost" numeric(16,4) NOT NULL DEFAULT 0,
      "minQty" numeric(16,3) NULL, "lowSince" timestamptz NULL, "updatedAt" timestamptz NOT NULL DEFAULT now()
    )`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_hotel_stock_balances_wi" ON "hotel_stock_balances" ("warehouseId", "itemId")`);
    await q.query(`CREATE TABLE IF NOT EXISTS "hotel_stock_moves" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), ${T},
      "warehouseId" uuid NOT NULL REFERENCES "hotel_warehouses"("id") ON DELETE CASCADE,
      "itemId" uuid NOT NULL REFERENCES "hotel_stock_items"("id") ON DELETE CASCADE,
      "type" varchar(12) NOT NULL, "qty" numeric(16,3) NOT NULL, "unitCost" numeric(16,4) NOT NULL DEFAULT 0,
      "amount" numeric(16,2) NOT NULL DEFAULT 0, "balanceAfter" numeric(16,3) NOT NULL DEFAULT 0,
      "docType" varchar(10) NOT NULL, "docId" uuid NULL, "outletId" uuid NULL, "extraServiceId" uuid NULL,
      "included" boolean NOT NULL DEFAULT false, "businessDate" date NOT NULL, "note" text NULL, "createdBy" uuid NULL,
      "createdAt" timestamptz NOT NULL DEFAULT now()
    )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_hotel_stock_moves_wh_date" ON "hotel_stock_moves" ("tenantId", "warehouseId", "businessDate")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_hotel_stock_moves_doc" ON "hotel_stock_moves" ("docType", "docId")`);
    await q.query(`CREATE TABLE IF NOT EXISTS "hotel_purchase_orders" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), ${T},
      "number" integer NOT NULL,
      "warehouseId" uuid NOT NULL REFERENCES "hotel_warehouses"("id") ON DELETE CASCADE,
      "supplierId" uuid NULL REFERENCES "hotel_stock_suppliers"("id") ON DELETE SET NULL,
      "status" varchar(10) NOT NULL DEFAULT 'draft', "currency" varchar(3) NOT NULL DEFAULT 'EUR',
      "lines" jsonb NOT NULL DEFAULT '[]', "total" numeric(16,2) NOT NULL DEFAULT 0, "expectedDate" date NULL, "note" text NULL,
      "createdBy" uuid NULL, "submittedAt" timestamptz NULL, "approvedBy" uuid NULL, "approvedAt" timestamptz NULL,
      "rejectReason" text NULL, "receivedAt" timestamptz NULL,
      "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now()
    )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_hotel_purchase_orders_status" ON "hotel_purchase_orders" ("tenantId", "status")`);
    await q.query(`CREATE TABLE IF NOT EXISTS "hotel_stock_docs" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), ${T},
      "number" integer NOT NULL, "type" varchar(10) NOT NULL, "status" varchar(10) NOT NULL DEFAULT 'draft',
      "warehouseId" uuid NOT NULL REFERENCES "hotel_warehouses"("id") ON DELETE CASCADE,
      "toWarehouseId" uuid NULL REFERENCES "hotel_warehouses"("id") ON DELETE SET NULL,
      "reason" varchar(12) NULL, "lines" jsonb NOT NULL DEFAULT '[]', "businessDate" date NOT NULL, "note" text NULL,
      "amount" numeric(16,2) NOT NULL DEFAULT 0, "createdBy" uuid NULL, "postedBy" uuid NULL, "postedAt" timestamptz NULL,
      "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now()
    )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_hotel_stock_docs_type" ON "hotel_stock_docs" ("tenantId", "type")`);
    await q.query(`CREATE TABLE IF NOT EXISTS "hotel_recipes" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), ${T},
      "extraServiceId" uuid NOT NULL REFERENCES "hotel_extra_services"("id") ON DELETE CASCADE,
      "lines" jsonb NOT NULL DEFAULT '[]', "active" boolean NOT NULL DEFAULT true, "updatedAt" timestamptz NOT NULL DEFAULT now()
    )`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_hotel_recipes_item" ON "hotel_recipes" ("tenantId", "extraServiceId")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    for (const t of ['hotel_recipes', 'hotel_stock_docs', 'hotel_purchase_orders', 'hotel_stock_moves', 'hotel_stock_balances', 'hotel_warehouses', 'hotel_stock_suppliers', 'hotel_stock_items', 'hotel_stock_settings']) {
      await q.query(`DROP TABLE IF EXISTS "${t}"`);
    }
  }
}
