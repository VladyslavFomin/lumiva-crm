import { BadRequestException, ForbiddenException, forwardRef, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import { randomUUID } from 'crypto';
import { Hotel } from './hotel.entity';
import { HotelExtraService } from './hotel-folio.entities';
import { HotelPosCheck, HotelPosOutlet } from './hotel-pos.entities';
import { businessDateOf } from './hotel-folio.service';
import {
  HotelPurchaseOrder,
  HotelRecipe,
  HotelStockBalance,
  HotelStockDoc,
  HotelStockItem,
  HotelStockMove,
  HotelStockSettings,
  HotelStockSupplier,
  HotelWarehouse,
  PurchaseOrderLine,
  RecipeLine,
  STOCK_CATEGORIES,
  STOCK_UNITS,
  STOCK_WRITEOFF_REASONS,
  StockDocLine,
  StockMoveType,
  WAREHOUSE_KINDS,
  WarehouseKind,
} from './hotel-stock.entities';
import { AutomationsService } from '../automations/automations.service';
import { TriggerEvent } from '../automations/automation.entity';

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const num = (v: unknown) => {
  const n = Number(String(v ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};
const r2 = (n: number) => Math.round(n * 100) / 100;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const r4 = (n: number) => Math.round(n * 10000) / 10000;
const bad = (code: string, message: string, extra: Record<string, unknown> = {}) => new BadRequestException({ code, message, ...extra });
const str = (v: unknown, max: number) => (v === null || v === undefined ? '' : String(v).trim().slice(0, max));

export interface StockActor {
  userId: string | null;
  role: string;
}

interface MoveInput {
  tenantId: string;
  warehouseId: string;
  itemId: string;
  type: StockMoveType;
  /** со знаком */
  qty: number;
  /** цена прихода (для расхода берётся средняя склада) */
  unitCost?: number | null;
  docType: HotelStockMove['docType'];
  docId: string | null;
  outletId?: string | null;
  extraServiceId?: string | null;
  included?: boolean;
  businessDate: string;
  note?: string | null;
  createdBy?: string | null;
}

interface LowEvent {
  tenantId: string;
  warehouse: HotelWarehouse;
  item: HotelStockItem;
  qty: number;
  minQty: number;
}

@Injectable()
export class HotelStockService {
  private readonly log = new Logger(HotelStockService.name);

  constructor(
    @InjectRepository(HotelStockSettings) private readonly settingsRepo: Repository<HotelStockSettings>,
    @InjectRepository(HotelStockItem) private readonly items: Repository<HotelStockItem>,
    @InjectRepository(HotelStockSupplier) private readonly suppliers: Repository<HotelStockSupplier>,
    @InjectRepository(HotelWarehouse) private readonly warehouses: Repository<HotelWarehouse>,
    @InjectRepository(HotelStockBalance) private readonly balances: Repository<HotelStockBalance>,
    @InjectRepository(HotelStockMove) private readonly moves: Repository<HotelStockMove>,
    @InjectRepository(HotelPurchaseOrder) private readonly orders: Repository<HotelPurchaseOrder>,
    @InjectRepository(HotelStockDoc) private readonly docs: Repository<HotelStockDoc>,
    @InjectRepository(HotelRecipe) private readonly recipes: Repository<HotelRecipe>,
    @InjectRepository(HotelExtraService) private readonly extras: Repository<HotelExtraService>,
    @InjectRepository(HotelPosOutlet) private readonly outlets: Repository<HotelPosOutlet>,
    @InjectRepository(Hotel) private readonly hotels: Repository<Hotel>,
    @Inject(forwardRef(() => AutomationsService)) private readonly automations: AutomationsService,
    private readonly dataSource: DataSource,
  ) {}

  /* ============================== настройки ============================== */

  async settings(tenantId: string) {
    return (await this.settingsRepo.findOne({ where: { tenantId } })) || this.settingsRepo.create({ tenantId, approvalMode: 'buyer', approverUserIds: [] });
  }

  async saveSettings(tenantId: string, dto: any, actor: StockActor) {
    if (!this.isManager(actor)) throw new ForbiddenException({ code: 'HOTEL_STOCK_SETTINGS_ROLE', message: 'Настройки склада меняет владелец или управляющий' });
    const s = await this.settings(tenantId);
    if (dto?.approvalMode !== undefined) s.approvalMode = dto.approvalMode === 'manager' ? 'manager' : 'buyer';
    if (Array.isArray(dto?.approverUserIds)) s.approverUserIds = dto.approverUserIds.filter((x: unknown) => typeof x === 'string' && /^[0-9a-f-]{36}$/i.test(x)).slice(0, 50);
    return this.settingsRepo.save(s);
  }

  private isManager(a: StockActor) {
    return ['owner', 'admin', 'manager'].includes(String(a.role || '').toLowerCase());
  }

  /* ============================== справочники ============================== */

  listItems(tenantId: string) {
    return this.items.find({ where: { tenantId }, order: { name: 'ASC' } });
  }

  async saveItem(tenantId: string, dto: any, id?: string) {
    const row = id ? await this.items.findOne({ where: { id, tenantId } }) : this.items.create({ tenantId });
    if (!row) throw new NotFoundException({ code: 'HOTEL_STOCK_ITEM', message: 'Товар не найден' });
    if (dto?.name !== undefined || !id) {
      row.name = str(dto?.name, 200);
      if (!row.name) throw bad('HOTEL_STOCK_NAME', 'Укажите название');
    }
    if (dto?.sku !== undefined) row.sku = str(dto.sku, 64) || null;
    if (dto?.unit !== undefined || !id) row.unit = (STOCK_UNITS as readonly string[]).includes(dto?.unit) ? dto.unit : row.unit || 'pcs';
    if (dto?.category !== undefined || !id) row.category = (STOCK_CATEGORIES as readonly string[]).includes(dto?.category) ? dto.category : row.category || 'food';
    if (dto?.active !== undefined) row.active = !!dto.active;
    if (dto?.note !== undefined) row.note = str(dto.note, 2000) || null;
    return this.items.save(row);
  }

  listSuppliers(tenantId: string) {
    return this.suppliers.find({ where: { tenantId }, order: { name: 'ASC' } });
  }

  async saveSupplier(tenantId: string, dto: any, id?: string) {
    const row = id ? await this.suppliers.findOne({ where: { id, tenantId } }) : this.suppliers.create({ tenantId });
    if (!row) throw new NotFoundException({ code: 'HOTEL_STOCK_SUPPLIER', message: 'Поставщик не найден' });
    if (dto?.name !== undefined || !id) {
      row.name = str(dto?.name, 200);
      if (!row.name) throw bad('HOTEL_STOCK_NAME', 'Укажите название');
    }
    for (const [k, max] of [['taxId', 32], ['contact', 160], ['phone', 40], ['email', 160], ['note', 2000]] as const) {
      if (dto?.[k] !== undefined) (row as any)[k] = str(dto[k], max) || null;
    }
    if (dto?.active !== undefined) row.active = !!dto.active;
    return this.suppliers.save(row);
  }

  listWarehouses(tenantId: string) {
    return this.warehouses.find({ where: { tenantId }, order: { createdAt: 'ASC' } });
  }

  async saveWarehouse(tenantId: string, dto: any, id?: string) {
    const row = id ? await this.warehouses.findOne({ where: { id, tenantId } }) : this.warehouses.create({ tenantId });
    if (!row) throw new NotFoundException({ code: 'HOTEL_STOCK_WAREHOUSE', message: 'Склад не найден' });
    if (!id) {
      const kind = String(dto?.kind || '') as WarehouseKind;
      if (!WAREHOUSE_KINDS.includes(kind)) throw bad('HOTEL_STOCK_KIND', 'Неизвестный тип склада');
      row.kind = kind;
      if (kind === 'central') {
        row.hotelId = null;
      } else {
        const h = await this.hotels.findOne({ where: { id: dto?.hotelId, tenantId } });
        if (!h) throw bad('HOTEL_STOCK_HOTEL', 'Выберите отель склада');
        row.hotelId = h.id;
        row.currency = (h.currency || 'EUR').toUpperCase();
      }
      if (kind === 'outlet' || kind === 'minibar') {
        const o = await this.outlets.findOne({ where: { id: dto?.outletId, tenantId } });
        if (!o || o.hotelId !== row.hotelId) throw bad('HOTEL_STOCK_OUTLET', 'Выберите точку продаж этого отеля');
        const taken = await this.warehouses.findOne({ where: { tenantId, outletId: o.id, active: true } });
        if (taken) throw bad('HOTEL_STOCK_OUTLET_TAKEN', 'У этой точки продаж уже есть склад');
        row.outletId = o.id;
      } else {
        row.outletId = null;
      }
      if (kind === 'central') row.currency = str(dto?.currency, 3).toUpperCase() || 'EUR';
    }
    if (dto?.name !== undefined || !id) {
      row.name = str(dto?.name, 120);
      if (!row.name) throw bad('HOTEL_STOCK_NAME', 'Укажите название');
    }
    if (dto?.active !== undefined) row.active = !!dto.active;
    return this.warehouses.save(row);
  }

  private async warehouse(tenantId: string, id: string) {
    const w = await this.warehouses.findOne({ where: { id, tenantId } });
    if (!w) throw new NotFoundException({ code: 'HOTEL_STOCK_WAREHOUSE', message: 'Склад не найден' });
    return w;
  }

  /** Рабочая дата склада: у склада отеля — дата отеля (как у кассы), у центрального — по Стамбулу */
  private async dateOf(tenantId: string, w: HotelWarehouse): Promise<string> {
    if (w.hotelId) {
      const h = await this.hotels.findOne({ where: { id: w.hotelId, tenantId } });
      if (h) return businessDateOf(h);
    }
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date());
  }

  /* ============================== движение и остаток ============================== */

  /**
   * Одно движение внутри транзакции: строка остатка блокируется (FOR UPDATE), средняя себестоимость пересчитывается
   * только на приходе: (остаток × средняя + приход × цена) ÷ новый остаток. Расход — по средней склада. Остаток может
   * уйти в минус (продажа не блокируется) — следующий приход начнёт среднюю заново по своей цене.
   */
  private async applyMove(m: EntityManager, i: MoveInput, low: LowEvent[]): Promise<HotelStockMove> {
    if (!i.qty) throw bad('HOTEL_STOCK_ZERO', 'Количество не может быть нулём');
    await m.query(
      `INSERT INTO hotel_stock_balances ("tenantId", "warehouseId", "itemId") VALUES ($1, $2, $3) ON CONFLICT ("warehouseId", "itemId") DO NOTHING`,
      [i.tenantId, i.warehouseId, i.itemId],
    );
    const b = await m
      .getRepository(HotelStockBalance)
      .createQueryBuilder('b')
      .setLock('pessimistic_write')
      .where('b.warehouseId = :w AND b.itemId = :it', { w: i.warehouseId, it: i.itemId })
      .getOneOrFail();
    const q0 = num(b.qty);
    const a0 = num(b.avgCost);
    let cost: number;
    let avg = a0;
    if (i.qty > 0) {
      cost = i.unitCost !== null && i.unitCost !== undefined && i.unitCost >= 0 ? i.unitCost : a0;
      const q1 = q0 + i.qty;
      avg = q0 <= 0 ? (cost > 0 ? cost : a0) : q1 > 0 ? (q0 * a0 + i.qty * cost) / q1 : a0;
    } else {
      cost = a0;
    }
    const q1 = r3(q0 + i.qty);
    b.qty = String(q1);
    b.avgCost = String(r4(avg));
    const minQty = b.minQty !== null ? num(b.minQty) : null;
    let fire = false;
    if (minQty !== null) {
      if (q1 < minQty && !b.lowSince) {
        b.lowSince = new Date();
        fire = true;
      } else if (q1 >= minQty && b.lowSince) {
        b.lowSince = null;
      }
    }
    await m.getRepository(HotelStockBalance).save(b);
    const mv = await m.getRepository(HotelStockMove).save(
      m.getRepository(HotelStockMove).create({
        tenantId: i.tenantId,
        warehouseId: i.warehouseId,
        itemId: i.itemId,
        type: i.type,
        qty: String(r3(i.qty)),
        unitCost: String(r4(cost)),
        amount: String(r2(i.qty * cost)),
        balanceAfter: String(q1),
        docType: i.docType,
        docId: i.docId,
        outletId: i.outletId ?? null,
        extraServiceId: i.extraServiceId ?? null,
        included: !!i.included,
        businessDate: i.businessDate,
        note: i.note ?? null,
        createdBy: i.createdBy ?? null,
      }),
    );
    if (fire) {
      const [w, it] = await Promise.all([m.getRepository(HotelWarehouse).findOneBy({ id: i.warehouseId }), m.getRepository(HotelStockItem).findOneBy({ id: i.itemId })]);
      if (w && it) low.push({ tenantId: i.tenantId, warehouse: w, item: it, qty: q1, minQty: minQty! });
    }
    return mv;
  }

  private async fireLow(events: LowEvent[]) {
    for (const e of events) {
      try {
        await this.automations.triggerAutomation(e.tenantId, TriggerEvent.HOTEL_STOCK_LOW, {
          entityType: 'hotel_stock_item',
          entityId: e.item.id,
          item_name: e.item.name,
          unit: e.item.unit,
          warehouse_name: e.warehouse.name,
          qty: e.qty,
          min_qty: e.minQty,
          adminEmails: await this.automations.resolveAdminEmails(e.tenantId),
        });
      } catch (err) {
        this.log.warn(`stock low event: ${(err as Error).message}`);
      }
    }
  }

  private async tx<T>(fn: (m: EntityManager, low: LowEvent[]) => Promise<T>): Promise<T> {
    const low: LowEvent[] = [];
    const out = await this.dataSource.transaction((m) => fn(m, low));
    void this.fireLow(low);
    return out;
  }

  private async nextNumber(m: EntityManager, table: 'hotel_purchase_orders' | 'hotel_stock_docs', tenantId: string) {
    await m.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`${table}:${tenantId}`]);
    const [{ n }] = await m.query(`SELECT coalesce(max(number), 0)::int + 1 AS n FROM ${table} WHERE "tenantId" = $1`, [tenantId]);
    return Number(n);
  }

  private async assertItems(tenantId: string, ids: string[]) {
    const uniq = [...new Set(ids)];
    if (!uniq.length) return new Map<string, HotelStockItem>();
    const rows = await this.items.find({ where: { tenantId, id: In(uniq) } });
    if (rows.length !== uniq.length) throw bad('HOTEL_STOCK_ITEM', 'Товар не найден');
    return new Map(rows.map((r) => [r.id, r]));
  }

  /* ============================== остатки ============================== */

  async listBalances(tenantId: string, q: { warehouseId?: string; hotelId?: string; low?: boolean }) {
    const qb = this.balances
      .createQueryBuilder('b')
      .innerJoin(HotelStockItem, 'i', 'i.id = b.itemId')
      .innerJoin(HotelWarehouse, 'w', 'w.id = b.warehouseId')
      .select(['b.id AS id', 'b.warehouseId AS "warehouseId"', 'b.itemId AS "itemId"', 'b.qty AS qty', 'b.avgCost AS "avgCost"', 'b.minQty AS "minQty"', 'b.lowSince AS "lowSince"'])
      .addSelect(['i.name AS "itemName"', 'i.unit AS unit', 'i.category AS category', 'i.sku AS sku', 'w.name AS "warehouseName"', 'w.currency AS currency', 'w.hotelId AS "hotelId"'])
      .where('b.tenantId = :tenantId', { tenantId });
    if (q.warehouseId) qb.andWhere('b.warehouseId = :w', { w: q.warehouseId });
    if (q.hotelId) qb.andWhere('w.hotelId = :h', { h: q.hotelId });
    if (q.low) qb.andWhere('b.minQty IS NOT NULL AND b.qty < b.minQty');
    const rows = await qb.orderBy('i.name', 'ASC').getRawMany();
    return rows.map((r) => ({ ...r, qty: num(r.qty), avgCost: num(r.avgCost), minQty: r.minQty === null ? null : num(r.minQty), value: r2(num(r.qty) * num(r.avgCost)), low: r.minQty !== null && num(r.qty) < num(r.minQty) }));
  }

  async setMin(tenantId: string, dto: { warehouseId?: string; itemId?: string; minQty?: unknown }) {
    const w = await this.warehouse(tenantId, String(dto.warehouseId || ''));
    await this.assertItems(tenantId, [String(dto.itemId || '')]);
    await this.balances.query(`INSERT INTO hotel_stock_balances ("tenantId", "warehouseId", "itemId") VALUES ($1, $2, $3) ON CONFLICT ("warehouseId", "itemId") DO NOTHING`, [tenantId, w.id, dto.itemId]);
    const b = await this.balances.findOneOrFail({ where: { warehouseId: w.id, itemId: dto.itemId } });
    const v = dto.minQty === null || dto.minQty === undefined || String(dto.minQty).trim() === '' ? null : Math.max(0, num(dto.minQty));
    b.minQty = v === null ? null : String(r3(v));
    if (v === null || num(b.qty) >= v) b.lowSince = null;
    const saved = await this.balances.save(b);
    // минимум поставили выше текущего остатка — сразу событие (оно же «пора заказать»)
    if (v !== null && num(b.qty) < v && !b.lowSince) {
      saved.lowSince = new Date();
      await this.balances.save(saved);
      const it = await this.items.findOneBy({ id: b.itemId });
      if (it) void this.fireLow([{ tenantId, warehouse: w, item: it, qty: num(b.qty), minQty: v }]);
    }
    return saved;
  }

  async listMoves(tenantId: string, q: { warehouseId?: string; itemId?: string; from?: string; to?: string; page?: number }) {
    const qb = this.moves.createQueryBuilder('m').where('m.tenantId = :tenantId', { tenantId });
    if (q.warehouseId) qb.andWhere('m.warehouseId = :w', { w: q.warehouseId });
    if (q.itemId) qb.andWhere('m.itemId = :i', { i: q.itemId });
    if (q.from && ISO.test(q.from)) qb.andWhere('m.businessDate >= :f', { f: q.from });
    if (q.to && ISO.test(q.to)) qb.andWhere('m.businessDate <= :t', { t: q.to });
    const page = Math.max(1, q.page || 1);
    const [rows, total] = await qb.orderBy('m.createdAt', 'DESC').skip((page - 1) * 100).take(100).getManyAndCount();
    return { total, page, rows: rows.map((r) => ({ ...r, qty: num(r.qty), unitCost: num(r.unitCost), amount: num(r.amount), balanceAfter: num(r.balanceAfter) })) };
  }

  /* ============================== заказы поставщикам ============================== */

  listOrders(tenantId: string, q: { status?: string; warehouseId?: string }) {
    const where: any = { tenantId };
    if (q.status) where.status = In(String(q.status).split(','));
    if (q.warehouseId) where.warehouseId = q.warehouseId;
    return this.orders.find({ where, order: { createdAt: 'DESC' }, take: 200 });
  }

  private async cleanOrderLines(tenantId: string, raw: any, prev: PurchaseOrderLine[] = []): Promise<PurchaseOrderLine[]> {
    const list = (Array.isArray(raw) ? raw : []).slice(0, 200);
    await this.assertItems(tenantId, list.map((l: any) => String(l?.itemId || '')));
    const out = list.map((l: any) => {
      const qty = r3(num(l.qty));
      if (!(qty > 0)) throw bad('HOTEL_STOCK_QTY', 'Количество должно быть больше нуля');
      const price = r4(Math.max(0, num(l.unitPrice)));
      const old = prev.find((p) => p.id === l.id);
      return { id: old?.id || randomUUID(), itemId: String(l.itemId), qty, unitPrice: price, receivedQty: old?.receivedQty || 0 };
    });
    if (!out.length) throw bad('HOTEL_STOCK_EMPTY', 'Добавьте строки заказа');
    return out;
  }

  async saveOrder(tenantId: string, dto: any, actor: StockActor, id?: string) {
    return this.tx(async (m) => {
      const repo = m.getRepository(HotelPurchaseOrder);
      let row: HotelPurchaseOrder;
      if (id) {
        const found = await repo.findOne({ where: { id, tenantId }, lock: { mode: 'pessimistic_write' } });
        if (!found) throw new NotFoundException({ code: 'HOTEL_STOCK_ORDER', message: 'Заказ не найден' });
        if (found.status !== 'draft') throw bad('HOTEL_STOCK_ORDER_LOCKED', 'Заказ уже отправлен — правка только в черновике');
        row = found;
      } else {
        const w = await this.warehouse(tenantId, String(dto?.warehouseId || ''));
        row = repo.create({ tenantId, warehouseId: w.id, currency: w.currency, status: 'draft', createdBy: actor.userId, number: await this.nextNumber(m, 'hotel_purchase_orders', tenantId) });
      }
      if (dto?.supplierId !== undefined) {
        if (dto.supplierId && !(await this.suppliers.findOne({ where: { id: dto.supplierId, tenantId } }))) throw bad('HOTEL_STOCK_SUPPLIER', 'Поставщик не найден');
        row.supplierId = dto.supplierId || null;
      }
      if (dto?.lines !== undefined || !id) row.lines = await this.cleanOrderLines(tenantId, dto?.lines, row.lines || []);
      if (dto?.expectedDate !== undefined) row.expectedDate = ISO.test(String(dto.expectedDate || '')) ? dto.expectedDate : null;
      if (dto?.note !== undefined) row.note = str(dto.note, 2000) || null;
      row.total = String(r2(row.lines.reduce((s, l) => s + l.qty * l.unitPrice, 0)));
      return repo.save(row);
    });
  }

  private async orderOr404(m: EntityManager, tenantId: string, id: string) {
    const o = await m.getRepository(HotelPurchaseOrder).findOne({ where: { id, tenantId }, lock: { mode: 'pessimistic_write' } });
    if (!o) throw new NotFoundException({ code: 'HOTEL_STOCK_ORDER', message: 'Заказ не найден' });
    return o;
  }

  private async canApprove(tenantId: string, actor: StockActor, o: HotelPurchaseOrder) {
    const s = await this.settings(tenantId);
    if (s.approvalMode === 'buyer') return true;
    if (this.isManager(actor)) return true;
    return !!actor.userId && s.approverUserIds.includes(actor.userId) && actor.userId !== o.createdBy;
  }

  /** «Отправить»: режим «сам закупщик» — сразу утверждён; «через управляющего» — ждёт согласования */
  async submitOrder(tenantId: string, id: string, actor: StockActor) {
    return this.tx(async (m) => {
      const o = await this.orderOr404(m, tenantId, id);
      if (o.status !== 'draft') throw bad('HOTEL_STOCK_ORDER_STATE', 'Отправить можно только черновик');
      const s = await this.settings(tenantId);
      o.submittedAt = new Date();
      o.rejectReason = null;
      if (s.approvalMode === 'buyer') {
        o.status = 'approved';
        o.approvedBy = actor.userId;
        o.approvedAt = new Date();
      } else {
        o.status = 'pending';
      }
      return m.getRepository(HotelPurchaseOrder).save(o);
    });
  }

  async approveOrder(tenantId: string, id: string, actor: StockActor) {
    return this.tx(async (m) => {
      const o = await this.orderOr404(m, tenantId, id);
      if (o.status !== 'pending') throw bad('HOTEL_STOCK_ORDER_STATE', 'Заказ не ждёт согласования');
      if (!(await this.canApprove(tenantId, actor, o))) throw new ForbiddenException({ code: 'HOTEL_STOCK_APPROVER', message: 'Утверждает управляющий или назначенный согласующий' });
      o.status = 'approved';
      o.approvedBy = actor.userId;
      o.approvedAt = new Date();
      return m.getRepository(HotelPurchaseOrder).save(o);
    });
  }

  async rejectOrder(tenantId: string, id: string, reason: string, actor: StockActor) {
    return this.tx(async (m) => {
      const o = await this.orderOr404(m, tenantId, id);
      if (o.status !== 'pending') throw bad('HOTEL_STOCK_ORDER_STATE', 'Заказ не ждёт согласования');
      if (!(await this.canApprove(tenantId, actor, o))) throw new ForbiddenException({ code: 'HOTEL_STOCK_APPROVER', message: 'Утверждает управляющий или назначенный согласующий' });
      const why = str(reason, 1000);
      if (!why) throw bad('HOTEL_STOCK_REASON', 'Укажите причину');
      o.status = 'draft';
      o.rejectReason = why;
      return m.getRepository(HotelPurchaseOrder).save(o);
    });
  }

  async cancelOrder(tenantId: string, id: string) {
    return this.tx(async (m) => {
      const o = await this.orderOr404(m, tenantId, id);
      if (o.lines.some((l) => l.receivedQty > 0)) throw bad('HOTEL_STOCK_ORDER_RECEIVED', 'По заказу уже есть приёмка — отменить нельзя');
      if (o.status === 'received' || o.status === 'cancelled') throw bad('HOTEL_STOCK_ORDER_STATE', 'Заказ уже закрыт');
      o.status = 'cancelled';
      return m.getRepository(HotelPurchaseOrder).save(o);
    });
  }

  /** Приёмка (можно частями): приход на склад заказа по цене строки (или фактической цене накладной) */
  async receiveOrder(tenantId: string, id: string, dto: { lines?: Array<{ lineId: string; qty: unknown; unitPrice?: unknown }>; date?: string; note?: string }, actor: StockActor) {
    return this.tx(async (m, low) => {
      const o = await this.orderOr404(m, tenantId, id);
      if (o.status !== 'approved' && o.status !== 'partial') throw bad('HOTEL_STOCK_ORDER_STATE', 'Принимать можно утверждённый заказ');
      const w = await this.warehouse(tenantId, o.warehouseId);
      const date = dto.date && ISO.test(dto.date) ? dto.date : await this.dateOf(tenantId, w);
      const want = (dto.lines || []).filter((l) => num(l.qty) > 0);
      if (!want.length) throw bad('HOTEL_STOCK_EMPTY', 'Укажите принятое количество');
      for (const r of want) {
        const line = o.lines.find((l) => l.id === r.lineId);
        if (!line) throw bad('HOTEL_STOCK_LINE', 'Строка заказа не найдена');
        const qty = r3(num(r.qty));
        const price = r.unitPrice !== undefined && r.unitPrice !== null && String(r.unitPrice) !== '' ? r4(Math.max(0, num(r.unitPrice))) : line.unitPrice;
        await this.applyMove(m, { tenantId, warehouseId: w.id, itemId: line.itemId, type: 'receipt', qty, unitCost: price, docType: 'po', docId: o.id, businessDate: date, note: str(dto.note, 500) || `Заказ №${o.number}`, createdBy: actor.userId }, low);
        line.receivedQty = r3(line.receivedQty + qty);
      }
      o.lines = [...o.lines];
      const done = o.lines.every((l) => l.receivedQty >= l.qty - 1e-9);
      o.status = done ? 'received' : 'partial';
      if (done) o.receivedAt = new Date();
      return m.getRepository(HotelPurchaseOrder).save(o);
    });
  }

  /* ============================== документы: перемещение, списание, инвентаризация ============================== */

  listDocs(tenantId: string, q: { type?: string; warehouseId?: string; status?: string }) {
    const where: any = { tenantId };
    if (q.type) where.type = q.type;
    if (q.status) where.status = q.status;
    if (q.warehouseId) where.warehouseId = q.warehouseId;
    return this.docs.find({ where, order: { createdAt: 'DESC' }, take: 200 });
  }

  async getDoc(tenantId: string, id: string) {
    const d = await this.docs.findOne({ where: { id, tenantId } });
    if (!d) throw new NotFoundException({ code: 'HOTEL_STOCK_DOC', message: 'Документ не найден' });
    return d;
  }

  private async cleanDocLines(tenantId: string, type: HotelStockDoc['type'], raw: any): Promise<StockDocLine[]> {
    const list = (Array.isArray(raw) ? raw : []).slice(0, 500);
    await this.assertItems(tenantId, list.map((l: any) => String(l?.itemId || '')));
    const seen = new Set<string>();
    const out: StockDocLine[] = [];
    for (const l of list) {
      if (seen.has(l.itemId)) throw bad('HOTEL_STOCK_DUP', 'Товар указан дважды');
      seen.add(l.itemId);
      if (type === 'count') {
        const c = r3(Math.max(0, num(l.countedQty)));
        out.push({ itemId: l.itemId, qty: 0, countedQty: c, ...(l.unitCost !== undefined && l.unitCost !== null && String(l.unitCost) !== '' ? { unitCost: r4(Math.max(0, num(l.unitCost))) } : {}) });
      } else {
        const q = r3(num(l.qty));
        if (!(q > 0)) throw bad('HOTEL_STOCK_QTY', 'Количество должно быть больше нуля');
        out.push({ itemId: l.itemId, qty: q });
      }
    }
    if (!out.length) throw bad('HOTEL_STOCK_EMPTY', 'Добавьте строки документа');
    return out;
  }

  async saveDoc(tenantId: string, dto: any, actor: StockActor, id?: string) {
    return this.tx(async (m) => {
      const repo = m.getRepository(HotelStockDoc);
      let row: HotelStockDoc;
      if (id) {
        const found = await repo.findOne({ where: { id, tenantId }, lock: { mode: 'pessimistic_write' } });
        if (!found) throw new NotFoundException({ code: 'HOTEL_STOCK_DOC', message: 'Документ не найден' });
        if (found.status !== 'draft') throw bad('HOTEL_STOCK_DOC_LOCKED', 'Проведённый документ не меняется');
        row = found;
      } else {
        const type = dto?.type;
        if (!['transfer', 'writeoff', 'count'].includes(type)) throw bad('HOTEL_STOCK_DOC_TYPE', 'Неизвестный тип документа');
        const w = await this.warehouse(tenantId, String(dto?.warehouseId || ''));
        row = repo.create({ tenantId, type, warehouseId: w.id, status: 'draft', createdBy: actor.userId, number: await this.nextNumber(m, 'hotel_stock_docs', tenantId), businessDate: await this.dateOf(tenantId, w) });
      }
      if (row.type === 'transfer' && (dto?.toWarehouseId !== undefined || !id)) {
        const to = await this.warehouse(tenantId, String(dto?.toWarehouseId || ''));
        const from = await this.warehouse(tenantId, row.warehouseId);
        if (to.id === from.id) throw bad('HOTEL_STOCK_SAME_WAREHOUSE', 'Склад-получатель совпадает с отправителем');
        if (to.currency !== from.currency) throw bad('HOTEL_STOCK_CURRENCY', `Валюты складов разные (${from.currency} → ${to.currency}) — перемещение по себестоимости невозможно`);
        row.toWarehouseId = to.id;
      }
      if (row.type === 'writeoff' && (dto?.reason !== undefined || !id)) {
        row.reason = (STOCK_WRITEOFF_REASONS as readonly string[]).includes(dto?.reason) ? dto.reason : 'other';
      }
      if (dto?.lines !== undefined || !id) row.lines = await this.cleanDocLines(tenantId, row.type, dto?.lines);
      if (dto?.businessDate !== undefined && ISO.test(String(dto.businessDate))) row.businessDate = dto.businessDate;
      if (dto?.note !== undefined) row.note = str(dto.note, 2000) || null;
      return repo.save(row);
    });
  }

  /** Бланк инвентаризации: все товары с остатком на складе, учётный остаток подставлен как «посчитано» */
  async countSheet(tenantId: string, warehouseId: string, actor: StockActor) {
    const w = await this.warehouse(tenantId, warehouseId);
    const bal = await this.balances.find({ where: { tenantId, warehouseId: w.id } });
    const lines = bal.map((b) => ({ itemId: b.itemId, countedQty: Math.max(0, num(b.qty)) }));
    if (!lines.length) throw bad('HOTEL_STOCK_EMPTY', 'На складе пока нет товаров — добавьте строки вручную');
    return this.saveDoc(tenantId, { type: 'count', warehouseId: w.id, lines }, actor);
  }

  async postDoc(tenantId: string, id: string, actor: StockActor) {
    return this.tx(async (m, low) => {
      const d = await m.getRepository(HotelStockDoc).findOne({ where: { id, tenantId }, lock: { mode: 'pessimistic_write' } });
      if (!d) throw new NotFoundException({ code: 'HOTEL_STOCK_DOC', message: 'Документ не найден' });
      if (d.status !== 'draft') throw bad('HOTEL_STOCK_DOC_STATE', 'Документ уже проведён или отменён');
      let amount = 0;
      const lines: StockDocLine[] = [];
      for (const l of d.lines) {
        if (d.type === 'transfer') {
          const out = await this.applyMove(m, { tenantId, warehouseId: d.warehouseId, itemId: l.itemId, type: 'transfer_out', qty: -l.qty, docType: 'doc', docId: d.id, businessDate: d.businessDate, note: d.note, createdBy: actor.userId }, low);
          // приход на склад-получатель — по себестоимости отправителя
          await this.applyMove(m, { tenantId, warehouseId: d.toWarehouseId!, itemId: l.itemId, type: 'transfer_in', qty: l.qty, unitCost: num(out.unitCost), docType: 'doc', docId: d.id, businessDate: d.businessDate, note: d.note, createdBy: actor.userId }, low);
          amount += -num(out.amount);
          lines.push(l);
        } else if (d.type === 'writeoff') {
          const out = await this.applyMove(m, { tenantId, warehouseId: d.warehouseId, itemId: l.itemId, type: 'writeoff', qty: -l.qty, docType: 'doc', docId: d.id, businessDate: d.businessDate, note: [d.reason, d.note].filter(Boolean).join(': '), createdBy: actor.userId }, low);
          amount += -num(out.amount);
          lines.push(l);
        } else {
          // инвентаризация: разница «посчитано − по учёту на момент проведения»
          const b = await m.getRepository(HotelStockBalance).findOne({ where: { warehouseId: d.warehouseId, itemId: l.itemId } });
          const sys = b ? num(b.qty) : 0;
          const diff = r3((l.countedQty ?? 0) - sys);
          if (diff !== 0) {
            const mv = await this.applyMove(m, { tenantId, warehouseId: d.warehouseId, itemId: l.itemId, type: 'count', qty: diff, unitCost: l.unitCost ?? null, docType: 'doc', docId: d.id, businessDate: d.businessDate, note: d.note || 'Инвентаризация', createdBy: actor.userId }, low);
            amount += num(mv.amount);
          }
          lines.push({ ...l, systemQty: sys, qty: diff });
        }
      }
      d.lines = lines;
      d.amount = String(r2(amount));
      d.status = 'posted';
      d.postedBy = actor.userId;
      d.postedAt = new Date();
      return m.getRepository(HotelStockDoc).save(d);
    });
  }

  async cancelDoc(tenantId: string, id: string) {
    const d = await this.getDoc(tenantId, id);
    if (d.status !== 'draft') throw bad('HOTEL_STOCK_DOC_STATE', 'Проведённый документ не отменяется — сделайте обратный документ');
    d.status = 'cancelled';
    return this.docs.save(d);
  }

  /* ============================== рецептуры и точки продаж ============================== */

  /** Позиции точек продаж отеля с рецептурой и себестоимостью порции по средней цене склада точки */
  async listRecipes(tenantId: string, hotelId: string) {
    const [items, outlets] = await Promise.all([
      this.extras.find({ where: { tenantId, hotelId }, order: { sortOrder: 'ASC', name: 'ASC' } }),
      this.outlets.find({ where: { tenantId, hotelId } }),
    ]);
    const posItems = items.filter((i) => i.outletId);
    const recipes = posItems.length ? await this.recipes.find({ where: { tenantId, extraServiceId: In(posItems.map((i) => i.id)) } }) : [];
    const whs = await this.warehouses.find({ where: { tenantId, active: true } });
    const stockItemIds = [...new Set(recipes.flatMap((r) => r.lines.map((l) => l.itemId)))];
    const bal = stockItemIds.length ? await this.balances.find({ where: { tenantId, itemId: In(stockItemIds) } }) : [];
    return posItems.map((it) => {
      const rec = recipes.find((r) => r.extraServiceId === it.id) || null;
      const wh = this.warehouseForOutlet(whs, it.outletId!, hotelId);
      const cost = rec && wh ? r2(rec.lines.reduce((s, l) => s + l.qty * num(bal.find((b) => b.warehouseId === wh.id && b.itemId === l.itemId)?.avgCost), 0)) : null;
      const price = num(it.price);
      return {
        extraServiceId: it.id,
        name: it.name,
        outletId: it.outletId,
        outletName: outlets.find((o) => o.id === it.outletId)?.name || null,
        price,
        aiIncluded: it.aiIncluded,
        active: it.active,
        recipe: rec ? { lines: rec.lines, active: rec.active } : null,
        warehouseId: wh?.id || null,
        warehouseName: wh?.name || null,
        portionCost: cost,
        costPct: cost !== null && price > 0 ? r2((cost / price) * 100) : null,
      };
    });
  }

  async saveRecipe(tenantId: string, extraServiceId: string, dto: { lines?: Array<{ itemId: string; qty: unknown }>; active?: boolean }) {
    const it = await this.extras.findOne({ where: { id: extraServiceId, tenantId } });
    if (!it || !it.outletId) throw bad('HOTEL_STOCK_POS_ITEM', 'Позиция точки продаж не найдена');
    const lines: RecipeLine[] = (dto.lines || []).filter((l) => l && num(l.qty) > 0).slice(0, 60).map((l) => ({ itemId: String(l.itemId), qty: r4(num(l.qty)) }));
    await this.assertItems(tenantId, lines.map((l) => l.itemId));
    if (new Set(lines.map((l) => l.itemId)).size !== lines.length) throw bad('HOTEL_STOCK_DUP', 'Товар указан дважды');
    let row = await this.recipes.findOne({ where: { tenantId, extraServiceId } });
    if (!lines.length) {
      if (row) await this.recipes.remove(row);
      return { extraServiceId, recipe: null };
    }
    row = row || this.recipes.create({ tenantId, extraServiceId });
    row.lines = lines;
    if (dto.active !== undefined) row.active = !!dto.active;
    return this.recipes.save(row);
  }

  private warehouseForOutlet(whs: HotelWarehouse[], outletId: string, hotelId: string) {
    return (
      whs.find((w) => w.active && w.outletId === outletId && (w.kind === 'outlet' || w.kind === 'minibar')) ||
      whs.find((w) => w.active && w.kind === 'main' && w.hotelId === hotelId) ||
      null
    );
  }

  /**
   * Чек точки продаж проведён: по рецептурам позиций — списание со склада точки (нет своего — с главного склада отеля).
   * Ошибка склада никогда не ломает продажу: пишем в лог и продолжаем.
   */
  async consumeCheck(check: HotelPosCheck) {
    try {
      const ids = [...new Set((check.lines || []).map((l) => l.extraServiceId))];
      if (!ids.length) return 0;
      const recipes = await this.recipes.find({ where: { tenantId: check.tenantId, extraServiceId: In(ids), active: true } });
      if (!recipes.length) return 0;
      const whs = await this.warehouses.find({ where: { tenantId: check.tenantId, active: true } });
      const wh = this.warehouseForOutlet(whs, check.outletId, check.hotelId);
      if (!wh) return 0;
      return await this.tx(async (m, low) => {
        // повторный вызов по тому же чеку ничего не спишет дважды
        const done = await m.getRepository(HotelStockMove).count({ where: { docType: 'pos_check', docId: check.id, type: 'sale' } });
        if (done) return 0;
        let n = 0;
        for (const line of check.lines) {
          const rec = recipes.find((r) => r.extraServiceId === line.extraServiceId);
          if (!rec) continue;
          for (const rl of rec.lines) {
            const qty = r3(rl.qty * num(line.quantity));
            if (!(qty > 0)) continue;
            await this.applyMove(m, { tenantId: check.tenantId, warehouseId: wh.id, itemId: rl.itemId, type: 'sale', qty: -qty, docType: 'pos_check', docId: check.id, outletId: check.outletId, extraServiceId: line.extraServiceId, included: !!line.included, businessDate: check.businessDate, note: `Чек №${check.number} · ${line.name}`, createdBy: check.createdBy }, low);
            n++;
          }
        }
        return n;
      });
    } catch (e) {
      this.log.warn(`stock consume check ${check.id}: ${(e as Error).message}`);
      return 0;
    }
  }

  /** Сторно чека: списанное по нему возвращается на тот же склад по той же себестоимости */
  async reverseCheck(check: HotelPosCheck) {
    try {
      return await this.tx(async (m, low) => {
        const sales = await m.getRepository(HotelStockMove).find({ where: { docType: 'pos_check', docId: check.id, type: 'sale' } });
        const back = await m.getRepository(HotelStockMove).count({ where: { docType: 'pos_check', docId: check.id, type: 'sale_void' } });
        if (!sales.length || back) return 0;
        const date = check.voidedAt ? check.businessDate : check.businessDate;
        for (const s of sales) {
          await this.applyMove(m, { tenantId: s.tenantId, warehouseId: s.warehouseId, itemId: s.itemId, type: 'sale_void', qty: -num(s.qty), unitCost: num(s.unitCost), docType: 'pos_check', docId: check.id, outletId: s.outletId, extraServiceId: s.extraServiceId, included: s.included, businessDate: date, note: `Сторно чека №${check.number}`, createdBy: check.voidedBy }, low);
        }
        return sales.length;
      });
    } catch (e) {
      this.log.warn(`stock reverse check ${check.id}: ${(e as Error).message}`);
      return 0;
    }
  }

  /* ============================== отчёты ============================== */

  /** Фудкост по точкам за период: продажи по прайсу (вкл. «всё включено») и себестоимость списаний по рецептурам */
  async foodCost(tenantId: string, q: { hotelId: string; from: string; to: string }) {
    if (!ISO.test(q.from || '') || !ISO.test(q.to || '') || q.to < q.from) throw bad('HOTEL_STOCK_DATES', 'Неверный период');
    const outlets: Array<{ id: string; name: string; kind: string; sales: string; paid: string; lines: number; covered: number }> = await this.dataSource.query(
      `SELECT o.id, o.name, o.kind,
              coalesce(sum((l->>'quantity')::numeric * (l->>'unitPrice')::numeric), 0) AS sales,
              coalesce(sum((l->>'amount')::numeric), 0) AS paid,
              count(l)::int AS lines,
              count(l) FILTER (WHERE r.id IS NOT NULL AND r.active)::int AS covered
         FROM hotel_pos_outlets o
         LEFT JOIN hotel_pos_checks c ON c."outletId" = o.id AND c.status = 'posted' AND c."businessDate" BETWEEN $3 AND $4
         LEFT JOIN LATERAL jsonb_array_elements(c.lines) l ON true
         LEFT JOIN hotel_recipes r ON r."tenantId" = o."tenantId" AND r."extraServiceId" = (l->>'extraServiceId')::uuid
        WHERE o."tenantId" = $1 AND o."hotelId" = $2
        GROUP BY o.id, o.name, o.kind, o."sortOrder" ORDER BY o."sortOrder"`,
      [tenantId, q.hotelId, q.from, q.to],
    );
    const costs: Array<{ outletId: string; cost: string; included: string }> = await this.dataSource.query(
      `SELECT m."outletId", coalesce(-sum(m.amount), 0) AS cost, coalesce(-sum(m.amount) FILTER (WHERE m.included), 0) AS included
         FROM hotel_stock_moves m JOIN hotel_pos_checks c ON c.id = m."docId"
        WHERE m."tenantId" = $1 AND m."docType" = 'pos_check' AND m.type = 'sale' AND c.status = 'posted' AND c."hotelId" = $2 AND c."businessDate" BETWEEN $3 AND $4
        GROUP BY m."outletId"`,
      [tenantId, q.hotelId, q.from, q.to],
    );
    const top: Array<{ extraServiceId: string; name: string; qty: string; sales: string; cost: string }> = await this.dataSource.query(
      `WITH s AS (
         SELECT (l->>'extraServiceId')::uuid AS id, max(l->>'name') AS name, sum((l->>'quantity')::numeric) AS qty, sum((l->>'quantity')::numeric * (l->>'unitPrice')::numeric) AS sales
           FROM hotel_pos_checks c, jsonb_array_elements(c.lines) l
          WHERE c."tenantId" = $1 AND c."hotelId" = $2 AND c.status = 'posted' AND c."businessDate" BETWEEN $3 AND $4
          GROUP BY 1),
       k AS (
         SELECT m."extraServiceId" AS id, -sum(m.amount) AS cost FROM hotel_stock_moves m JOIN hotel_pos_checks c ON c.id = m."docId"
          WHERE m."tenantId" = $1 AND m."docType" = 'pos_check' AND m.type = 'sale' AND c.status = 'posted' AND c."hotelId" = $2 AND c."businessDate" BETWEEN $3 AND $4
          GROUP BY 1)
       SELECT s.id AS "extraServiceId", s.name, s.qty, s.sales, coalesce(k.cost, NULL) AS cost FROM s LEFT JOIN k ON k.id = s.id ORDER BY s.sales DESC LIMIT 40`,
      [tenantId, q.hotelId, q.from, q.to],
    );
    const rows = outlets.map((o) => {
      const c = costs.find((x) => x.outletId === o.id);
      const sales = num(o.sales);
      const cost = num(c?.cost);
      return { outletId: o.id, name: o.name, kind: o.kind, sales: r2(sales), paid: r2(num(o.paid)), cost: r2(cost), includedCost: r2(num(c?.included)), costPct: sales > 0 ? r2((cost / sales) * 100) : null, lines: o.lines, covered: o.covered };
    });
    const totalSales = rows.reduce((s, r) => s + r.sales, 0);
    const totalCost = rows.reduce((s, r) => s + r.cost, 0);
    return {
      outlets: rows,
      total: { sales: r2(totalSales), cost: r2(totalCost), costPct: totalSales > 0 ? r2((totalCost / totalSales) * 100) : null },
      items: top.map((t) => ({ extraServiceId: t.extraServiceId, name: t.name, qty: num(t.qty), sales: r2(num(t.sales)), cost: t.cost === null ? null : r2(num(t.cost)), costPct: t.cost !== null && num(t.sales) > 0 ? r2((num(t.cost) / num(t.sales)) * 100) : null })),
    };
  }

  /**
   * Себестоимость «всё включено» на гостя-ночь: списания по позициям AI (рецептуры точек продаж) за период ÷
   * гости-ночи гостей с питанием AI/UAI (заселены или выехали). Отдельно — весь F&B на гостя-ночь всех гостей.
   */
  async aiCost(tenantId: string, q: { hotelId: string; from: string; to: string }) {
    if (!ISO.test(q.from || '') || !ISO.test(q.to || '') || q.to < q.from) throw bad('HOTEL_STOCK_DATES', 'Неверный период');
    const [[cost], [gn]] = await Promise.all([
      this.dataSource.query(
        `SELECT coalesce(-sum(m.amount) FILTER (WHERE m.included), 0) AS ai, coalesce(-sum(m.amount), 0) AS all
           FROM hotel_stock_moves m JOIN hotel_pos_checks c ON c.id = m."docId"
          WHERE m."tenantId" = $1 AND m."docType" = 'pos_check' AND m.type = 'sale' AND c.status = 'posted' AND c."hotelId" = $2 AND c."businessDate" BETWEEN $3 AND $4`,
        [tenantId, q.hotelId, q.from, q.to],
      ),
      this.dataSource.query(
        `SELECT coalesce(sum(r.pax * GREATEST(0, LEAST(r."checkOut"::date, $4::date + 1) - GREATEST(r."checkIn"::date, $3::date))) FILTER (WHERE upper(coalesce(r."boardType", '')) IN ('AI','UAI')), 0)::int AS ai,
                coalesce(sum(r.pax * GREATEST(0, LEAST(r."checkOut"::date, $4::date + 1) - GREATEST(r."checkIn"::date, $3::date))), 0)::int AS all
           FROM hotel_reservations r
          WHERE r."tenantId" = $1 AND r."hotelId" = $2 AND r.status IN ('checked_in','checked_out')
            AND r."checkIn"::date <= $4::date AND r."checkOut"::date > $3::date`,
        [tenantId, q.hotelId, q.from, q.to],
      ),
    ]);
    const ai = num(cost?.ai), all = num(cost?.all), aiGn = num(gn?.ai), allGn = num(gn?.all);
    return {
      aiCost: r2(ai),
      aiGuestNights: aiGn,
      aiPerGuestNight: aiGn > 0 ? r2(ai / aiGn) : null,
      allCost: r2(all),
      guestNights: allGn,
      perGuestNight: allGn > 0 ? r2(all / allGn) : null,
    };
  }

  /** Сводка: стоимость остатков по складам и сколько позиций ниже минимума */
  async summary(tenantId: string) {
    const rows: Array<{ warehouseId: string; value: string; items: number; low: number }> = await this.dataSource.query(
      `SELECT b."warehouseId", coalesce(sum(b.qty * b."avgCost"), 0) AS value, count(*) FILTER (WHERE b.qty <> 0)::int AS items,
              count(*) FILTER (WHERE b."minQty" IS NOT NULL AND b.qty < b."minQty")::int AS low
         FROM hotel_stock_balances b WHERE b."tenantId" = $1 GROUP BY b."warehouseId"`,
      [tenantId],
    );
    const pending = await this.orders.count({ where: { tenantId, status: 'pending' } });
    return { warehouses: rows.map((r) => ({ warehouseId: r.warehouseId, value: r2(num(r.value)), items: r.items, low: r.low })), pendingOrders: pending };
  }
}
