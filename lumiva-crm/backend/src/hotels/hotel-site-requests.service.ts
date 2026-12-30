import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Not, Repository } from 'typeorm';
import { StaffUser } from '../staff/staff-user.entity';
import { Lead } from '../leads/lead.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { HotelReservation } from './hotel-reservation.entity';
import { HotelGuestRequest } from './hotel-guest-care.entity';
import { HotelGuestCareService } from './hotel-guest-care.service';
import { HotelFolioService, hotelToday } from './hotel-folio.service';
import { HOTEL_SITE_REQUEST_STATUSES, HotelSiteItem, HotelSiteRequest, type HotelSiteRequestStatus, type HotelSiteRequestType } from './hotel-site.entities';
import type { HotelSiteContext } from './hotel-site-key.guard';
import { HotelSiteContentService, addSiteDays } from './hotel-site-content.service';
import { isIsoDate, isUuid, siteBad, siteEmail, siteNum, siteRound, siteText } from './hotel-site.util';

const ITEM_SECTION: Partial<Record<HotelSiteRequestType, string>> = { service: 'service', table: 'restaurant', event: 'event', kids: 'kids' };
const TITLES: Partial<Record<HotelSiteRequestType, string>> = { event_request: 'Мероприятие', contact: 'Вопрос с сайта', message: 'Сообщение гостя', change_dates: 'Изменить даты или гостей', newsletter: 'Подписка на новости' };
/** Темы запроса проживающего → категория Guest Care */
export const SITE_GUEST_TOPICS: Record<string, { title: string; care: string }> = {
  cleaning: { title: 'Уборка', care: 'cleaning' },
  towels: { title: 'Полотенца и бельё', care: 'towels' },
  maintenance: { title: 'Ремонт', care: 'maintenance' },
  restaurant: { title: 'Ресторан', care: 'other' },
  transfer: { title: 'Трансфер', care: 'other' },
  other: { title: 'Другое', care: 'other' },
};
const phoneOf = (v: unknown) => { const x = siteText(v, 40); return x.replace(/\D/g, '').length >= 7 && /^[+\d\s()./-]+$/.test(x) ? x : ''; };
const ACTIVE = ['pending', 'confirmed', 'checked_in'];

/** Заявки с сайта: приём с проверкой мест и цены, показ гостю, работа персонала (подтвердить, ответить, начислить в счёт) */
@Injectable()
export class HotelSiteRequestsService {
  private readonly log = new Logger(HotelSiteRequestsService.name);

  constructor(
    @InjectRepository(HotelSiteRequest) private readonly requests: Repository<HotelSiteRequest>,
    @InjectRepository(HotelSiteItem) private readonly items: Repository<HotelSiteItem>,
    @InjectRepository(HotelReservation) private readonly reservations: Repository<HotelReservation>,
    @InjectRepository(HotelGuestRequest) private readonly care: Repository<HotelGuestRequest>,
    private readonly content: HotelSiteContentService,
    private readonly guestCare: HotelGuestCareService,
    private readonly folio: HotelFolioService,
    private readonly moduleRef: ModuleRef,
  ) {}

  /** Бронь из сессии гостя (вход по коду и фамилии) */
  async sessionReservation(ctx: HotelSiteContext): Promise<HotelReservation | null> {
    if (ctx.session?.kind !== 'booking') return null;
    return this.reservations.findOne({ where: { id: ctx.session.sub, tenantId: ctx.tenantId, hotelId: ctx.hotelId } });
  }

  async create(ctx: HotelSiteContext, dto: any) {
    const type = String(dto?.type || '') as HotelSiteRequestType;
    const hotel = await this.content.hotel(ctx.tenantId, ctx.hotelId);
    const today = hotelToday(hotel);
    const res = await this.sessionReservation(ctx);
    const live = res && ACTIVE.includes(res.status) ? res : null;
    const row = this.requests.create({ tenantId: ctx.tenantId, hotelId: hotel.id, type, status: 'new', title: TITLES[type] || '', data: {}, guests: 1, amount: '0', reservationId: live?.id ?? null });
    row.guestName = live?.guestName || siteText(dto?.name, 200) || null;
    row.phone = phoneOf(dto?.phone) || live?.guestPhone || null;
    row.email = siteEmail(dto?.email) || live?.guestEmail || null;
    row.comment = siteText(dto?.comment, 2000) || null;
    const needContact = () => {
      if (!row.guestName) throw siteBad('HOTEL_SITE_NAME', 'Укажите имя');
      if (!row.phone && !row.email) throw siteBad('HOTEL_SITE_CONTACT', 'Укажите телефон или email');
    };
    const date = (v: unknown) => {
      if (!isIsoDate(v) || v < today || v > addSiteDays(today, 730)) throw siteBad('HOTEL_SITE_DATES', 'Выберите дату');
      return v;
    };
    const section = ITEM_SECTION[type];

    if (section) {
      needContact();
      const item = isUuid(dto?.itemId) ? await this.items.findOne({ where: { id: dto.itemId, tenantId: ctx.tenantId, hotelId: hotel.id, active: true, section: section as any } }) : null;
      if (!item || !item.bookable) throw new NotFoundException({ code: 'HOTEL_SITE_ITEM', message: 'Услуга не найдена' });
      row.itemId = item.id;
      row.title = item.name;
      if (type === 'kids') return this.kids(row, item, dto, today, live, date);
      row.date = date(dto?.date);
      row.guests = Math.min(50, Math.max(1, Math.round(siteNum(dto?.guests) || 1)));
      if (!this.content.worksOn(item, row.date!)) throw siteBad('HOTEL_SITE_CLOSED_DAY', 'В этот день записи нет — выберите другой');
      const time = siteText(dto?.time, 5);
      if (item.times.length && !item.times.includes(time)) throw siteBad('HOTEL_SITE_TIME', 'Выберите время');
      row.time = item.times.length ? time : null;
      row.amount = String(this.content.amountFor(item, row.guests));
      row.data = { place: item.place, duration: item.duration };
      const slots = item.times.length ? await this.content.slots(ctx.tenantId, hotel.id, item.id, row.date!) : null;
      if (slots?.slots.find((s) => s.time === row.time)?.free === false) throw siteBad('HOTEL_SITE_SLOT_TAKEN', 'Это время уже занято — выберите другое');
      return this.view(await this.saveInSlot(row, item));
    }

    if (type === 'event_request') {
      needContact();
      row.guests = Math.min(5000, Math.max(1, Math.round(siteNum(dto?.guests) || 1)));
      row.data = { kind: siteText(dto?.kind, 80), when: siteText(dto?.when, 80) };
      if (isIsoDate(dto?.date)) row.date = date(dto.date);
      row.title = `${TITLES.event_request}${row.data.kind ? `: ${row.data.kind}` : ''}`.slice(0, 255);
      return this.view(await this.withLead(await this.saveNumbered(row)));
    }
    if (type === 'contact') {
      needContact();
      if (!row.comment) throw siteBad('HOTEL_SITE_TEXT', 'Напишите сообщение');
      return this.view(await this.withLead(await this.saveNumbered(row)));
    }
    if (type === 'newsletter') {
      const email = siteEmail(dto?.email);
      if (!email) throw siteBad('HOTEL_SITE_EMAIL', 'Проверьте email');
      const have = await this.requests.findOne({ where: { tenantId: ctx.tenantId, hotelId: hotel.id, type: 'newsletter', email } });
      // «уже подписаны» не говорим — это раскрыло бы, чей адрес есть в базе
      if (!have) await this.saveNumbered(Object.assign(row, { email, reservationId: null, guestName: null, phone: null, comment: null, status: 'done' as const }));
      return { ok: true };
    }

    // ниже — только для гостя с найденной бронью
    if (!live) throw siteBad('HOTEL_SITE_NEED_BOOKING', 'Сначала найдите свою бронь по номеру и фамилии');
    if (type === 'message') {
      if (!row.comment) throw siteBad('HOTEL_SITE_TEXT', 'Напишите сообщение');
      return this.view(await this.saveNumbered(row));
    }
    if (type === 'change_dates') {
      row.data = { checkIn: date(dto?.checkIn), checkOut: date(dto?.checkOut), guests: siteText(dto?.guestsText, 200) };
      if (row.data.checkOut <= row.data.checkIn) throw siteBad('HOTEL_SITE_DATES', 'Выезд должен быть позже заезда');
      return this.view(await this.saveNumbered(row));
    }
    if (type === 'guest') {
      const topic = SITE_GUEST_TOPICS[String(dto?.topic)] ? String(dto.topic) : 'other';
      row.title = SITE_GUEST_TOPICS[topic].title;
      row.data = { topic, room: siteText(dto?.room, 20), when: siteText(dto?.when, 80) };
      if (!row.comment) throw siteBad('HOTEL_SITE_TEXT', 'Напишите, что нужно');
      const saved = await this.saveNumbered(row);
      // гость уже в отеле — заявка сразу у службы (уборка, техники), со статусом оттуда
      if (live.status === 'checked_in') {
        const text = [row.data.room && `Номер со слов гостя: ${row.data.room}`, row.data.when && `Когда: ${row.data.when}`, `${row.title}: ${row.comment}`].filter(Boolean).join('. ');
        const req = await this.guestCare.websiteCreate(ctx.tenantId, hotel, { category: SITE_GUEST_TOPICS[topic].care, text, reservation: live });
        saved.guestRequestId = req.id;
        await this.requests.save(saved);
      }
      return this.view(saved);
    }
    throw siteBad('HOTEL_SITE_REQUEST_TYPE', 'Неизвестный тип заявки');
  }

  /** Мини-клуб: ребёнок, дни, кто забирает. Только для гостей отеля — персоналу важно, чей это ребёнок. */
  private async kids(row: HotelSiteRequest, item: HotelSiteItem, dto: any, today: string, live: HotelReservation | null, date: (v: unknown) => string) {
    if (!live) throw siteBad('HOTEL_SITE_NEED_BOOKING', 'Запись в мини-клуб привязывается к брони: сначала найдите её по номеру и фамилии');
    const child = siteText(dto?.childName, 120);
    const age = Math.round(siteNum(dto?.childAge));
    if (!child || age < 0 || age > 17) throw siteBad('HOTEL_SITE_CHILD', 'Укажите имя и возраст ребёнка');
    const dates = [...new Set((Array.isArray(dto?.dates) ? dto.dates : []).slice(0, 60).map(date))].sort() as string[];
    if (!dates.length) throw siteBad('HOTEL_SITE_DATES', 'Выберите дни');
    if (dates.some((d) => d < live.checkIn || d > live.checkOut)) throw siteBad('HOTEL_SITE_STAY_DATES', 'Выберите дни внутри вашего проживания');
    const [from, to] = [siteNum(item.data?.ageFrom), siteNum(item.data?.ageTo) || 17];
    if (age < from || age > to) throw siteBad('HOTEL_SITE_CHILD_AGE', `Эта группа — для детей ${from}–${to} лет`);
    const pickup = siteText(dto?.pickup, 300);
    if (!pickup) throw siteBad('HOTEL_SITE_PICKUP', 'Укажите, кто забирает ребёнка');
    row.date = dates[0];
    row.title = `${item.name} · ${child}`.slice(0, 255);
    row.data = { childName: child, childAge: age, dates, pickup };
    return this.view(await this.saveNumbered(row));
  }

  private async nextNumber(m: Repository<HotelSiteRequest>, tenantId: string, hotelId: string) {
    const [x] = await m.manager.query(`SELECT COALESCE(MAX(number), 1000) + 1 AS n FROM hotel_site_requests WHERE "tenantId" = $1 AND "hotelId" = $2`, [tenantId, hotelId]);
    return Number(x?.n) || 1001;
  }

  /** Номер заявки и места на время — под одной блокировкой отеля: двое не займут последнее место */
  private async saveInSlot(row: HotelSiteRequest, item: HotelSiteItem | null) {
    const saved = await this.requests.manager.transaction(async (em) => {
      await em.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`hotel-site:${row.hotelId}`]);
      const repo = em.getRepository(HotelSiteRequest);
      if (item && item.capacity !== null) {
        const same = await repo.find({ where: { itemId: item.id, date: row.date!, time: row.time ? row.time : IsNull(), status: In(['new', 'confirmed', 'done']) } });
        const left = item.capacity - same.reduce((s, x) => s + Number(x.guests || 1), 0);
        if (row.guests > left) throw siteBad('HOTEL_SITE_SLOT_TAKEN', left > 0 ? `На это время осталось мест: ${left}` : 'Это время уже занято — выберите другое');
      }
      row.number = await this.nextNumber(repo, row.tenantId, row.hotelId);
      return repo.save(row);
    });
    if (saved.type !== 'newsletter') void this.notify(saved);
    return saved;
  }

  private saveNumbered(row: HotelSiteRequest) {
    return this.saveInSlot(row, null);
  }

  /** Запросы людей, которых ещё нет в PMS (мероприятие, вопрос), — лидом в продажи */
  private async withLead(row: HotelSiteRequest) {
    try {
      const repo = this.requests.manager.getRepository(Lead);
      const lead = await repo.save(repo.create({
        tenantId: row.tenantId, name: row.guestName, phone: row.phone?.slice(0, 50) || null, email: row.email, status: 'new', source: 'hotel_website',
        meta: { message: [row.title, row.data?.when && `Когда: ${row.data.when}`, row.type === 'event_request' && `Гостей: ${row.guests}`, row.comment].filter(Boolean).join('\n'), channel: 'hotel_website', hotelId: row.hotelId, hotelSiteRequestId: row.id, hotelSiteRequestNumber: row.number },
      } as any) as unknown as Lead);
      row.leadId = lead.id;
      return await this.requests.save(row);
    } catch (e) {
      // сама заявка уже сохранена и видна в «Сайт → Заявки»
      this.log.error(`Лид из заявки ${row.id} не создан: ${(e as Error).message}`);
      return row;
    }
  }

  /** Колокольчик владельцу и менеджерам */
  async notify(row: Pick<HotelSiteRequest, 'tenantId' | 'hotelId' | 'id' | 'number' | 'title' | 'guestName' | 'date' | 'time' | 'comment'>) {
    try {
      const staff = await this.requests.manager.getRepository(StaffUser).find({ where: { tenantId: row.tenantId, isActive: true } as any });
      const admins = staff.filter((u: any) => u.role === 'owner' || u.role === 'manager').map((u: any) => (isUuid(u.externalId) ? u.externalId : u.id));
      const body = [row.guestName, row.date && `${row.date.split('-').reverse().join('.')}${row.time ? ` ${row.time}` : ''}`, row.comment].filter(Boolean).join(' · ').slice(0, 300);
      await this.moduleRef.get(NotificationsService, { strict: false }).create(row.tenantId, admins, `Сайт отеля, №${row.number}: ${row.title}`.slice(0, 255), body || row.title, { type: 'hotel_site_request', requestId: row.id, link: `/hotels/website?hotelId=${row.hotelId}&tab=requests` });
    } catch (e) {
      this.log.warn(`Уведомление о заявке ${row.id}: ${(e as Error).message}`);
    }
  }

  /** То, что видит гость (без внутренних заметок) */
  view(r: HotelSiteRequest) {
    return { id: r.id, number: r.number, type: r.type, status: r.status, title: r.title, date: r.date, time: r.time, guests: r.guests, amount: siteNum(r.amount), comment: r.comment, reply: r.reply, repliedAt: r.repliedAt, createdAt: r.createdAt, data: r.data };
  }

  async forReservations(tenantId: string, reservationIds: string[]) {
    if (!reservationIds.length) return [];
    const rows = await this.requests.find({ where: { tenantId, reservationId: In(reservationIds) }, order: { createdAt: 'ASC' }, take: 300 });
    // статус заявки проживающего ведёт Guest Care
    const ids = rows.map((r) => r.guestRequestId).filter(Boolean) as string[];
    const care = ids.length ? await this.care.find({ where: { tenantId, id: In(ids) } }) : [];
    return rows.map((r) => {
      const c = care.find((x) => x.id === r.guestRequestId);
      return { ...this.view(r), reservationId: r.reservationId, ...(c ? { status: (c.status === 'in_progress' ? 'confirmed' : c.status) as HotelSiteRequestStatus } : {}) };
    });
  }

  /** Гость отменяет свою запись */
  async guestCancel(ctx: HotelSiteContext, id: string) {
    const res = await this.sessionReservation(ctx);
    const row = res && (await this.requests.findOne({ where: { id, tenantId: ctx.tenantId, reservationId: res.id } }));
    if (!row) throw new NotFoundException({ code: 'HOTEL_SITE_REQUEST', message: 'Заявка не найдена' });
    if (row.folioLineId || !['new', 'confirmed'].includes(row.status)) throw siteBad('HOTEL_SITE_REQUEST_CLOSED', 'Эту запись уже нельзя отменить на сайте — напишите отелю');
    row.status = 'cancelled';
    return this.view(await this.requests.save(row));
  }

  // ─── персонал ───

  async list(tenantId: string, q: { hotelId?: string; status?: string; type?: string }) {
    const hotel = await this.content.hotel(tenantId, String(q.hotelId || ''));
    const where: any = { tenantId, hotelId: hotel.id };
    if (q.type) where.type = q.type;
    else where.type = Not('newsletter');
    if ((HOTEL_SITE_REQUEST_STATUSES as readonly string[]).includes(String(q.status))) where.status = q.status;
    const rows = await this.requests.find({ where, order: { createdAt: 'DESC' }, take: 500 });
    const ids = [...new Set(rows.map((r) => r.reservationId).filter(Boolean))] as string[];
    const res = ids.length ? await this.reservations.find({ where: { tenantId, id: In(ids) } }) : [];
    const fresh = await this.requests.count({ where: { tenantId, hotelId: hotel.id, status: 'new', type: Not('newsletter') } });
    return {
      currency: (hotel.currency || '').toUpperCase(),
      newCount: fresh,
      items: rows.map((r) => {
        const b = res.find((x) => x.id === r.reservationId);
        return { ...r, amount: siteNum(r.amount), booking: b ? { id: b.id, code: b.bookingCode, checkIn: b.checkIn, checkOut: b.checkOut, status: b.status } : null };
      }),
    };
  }

  /** Решение, ответ гостю, заметка. charge — начислить сумму в счёт гостя (один раз). */
  async update(tenantId: string, id: string, dto: { status?: string; reply?: string | null; note?: string | null; charge?: boolean }, actor: string | null) {
    const row = await this.requests.findOne({ where: { id, tenantId } });
    if (!row) throw new NotFoundException('Заявка не найдена');
    if (dto.reply !== undefined) {
      row.reply = siteText(dto.reply, 2000) || null;
      row.repliedAt = row.reply ? new Date() : null;
    }
    if (dto.note !== undefined) row.note = siteText(dto.note, 2000) || null;
    if (dto.charge) {
      if (row.folioLineId) throw siteBad('HOTEL_SITE_CHARGED', 'Сумма уже начислена в счёт гостя');
      if (!row.reservationId || !(siteNum(row.amount) > 0)) throw siteBad('HOTEL_SITE_CHARGE', 'Начислить можно только платную заявку с бронью');
      const line = await this.folio.postLine(tenantId, row.reservationId, { kind: 'extra', description: `${row.title} (сайт, №${row.number})`, quantity: 1, unitPrice: String(siteRound(siteNum(row.amount))) }, actor);
      row.folioLineId = line.id;
      if (row.status === 'new') dto.status = dto.status || 'confirmed';
    }
    if (dto.status !== undefined && dto.status !== row.status) {
      if (!(HOTEL_SITE_REQUEST_STATUSES as readonly string[]).includes(dto.status)) throw siteBad('HOTEL_SITE_STATUS', 'Неизвестный статус');
      if (row.folioLineId && ['declined', 'cancelled'].includes(dto.status)) throw siteBad('HOTEL_SITE_CHARGED', 'Сумма начислена в счёт гостя — сначала сторнируйте её в счёте');
      row.status = dto.status as HotelSiteRequestStatus;
      row.decidedBy = actor;
      row.decidedAt = new Date();
    }
    return this.requests.save(row);
  }
}
