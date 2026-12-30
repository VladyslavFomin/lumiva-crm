import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Hotel } from './hotel.entity';
import { HotelRoomType } from './hotel-room-type.entity';
import { HotelPhoto } from './hotel-photo.entity';
import { HotelGalleryCategory } from './hotel-gallery-category.entity';
import { HotelExtraService } from './hotel-folio.entities';
import { HotelSiteItem, HotelSiteRequest, HotelSiteSettings } from './hotel-site.entities';
import { HotelAriService } from './hotel-ari.service';
import { HotelAvailabilityService } from './hotel-availability.service';
import { HotelRatePlansService } from './hotel-rate-plans.service';
import { HotelRateEngineService, type HotelQuote } from './hotel-rate-engine.service';
import { HotelLoyaltyService } from './hotel-loyalty.service';
import { hotelToday } from './hotel-folio.service';
import { isIsoDate, siteBad, siteNum, siteRound } from './hotel-site.util';

const DAY = 86_400_000;
export const addSiteDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
export const siteNights = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);
const HARD = ['no_price', 'blocked', 'no_occupancy', 'closed_arrival', 'closed_departure', 'release'];

export interface SiteStay { checkIn: string; checkOut: string; adults: number; childAges: number[] }

/** Что сайт показывает: отель, номера, каталог, галерея, цены по дням и предложения на даты — всё из PMS */
@Injectable()
export class HotelSiteContentService {
  constructor(
    @InjectRepository(Hotel) private readonly hotels: Repository<Hotel>,
    @InjectRepository(HotelRoomType) private readonly roomTypes: Repository<HotelRoomType>,
    @InjectRepository(HotelPhoto) private readonly photos: Repository<HotelPhoto>,
    @InjectRepository(HotelGalleryCategory) private readonly categories: Repository<HotelGalleryCategory>,
    @InjectRepository(HotelExtraService) private readonly extras: Repository<HotelExtraService>,
    @InjectRepository(HotelSiteSettings) private readonly settings: Repository<HotelSiteSettings>,
    @InjectRepository(HotelSiteItem) private readonly items: Repository<HotelSiteItem>,
    @InjectRepository(HotelSiteRequest) private readonly requests: Repository<HotelSiteRequest>,
    private readonly ari: HotelAriService,
    private readonly availability: HotelAvailabilityService,
    private readonly plans: HotelRatePlansService,
    private readonly rates: HotelRateEngineService,
    private readonly loyalty: HotelLoyaltyService,
  ) {}

  async hotel(tenantId: string, hotelId: string) {
    const h = await this.hotels.findOne({ where: { id: hotelId, tenantId } });
    if (!h) throw new NotFoundException('Отель не найден');
    return h;
  }

  private maxGuests(t: HotelRoomType): number {
    const own = Math.round(siteNum(t.siteInfo?.maxGuests));
    if (own > 0) return Math.min(20, own);
    const fromLabel = String(t.capacityLabel || '').match(/\d+/g);
    return fromLabel ? Math.min(20, fromLabel.reduce((s, x) => s + Number(x), 0)) : 2;
  }

  async visibleRooms(tenantId: string, hotelId: string) {
    const list = await this.roomTypes.find({ where: { tenantId, hotelId }, order: { createdAt: 'ASC' } });
    return list.filter((t) => !t.siteInfo?.hidden);
  }

  async content(tenantId: string, hotelId: string) {
    const hotel = await this.hotel(tenantId, hotelId);
    const [site, rooms, photos, categories, items, extras, program] = await Promise.all([
      this.settings.findOne({ where: { tenantId, hotelId } }),
      this.visibleRooms(tenantId, hotelId),
      this.photos.find({ where: { tenantId, hotelId }, order: { sortOrder: 'ASC', createdAt: 'ASC' } }),
      this.categories.find({ where: { tenantId, hotelId }, order: { sortOrder: 'ASC' } }),
      this.items.find({ where: { tenantId, hotelId, active: true }, order: { sortOrder: 'ASC', createdAt: 'ASC' } }),
      this.extras.find({ where: { tenantId, hotelId, active: true, sellOnline: true }, order: { sortOrder: 'ASC', name: 'ASC' } }),
      this.loyalty.programForHotel(tenantId, hotelId),
    ]);
    const from = await this.pricesFrom(tenantId, hotelId, rooms);
    return {
      hotel: {
        name: hotel.name, city: hotel.city, country: hotel.country, stars: hotel.stars, address: hotel.address, description: hotel.description,
        currency: (hotel.currency || 'EUR').toUpperCase(), checkInTime: hotel.checkInTime, checkOutTime: hotel.checkOutTime,
        childMaxAge: Number(hotel.childMaxAge) || 12, coverPhotoUrl: hotel.coverPhotoUrl, today: hotelToday(hotel),
      },
      site: site?.content || {},
      rooms: rooms.map((t) => ({
        id: t.id, name: t.name, sizeM2: t.sizeM2 ? Number(t.sizeM2) : null, maxGuests: this.maxGuests(t), amenities: t.amenities || [],
        priceFrom: from.get(t.id) ?? null, coverPhotoUrl: t.coverPhotoUrl, photos: photos.filter((p) => p.roomTypeId === t.id).map((p) => ({ url: p.url, caption: p.caption })),
        info: { ...(t.siteInfo || {}), hidden: undefined, maxGuests: undefined },
      })),
      gallery: {
        categories: categories.map((c) => ({ id: c.id, name: c.name })),
        photos: photos.filter((p) => !p.roomTypeId).map((p) => ({ id: p.id, categoryId: p.categoryId, url: p.url, caption: p.caption })),
      },
      items: items.map((i) => this.itemView(i)),
      extras: extras.map((e) => ({ id: e.id, name: e.name, description: e.description, price: siteNum(e.price), priceMode: e.priceMode, category: e.category })),
      club: program
        ? {
            name: program.name, currency: program.currency, pointValue: program.settings.points.pointValue, earnPerUnit: program.settings.points.earnPerUnit, pointsEnabled: program.settings.points.enabled,
            tiers: program.settings.tiers.map((x) => ({ key: x.key, name: x.name, benefits: x.benefits || [], discountPct: x.discountPct || 0, minNights: x.minNights ?? null, minStays: x.minStays ?? null, minSpend: x.minSpend ?? null })),
          }
        : null,
    };
  }

  itemView(i: HotelSiteItem) {
    return {
      id: i.id, section: i.section, parentId: i.parentId, name: i.name, shortText: i.shortText, description: i.description, hours: i.hours, place: i.place, duration: i.duration, audience: i.audience,
      price: i.price === null ? null : siteNum(i.price), priceNote: i.priceNote, perGuest: i.perGuest, bookable: i.bookable, weekdays: i.weekdays, times: i.times, photoUrl: i.photoUrl, data: i.data || {},
    };
  }

  /** «Цена от» — минимум за ближайшие 60 дней при двух взрослых; считает тот же расчёт, что и бронь */
  private async pricesFrom(tenantId: string, hotelId: string, rooms: HotelRoomType[]) {
    const out = new Map<string, number>();
    if (!rooms.length) return out;
    const grid = await this.ari.grid(tenantId, hotelId, { days: 60, adults: 2 });
    for (const t of grid.roomTypes) {
      const open = t.days.filter((d) => d.price && !d.stop && d.free > 0).map((d) => d.price as number);
      const all = t.days.filter((d) => d.price).map((d) => d.price as number);
      const min = Math.min(...(open.length ? open : all));
      if (Number.isFinite(min)) out.set(t.id, min);
    }
    return out;
  }

  /** Цены и свободные номера по дням (до 62 дней за запрос) */
  async calendar(tenantId: string, hotelId: string, q: { from?: string; days?: string; adults?: string; roomId?: string }) {
    const hotel = await this.hotel(tenantId, hotelId);
    const today = hotelToday(hotel);
    const from = isIsoDate(q.from) && q.from > today ? q.from : today;
    if (from > addSiteDays(today, 730)) throw siteBad('HOTEL_SITE_DATES', 'Даты слишком далеко');
    const visible = new Set((await this.visibleRooms(tenantId, hotelId)).map((t) => t.id));
    const grid = await this.ari.grid(tenantId, hotelId, { from, days: Math.min(62, siteNum(q.days) || 31), adults: siteNum(q.adults) || 2 });
    const types = grid.roomTypes.filter((t) => visible.has(t.id) && (!q.roomId || t.id === q.roomId));
    return {
      currency: grid.currency,
      today,
      days: grid.dates.map((date, i) => {
        const cells = types.map((t) => t.days[i]);
        const open = cells.filter((c) => !c.stop && c.free > 0 && c.price);
        const min = open.length ? Math.min(...open.map((c) => c.price as number)) : null;
        return {
          date, price: min, available: open.length > 0,
          canArrive: open.some((c) => !c.closedToArrival), canDepart: !cells.length || cells.some((c) => !c.closedToDeparture),
          minStay: open.length ? Math.min(...open.map((c) => c.minStay || 1)) : 1,
        };
      }),
    };
  }

  /** Даты и гости из запроса — с границами, чтобы неверные данные не доходили до расчёта */
  async stay(hotel: Hotel, q: { checkIn?: unknown; checkOut?: unknown; adults?: unknown; childAges?: unknown }): Promise<SiteStay> {
    const today = hotelToday(hotel);
    if (!isIsoDate(q.checkIn) || !isIsoDate(q.checkOut) || q.checkOut <= q.checkIn) throw siteBad('HOTEL_SITE_DATES', 'Выберите даты заезда и выезда');
    if (q.checkIn < today) throw siteBad('HOTEL_SITE_DATES', 'Дата заезда уже прошла');
    if (siteNights(q.checkIn, q.checkOut) > 60 || q.checkIn > addSiteDays(today, 730)) throw siteBad('HOTEL_SITE_DATES', 'Можно забронировать до 60 ночей и не дальше двух лет');
    const adults = Math.round(siteNum(q.adults ?? 2));
    if (adults < 1 || adults > 12) throw siteBad('HOTEL_SITE_GUESTS', 'Укажите число взрослых');
    const raw = Array.isArray(q.childAges) ? q.childAges : String(q.childAges ?? '').split(',').filter((x) => x !== '');
    if (raw.length > 8) throw siteBad('HOTEL_SITE_GUESTS', 'Слишком много гостей для одного номера');
    const childAges = raw.map((x) => Math.round(siteNum(x)));
    if (childAges.some((a) => a < 0 || a > 17)) throw siteBad('HOTEL_SITE_GUESTS', 'Возраст ребёнка — от 0 до 17 лет');
    return { checkIn: q.checkIn, checkOut: q.checkOut, adults, childAges };
  }

  async websitePlans(tenantId: string, hotelId: string, roomTypeId: string) {
    const list = await this.plans.list(tenantId, hotelId);
    return list.filter((p) => p.active && p.sellWebsite && (!p.roomTypeIds?.length || p.roomTypeIds.includes(roomTypeId)));
  }

  quote(tenantId: string, roomTypeId: string, s: SiteStay, ratePlanId: string | null): Promise<HotelQuote> {
    return this.rates.quote(tenantId, { roomTypeId, checkIn: s.checkIn, checkOut: s.checkOut, adults: s.adults, childAges: s.childAges, strictOccupancy: true, ratePlanId, useDefaultRatePlan: false, promotions: 'auto', salesChannel: 'website' });
  }

  /** Почему этот номер нельзя взять на эти даты (null — можно) */
  problem(q: HotelQuote): { code: string; value?: number } | null {
    const w = q.warnings.find((x) => HARD.includes(x.code) || x.code === 'min_stay' || x.code === 'max_stay');
    return w ? { code: w.code, value: w.value } : null;
  }

  /** Номера и тарифы на даты: цена, условия отмены, предоплата, сколько номеров осталось */
  async offers(tenantId: string, hotelId: string, q: Record<string, unknown>) {
    const hotel = await this.hotel(tenantId, hotelId);
    const s = await this.stay(hotel, q);
    const rooms = await this.visibleRooms(tenantId, hotelId);
    const dates = Array.from({ length: siteNights(s.checkIn, s.checkOut) }, (_, i) => addSiteDays(s.checkIn, i));
    const snap = await this.ari.snapshot(tenantId, hotel, rooms.map((r) => r.id), dates);
    const out = await Promise.all(
      rooms.map(async (t) => {
        const max = this.maxGuests(t);
        const guests = s.adults + s.childAges.length;
        const base = { roomId: t.id, name: t.name, sizeM2: t.sizeM2 ? Number(t.sizeM2) : null, maxGuests: max, coverPhotoUrl: t.coverPhotoUrl, chips: t.siteInfo?.chips || [], kicker: t.siteInfo?.kicker || null };
        if (guests > max) return { ...base, left: 0, problem: { code: 'too_many_guests', value: max }, rates: [] };
        const check = await this.availability.checkAvailability({ tenantId, roomTypeId: t.id, checkIn: s.checkIn, checkOut: s.checkOut });
        const left = Math.max(0, Math.min(...dates.map((d) => snap.free.get(t.id)?.get(d) ?? 0)));
        if (!check.ok) return { ...base, left: 0, problem: { code: 'sold_out' }, rates: [] };
        const plans = await this.websitePlans(tenantId, hotelId, t.id);
        let problem: { code: string; value?: number } | null = null;
        const rates: any[] = [];
        for (const p of plans.length ? plans : [null]) {
          const quote = await this.quote(tenantId, t.id, s, p?.id ?? null);
          const bad = this.problem(quote);
          if (bad) { problem = problem || bad; continue; }
          rates.push({
            ratePlanId: p?.id ?? null, name: p?.name ?? null, description: p?.description ?? null, boardType: p?.boardType ?? null, refundable: p?.refundable ?? true,
            freeCancelDays: p && p.refundable && p.cancellationPolicy?.length ? Math.max(...p.cancellationPolicy.map((r) => r.daysBefore)) : null,
            total: quote.total, average: quote.average, nights: quote.nights.map((n) => ({ date: n.date, price: n.price })),
            totalBeforePromo: quote.promoDiscount > 0 ? quote.totalBeforePromo : null, promotions: quote.promotions.map((x) => x.name),
            prepayment: quote.prepayment && quote.prepayment.amount > 0 ? quote.prepayment : null,
          });
        }
        return { ...base, left: hotel.allowOverbooking ? Math.max(1, left) : left, problem: rates.length ? null : problem || { code: 'no_price' }, rates };
      }),
    );
    return { currency: (hotel.currency || 'EUR').toUpperCase(), stay: { ...s, nights: dates.length }, rooms: out };
  }

  /** Свободные места на услугу / стол по времени */
  async slots(tenantId: string, hotelId: string, itemId: string, date: string) {
    const hotel = await this.hotel(tenantId, hotelId);
    const item = await this.items.findOne({ where: { id: itemId, tenantId, hotelId, active: true } });
    if (!item || !item.bookable) throw new NotFoundException('Услуга не найдена');
    if (!isIsoDate(date)) throw siteBad('HOTEL_SITE_DATES', 'Выберите дату');
    const taken = await this.takenByTime(item.id, date);
    const today = hotelToday(hotel);
    const nowTime = new Intl.DateTimeFormat('en-GB', { timeZone: hotel.timezone || 'Europe/Istanbul', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
    const works = this.worksOn(item, date) && date >= today;
    return {
      date, works,
      slots: item.times.map((time) => {
        const past = date < today || (date === today && time <= nowTime);
        const left = item.capacity === null ? null : Math.max(0, item.capacity - (taken.get(time) || 0));
        return { time, left, free: works && !past && (left === null || left > 0) };
      }),
    };
  }

  worksOn(item: HotelSiteItem, date: string) {
    const wd = ((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
    return !item.weekdays?.length || item.weekdays.map(Number).includes(wd);
  }

  async takenByTime(itemId: string, date: string) {
    const rows = await this.requests.find({ where: { itemId, date, status: In(['new', 'confirmed', 'done']) }, select: ['time', 'guests'] as any });
    const map = new Map<string, number>();
    for (const r of rows) map.set(r.time || '', (map.get(r.time || '') || 0) + Number(r.guests || 1));
    return map;
  }

  amountFor(item: HotelSiteItem, guests: number) {
    return item.price === null ? 0 : siteRound(siteNum(item.price) * (item.perGuest ? guests : 1));
  }
}
