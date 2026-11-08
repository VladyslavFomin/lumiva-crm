import { Column, CreateDateColumn, Entity, Index, PrimaryColumn, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/**
 * Склад и закупки F&B (решения владельца 2026-11-02): общий справочник товаров на аккаунт; склады — центральный (без
 * отеля) / главный отеля / склад точки продаж / мини-бар; остаток и средневзвешенная себестоимость на складе, валюта
 * склада; заказ поставщику (черновик → согласование → утверждён → приёмка, частичная), перемещения, списания,
 * инвентаризация; рецептуры позиций точек продаж (чек списывает, сторно возвращает).
 */

export const STOCK_UNITS = ['kg', 'g', 'l', 'ml', 'pcs', 'pack', 'bottle', 'box'] as const;
export type StockUnit = (typeof STOCK_UNITS)[number];
export const STOCK_CATEGORIES = ['food', 'beverage', 'alcohol', 'minibar', 'cleaning', 'amenities', 'other'] as const;
export type StockCategory = (typeof STOCK_CATEGORIES)[number];
export const WAREHOUSE_KINDS = ['central', 'main', 'outlet', 'minibar'] as const;
export type WarehouseKind = (typeof WAREHOUSE_KINDS)[number];

/** Настройки склада аккаунта: кто утверждает заказы поставщикам */
@Entity('hotel_stock_settings')
export class HotelStockSettings {
  @PrimaryColumn({ type: 'uuid' }) tenantId: string;
  /** buyer — закупщик утверждает сам; manager — заказ ждёт управляющего (владелец / менеджер / назначенные) */
  @Column({ type: 'varchar', length: 8, default: 'buyer' }) approvalMode: 'buyer' | 'manager';
  @Column({ type: 'uuid', array: true, default: '{}' }) approverUserIds: string[];
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}

@Entity('hotel_stock_items')
@Index(['tenantId', 'name'])
export class HotelStockItem {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) tenantId: string;
  @Column({ type: 'varchar', length: 200 }) name: string;
  @Column({ type: 'varchar', length: 64, nullable: true }) sku: string | null;
  @Column({ type: 'varchar', length: 8, default: 'pcs' }) unit: StockUnit;
  @Column({ type: 'varchar', length: 12, default: 'food' }) category: StockCategory;
  @Column({ type: 'boolean', default: true }) active: boolean;
  @Column({ type: 'text', nullable: true }) note: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}

@Entity('hotel_stock_suppliers')
@Index(['tenantId'])
export class HotelStockSupplier {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) tenantId: string;
  @Column({ type: 'varchar', length: 200 }) name: string;
  @Column({ type: 'varchar', length: 32, nullable: true }) taxId: string | null;
  @Column({ type: 'varchar', length: 160, nullable: true }) contact: string | null;
  @Column({ type: 'varchar', length: 40, nullable: true }) phone: string | null;
  @Column({ type: 'varchar', length: 160, nullable: true }) email: string | null;
  @Column({ type: 'text', nullable: true }) note: string | null;
  @Column({ type: 'boolean', default: true }) active: boolean;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}

@Entity('hotel_warehouses')
@Index(['tenantId', 'hotelId'])
export class HotelWarehouse {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) tenantId: string;
  /** null — центральный склад сети */
  @Column({ type: 'uuid', nullable: true }) hotelId: string | null;
  /** склад точки продаж / мини-бар: чеки этой точки списывают отсюда */
  @Column({ type: 'uuid', nullable: true }) outletId: string | null;
  @Column({ type: 'varchar', length: 8 }) kind: WarehouseKind;
  @Column({ type: 'varchar', length: 120 }) name: string;
  @Column({ type: 'varchar', length: 3, default: 'EUR' }) currency: string;
  @Column({ type: 'boolean', default: true }) active: boolean;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}

/** Остаток товара на складе и его средневзвешенная себестоимость */
@Entity('hotel_stock_balances')
@Index(['warehouseId', 'itemId'], { unique: true })
export class HotelStockBalance {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) tenantId: string;
  @Column({ type: 'uuid' }) warehouseId: string;
  @Column({ type: 'uuid' }) itemId: string;
  @Column({ type: 'numeric', precision: 16, scale: 3, default: 0 }) qty: string;
  @Column({ type: 'numeric', precision: 16, scale: 4, default: 0 }) avgCost: string;
  /** минимум: ниже — событие «мало на складе» в Автоматизациях (один раз, пока снова не пополнят) */
  @Column({ type: 'numeric', precision: 16, scale: 3, nullable: true }) minQty: string | null;
  @Column({ type: 'timestamptz', nullable: true }) lowSince: Date | null;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}

export const STOCK_MOVE_TYPES = ['receipt', 'transfer_in', 'transfer_out', 'writeoff', 'sale', 'sale_void', 'count'] as const;
export type StockMoveType = (typeof STOCK_MOVE_TYPES)[number];

/** Движение: каждое изменение остатка — отдельная строка (журнал; остатки — его итог) */
@Entity('hotel_stock_moves')
@Index(['tenantId', 'warehouseId', 'businessDate'])
@Index(['docType', 'docId'])
export class HotelStockMove {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) tenantId: string;
  @Column({ type: 'uuid' }) warehouseId: string;
  @Column({ type: 'uuid' }) itemId: string;
  @Column({ type: 'varchar', length: 12 }) type: StockMoveType;
  /** со знаком: приход +, расход − */
  @Column({ type: 'numeric', precision: 16, scale: 3 }) qty: string;
  @Column({ type: 'numeric', precision: 16, scale: 4, default: 0 }) unitCost: string;
  /** qty × unitCost, со знаком, в валюте склада */
  @Column({ type: 'numeric', precision: 16, scale: 2, default: 0 }) amount: string;
  @Column({ type: 'numeric', precision: 16, scale: 3, default: 0 }) balanceAfter: string;
  @Column({ type: 'varchar', length: 10 }) docType: 'po' | 'doc' | 'pos_check';
  @Column({ type: 'uuid', nullable: true }) docId: string | null;
  @Column({ type: 'uuid', nullable: true }) outletId: string | null;
  @Column({ type: 'uuid', nullable: true }) extraServiceId: string | null;
  /** списание по позиции «всё включено» (себестоимость AI на гостя-ночь) */
  @Column({ type: 'boolean', default: false }) included: boolean;
  @Column({ type: 'date' }) businessDate: string;
  @Column({ type: 'text', nullable: true }) note: string | null;
  @Column({ type: 'uuid', nullable: true }) createdBy: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}

export interface PurchaseOrderLine {
  id: string;
  itemId: string;
  qty: number;
  unitPrice: number;
  receivedQty: number;
}

export type PurchaseOrderStatus = 'draft' | 'pending' | 'approved' | 'partial' | 'received' | 'cancelled';

@Entity('hotel_purchase_orders')
@Index(['tenantId', 'status'])
export class HotelPurchaseOrder {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) tenantId: string;
  @Column({ type: 'integer' }) number: number;
  @Column({ type: 'uuid' }) warehouseId: string;
  @Column({ type: 'uuid', nullable: true }) supplierId: string | null;
  @Column({ type: 'varchar', length: 10, default: 'draft' }) status: PurchaseOrderStatus;
  @Column({ type: 'varchar', length: 3, default: 'EUR' }) currency: string;
  @Column({ type: 'jsonb', default: [] }) lines: PurchaseOrderLine[];
  @Column({ type: 'numeric', precision: 16, scale: 2, default: 0 }) total: string;
  @Column({ type: 'date', nullable: true }) expectedDate: string | null;
  @Column({ type: 'text', nullable: true }) note: string | null;
  @Column({ type: 'uuid', nullable: true }) createdBy: string | null;
  @Column({ type: 'timestamptz', nullable: true }) submittedAt: Date | null;
  @Column({ type: 'uuid', nullable: true }) approvedBy: string | null;
  @Column({ type: 'timestamptz', nullable: true }) approvedAt: Date | null;
  @Column({ type: 'text', nullable: true }) rejectReason: string | null;
  @Column({ type: 'timestamptz', nullable: true }) receivedAt: Date | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}

export interface StockDocLine {
  itemId: string;
  qty: number;
  /** инвентаризация: посчитано по факту и остаток по учёту на момент проведения */
  countedQty?: number;
  systemQty?: number;
  /** инвентаризация: цена, если товара на складе ещё не было (начальный остаток) */
  unitCost?: number | null;
}

export const STOCK_WRITEOFF_REASONS = ['spoilage', 'breakage', 'expired', 'staff', 'tasting', 'other'] as const;

/** Перемещение / списание / инвентаризация */
@Entity('hotel_stock_docs')
@Index(['tenantId', 'type'])
export class HotelStockDoc {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) tenantId: string;
  @Column({ type: 'integer' }) number: number;
  @Column({ type: 'varchar', length: 10 }) type: 'transfer' | 'writeoff' | 'count';
  @Column({ type: 'varchar', length: 10, default: 'draft' }) status: 'draft' | 'posted' | 'cancelled';
  @Column({ type: 'uuid' }) warehouseId: string;
  @Column({ type: 'uuid', nullable: true }) toWarehouseId: string | null;
  @Column({ type: 'varchar', length: 12, nullable: true }) reason: string | null;
  @Column({ type: 'jsonb', default: [] }) lines: StockDocLine[];
  @Column({ type: 'date' }) businessDate: string;
  @Column({ type: 'text', nullable: true }) note: string | null;
  @Column({ type: 'numeric', precision: 16, scale: 2, default: 0 }) amount: string;
  @Column({ type: 'uuid', nullable: true }) createdBy: string | null;
  @Column({ type: 'uuid', nullable: true }) postedBy: string | null;
  @Column({ type: 'timestamptz', nullable: true }) postedAt: Date | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}

export interface RecipeLine {
  itemId: string;
  /** расход на одну проданную порцию, в единице товара */
  qty: number;
}

/** Рецептура позиции точки продаж: проданная порция списывает товары со склада точки */
@Entity('hotel_recipes')
@Index(['tenantId', 'extraServiceId'], { unique: true })
export class HotelRecipe {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) tenantId: string;
  @Column({ type: 'uuid' }) extraServiceId: string;
  @Column({ type: 'jsonb', default: [] }) lines: RecipeLine[];
  @Column({ type: 'boolean', default: true }) active: boolean;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}
