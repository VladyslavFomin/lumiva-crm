import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Hotel } from './hotel.entity';
import { HotelRoomType } from './hotel-room-type.entity';
import { HotelRoomUnit } from './hotel-room-unit.entity';
import { HotelRoomOccupancyType } from './hotel-room-occupancy-type.entity';
import { HotelPricingPeriod } from './hotel-pricing-period.entity';
import { HotelRatePlan } from './hotel-rate-plan.entity';
import { HotelExtraService } from './hotel-folio.entities';
import { HotelGalleryCategory } from './hotel-gallery-category.entity';
import { HotelSiteItem, HotelSiteSettings, type HotelSiteSection } from './hotel-site.entities';
import { HotelLoyaltyService } from './hotel-loyalty.service';
import { hotelToday } from './hotel-folio.service';
import { HotelSiteContentService, addSiteDays } from './hotel-site-content.service';
import { DEMO_CONTENT, DEMO_EVENTS, DEMO_EXTRAS, DEMO_FAQ, DEMO_GALLERY, DEMO_KIDS, DEMO_RESTAURANTS, DEMO_ROOMS, DEMO_SERVICE_CATEGORIES, DEMO_VENUES } from './hotel-site-demo.data';

/** Во сколько раз цена номера выше цены на человека при N взрослых */
const COEF = [0, 1.6, 2, 2.7, 3.4, 4.1, 4.8];

/** Пример наполнения: заводит только то, чего у отеля ещё нет. Существующие номера, цены и тексты не трогает. */
@Injectable()
export class HotelSiteDemoService {
  constructor(
    @InjectRepository(Hotel) private readonly hotels: Repository<Hotel>,
    private readonly content: HotelSiteContentService,
    private readonly loyalty: HotelLoyaltyService,
  ) {}

  async fill(tenantId: string, hotelId: string) {
    const hotel = await this.content.hotel(tenantId, hotelId);
    const added: Record<string, number> = {};
    await this.hotels.manager.transaction(async (em) => {
      // двойное нажатие не должно завести всё дважды
      await em.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`hotel-site-demo:${hotel.id}`]);
      const own = { tenantId, hotelId: hotel.id };
      const empty = async (e: any) => !(await em.getRepository(e).count({ where: own as any }));
      const currency = (hotel.currency || 'EUR').toUpperCase();

      if (await empty(HotelRoomType)) {
        for (const d of DEMO_ROOMS) {
          const t = await em.getRepository(HotelRoomType).save({
            ...own, name: d.name, sizeM2: d.sizeM2, capacityLabel: String(d.max), basePrice: '0', currency, quantity: d.units,
            pricingMode: 'offset', ppNetOffset: String(d.offset), isBaseRoomType: !!d.base, siteInfo: d.siteInfo,
          } as any);
          await em.getRepository(HotelRoomUnit).save(Array.from({ length: d.units }, (_, i) => ({ ...own, roomTypeId: t.id, label: String(d.from + i), floor: d.floor })) as any);
          await em.getRepository(HotelRoomOccupancyType).save(
            Array.from({ length: d.max }, (_, i) => ({ tenantId, roomTypeId: t.id, label: `${i + 1} взр.`, adults: i + 1, coefficient: String(COEF[i + 1]), sortOrder: i })) as any,
          );
        }
        added.rooms = DEMO_ROOMS.length;
        if (!hotel.childPolicy?.length) {
          await em.getRepository(Hotel).update({ id: hotel.id }, { childPolicy: [{ ageFrom: 0, ageTo: 2, type: 'free', value: 0 }, { ageFrom: 2, ageTo: 12, type: 'percent', value: 50 }] as any });
        }
        // цены — только к своим же номерам: в чужой прайс не вмешиваемся
        if (await empty(HotelPricingPeriod)) added.periods = await this.periods(em.getRepository(HotelPricingPeriod), own, hotelToday(hotel));
      }

      if (await empty(HotelRatePlan)) {
        const base = { ...own, boardType: 'UAI', active: true, sellDirect: true, sellWebsite: true, adjustType: 'percent' };
        await em.getRepository(HotelRatePlan).save([
          { ...base, code: 'FLEX', name: 'Ultra All Inclusive · гибкий', description: 'Бесплатная отмена до 14 дней до заезда', adjustValue: '0', refundable: true, cancellationPolicy: [{ daysBefore: 14, penaltyType: 'percent', value: 30 }, { daysBefore: 3, penaltyType: 'percent', value: 100 }], prepaymentType: 'percent', prepaymentValue: '30', isDefault: true, sortOrder: 0 },
          { ...base, code: 'NRF', name: 'Ultra All Inclusive · невозвратный', description: 'На 10% дешевле, отмена без возврата', adjustValue: '-10', refundable: false, cancellationPolicy: [], prepaymentType: 'percent', prepaymentValue: '30', isDefault: false, sortOrder: 1 },
        ] as any);
        added.ratePlans = 2;
      }

      const extras = em.getRepository(HotelExtraService);
      if (!(await extras.count({ where: { ...own, sellOnline: true } }))) {
        await extras.save(DEMO_EXTRAS.map((e, i) => ({ ...own, ...e, price: String(e.price), sellOnline: true, active: true, sortOrder: i })) as any);
        added.extras = DEMO_EXTRAS.length;
      }

      const items = em.getRepository(HotelSiteItem);
      const put = (section: HotelSiteSection, d: any, sortOrder: number, parentId: string | null = null) => {
        const { services: _services, ...rest } = d;
        return items.save({ weekdays: [], times: [], capacity: null, bookable: false, perGuest: false, data: {}, active: true, ...rest, ...own, section, parentId, sortOrder, price: d.price === null || d.price === undefined ? null : String(d.price) } as any);
      };
      const none = async (section: HotelSiteSection) => !(await items.count({ where: { ...own, section } }));
      if (await none('service_category')) {
        for (const [i, c] of DEMO_SERVICE_CATEGORIES.entries()) {
          const cat: any = await put('service_category', c, i);
          for (const [j, s] of c.services.entries()) await put('service', s, j, cat.id);
        }
        added.services = DEMO_SERVICE_CATEGORIES.reduce((s, c) => s + c.services.length, 0);
      }
      for (const [section, list] of [['restaurant', DEMO_RESTAURANTS], ['event', DEMO_EVENTS], ['kids', DEMO_KIDS], ['faq', DEMO_FAQ], ['venue', DEMO_VENUES]] as Array<[HotelSiteSection, any[]]>) {
        if (!(await none(section))) continue;
        for (const [i, d] of list.entries()) await put(section, d, i);
        added[section] = list.length;
      }

      if (await empty(HotelGalleryCategory)) {
        await em.getRepository(HotelGalleryCategory).save(DEMO_GALLERY.map((name, sortOrder) => ({ ...own, name, sortOrder })) as any);
        added.gallery = DEMO_GALLERY.length;
      }

      const sets = em.getRepository(HotelSiteSettings);
      const cur = await sets.findOne({ where: own });
      const filled = Object.fromEntries(Object.entries(cur?.content || {}).filter(([, v]) => (Array.isArray(v) ? v.length : v !== '' && v !== null)));
      if (Object.keys(DEMO_CONTENT).some((k) => !(k in filled) && DEMO_CONTENT[k] !== '')) {
        await sets.save({ ...(cur || { ...own, siteUrl: null, bookingPrefix: 'LMV' }), content: { ...DEMO_CONTENT, ...filled } } as any);
        added.texts = 1;
      }
    });

    if (!(await this.loyalty.programForHotel(tenantId, hotelId))) {
      await this.loyalty.saveProgram(tenantId, {
        name: 'Lumiva Club', scope: 'hotels', hotelIds: [hotel.id], currency: (hotel.currency || 'EUR').toUpperCase(),
        settings: {
          points: { enabled: true, earnPerUnit: 1, includeExtras: true, pendingDays: 0, expiryMonths: 24, pointValue: 0.05, maxRedeemPct: 50 },
          tiers: [
            { key: 'emerald', name: 'Emerald', discountPct: 0, pointsMultiplier: 1, benefits: ['С первого проживания', '5% баллами от суммы брони'] },
            { key: 'jade', name: 'Jade', minSpend: 3000, discountPct: 0, pointsMultiplier: 1.4, benefits: ['7% баллами', 'Поздний выезд до 14:00'] },
            { key: 'malachite', name: 'Malachite', minSpend: 5000, discountPct: 0, pointsMultiplier: 2, benefits: ['10% баллами', 'Повышение категории'] },
          ],
          tierPeriod: 'lifetime', enrollment: 'manual',
        } as any,
      });
      added.club = 1;
    }
    return { added };
  }

  /** Два года вперёд: 105 за человека, июль и август на 15% дороже */
  private async periods(repo: Repository<HotelPricingPeriod>, own: { tenantId: string; hotelId: string }, today: string) {
    const rows: Array<{ startDate: string; endDate: string; ppBase: string }> = [];
    for (let i = 0; i < 24; i++) {
      const [y, m] = [Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 + i];
      const startDate = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
      const endDate = addSiteDays(new Date(Date.UTC(y, m + 1, 1)).toISOString().slice(0, 10), -1);
      const ppBase = [6, 7].includes(((m % 12) + 12) % 12) ? '120' : '105';
      const last = rows[rows.length - 1];
      if (last && last.ppBase === ppBase) last.endDate = endDate;
      else rows.push({ startDate, endDate, ppBase });
    }
    await repo.save(rows.map((r) => ({ ...own, ...r, budgetPP: '0', minNights: 1, releaseDays: 0 })) as any);
    return rows.length;
  }
}
