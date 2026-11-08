import { BadRequestException, forwardRef, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, IsNull, LessThan, Repository } from 'typeorm';
import { randomUUID } from 'crypto';
import { Hotel } from './hotel.entity';
import { HotelRoomType } from './hotel-room-type.entity';
import { HotelAgency } from './hotel-agency.entity';
import { HotelReservation, HotelReservationGuest } from './hotel-reservation.entity';
import { HOTEL_BOARD_TYPES } from './hotel-contract.entity';
import { HotelReservationsService } from './hotel-reservations.service';
import { HotelContractsService } from './hotel-contracts.service';
import { HotelAvailabilityService } from './hotel-availability.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { AutomationsService } from '../automations/automations.service';
import { TriggerEvent } from '../automations/automation.entity';
import { decryptSecret, encryptSecret, maskSecret } from '../hotel-reputation/reputation-crypto.util';
import {
  HOTEL_TO_MAPPING_KINDS,
  HOTEL_TO_PROVIDERS,
  HotelToBlocker,
  HotelToConnection,
  HotelToFlag,
  HotelToGuest,
  HotelToInbox,
  HotelToInboxState,
  HotelToLink,
  HotelToMapping,
  HotelToMappingKind,
  HotelToProvider,
  HotelToRevision,
  HotelToSettings,
} from './hotel-to.entities';
import {
  aiChecks,
  detectToColumns,
  nightsBetween,
  readToSheet,
  revisionHash,
  SEJOUR_STAGE_URL,
  SejourClient,
  SejourError,
  sejourToRevision,
  sheetToRevisions,
  TO_SHEET_FIELDS,
  ToSheetField,
} from './hotel-to-sources';
import { parseToMail } from './hotel-to-mail.util';

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const round2 = (n: number) => Math.round(n * 100) / 100;
const toNum = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const normName = (s: string) => s.toLocaleLowerCase('tr').normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-zа-я0-9ı ]/gi, ' ').replace(/\s+/g, ' ').trim();
const ACTIVE = ['confirmed', 'pending', 'checked_in'];

/** Ошибки, при которых бронь не применяется сама — только решением сотрудника («Принять всё равно») */
const DECISION_CODES = new Set<HotelToBlocker['code']>(['manual_match', 'cancel_in_house', 'in_house_change', 'closed_days', 'no_availability', 'resurrect', 'missing_in_file', 'ai_check', 'not_found']);
/** Эти решения сотрудник принимает «всё равно»; остальные решаются другим действием (сопоставить, связать, игнорировать) */
const FORCEABLE = new Set<HotelToBlocker['code']>(['closed_days', 'no_availability', 'in_house_change', 'resurrect', 'missing_in_file', 'ai_check', 'manual_match']);

export interface HotelToPlan {
  kind: 'create' | 'update' | 'cancel' | 'noop';
  reservation: HotelReservation | null;
  roomTypeId: string | null;
  occupancyTypeId: string | null;
  boardType: string | null;
  ratePlanId: string | null;
  agencyId: string | null;
  operatorName: string | null;
  contractId: string | null;
}

@Injectable()
export class HotelToService {
  private readonly log = new Logger(HotelToService.name);
  /** одна обработка на подключение за раз (планировщик и кнопка «Принять» не должны создать бронь дважды) */
  private readonly locks = new Map<string, Promise<unknown>>();

  constructor(
    @InjectRepository(HotelToConnection) private readonly connections: Repository<HotelToConnection>,
    @InjectRepository(HotelToMapping) private readonly mappings: Repository<HotelToMapping>,
    @InjectRepository(HotelToInbox) private readonly inbox: Repository<HotelToInbox>,
    @InjectRepository(HotelToLink) private readonly links: Repository<HotelToLink>,
    @InjectRepository(Hotel) private readonly hotels: Repository<Hotel>,
    @InjectRepository(HotelRoomType) private readonly roomTypes: Repository<HotelRoomType>,
    @InjectRepository(HotelAgency) private readonly agencies: Repository<HotelAgency>,
    @InjectRepository(HotelReservation) private readonly reservationsRepo: Repository<HotelReservation>,
    private readonly reservations: HotelReservationsService,
    private readonly contracts: HotelContractsService,
    private readonly availability: HotelAvailabilityService,
    private readonly auditLog: AuditLogService,
    @Inject(forwardRef(() => AutomationsService)) private readonly automations: AutomationsService,
    private readonly dataSource: DataSource,
    private readonly moduleRef: ModuleRef,
  ) {}

  private async withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(key) || Promise.resolve();
    let release!: () => void;
    const mine = new Promise<void>((r) => (release = r));
    const chain = prev.then(() => mine);
    this.locks.set(key, chain);
    await prev.catch(() => undefined);
    try {
      return await fn();
    } finally {
      release();
      if (this.locks.get(key) === chain) this.locks.delete(key);
    }
  }

  /* ============================== подключения ============================== */

  private view(c: HotelToConnection) {
    const { loginEnc, passwordEnc, ...rest } = c;
    return { ...rest, login: decryptSecret(loginEnc), hasPassword: !!passwordEnc, passwordMask: maskSecret(passwordEnc) };
  }

  async listConnections(tenantId: string, hotelId?: string) {
    const rows = await this.connections.find({ where: { tenantId, ...(hotelId ? { hotelId } : {}) }, order: { createdAt: 'ASC' } });
    const counts = rows.length
      ? await this.inbox
          .createQueryBuilder('i')
          .select('i.connectionId', 'connectionId')
          .addSelect('i.state', 'state')
          .addSelect('COUNT(*)::int', 'n')
          .where('i.tenantId = :tenantId AND i.connectionId IN (:...ids)', { tenantId, ids: rows.map((r) => r.id) })
          .andWhere(`i.state IN ('pending','needs_mapping','needs_decision','failed')`)
          .groupBy('i.connectionId, i.state')
          .getRawMany<{ connectionId: string; state: string; n: number }>()
      : [];
    const unmapped = rows.length
      ? await this.mappings
          .createQueryBuilder('m')
          .select('m.connectionId', 'connectionId')
          .addSelect('COUNT(*)::int', 'n')
          .where('m.tenantId = :tenantId AND m.connectionId IN (:...ids)', { tenantId, ids: rows.map((r) => r.id) })
          .andWhere(`m.ignored = false AND m.kind <> 'operator' AND m.roomTypeId IS NULL AND m.boardType IS NULL AND m.agencyId IS NULL`)
          .groupBy('m.connectionId')
          .getRawMany<{ connectionId: string; n: number }>()
      : [];
    return rows.map((r) => ({
      ...this.view(r),
      waiting: Object.fromEntries(counts.filter((c) => c.connectionId === r.id).map((c) => [c.state, Number(c.n)])),
      unmapped: Number(unmapped.find((u) => u.connectionId === r.id)?.n || 0),
    }));
  }

  private async getConnection(tenantId: string, id: string) {
    const c = await this.connections.findOne({ where: { id, tenantId } });
    if (!c) throw new NotFoundException({ code: 'HOTEL_TO_NOT_FOUND', message: 'Подключение не найдено' });
    return c;
  }

  private cleanSettings(s: any, prev: HotelToSettings = {}): HotelToSettings {
    const out: HotelToSettings = { ...prev };
    if (!s || typeof s !== 'object') return out;
    const int = (v: unknown, min: number, max: number) => Math.min(max, Math.max(min, Math.round(toNum(v))));
    if (s.backDays !== undefined) out.backDays = int(s.backDays, 0, 60);
    if (s.aheadDays !== undefined) out.aheadDays = int(s.aheadDays, 7, 730);
    if (s.priceDiffPct !== undefined) out.priceDiffPct = Math.min(100, Math.max(0, toNum(s.priceDiffPct)));
    if (s.autoConfirm !== undefined) out.autoConfirm = !!s.autoConfirm;
    if (s.defaultAgencyId !== undefined) out.defaultAgencyId = s.defaultAgencyId || null;
    if (s.baseUrl !== undefined) {
      const u = String(s.baseUrl || '').trim();
      if (u && !/^https:\/\/[a-z0-9.-]+(:\d+)?(\/.*)?$/i.test(u) && !(process.env.HOTEL_TO_ALLOW_HTTP === '1' && /^http:\/\//.test(u))) {
        throw new BadRequestException({ code: 'HOTEL_TO_BAD_URL', message: 'Адрес API должен начинаться с https://' });
      }
      out.baseUrl = u || null;
    }
    if (s.senders !== undefined) out.senders = (Array.isArray(s.senders) ? s.senders : String(s.senders || '').split(/[,;\s]+/)).map((x: string) => String(x).trim().toLowerCase()).filter(Boolean).slice(0, 30);
    if (s.mailAccountId !== undefined) out.mailAccountId = s.mailAccountId || null;
    return out;
  }

  async createConnection(tenantId: string, dto: any) {
    const hotel = await this.hotels.findOne({ where: { id: dto?.hotelId, tenantId } });
    if (!hotel) throw new NotFoundException({ code: 'HOTEL_NOT_FOUND', message: 'Отель не найден' });
    const provider = String(dto?.provider || '') as HotelToProvider;
    if (!HOTEL_TO_PROVIDERS.includes(provider)) throw new BadRequestException({ code: 'HOTEL_TO_PROVIDER', message: 'Неизвестный источник' });
    const settings = this.cleanSettings(dto?.settings, { backDays: 3, aheadDays: 400, priceDiffPct: 2, autoConfirm: false });
    if (settings.defaultAgencyId) await this.assertAgency(tenantId, settings.defaultAgencyId);
    const c = this.connections.create({
      tenantId,
      hotelId: hotel.id,
      provider,
      name: String(dto?.name || '').trim().slice(0, 120) || { sejour: 'Sejour', excel: 'Excel', email: 'Почта ТО' }[provider],
      // письма разбирает ИИ — только ручной режим
      mode: provider !== 'email' && dto?.mode === 'auto' ? 'auto' : 'manual',
      environment: dto?.environment === 'test' ? 'test' : 'production',
      loginEnc: dto?.login ? encryptSecret(String(dto.login)) : null,
      passwordEnc: dto?.password ? encryptSecret(String(dto.password)) : null,
      externalHotelId: dto?.externalHotelId ? String(dto.externalHotelId).trim().slice(0, 80) : null,
      externalHotelName: dto?.externalHotelName ? String(dto.externalHotelName).trim().slice(0, 160) : null,
      settings,
    });
    if (provider === 'sejour' && (!c.loginEnc || !c.passwordEnc || !c.externalHotelId)) {
      throw new BadRequestException({ code: 'HOTEL_TO_CREDENTIALS', message: 'Для Sejour нужны логин, пароль и ID отеля (paximumId)' });
    }
    return this.view(await this.connections.save(c));
  }

  async updateConnection(tenantId: string, id: string, dto: any) {
    const c = await this.getConnection(tenantId, id);
    if (typeof dto?.name === 'string' && dto.name.trim()) c.name = dto.name.trim().slice(0, 120);
    if (dto?.mode !== undefined) c.mode = c.provider !== 'email' && dto.mode === 'auto' ? 'auto' : 'manual';
    if (dto?.status === 'paused' || dto?.status === 'active') {
      c.status = dto.status;
      if (dto.status === 'active') {
        c.backoffUntil = null;
        c.failCount = 0;
      }
    }
    if (dto?.login !== undefined) c.loginEnc = dto.login ? encryptSecret(String(dto.login)) : null;
    if (dto?.password) c.passwordEnc = encryptSecret(String(dto.password));
    if (dto?.externalHotelId !== undefined) c.externalHotelId = dto.externalHotelId ? String(dto.externalHotelId).trim().slice(0, 80) : null;
    if (dto?.externalHotelName !== undefined) c.externalHotelName = dto.externalHotelName ? String(dto.externalHotelName).trim().slice(0, 160) : null;
    if (dto?.environment !== undefined) c.environment = dto.environment === 'test' ? 'test' : 'production';
    if (dto?.settings !== undefined) {
      c.settings = this.cleanSettings(dto.settings, c.settings || {});
      if (c.settings.defaultAgencyId) await this.assertAgency(tenantId, c.settings.defaultAgencyId);
    }
    return this.view(await this.connections.save(c));
  }

  async removeConnection(tenantId: string, id: string) {
    const c = await this.getConnection(tenantId, id);
    // брони остаются; связи и входящие удаляются каскадом
    await this.connections.remove(c);
    return { ok: true };
  }

  private async assertAgency(tenantId: string, agencyId: string) {
    const a = await this.agencies.findOne({ where: { id: agencyId, tenantId } });
    if (!a) throw new BadRequestException({ code: 'HOTEL_TO_AGENCY', message: 'Партнёр не найден' });
    return a;
  }

  /* ============================== сопоставление ============================== */

  listMappings(tenantId: string, connectionId: string) {
    return this.mappings.find({ where: { tenantId, connectionId }, order: { kind: 'ASC', externalCode: 'ASC' } });
  }

  async saveMapping(tenantId: string, id: string, dto: any) {
    const m = await this.mappings.findOne({ where: { id, tenantId } });
    if (!m) throw new NotFoundException({ code: 'HOTEL_TO_MAPPING', message: 'Строка сопоставления не найдена' });
    const c = await this.getConnection(tenantId, m.connectionId);
    if (dto?.ignored !== undefined) m.ignored = !!dto.ignored;
    if (m.kind === 'room') {
      if (dto?.roomTypeId !== undefined) {
        if (dto.roomTypeId) {
          const rt = await this.roomTypes.findOne({ where: { id: dto.roomTypeId, tenantId } });
          if (!rt || rt.hotelId !== c.hotelId) throw new BadRequestException({ code: 'HOTEL_TO_ROOM', message: 'Тип номера другого отеля' });
        }
        m.roomTypeId = dto.roomTypeId || null;
        if (!m.roomTypeId) m.occupancyTypeId = null;
      }
      if (dto?.occupancyTypeId !== undefined) m.occupancyTypeId = dto.occupancyTypeId || null;
    }
    if (m.kind === 'board') {
      if (dto?.boardType !== undefined) {
        const b = dto.boardType ? String(dto.boardType).toUpperCase() : null;
        if (b && !HOTEL_BOARD_TYPES.includes(b as any)) throw new BadRequestException({ code: 'HOTEL_TO_BOARD', message: 'Неизвестный тип питания' });
        m.boardType = b;
      }
      if (dto?.ratePlanId !== undefined) m.ratePlanId = dto.ratePlanId || null;
    }
    if (m.kind === 'agency' && dto?.agencyId !== undefined) {
      if (dto.agencyId) await this.assertAgency(tenantId, dto.agencyId);
      m.agencyId = dto.agencyId || null;
    }
    if (m.kind === 'operator' && dto?.label !== undefined) m.label = dto.label ? String(dto.label).trim().slice(0, 120) : null;
    const saved = await this.mappings.save(m);
    // сопоставили код — ждавшие его ревизии разбираем заново
    void this.reprocess(tenantId, c.id, ['needs_mapping']).catch((e) => this.log.warn(`reprocess ${c.id}: ${(e as Error).message}`));
    return saved;
  }

  private async touchMappings(c: HotelToConnection, rev: HotelToRevision) {
    const want: Array<[HotelToMappingKind, string | null | undefined, string | null | undefined]> = [
      ['room', rev.roomCode, rev.roomName],
      ['board', rev.boardCode, rev.boardName],
      ['agency', rev.agencyCode, rev.agencyName],
      ['operator', rev.operatorCode, rev.operatorName],
    ];
    const out: Partial<Record<HotelToMappingKind, HotelToMapping>> = {};
    for (const [kind, code, name] of want) {
      const ext = String(code || '').trim().slice(0, 160);
      if (!ext) continue;
      let m = await this.mappings.findOne({ where: { connectionId: c.id, kind, externalCode: ext } });
      if (!m) {
        try {
          m = await this.mappings.save(this.mappings.create({ tenantId: c.tenantId, connectionId: c.id, kind, externalCode: ext, externalName: name ? String(name).slice(0, 255) : null, seenCount: 1 }));
        } catch {
          m = await this.mappings.findOne({ where: { connectionId: c.id, kind, externalCode: ext } });
        }
      } else {
        m.seenCount += 1;
        if (!m.externalName && name) m.externalName = String(name).slice(0, 255);
        await this.mappings.save(m);
      }
      if (m) out[kind] = m;
    }
    return out;
  }

  /* ============================== входящие ============================== */

  async listInbox(tenantId: string, q: { hotelId?: string; connectionId?: string; state?: string; search?: string; page?: number }) {
    const qb = this.inbox.createQueryBuilder('i').where('i.tenantId = :tenantId', { tenantId });
    if (q.hotelId) qb.andWhere('i.hotelId = :hotelId', { hotelId: q.hotelId });
    if (q.connectionId) qb.andWhere('i.connectionId = :cid', { cid: q.connectionId });
    const states = String(q.state || '').split(',').filter(Boolean);
    if (states.length) qb.andWhere('i.state IN (:...states)', { states });
    if (q.search) qb.andWhere(`(i.voucherNo ILIKE :s OR i.externalAgency ILIKE :s OR i.normalized::text ILIKE :s)`, { s: `%${String(q.search).trim()}%` });
    const page = Math.max(1, q.page || 1);
    const [rows, total] = await qb.orderBy('i.receivedAt', 'DESC').skip((page - 1) * 50).take(50).getManyAndCount();
    const counts = await this.inbox
      .createQueryBuilder('i')
      .select('i.state', 'state')
      .addSelect('COUNT(*)::int', 'n')
      .where('i.tenantId = :tenantId', { tenantId })
      .andWhere(q.hotelId ? 'i.hotelId = :hotelId' : '1=1', { hotelId: q.hotelId })
      .andWhere(q.connectionId ? 'i.connectionId = :cid' : '1=1', { cid: q.connectionId })
      .groupBy('i.state')
      .getRawMany<{ state: string; n: number }>();
    const resIds = [...new Set(rows.map((r) => r.reservationId).filter((x): x is string => !!x))];
    const res = resIds.length ? await this.reservationsRepo.find({ where: { tenantId, id: In(resIds) }, select: ['id', 'guestName', 'status', 'checkIn', 'checkOut', 'total', 'roomUnitId'] }) : [];
    return {
      total,
      page,
      counts: Object.fromEntries(counts.map((c) => [c.state, Number(c.n)])),
      rows: rows.map(({ payloadRaw: _raw, ...r }) => ({ ...r, reservation: res.find((x) => x.id === r.reservationId) || null })),
    };
  }

  async inboxItem(tenantId: string, id: string) {
    const row = await this.inbox.findOne({ where: { id, tenantId } });
    if (!row) throw new NotFoundException({ code: 'HOTEL_TO_INBOX', message: 'Запись не найдена' });
    return row;
  }

  /** Сводка для меню: сколько ждёт человека */
  async counters(tenantId: string) {
    const n = await this.inbox.count({ where: { tenantId, state: In(['pending', 'needs_mapping', 'needs_decision', 'failed']) } });
    return { waiting: n };
  }

  /**
   * Приём ревизий от источника. Сначала сохраняем как есть, потом разбираем. Та же ревизия повторно — ничего не
   * меняет (только повторное «получено»). Возвращает ревизии, которые можно подтвердить источнику как полученные.
   */
  async ingest(c: HotelToConnection, items: Array<{ rev: HotelToRevision; raw: unknown; sourceRef?: string | null; fromAi?: boolean }>, actor: string | null = null) {
    const result = { received: items.length, created: 0, duplicates: 0, applied: 0, waiting: 0, failed: 0, ackable: [] as HotelToRevision[], inboxIds: [] as string[] };
    for (const it of items) {
      const rev = it.rev;
      const hash = revisionHash(rev);
      // дубль — только если совпадает с ПОСЛЕДНЕЙ ревизией строки (то же содержимое после отмены — уже новое событие)
      const last = await this.inbox.findOne({ where: { connectionId: c.id, externalKey: rev.externalKey }, order: { receivedAt: 'DESC' } });
      const same = last && last.hash === hash ? last : null;
      if (same) {
        result.duplicates++;
        if (same.state === 'applied' || same.state === 'ignored') result.ackable.push(rev);
        continue;
      }
      // ждавшие ревизии той же строки заменяются новой
      await this.inbox.update(
        { connectionId: c.id, externalKey: rev.externalKey, state: In(['pending', 'needs_mapping', 'needs_decision', 'failed']) as any },
        { state: 'ignored', error: 'Заменена более новой ревизией' },
      );
      const row = await this.inbox.save(
        this.inbox.create({
          tenantId: c.tenantId,
          hotelId: c.hotelId,
          connectionId: c.id,
          externalKey: rev.externalKey.slice(0, 160),
          voucherNo: rev.voucherNo ? rev.voucherNo.slice(0, 120) : null,
          externalAgency: (rev.agencyName || rev.agencyCode || null)?.slice(0, 255) ?? null,
          externalOperator: (rev.operatorName || rev.operatorCode || null)?.slice(0, 255) ?? null,
          kind: rev.kind,
          payloadRaw: it.raw ?? null,
          normalized: rev,
          hash,
          state: 'pending',
          flags: it.fromAi ? [{ code: 'from_ai' }] : [],
          sourceRef: it.sourceRef ? String(it.sourceRef).slice(0, 255) : null,
        }),
      );
      result.created++;
      result.inboxIds.push(row.id);
      const done = await this.process(c, row, { actor, apply: c.mode === 'auto' && !it.fromAi && c.provider !== 'email' });
      if (done.state === 'applied') {
        result.applied++;
        result.ackable.push(rev);
      } else if (done.state === 'failed') result.failed++;
      else result.waiting++;
    }
    return result;
  }

  /** Разбор одной ревизии: сопоставление → проверки → (авто) применение */
  /** apply — применить сразу (режим «авто» или «Принять»); иначе сопоставленная и безопасная ревизия ждёт «Принять» */
  private async process(c: HotelToConnection, row: HotelToInbox, opts: { actor: string | null; apply: boolean; force?: boolean; linkTo?: string | null }) {
    try {
      const ev = await this.evaluate(c, row, opts.linkTo ?? null);
      row.blockers = ev.blockers;
      row.flags = [...(row.flags || []).filter((f) => f.code === 'from_ai'), ...ev.flags];
      row.diff = ev.diff;
      row.ourAmount = ev.ourAmount !== null ? String(ev.ourAmount) : null;
      row.error = null;
      if (ev.plan.reservation) row.reservationId = ev.plan.reservation.id;
      const mapping = ev.blockers.some((b) => b.code.startsWith('unmapped_') || b.code === 'bad_data');
      const decision = ev.blockers.filter((b) => DECISION_CODES.has(b.code));
      if (mapping) {
        row.state = ev.blockers.some((b) => b.code === 'bad_data') ? 'failed' : 'needs_mapping';
        return this.inbox.save(row);
      }
      if (ev.plan.kind === 'noop') {
        row.state = 'applied';
        row.appliedAt = new Date();
        row.appliedBy = opts.actor || 'auto';
        await this.inbox.save(row);
        await this.touchLink(c, row, ev.plan.reservation);
        return row;
      }
      const forced = opts.force && decision.every((b) => FORCEABLE.has(b.code));
      if (decision.length && !forced) {
        row.state = 'needs_decision';
        return this.inbox.save(row);
      }
      if (!opts.apply) {
        row.state = 'pending';
        return this.inbox.save(row);
      }
      await this.apply(c, row, ev.plan, { actor: opts.actor, allowClosed: !!forced && decision.some((b) => b.code === 'closed_days') });
      return row;
    } catch (e: any) {
      row.state = 'failed';
      row.error = String(e?.response?.message || e?.message || e).slice(0, 1000);
      this.log.warn(`TO inbox ${row.id}: ${row.error}`);
      return this.inbox.save(row);
    }
  }

  private async evaluate(c: HotelToConnection, row: HotelToInbox, linkTo: string | null) {
    const rev = row.normalized;
    const blockers: HotelToBlocker[] = [];
    const flags: HotelToFlag[] = [];
    const plan: HotelToPlan = { kind: 'noop', reservation: null, roomTypeId: null, occupancyTypeId: null, boardType: null, ratePlanId: null, agencyId: null, operatorName: rev.operatorName || null, contractId: null };
    const hotel = await this.hotels.findOne({ where: { id: c.hotelId, tenantId: c.tenantId } });
    if (!hotel) throw new Error('отель не найден');

    if (!ISO.test(rev.checkIn) || !ISO.test(rev.checkOut) || rev.checkOut <= rev.checkIn) blockers.push({ code: 'bad_data', value: 'dates' });
    if (rev.nights && ISO.test(rev.checkIn) && ISO.test(rev.checkOut) && nightsBetween(rev.checkIn, rev.checkOut) !== rev.nights) flags.push({ code: 'nights_mismatch', value: rev.nights });
    if ((row.flags || []).some((f) => f.code === 'from_ai')) {
      const problems = aiChecks(rev);
      if (problems.length) blockers.push({ code: 'ai_check', value: problems.join('; ') });
    }

    // сопоставление кодов (строки «не сопоставлено» появляются сами)
    const maps = await this.touchMappings(c, rev);
    if (rev.kind !== 'cancel') {
      const room = maps.room;
      if (!room || (!room.roomTypeId && !room.ignored)) blockers.push({ code: 'unmapped_room', value: rev.roomName || rev.roomCode });
      else if (room.roomTypeId) {
        plan.roomTypeId = room.roomTypeId;
        plan.occupancyTypeId = room.occupancyTypeId;
      } else blockers.push({ code: 'unmapped_room', value: rev.roomName || rev.roomCode });
      const board = maps.board;
      if (board && !board.ignored && !board.boardType) blockers.push({ code: 'unmapped_board', value: rev.boardName || rev.boardCode });
      if (board?.boardType) {
        plan.boardType = board.boardType;
        plan.ratePlanId = board.ratePlanId;
      }
    }
    const agencyMap = maps.agency;
    plan.agencyId = agencyMap?.agencyId || (!rev.agencyCode ? c.settings?.defaultAgencyId || null : null) || (agencyMap?.ignored ? c.settings?.defaultAgencyId || null : null);
    if (!plan.agencyId) blockers.push({ code: 'unmapped_agency', value: rev.agencyName || rev.agencyCode || '—' });
    if (maps.operator?.label) plan.operatorName = maps.operator.label;
    if (maps.operator?.ignored) plan.operatorName = null;

    // поиск брони: по ссылке → по выбранной вручную → по (партнёр + ваучер) среди не связанных
    const link = await this.links.findOne({ where: { connectionId: c.id, externalKey: row.externalKey } });
    let existing = link ? await this.reservationsRepo.findOne({ where: { id: link.reservationId, tenantId: c.tenantId } }) : null;
    if (!existing && linkTo) {
      existing = await this.reservationsRepo.findOne({ where: { id: linkTo, tenantId: c.tenantId, hotelId: c.hotelId } });
      if (!existing) throw new BadRequestException({ code: 'HOTEL_TO_LINK_TARGET', message: 'Бронь для связи не найдена' });
    }
    if (!existing && rev.voucherNo) {
      const cands = await this.reservationsRepo.find({ where: { tenantId: c.tenantId, hotelId: c.hotelId, voucherNo: rev.voucherNo }, order: { createdAt: 'ASC' }, take: 20 });
      const linked = cands.length ? new Set((await this.links.find({ where: { tenantId: c.tenantId, reservationId: In(cands.map((r) => r.id)) }, select: ['reservationId'] })).map((l) => l.reservationId)) : new Set<string>();
      const usable = cands.filter((r) => !linked.has(r.id) && (!plan.agencyId || !r.agencyId || r.agencyId === plan.agencyId));
      if (usable.length) {
        blockers.push({ code: 'manual_match', value: rev.voucherNo, candidates: usable.map((r) => ({ id: r.id, guestName: r.guestName, checkIn: r.checkIn, checkOut: r.checkOut, status: r.status })) });
      }
    }
    plan.reservation = existing;

    // отмена
    if (rev.kind === 'cancel') {
      if (!existing) {
        if (!blockers.some((b) => b.code === 'manual_match')) blockers.push({ code: 'not_found', value: rev.voucherNo });
        return { blockers: blockers.filter((b) => !b.code.startsWith('unmapped_')), flags, plan, diff: null, ourAmount: null };
      }
      if (existing.status === 'cancelled' || existing.status === 'no_show') {
        plan.kind = 'noop';
        return { blockers: [], flags, plan, diff: null, ourAmount: null };
      }
      if (existing.status === 'checked_in' || existing.status === 'checked_out') blockers.push({ code: 'cancel_in_house', value: existing.status });
      // отмена не зависит от сопоставления кодов
      plan.kind = 'cancel';
      return { blockers: blockers.filter((b) => !b.code.startsWith('unmapped_')), flags, plan, diff: { status: [existing.status, 'cancelled'] as [unknown, unknown] }, ourAmount: null };
    }

    if (blockers.some((b) => b.code.startsWith('unmapped_') || b.code === 'bad_data')) return { blockers, flags, plan, diff: null, ourAmount: null };

    // контракт партнёра — по нему и цена
    const contract = await this.contracts.resolveForReservation(c.tenantId, { agencyId: plan.agencyId!, hotelId: c.hotelId, checkIn: rev.checkIn, guestCountry: rev.guests[0]?.nationality || null }).catch(() => null);
    plan.contractId = contract?.id ?? null;

    const lastAudit = hotel.lastAuditDate || null;
    if (existing) {
      plan.kind = 'update';
      if (existing.status === 'cancelled' || existing.status === 'no_show') blockers.push({ code: 'resurrect', value: existing.status });
      const datesChanged = existing.checkIn !== rev.checkIn || existing.checkOut !== rev.checkOut;
      const roomChanged = existing.roomTypeId !== plan.roomTypeId;
      if ((existing.status === 'checked_in' || existing.status === 'checked_out') && (datesChanged || roomChanged)) blockers.push({ code: 'in_house_change', value: existing.status });
      if (lastAudit && (datesChanged || roomChanged) && (existing.checkIn <= lastAudit || rev.checkIn <= lastAudit)) blockers.push({ code: 'closed_days', value: lastAudit });
      if ((datesChanged || roomChanged) && ACTIVE.includes(existing.status)) {
        const a = await this.availability.checkAvailability({ tenantId: c.tenantId, roomTypeId: plan.roomTypeId!, checkIn: rev.checkIn, checkOut: rev.checkOut, excludeReservationId: existing.id, contractId: plan.contractId });
        if (!a.ok) {
          if (rev.quotaType === 'guarantee') flags.push({ code: 'overbooking_guarantee', value: a.reason || null });
          else blockers.push({ code: 'no_availability', value: a.reason || null });
        }
      }
    } else {
      plan.kind = 'create';
      if (lastAudit && rev.checkIn <= lastAudit) blockers.push({ code: 'closed_days', value: lastAudit });
      const a = await this.availability.checkAvailability({ tenantId: c.tenantId, roomTypeId: plan.roomTypeId!, checkIn: rev.checkIn, checkOut: rev.checkOut, contractId: plan.contractId });
      if (!a.ok) {
        if (rev.quotaType === 'guarantee') flags.push({ code: 'overbooking_guarantee', value: a.reason || null });
        else blockers.push({ code: 'no_availability', value: a.reason || null });
      }
    }

    // наша цена по контракту / прайсу и сравнение с ценой ТО
    let ourAmount: number | null = null;
    try {
      const q = await this.reservations.quote(c.tenantId, {
        roomTypeId: plan.roomTypeId!,
        occupancyTypeId: plan.occupancyTypeId,
        checkIn: rev.checkIn,
        checkOut: rev.checkOut,
        guestCountry: rev.guests[0]?.nationality || null,
        contractId: plan.contractId,
        adults: rev.adults,
        childAges: rev.childAges,
        ratePlanId: plan.ratePlanId,
        useDefaultRatePlan: !plan.contractId,
        promotions: 'none',
      } as any);
      ourAmount = q.total > 0 ? round2(q.total) : null;
    } catch {
      ourAmount = null;
    }
    const cur = (hotel.currency || 'EUR').toUpperCase();
    if (ourAmount && rev.price && rev.price > 0 && (!rev.currency || rev.currency === cur)) {
      const pct = (Math.abs(rev.price - ourAmount) / ourAmount) * 100;
      if (pct > (c.settings?.priceDiffPct ?? 2)) flags.push({ code: 'price_diff', value: round2(pct) });
    }

    const diff = existing ? this.diffOf(existing, rev, plan) : null;
    if (existing && diff && !Object.keys(diff).length && !blockers.length) plan.kind = 'noop';
    return { blockers, flags, plan, diff, ourAmount };
  }

  private diffOf(r: HotelReservation, rev: HotelToRevision, plan: HotelToPlan) {
    const d: Record<string, [unknown, unknown]> = {};
    const put = (k: string, a: unknown, b: unknown) => {
      if (JSON.stringify(a ?? null) !== JSON.stringify(b ?? null)) d[k] = [a ?? null, b ?? null];
    };
    put('checkIn', r.checkIn, rev.checkIn);
    put('checkOut', r.checkOut, rev.checkOut);
    put('roomTypeId', r.roomTypeId, plan.roomTypeId);
    if (plan.boardType) put('boardType', r.boardType, plan.boardType);
    put('adults', Math.max(1, (r.pax || 1) - (r.childAges?.length || r.children || 0)), rev.adults);
    put('childAges', r.childAges || [], rev.childAges);
    put('guests', (r.guests || []).map((g) => g.fullName), rev.guests.map((g) => g.fullName));
    const status = rev.status === 'ok' ? 'confirmed' : 'pending';
    if (r.status === 'pending' || r.status === 'confirmed' || r.status === 'cancelled') put('status', r.status, status);
    put('operatorNote', r.operatorNote, rev.note || null);
    if (rev.price !== null && rev.price !== undefined) put('externalAmount', r.externalAmount !== null ? toNum(r.externalAmount) : null, rev.price);
    return d;
  }

  /** Гости ТО поверх гостей брони: тот же гость (по имени) сохраняет документы, профиль и отметку KBS; новый — с нуля */
  private mergeGuests(prev: HotelReservationGuest[], rev: HotelToRevision): HotelReservationGuest[] {
    const pool = [...(prev || [])];
    return rev.guests.map((g: HotelToGuest) => {
      const i = pool.findIndex((p) => normName(p.fullName || '') === normName(g.fullName));
      const flight = [g.arrivalFlight && `Прилёт: ${g.arrivalFlight}${g.arrivalTime ? ` ${g.arrivalTime}` : ''}`, g.departureFlight && `Вылет: ${g.departureFlight}${g.departureTime ? ` ${g.departureTime}` : ''}`].filter(Boolean).join(' · ') || null;
      const age = g.birthDate ? null : g.age ?? null;
      if (i >= 0) {
        const p = pool.splice(i, 1)[0];
        return {
          ...p,
          fullName: g.fullName,
          ...(g.birthDate && !p.birthDate ? { birthDate: g.birthDate } : {}),
          ...(g.nationality && !p.nationalityCode ? { nationalityCode: g.nationality, citizenship: p.citizenship || g.nationality } : {}),
          ...(g.passportNumber && !p.passportNumber ? { passportNumber: g.passportNumber } : {}),
          note: flight || p.note,
        };
      }
      return {
        id: randomUUID(),
        fullName: g.fullName,
        citizenship: g.nationality || '',
        passportNumber: g.passportNumber || '',
        passportExpiry: '',
        age: age !== null ? String(age) : '',
        note: flight,
        ...(g.birthDate ? { birthDate: g.birthDate } : {}),
        nationalityCode: g.nationality || null,
        kbsReportedAt: null,
      };
    });
  }

  private label(c: HotelToConnection, rev: HotelToRevision) {
    return [{ sejour: 'Sejour', excel: 'Excel', email: 'Письмо' }[c.provider], rev.agencyName || null, rev.operatorName && rev.operatorName !== rev.agencyName ? rev.operatorName : null].filter(Boolean).join(' · ');
  }

  private async apply(c: HotelToConnection, row: HotelToInbox, plan: HotelToPlan, opts: { actor: string | null; allowClosed: boolean }) {
    const rev = row.normalized;
    const actor = opts.actor && opts.actor !== 'auto' ? opts.actor : null;
    const src = this.label(c, rev);
    let reservation: HotelReservation | null = plan.reservation;

    if (plan.kind === 'cancel') {
      const r = plan.reservation!;
      if (r.status === 'checked_in' || r.status === 'checked_out') throw new BadRequestException({ code: 'HOTEL_TO_CANCEL_IN_HOUSE', message: 'Гость уже заселён — отмену туроператора решите вручную' });
      await this.reservations.cancel(c.tenantId, r.id, { reason: 'partner', note: `Отмена туроператором (${src})` }, actor);
      void this.audit(c.tenantId, r, `Отменено туроператором (${src})`, actor);
      void this.trigger(c.tenantId, TriggerEvent.HOTEL_TO_BOOKING_CANCELLED, r.id, rev, src);
    } else if (plan.kind === 'create') {
      const guests = this.mergeGuests([], rev);
      const dto: any = {
        hotelId: c.hotelId,
        roomTypeId: plan.roomTypeId,
        occupancyTypeId: plan.occupancyTypeId || null,
        agencyId: plan.agencyId,
        ...(plan.contractId ? { contractId: plan.contractId } : {}),
        guestName: rev.guests[0]?.fullName || `${rev.agencyName || 'ТО'} ${rev.voucherNo}`,
        guestCountry: rev.guests[0]?.nationality || null,
        checkIn: rev.checkIn,
        checkOut: rev.checkOut,
        adults: rev.adults,
        childAges: rev.childAges,
        guests,
        boardType: plan.boardType,
        ratePlanId: plan.ratePlanId,
        priceMode: 'auto',
        status: rev.status === 'ok' ? 'confirmed' : 'pending',
        ...(rev.status !== 'ok' && rev.optionUntil ? { optionUntil: rev.optionUntil } : {}),
        source: 'tour_operator',
        voucherNo: rev.voucherNo,
        externalAmount: rev.price ?? null,
        externalCurrency: rev.currency || null,
        operatorName: plan.operatorName,
        operatorNote: rev.note || null,
        isComplimentary: false,
      };
      reservation = await this.reservations.create(c.tenantId, dto, actor, { skipValidation: true });
      if (!reservation) throw new Error('бронь не создана');
      try {
        await this.links.save(this.links.create({ tenantId: c.tenantId, connectionId: c.id, externalKey: row.externalKey, reservationId: reservation.id, lastHash: row.hash, lastExternalStatus: rev.kind, lastInboxId: row.id }));
      } catch (e) {
        // строку уже связали параллельно — вторую бронь не оставляем
        await this.reservationsRepo.delete({ id: reservation.id, tenantId: c.tenantId });
        throw e;
      }
      void this.audit(c.tenantId, reservation, `Создано туроператором (${src})`, actor);
      void this.trigger(c.tenantId, TriggerEvent.HOTEL_TO_BOOKING_RECEIVED, reservation.id, rev, src);
    } else if (plan.kind === 'update') {
      const r = plan.reservation!;
      const datesChanged = r.checkIn !== rev.checkIn || r.checkOut !== rev.checkOut || r.roomTypeId !== plan.roomTypeId;
      const dto: any = {
        roomTypeId: plan.roomTypeId,
        ...(plan.occupancyTypeId ? { occupancyTypeId: plan.occupancyTypeId } : {}),
        checkIn: rev.checkIn,
        checkOut: rev.checkOut,
        adults: rev.adults,
        childAges: rev.childAges,
        guests: this.mergeGuests(r.guests || [], rev),
        guestName: rev.guests[0]?.fullName || r.guestName,
        ...(plan.boardType ? { boardType: plan.boardType } : {}),
        operatorName: plan.operatorName,
        operatorNote: rev.note || null,
        externalAmount: rev.price ?? null,
        externalCurrency: rev.currency || null,
        voucherNo: rev.voucherNo || r.voucherNo,
        priceMode: 'auto',
      };
      if (!r.agencyId && plan.agencyId) dto.agencyId = plan.agencyId;
      if (r.status === 'pending' || r.status === 'confirmed') dto.status = rev.status === 'ok' ? 'confirmed' : 'pending';
      if (r.status === 'cancelled' || r.status === 'no_show') dto.status = rev.status === 'ok' ? 'confirmed' : 'pending';
      // номер комнаты (поле отеля) сохраняем, если он свободен на новые даты, иначе снимаем с пометкой
      if (datesChanged && r.roomUnitId) {
        const busy = r.roomTypeId !== plan.roomTypeId || (await this.unitBusy(c.tenantId, r.roomUnitId, r.id, rev.checkIn, rev.checkOut));
        if (busy && r.status !== 'checked_in') {
          dto.roomUnitId = null;
          row.flags = [...(row.flags || []), { code: 'unit_released', value: r.roomUnitId }];
        }
      }
      reservation = await this.reservations.update(c.tenantId, r.id, dto, actor, { skipValidation: true, allowClosed: opts.allowClosed });
      await this.touchLink(c, row, reservation);
      void this.audit(c.tenantId, reservation, `Изменено туроператором (${src})`, actor, row.diff);
    }

    row.state = 'applied';
    row.reservationId = reservation?.id ?? row.reservationId;
    row.appliedAt = new Date();
    row.appliedBy = opts.actor || 'auto';
    await this.inbox.save(row);

    if (plan.kind === 'create' && c.settings?.autoConfirm && reservation) {
      await this.confirmToOperator(c.tenantId, reservation.id, { answer: 'confirm' }, opts.actor).catch((e) => this.log.warn(`auto-confirm ${reservation!.id}: ${(e as Error).message}`));
    }
    return row;
  }

  private async unitBusy(tenantId: string, unitId: string, selfId: string, from: string, to: string) {
    const n = await this.reservationsRepo
      .createQueryBuilder('r')
      .where('r.tenantId = :tenantId AND r.roomUnitId = :unitId AND r.id <> :selfId', { tenantId, unitId, selfId })
      .andWhere(`r.status IN ('confirmed','pending','checked_in')`)
      .andWhere('r.checkIn < :to AND r.checkOut > :from', { from, to })
      .getCount();
    return n > 0;
  }

  private async touchLink(c: HotelToConnection, row: HotelToInbox, reservation: HotelReservation | null) {
    if (!reservation) return;
    const link = await this.links.findOne({ where: { connectionId: c.id, externalKey: row.externalKey } });
    if (link) {
      link.lastHash = row.hash;
      link.lastExternalStatus = row.kind;
      link.lastInboxId = row.id;
      await this.links.save(link);
    } else {
      await this.links.save(this.links.create({ tenantId: c.tenantId, connectionId: c.id, externalKey: row.externalKey, reservationId: reservation.id, lastHash: row.hash, lastExternalStatus: row.kind, lastInboxId: row.id }));
    }
  }

  private async audit(tenantId: string, r: HotelReservation, summary: string, actor: string | null, diff?: Record<string, [unknown, unknown]> | null) {
    try {
      await this.auditLog.log({
        tenantId,
        entityType: 'hotel_reservation',
        entityId: r.id,
        entityLabel: r.guestName,
        action: 'update',
        summary,
        actorUserId: actor,
        ...(diff && Object.keys(diff).length
          ? { changes: Object.entries(diff).map(([field, [from, to]]) => ({ field, oldValue: from === null ? null : typeof from === 'string' ? from : JSON.stringify(from), newValue: to === null ? null : typeof to === 'string' ? to : JSON.stringify(to) })) }
          : {}),
      });
    } catch (e) {
      this.log.warn(`audit ${r.id}: ${(e as Error).message}`);
    }
  }

  private async trigger(tenantId: string, ev: TriggerEvent, reservationId: string, rev: HotelToRevision, source: string) {
    try {
      await this.automations.triggerAutomation(tenantId, ev, {
        entityType: 'hotel_reservation',
        entityId: reservationId,
        voucher_no: rev.voucherNo,
        tour_operator: rev.operatorName || rev.agencyName || '',
        source,
        check_in: rev.checkIn,
        check_out: rev.checkOut,
        guest_name: rev.guests[0]?.fullName || '',
      });
    } catch (e) {
      this.log.warn(`automation ${ev}: ${(e as Error).message}`);
    }
  }

  /* ============================== действия во «Входящих» ============================== */

  /** «Принять» (force — «Принять всё равно» для решений, которые сотрудник берёт на себя) */
  async accept(tenantId: string, id: string, actor: string | null, force = false) {
    const row = await this.inboxItem(tenantId, id);
    if (row.state === 'applied' || row.state === 'ignored') throw new BadRequestException({ code: 'HOTEL_TO_DONE', message: 'Ревизия уже обработана' });
    const c = await this.getConnection(tenantId, row.connectionId);
    return this.withLock(c.id, async () => {
      const done = await this.process(c, row, { actor: actor || 'user', apply: true, force });
      if (done.state === 'applied') await this.ackRows(c, [done]);
      return done;
    });
  }

  async acceptMany(tenantId: string, ids: string[], actor: string | null) {
    const out = { applied: 0, waiting: 0, failed: 0 };
    for (const id of (ids || []).slice(0, 200)) {
      try {
        const r = await this.accept(tenantId, id, actor, false);
        if (r.state === 'applied') out.applied++;
        else if (r.state === 'failed') out.failed++;
        else out.waiting++;
      } catch {
        out.failed++;
      }
    }
    return out;
  }

  /** «Связать с бронью…»: ручная бронь с тем же ваучером становится бронью этой строки ТО, дальше изменения идут в неё */
  async linkTo(tenantId: string, id: string, reservationId: string, actor: string | null) {
    const row = await this.inboxItem(tenantId, id);
    const c = await this.getConnection(tenantId, row.connectionId);
    const r = await this.reservationsRepo.findOne({ where: { id: reservationId, tenantId, hotelId: c.hotelId } });
    if (!r) throw new NotFoundException({ code: 'HOTEL_TO_LINK_TARGET', message: 'Бронь не найдена' });
    const taken = await this.links.findOne({ where: { tenantId, reservationId } });
    if (taken && !(taken.connectionId === c.id && taken.externalKey === row.externalKey)) throw new BadRequestException({ code: 'HOTEL_TO_LINK_TAKEN', message: 'Эта бронь уже связана с другой строкой туроператора' });
    return this.withLock(c.id, async () => {
      if (!taken) await this.links.save(this.links.create({ tenantId, connectionId: c.id, externalKey: row.externalKey, reservationId: r.id, lastHash: null, lastExternalStatus: null, lastInboxId: row.id }));
      if (r.source !== 'tour_operator') await this.reservationsRepo.update({ id: r.id, tenantId }, { source: 'tour_operator' as any });
      const done = await this.process(c, row, { actor: actor || 'user', apply: true });
      if (done.state === 'applied') await this.ackRows(c, [done]);
      return done;
    });
  }

  async ignore(tenantId: string, id: string, actor: string | null) {
    const row = await this.inboxItem(tenantId, id);
    if (row.state === 'applied') throw new BadRequestException({ code: 'HOTEL_TO_DONE', message: 'Ревизия уже применена' });
    const c = await this.getConnection(tenantId, row.connectionId);
    row.state = 'ignored';
    row.appliedBy = actor || 'user';
    row.appliedAt = new Date();
    await this.inbox.save(row);
    await this.ackRows(c, [row]);
    return row;
  }

  /** «Повторить»: разобрать заново (после сопоставления, правки брони, освобождения мест) */
  async retry(tenantId: string, id: string, actor: string | null) {
    const row = await this.inboxItem(tenantId, id);
    if (row.state === 'applied' || row.state === 'ignored') throw new BadRequestException({ code: 'HOTEL_TO_DONE', message: 'Ревизия уже обработана' });
    const c = await this.getConnection(tenantId, row.connectionId);
    return this.withLock(c.id, async () => {
      const done = await this.process(c, row, { actor, apply: c.mode === 'auto' && !(row.flags || []).some((f) => f.code === 'from_ai') });
      if (done.state === 'applied') await this.ackRows(c, [done]);
      return done;
    });
  }

  private async reprocess(tenantId: string, connectionId: string, states: HotelToInboxState[]) {
    const c = await this.getConnection(tenantId, connectionId);
    return this.withLock(c.id, async () => {
      const rows = await this.inbox.find({ where: { tenantId, connectionId, state: In(states) }, order: { receivedAt: 'ASC' }, take: 500 });
      for (const row of rows) {
        const done = await this.process(c, row, { actor: null, apply: c.mode === 'auto' && !(row.flags || []).some((f) => f.code === 'from_ai') });
        if (done.state === 'applied') await this.ackRows(c, [done]);
      }
      return rows.length;
    });
  }

  /* ============================== «получено» и подтверждение ТО ============================== */

  private client(c: HotelToConnection) {
    const user = decryptSecret(c.loginEnc);
    const pass = decryptSecret(c.passwordEnc);
    if (!user || !pass) throw new BadRequestException({ code: 'HOTEL_TO_CREDENTIALS', message: 'Нет логина или пароля подключения' });
    return new SejourClient(c.settings?.baseUrl || SEJOUR_STAGE_URL, user, pass);
  }

  /** «Получено» источнику — только после записи брони (или осознанного «Игнорировать»). Сбой не откатывает бронь. */
  private async ackRows(c: HotelToConnection, rows: HotelToInbox[]) {
    if (c.provider !== 'sejour') {
      await this.inbox.update({ id: In(rows.map((r) => r.id)) }, { ackedAt: new Date() });
      return;
    }
    await this.ackRevisions(c, rows.map((r) => r.normalized), rows.map((r) => r.id));
  }

  private async ackRevisions(c: HotelToConnection, revs: HotelToRevision[], inboxIds: string[] = []) {
    if (c.provider !== 'sejour' || !revs.length) return;
    const byService = new Map<string, string[]>();
    for (const r of revs) {
      const s = r.ackRef?.serviceId, l = r.ackRef?.logId;
      if (s && l) byService.set(s, [...(byService.get(s) || []), l]);
    }
    try {
      const cl = this.client(c);
      for (const [serviceId, logIds] of byService) await cl.ack(serviceId, [...new Set(logIds)]);
      if (inboxIds.length) await this.inbox.update({ id: In(inboxIds) }, { ackedAt: new Date() });
    } catch (e) {
      this.log.warn(`TO ack ${c.id}: ${(e as Error).message}`);
    }
  }

  /** Ответ ТО: подтвердить бронь (наш номер брони уходит в подтверждение) или отказать с причиной */
  async confirmToOperator(tenantId: string, reservationId: string, dto: { answer: 'confirm' | 'refuse'; note?: string | null; reasonId?: string | null }, _actor: string | null) {
    const link = await this.links.findOne({ where: { tenantId, reservationId }, order: { updatedAt: 'DESC' } });
    if (!link) throw new NotFoundException({ code: 'HOTEL_TO_NO_LINK', message: 'Бронь не связана с туроператором' });
    const answer = dto.answer === 'refuse' ? 'refuse' : 'confirm';
    if (answer === 'refuse' && !String(dto.note || '').trim() && !dto.reasonId) throw new BadRequestException({ code: 'HOTEL_TO_REFUSE_REASON', message: 'Укажите причину отказа' });
    const c = await this.getConnection(tenantId, link.connectionId);
    const r = await this.reservationsRepo.findOne({ where: { id: reservationId, tenantId } });
    if (c.provider === 'sejour') {
      const last = link.lastInboxId ? await this.inbox.findOne({ where: { id: link.lastInboxId } }) : null;
      await this.client(c).confirm({
        serviceId: last?.normalized.ackRef?.serviceId || '',
        keyField: link.externalKey,
        answer: answer === 'confirm' ? 'E' : 'H',
        comment: dto.note || null,
        reasonId: dto.reasonId || null,
        confirmationNo: r?.bookingCode || r?.id.slice(0, 8).toUpperCase() || null,
      });
    }
    // Excel / письма: ответ ТО уходит вне системы — отмечаем, что он дан
    link.confirmationStatus = answer === 'confirm' ? 'confirmed' : 'refused';
    link.confirmationNote = dto.note ? String(dto.note).slice(0, 500) : null;
    link.confirmationSentAt = new Date();
    await this.links.save(link);
    if (r) void this.audit(tenantId, r, answer === 'confirm' ? 'Бронь подтверждена туроператору' : 'Туроператору отправлен отказ', _actor);
    return link;
  }

  /** Блок «Туроператор» в карточке брони */
  async reservationInfo(tenantId: string, reservationId: string) {
    const links = await this.links.find({ where: { tenantId, reservationId } });
    if (!links.length) return null;
    const link = links[0];
    const c = await this.connections.findOne({ where: { id: link.connectionId, tenantId } });
    const history = await this.inbox.find({ where: { tenantId, reservationId }, order: { receivedAt: 'DESC' }, take: 20, select: ['id', 'kind', 'state', 'receivedAt', 'appliedAt', 'appliedBy', 'flags', 'diff', 'ourAmount'] as any });
    return {
      connection: c ? { id: c.id, name: c.name, provider: c.provider } : null,
      externalKey: link.externalKey,
      confirmationStatus: link.confirmationStatus,
      confirmationNote: link.confirmationNote,
      confirmationSentAt: link.confirmationSentAt,
      canConfirmRemote: c?.provider === 'sejour',
      history,
    };
  }

  /* ============================== Sejour: загрузка ============================== */

  async testConnection(tenantId: string, id: string) {
    const c = await this.getConnection(tenantId, id);
    if (c.provider !== 'sejour') return { ok: true, provider: c.provider };
    try {
      const cl = this.client(c);
      await cl.login();
      const agencies = await cl.agencies();
      return { ok: true, agencies: (agencies || []).map((a) => ({ id: a.Id, name: a.Name })) };
    } catch (e) {
      return { ok: false, error: (e as Error).message, auth: e instanceof SejourError && e.auth };
    }
  }

  async pull(tenantId: string, id: string, actor: string | null = null) {
    const c = await this.getConnection(tenantId, id);
    if (c.provider !== 'sejour') throw new BadRequestException({ code: 'HOTEL_TO_NOT_PULLABLE', message: 'Этот источник загружается файлом или письмами' });
    return this.withLock(c.id, () => this.pullLocked(c, actor));
  }

  private async pullLocked(c: HotelToConnection, actor: string | null) {
    const hotel = await this.hotels.findOne({ where: { id: c.hotelId, tenantId: c.tenantId } });
    const today = new Date().toISOString().slice(0, 10);
    const from = addDays(today, -(c.settings?.backDays ?? 3));
    const to = addDays(today, c.settings?.aheadDays ?? 400);
    c.lastPullAt = new Date();
    try {
      const cl = this.client(c);
      const agencies = await cl.agencies();
      const rows: any[] = [];
      for (const a of agencies?.length ? agencies : [{ Id: '', Name: '' }]) {
        const list = await cl.reservations({ paximumId: c.externalHotelId || '', agencyId: a.Id || null, from, to });
        for (const r of list) rows.push({ ...r, AgencyId: r.AgencyId || a.Id || null, AgencyName: r.AgencyName || a.Name || null });
      }
      const items = rows.map((raw) => ({ rev: sejourToRevision(raw, Number(hotel?.childMaxAge) || 12), raw }));
      const res = await this.ingest(c, items, actor);
      await this.ackRevisions(c, res.ackable, []);
      if (res.ackable.length) await this.inbox.update({ connectionId: c.id, hash: In(res.ackable.map(revisionHash)), ackedAt: IsNull() }, { ackedAt: new Date() });
      c.lastSuccessAt = new Date();
      c.lastError = null;
      c.failCount = 0;
      c.backoffUntil = null;
      if (c.status === 'error') c.status = 'active';
      await this.connections.save(c);
      return { ...res, ackable: res.ackable.length };
    } catch (e) {
      await this.fail(c, e);
      throw e;
    }
  }

  /** Ошибка источника: пауза с удвоением (5 мин … 2 ч), неверный пароль — статус «ошибка» и одно письмо владельцу */
  private async fail(c: HotelToConnection, e: unknown) {
    c.failCount += 1;
    c.lastError = String((e as Error)?.message || e).slice(0, 1000);
    c.backoffUntil = new Date(Date.now() + Math.min(120, 5 * 2 ** Math.min(5, c.failCount - 1)) * 60_000);
    const auth = e instanceof SejourError && e.auth;
    if (auth || c.failCount >= 3) c.status = 'error';
    await this.connections.save(c);
    if (c.status === 'error' && (!c.errorNotifiedAt || Date.now() - c.errorNotifiedAt.getTime() > 24 * 3600_000)) {
      c.errorNotifiedAt = new Date();
      await this.connections.save(c);
      try {
        await this.automations.triggerAutomation(c.tenantId, TriggerEvent.HOTEL_TO_CONNECTION_ERROR, {
          entityType: 'hotel_to_connection',
          entityId: c.id,
          connection_name: c.name,
          error: c.lastError,
          adminEmails: await this.automations.resolveAdminEmails(c.tenantId),
        });
      } catch (err) {
        this.log.warn(`TO error notify ${c.id}: ${(err as Error).message}`);
      }
    }
  }

  /** Планировщик: Sejour-подключения раз в 5 минут, кроме пауз после ошибок */
  async pullAllDue(now = new Date()) {
    const list = await this.connections.find({ where: { provider: 'sejour', status: In(['active', 'error']) } });
    let n = 0;
    for (const c of list) {
      if (c.backoffUntil && c.backoffUntil > now) continue;
      try {
        const r = await this.withLock(c.id, () => this.pullLocked(c, null));
        n += r.created;
      } catch (e) {
        this.log.warn(`TO pull ${c.id}: ${(e as Error).message}`);
      }
    }
    return n;
  }

  /* ============================== Excel ============================== */

  async previewSheet(tenantId: string, id: string, file: { buffer: Buffer; originalname?: string } | undefined, columns?: Partial<Record<ToSheetField, string>>) {
    const c = await this.getConnection(tenantId, id);
    if (!file?.buffer?.length) throw new BadRequestException({ code: 'NO_FILE', message: 'Нужен файл' });
    const hotel = await this.hotels.findOne({ where: { id: c.hotelId, tenantId } });
    const sheet = await readToSheet(file);
    const detected = { ...detectToColumns(sheet.columns), ...(columns || {}) };
    const { revisions, errors } = sheetToRevisions(sheet.rows, detected, { childMaxAge: Number(hotel?.childMaxAge) || 12 });
    return { columns: sheet.columns, fields: TO_SHEET_FIELDS, detected, rows: sheet.rows.length, revisions: revisions.slice(0, 20), total: revisions.length, errors: errors.slice(0, 50) };
  }

  async importSheet(tenantId: string, id: string, file: { buffer: Buffer; originalname?: string } | undefined, opts: { columns?: Partial<Record<ToSheetField, string>>; detectMissing?: boolean }, actor: string | null) {
    const c = await this.getConnection(tenantId, id);
    if (c.provider !== 'excel') throw new BadRequestException({ code: 'HOTEL_TO_NOT_SHEET', message: 'Файл загружается в подключение «Excel»' });
    if (!file?.buffer?.length) throw new BadRequestException({ code: 'NO_FILE', message: 'Нужен файл' });
    const hotel = await this.hotels.findOne({ where: { id: c.hotelId, tenantId } });
    const sheet = await readToSheet(file);
    const cols = { ...detectToColumns(sheet.columns), ...(opts.columns || {}) };
    if (!cols.voucher || !cols.checkIn || !cols.room) throw new BadRequestException({ code: 'HOTEL_TO_SHEET_COLUMNS', message: 'Не найдены колонки ваучера, заезда или типа номера', detected: cols });
    const { revisions, errors } = sheetToRevisions(sheet.rows, cols, { childMaxAge: Number(hotel?.childMaxAge) || 12 });
    // Excel не различает «новая / изменение»: строка с уже связанной бронью — изменение
    const known = new Set((await this.links.find({ where: { connectionId: c.id }, select: ['externalKey'] })).map((l) => l.externalKey));
    for (const r of revisions) if (r.kind === 'new' && known.has(r.externalKey)) r.kind = 'modify';
    const fileRef = `${file.originalname || 'file'} · ${new Date().toISOString()}`;
    const res = await this.withLock(c.id, async () => {
      const out = await this.ingest(c, revisions.map((rev, i) => ({ rev, raw: { file: file.originalname || null, line: i + 1, revision: rev }, sourceRef: fileRef })), actor);
      // пропавшие из файла строки — только подсказка «Возможно отменена?», без автоотмены
      let missing = 0;
      if (opts.detectMissing !== false && revisions.length) {
        const from = revisions.reduce((m, r) => (r.checkIn < m ? r.checkIn : m), revisions[0].checkIn);
        // окно файла: от первого заезда до последнего выезда — брони с заездом в нём, которых нет в файле
        const to = revisions.reduce((m, r) => (r.checkOut > m ? r.checkOut : m), revisions[0].checkOut);
        const inFile = new Set(revisions.map((r) => r.externalKey));
        const links = await this.links.find({ where: { connectionId: c.id } });
        for (const l of links) {
          if (inFile.has(l.externalKey)) continue;
          const r = await this.reservationsRepo.findOne({ where: { id: l.reservationId, tenantId } });
          if (!r || !['confirmed', 'pending'].includes(r.status) || r.checkIn < from || r.checkIn >= to) continue;
          const last = l.lastInboxId ? await this.inbox.findOne({ where: { id: l.lastInboxId } }) : null;
          if (!last) continue;
          const rev: HotelToRevision = { ...last.normalized, kind: 'cancel' };
          const hash = revisionHash({ ...rev, note: `missing:${fileRef.slice(0, 40)}` });
          const open = await this.inbox.findOne({ where: { connectionId: c.id, externalKey: l.externalKey, kind: 'cancel', state: 'needs_decision' } });
          if (open) continue;
          await this.inbox.save(this.inbox.create({
            tenantId, hotelId: c.hotelId, connectionId: c.id, externalKey: l.externalKey, voucherNo: rev.voucherNo, externalAgency: last.externalAgency, externalOperator: last.externalOperator,
            kind: 'cancel', payloadRaw: { file: file.originalname || null, missing: true }, normalized: rev, hash, state: 'needs_decision',
            blockers: [{ code: 'missing_in_file', value: file.originalname || null }], flags: [], reservationId: r.id, sourceRef: fileRef,
          }));
          missing++;
        }
      }
      return { ...out, missing };
    });
    return { ...res, ackable: undefined, errors };
  }

  /* ============================== письма ТО ============================== */

  /**
   * Письмо или PDF-ваучер → ИИ извлекает поля → только во «Входящие» (никогда сам): человек смотрит «было → стало».
   * Числа и даты дополнительно проверяет код.
   */
  async parseMail(tenantId: string, id: string, input: { text?: string; subject?: string; from?: string; file?: { buffer: Buffer; mimetype: string; originalname?: string } | null; sourceRef?: string | null }, actor: string | null) {
    const c = await this.getConnection(tenantId, id);
    if (c.provider !== 'email') throw new BadRequestException({ code: 'HOTEL_TO_NOT_MAIL', message: 'Письма разбираются в подключении «Почта ТО»' });
    const hotel = await this.hotels.findOne({ where: { id: c.hotelId, tenantId } });
    let text = String(input.text || '').trim();
    if (input.file?.buffer?.length) {
      if (!/pdf/i.test(input.file.mimetype) && !/\.pdf$/i.test(input.file.originalname || '')) throw new BadRequestException({ code: 'BAD_FORMAT', message: 'Только PDF' });
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const pdfParse = require('pdf-parse/lib/pdf-parse.js');
      const parsed = await pdfParse(input.file.buffer).catch(() => ({ text: '' }));
      text = [text, String(parsed.text || '')].filter(Boolean).join('\n\n');
    }
    if (text.length < 20) throw new BadRequestException({ code: 'HOTEL_TO_MAIL_EMPTY', message: 'В письме нет текста брони' });
    const revs = await parseToMail(this.moduleRef, tenantId, actor, { text: text.slice(0, 30_000), subject: input.subject || null, from: input.from || null, childMaxAge: Number(hotel?.childMaxAge) || 12 });
    // в письмах ТО обычно не различают «новая / изменение» — смотрим по связке
    const known = new Set((await this.links.find({ where: { connectionId: c.id }, select: ['externalKey'] })).map((l) => l.externalKey));
    for (const r of revs) if (r.kind === 'new' && known.has(r.externalKey)) r.kind = 'modify';
    return this.withLock(c.id, () =>
      this.ingest(c, revs.map((rev) => ({ rev, raw: { subject: input.subject || null, from: input.from || null, text: text.slice(0, 30_000) }, sourceRef: input.sourceRef || input.subject || null, fromAi: true })), actor),
    );
  }

  /** Письма из подключённой почты CRM: новые входящие от адресов ТО → разбор (раз в 10 минут) */
  async scanMailboxes(now = new Date()) {
    const list = await this.connections.find({ where: { provider: 'email', status: 'active' } });
    let n = 0;
    for (const c of list) {
      const senders = (c.settings?.senders || []).filter(Boolean);
      if (!senders.length) continue;
      if (c.backoffUntil && c.backoffUntil > now) continue;
      const since = c.lastPullAt || new Date(now.getTime() - 24 * 3600_000);
      const qb = this.dataSource
        .createQueryBuilder()
        .select(['m.id AS id', 'm.subject AS subject', 'm."from" AS "from"', 'm."textBody" AS text', 'm."htmlBody" AS html', 'm.date AS date'])
        .from('email_messages', 'm')
        .where('m."tenantId" = :tenantId AND m.direction = :dir AND m."createdAt" > :since', { tenantId: c.tenantId, dir: 'incoming', since })
        .andWhere(`(${senders.map((_, i) => `LOWER(m."from") LIKE :s${i}`).join(' OR ')})`, Object.fromEntries(senders.map((s, i) => [`s${i}`, `%${s}%`])))
        .orderBy('m."createdAt"', 'ASC')
        .limit(30);
      if (c.settings?.mailAccountId) qb.andWhere('m."accountId" = :acc', { acc: c.settings.mailAccountId });
      const msgs = await qb.getRawMany<{ id: string; subject: string | null; from: string; text: string | null; html: string | null }>();
      c.lastPullAt = now;
      await this.connections.save(c);
      for (const m of msgs) {
        const seen = await this.inbox.count({ where: { connectionId: c.id, sourceRef: `mail:${m.id}` } });
        if (seen) continue;
        const text = m.text || String(m.html || '').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
        try {
          const r = await this.parseMail(c.tenantId, c.id, { text, subject: m.subject || undefined, from: m.from, sourceRef: `mail:${m.id}` }, null);
          n += r.created;
        } catch (e) {
          this.log.warn(`TO mail ${c.id}/${m.id}: ${(e as Error).message}`);
          if ((e as any)?.response?.code === 'AI_QUOTA_EXCEEDED' || (e as any)?.response?.code === 'AI_UNAVAILABLE') {
            c.lastError = (e as any).response.message;
            c.backoffUntil = new Date(now.getTime() + 30 * 60_000);
            c.lastPullAt = since; // письма не теряем — разберём, когда ИИ снова доступен
            await this.connections.save(c);
            break;
          }
        }
      }
    }
    return n;
  }

  /* ============================== персональные данные ============================== */

  /** Исходные данные (имена, паспорта, рейсы) — 180 дней после выезда; общий формат остаётся для истории */
  async purgeRaw() {
    const cutoff = addDays(new Date().toISOString().slice(0, 10), -180);
    const r = await this.dataSource.query(
      `UPDATE "hotel_to_inbox" SET "payloadRaw" = NULL WHERE "payloadRaw" IS NOT NULL AND ("normalized"->>'checkOut') < $1 AND "state" IN ('applied','ignored')`,
      [cutoff],
    );
    return Array.isArray(r) ? r[1] ?? 0 : 0;
  }

  async cleanupOld() {
    await this.inbox.delete({ state: 'ignored', updatedAt: LessThan(new Date(Date.now() - 400 * 86_400_000)) });
  }

  static mappingKinds = HOTEL_TO_MAPPING_KINDS;
}
