import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { AuthService } from '../auth/auth.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { normalizeNumericInput } from './hotel-number.util';
import { HotelRoomType, type HotelRoomSiteInfo } from './hotel-room-type.entity';
import { HOTEL_SITE_SCOPES, HOTEL_SITE_SECTIONS, HotelSiteItem, HotelSiteKey, HotelSiteSettings, type HotelSiteScope, type HotelSiteSection } from './hotel-site.entities';
import { HotelSiteContentService } from './hotel-site-content.service';
import { SITE_TIME, cleanIpList, isUuid, newSiteKey, siteBad, siteNum, siteText } from './hotel-site.util';

const ROTATE_GRACE_MS = 24 * 3600_000;
const MAX_KEYS = 10;

/** Свободные данные сайта: только текст, числа, списки и вложенность до 5 — без разметки и гигантских объектов */
export function cleanSiteJson(v: unknown, depth = 0): any {
  if (v === null || typeof v === 'boolean') return v;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string') return v.slice(0, 5000);
  if (depth >= 5) return null;
  if (Array.isArray(v)) return v.slice(0, 100).map((x) => cleanSiteJson(x, depth + 1));
  if (typeof v === 'object') return Object.fromEntries(Object.entries(v as object).filter(([k]) => /^[a-zA-Z][a-zA-Z0-9_]{0,40}$/.test(k)).slice(0, 60).map(([k, x]) => [k, cleanSiteJson(x, depth + 1)]));
  return null;
}

/** Ссылка на фото: своё (загружено в CRM) или https */
const photo = (v: unknown) => {
  const x = siteText(v, 512);
  if (!x) return null;
  if (/^\/v1\/uploads\/[\w./%-]+$/.test(x) && !x.includes('..')) return x;
  if (/^https:\/\/[^\s"'<>]+$/.test(x)) return x;
  throw siteBad('HOTEL_SITE_PHOTO', 'Ссылка на фото должна начинаться с https://');
};

/** Настройка сайта отеля в CRM: ключи доступа, тексты, каталог, что показывать о номерах */
@Injectable()
export class HotelSiteAdminService {
  constructor(
    @InjectRepository(HotelSiteKey) private readonly keys: Repository<HotelSiteKey>,
    @InjectRepository(HotelSiteSettings) private readonly settings: Repository<HotelSiteSettings>,
    @InjectRepository(HotelSiteItem) private readonly items: Repository<HotelSiteItem>,
    @InjectRepository(HotelRoomType) private readonly roomTypes: Repository<HotelRoomType>,
    private readonly content: HotelSiteContentService,
    private readonly audit: AuditLogService,
    private readonly moduleRef: ModuleRef,
  ) {}

  // ─── ключи ───

  private keyView(k: HotelSiteKey) {
    const status = k.revokedAt ? 'revoked' : k.expiresAt && k.expiresAt.getTime() <= Date.now() ? 'expired' : k.expiresAt ? 'replacing' : 'active';
    return { id: k.id, name: k.name, masked: `${k.prefix}…${k.suffix}`, scopes: k.scopes, allowedIps: k.allowedIps, status, expiresAt: k.expiresAt, revokedAt: k.revokedAt, lastUsedAt: k.lastUsedAt, lastUsedIp: k.lastUsedIp, browserSeenAt: k.browserSeenAt, createdAt: k.createdAt };
  }

  private async confirmPassword(actor: string | null, password: unknown) {
    const auth = this.moduleRef.get(AuthService, { strict: false });
    if (!actor || !(await auth.verifyUserPassword(actor, String(password || '')))) throw new ForbiddenException({ code: 'HOTEL_SITE_PASSWORD', message: 'Неверный пароль' });
  }

  private log(tenantId: string, actor: string | null, k: HotelSiteKey, action: string, summary: string) {
    void this.audit.log({ tenantId, entityType: 'hotel_site_key', entityId: k.id, entityLabel: k.name, action, summary, actorUserId: actor } as any);
  }

  async listKeys(tenantId: string, hotelId: string) {
    const hotel = await this.content.hotel(tenantId, hotelId);
    const rows = await this.keys.find({ where: { tenantId, hotelId: hotel.id }, order: { createdAt: 'DESC' }, take: 50 });
    return rows.map((k) => this.keyView(k));
  }

  private async issue(tenantId: string, hotelId: string, d: { name: string; scopes: HotelSiteScope[]; allowedIps: string[] }, actor: string | null) {
    const { raw, ...rest } = newSiteKey();
    const row = await this.keys.save(this.keys.create({ tenantId, hotelId, ...d, ...rest, createdBy: actor }));
    return { row, raw };
  }

  /** Ключ возвращается только здесь и при замене — потом его не увидеть ни в CRM, ни в базе */
  async createKey(tenantId: string, dto: any, actor: string | null) {
    await this.confirmPassword(actor, dto?.password);
    const hotel = await this.content.hotel(tenantId, String(dto?.hotelId || ''));
    if ((await this.keys.count({ where: { tenantId, hotelId: hotel.id, revokedAt: IsNull() } })) >= MAX_KEYS) throw siteBad('HOTEL_SITE_KEYS_MAX', `Не больше ${MAX_KEYS} действующих ключей — отзовите лишние`);
    const scopes = (Array.isArray(dto?.scopes) ? dto.scopes : HOTEL_SITE_SCOPES).filter((x: any) => (HOTEL_SITE_SCOPES as readonly string[]).includes(x)) as HotelSiteScope[];
    if (!scopes.length) throw siteBad('HOTEL_SITE_SCOPES', 'Отметьте хотя бы одно разрешение');
    const { row, raw } = await this.issue(tenantId, hotel.id, { name: siteText(dto?.name, 80) || 'Сайт отеля', scopes: [...new Set(scopes)], allowedIps: cleanIpList(dto?.allowedIps) }, actor);
    this.log(tenantId, actor, row, 'create', 'Создан ключ сайта отеля');
    return { ...this.keyView(row), key: raw };
  }

  private async key(tenantId: string, id: string) {
    const k = await this.keys.findOne({ where: { id, tenantId } });
    if (!k) throw new NotFoundException('Ключ не найден');
    return k;
  }

  async updateKey(tenantId: string, id: string, dto: any, actor: string | null) {
    const k = await this.key(tenantId, id);
    if (dto?.name !== undefined) k.name = siteText(dto.name, 80) || k.name;
    if (dto?.allowedIps !== undefined) k.allowedIps = cleanIpList(dto.allowedIps);
    await this.keys.save(k);
    this.log(tenantId, actor, k, 'update', 'Изменён ключ сайта отеля');
    return this.keyView(k);
  }

  /** Замена: новый ключ сразу, старый — ещё сутки (или гаснет немедленно, если ключ утёк) */
  async rotateKey(tenantId: string, id: string, dto: any, actor: string | null) {
    await this.confirmPassword(actor, dto?.password);
    const old = await this.key(tenantId, id);
    if (old.revokedAt || (old.expiresAt && old.expiresAt.getTime() <= Date.now())) throw siteBad('HOTEL_SITE_KEY_CLOSED', 'Ключ уже не действует — создайте новый');
    const { row, raw } = await this.issue(tenantId, old.hotelId, { name: old.name, scopes: old.scopes, allowedIps: old.allowedIps }, actor);
    if (dto?.now === true) old.revokedAt = new Date();
    else old.expiresAt = new Date(Date.now() + ROTATE_GRACE_MS);
    await this.keys.save(old);
    this.log(tenantId, actor, row, 'update', dto?.now === true ? 'Ключ сайта заменён, старый отключён сразу' : 'Ключ сайта заменён, старый отключится через сутки');
    return { ...this.keyView(row), key: raw };
  }

  async revokeKey(tenantId: string, id: string, actor: string | null) {
    const k = await this.key(tenantId, id);
    if (!k.revokedAt) {
      k.revokedAt = new Date();
      await this.keys.save(k);
      this.log(tenantId, actor, k, 'delete', 'Ключ сайта отеля отозван');
    }
    return this.keyView(k);
  }

  // ─── тексты и контакты ───

  async getSettings(tenantId: string, hotelId: string) {
    const hotel = await this.content.hotel(tenantId, hotelId);
    const s = await this.settings.findOne({ where: { tenantId, hotelId: hotel.id } });
    return { siteUrl: s?.siteUrl ?? null, bookingPrefix: s?.bookingPrefix ?? 'RES', content: s?.content || {} };
  }

  async saveSettings(tenantId: string, hotelId: string, dto: any) {
    const hotel = await this.content.hotel(tenantId, hotelId);
    const s = (await this.settings.findOne({ where: { tenantId, hotelId: hotel.id } })) || this.settings.create({ tenantId, hotelId: hotel.id, content: {}, bookingPrefix: 'RES', siteUrl: null });
    if (dto?.siteUrl !== undefined) {
      const url = siteText(dto.siteUrl, 255);
      if (url && !/^https:\/\/[^\s"'<>]+$/.test(url)) throw siteBad('HOTEL_SITE_URL', 'Адрес сайта должен начинаться с https://');
      s.siteUrl = url || null;
    }
    if (dto?.bookingPrefix !== undefined) {
      const p = siteText(dto.bookingPrefix, 6).toUpperCase();
      if (!/^[A-Z0-9]{2,6}$/.test(p)) throw siteBad('HOTEL_SITE_PREFIX', 'Начало кода брони — 2–6 латинских букв или цифр');
      s.bookingPrefix = p;
    }
    if (dto?.content !== undefined) {
      const next = { ...(s.content || {}), ...cleanSiteJson(dto.content) };
      if (JSON.stringify(next).length > 100_000) throw siteBad('HOTEL_SITE_TOO_BIG', 'Слишком много текста');
      for (const k of ['videoUrl', 'tourUrl', 'mapUrl']) if (next[k] && !/^https:\/\/[^\s"'<>]+$/.test(String(next[k]))) throw siteBad('HOTEL_SITE_URL', 'Ссылки на сайте должны начинаться с https://');
      s.content = next;
    }
    await this.settings.save(s);
    return this.getSettings(tenantId, hotel.id);
  }

  // ─── каталог ───

  async listItems(tenantId: string, hotelId: string) {
    const hotel = await this.content.hotel(tenantId, hotelId);
    const rows = await this.items.find({ where: { tenantId, hotelId: hotel.id }, order: { section: 'ASC', sortOrder: 'ASC', createdAt: 'ASC' } });
    return rows.map((r) => ({ ...r, price: r.price === null ? null : siteNum(r.price) }));
  }

  async saveItem(tenantId: string, dto: any, id?: string) {
    const row = id ? await this.items.findOne({ where: { id, tenantId } }) : this.items.create({ tenantId, hotelId: (await this.content.hotel(tenantId, String(dto?.hotelId || ''))).id, data: {}, weekdays: [], times: [], active: true, sortOrder: 0, bookable: false, perGuest: false, price: null, capacity: null });
    if (!row) throw new NotFoundException('Запись не найдена');
    if (!id) {
      if (!(HOTEL_SITE_SECTIONS as readonly string[]).includes(String(dto?.section))) throw siteBad('HOTEL_SITE_SECTION', 'Неизвестный раздел');
      row.section = dto.section as HotelSiteSection;
      row.sortOrder = await this.items.count({ where: { tenantId, hotelId: row.hotelId, section: row.section } });
    }
    if (dto.name !== undefined || !id) {
      row.name = siteText(dto.name, 255);
      if (!row.name) throw siteBad('HOTEL_SITE_ITEM_NAME', 'Укажите название');
    }
    const texts = { shortText: 500, description: 5000, hours: 255, place: 255, duration: 80, audience: 120, priceNote: 120 } as const;
    for (const [k, max] of Object.entries(texts)) if (dto[k] !== undefined) (row as any)[k] = siteText(dto[k], max) || null;
    if (dto.price !== undefined) {
      const p = dto.price === null || String(dto.price).trim() === '' ? null : siteNum(normalizeNumericInput(String(dto.price)));
      if (p !== null && p < 0) throw siteBad('HOTEL_SITE_ITEM_PRICE', 'Цена не может быть отрицательной');
      row.price = p === null ? null : String(p);
    }
    if (dto.parentId !== undefined) {
      if (dto.parentId) {
        const parent = isUuid(dto.parentId) ? await this.items.findOne({ where: { id: dto.parentId, tenantId, hotelId: row.hotelId, section: 'service_category' } }) : null;
        if (!parent) throw siteBad('HOTEL_SITE_ITEM_CATEGORY', 'Категория не найдена');
      }
      row.parentId = dto.parentId || null;
    }
    if (row.section === 'service' && !row.parentId) throw siteBad('HOTEL_SITE_ITEM_CATEGORY', 'Выберите категорию услуги');
    if (dto.perGuest !== undefined) row.perGuest = !!dto.perGuest;
    if (dto.bookable !== undefined) row.bookable = !!dto.bookable;
    if (dto.active !== undefined) row.active = !!dto.active;
    if (dto.sortOrder !== undefined) row.sortOrder = Math.round(siteNum(dto.sortOrder));
    if (dto.weekdays !== undefined) row.weekdays = [...new Set((Array.isArray(dto.weekdays) ? dto.weekdays : []).map((x: unknown) => Math.round(siteNum(x))).filter((x: number) => x >= 1 && x <= 7))].sort() as number[];
    if (dto.times !== undefined) {
      const times = (Array.isArray(dto.times) ? dto.times : []).map((x: unknown) => siteText(x, 5)).filter(Boolean).map((x: string) => (/^\d:\d\d$/.test(x) ? `0${x}` : x));
      const wrong = times.find((x: string) => !SITE_TIME.test(x));
      if (wrong) throw siteBad('HOTEL_SITE_ITEM_TIME', `Неверное время: ${wrong}`);
      row.times = ([...new Set(times)] as string[]).sort().slice(0, 60);
    }
    if (dto.capacity !== undefined) {
      const c = dto.capacity === null || String(dto.capacity).trim() === '' ? null : Math.round(siteNum(dto.capacity));
      if (c !== null && (c < 1 || c > 10000)) throw siteBad('HOTEL_SITE_ITEM_CAPACITY', 'Мест на одно время — от 1');
      row.capacity = c;
    }
    if (dto.photoUrl !== undefined) row.photoUrl = photo(dto.photoUrl);
    if (dto.data !== undefined) {
      row.data = cleanSiteJson(dto.data) || {};
      if (JSON.stringify(row.data).length > 40_000) throw siteBad('HOTEL_SITE_TOO_BIG', 'Слишком много текста');
    }
    const saved = await this.items.save(row);
    return { ...saved, price: saved.price === null ? null : siteNum(saved.price) };
  }

  async removeItem(tenantId: string, id: string) {
    const row = await this.items.findOne({ where: { id, tenantId } });
    if (!row) throw new NotFoundException('Запись не найдена');
    if (row.section === 'service_category' && (await this.items.count({ where: { tenantId, parentId: row.id } }))) throw new BadRequestException({ code: 'HOTEL_SITE_ITEM_HAS_CHILDREN', message: 'Сначала перенесите или удалите услуги этой категории' });
    await this.items.delete({ id: row.id });
    return { ok: true };
  }

  // ─── номера ───

  async listRooms(tenantId: string, hotelId: string) {
    const hotel = await this.content.hotel(tenantId, hotelId);
    const rows = await this.roomTypes.find({ where: { tenantId, hotelId: hotel.id }, order: { createdAt: 'ASC' } });
    return rows.map((t) => ({ id: t.id, name: t.name, sizeM2: t.sizeM2, siteInfo: t.siteInfo || {} }));
  }

  async saveRoom(tenantId: string, id: string, dto: any) {
    const t = await this.roomTypes.findOne({ where: { id, tenantId } });
    if (!t) throw new NotFoundException('Тип номера не найден');
    const v = cleanSiteJson(dto?.siteInfo) || {};
    const rows = (x: any) => (Array.isArray(x) ? x.filter((y: any) => y && typeof y === 'object' && !Array.isArray(y)).slice(0, 30) : []);
    const str = (x: any, n: number) => siteText(x, n);
    const info: HotelRoomSiteInfo = {
      hidden: v.hidden === true, kicker: str(v.kicker, 120), short: str(v.short, 500), headline: str(v.headline, 200), description: str(v.description, 5000),
      maxGuests: Math.min(20, Math.max(0, Math.round(siteNum(v.maxGuests)))) || undefined,
      chips: (Array.isArray(v.chips) ? v.chips : []).map((x: any) => str(x, 60)).filter(Boolean).slice(0, 8),
      facts: rows(v.facts).map((x: any) => ({ label: str(x.label, 60), value: str(x.value, 60) })),
      beds: rows(v.beds).map((x: any) => ({ name: str(x.name, 80), title: str(x.title, 120), text: str(x.text, 500), size: str(x.size, 80), extra: str(x.extra, 120) })),
      groups: rows(v.groups).map((x: any) => ({ title: str(x.title, 80), items: (Array.isArray(x.items) ? x.items : []).map((y: any) => str(y, 120)).filter(Boolean).slice(0, 20) })),
      inclusions: rows(v.inclusions).map((x: any) => ({ title: str(x.title, 80), text: str(x.text, 300) })),
      rules: rows(v.rules).map((x: any) => ({ label: str(x.label, 80), value: str(x.value, 300) })),
    };
    await this.roomTypes.update({ id: t.id, tenantId }, { siteInfo: info as any });
    return { id: t.id, name: t.name, sizeM2: t.sizeM2, siteInfo: info };
  }
}
