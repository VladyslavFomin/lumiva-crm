import { Injectable, Logger, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { createHmac, randomInt, timingSafeEqual } from 'crypto';
import { In, IsNull, MoreThan, Repository } from 'typeorm';
import { TenantMailService } from '../mail/tenant-mail.service';
import { HotelReservation } from './hotel-reservation.entity';
import { HotelRoomType } from './hotel-room-type.entity';
import { HotelGuestProfile } from './hotel-guest-profile.entity';
import { HotelLoyaltyMember } from './hotel-loyalty.entities';
import { HotelExtraService } from './hotel-folio.entities';
import { HotelUpsellRequest } from './hotel-precheckin.entities';
import { HotelReservationsService } from './hotel-reservations.service';
import { HotelPrecheckinService } from './hotel-precheckin.service';
import { HotelPaymentLinksService } from './hotel-payment-links.service';
import { HotelFolioService, hotelToday } from './hotel-folio.service';
import { HotelLoyaltyService } from './hotel-loyalty.service';
import { HotelGuestProfilesService } from './hotel-guest-profiles.service';
import { HotelSiteLogin, HotelSiteSettings } from './hotel-site.entities';
import type { HotelSiteContext } from './hotel-site-key.guard';
import { HotelSiteContentService, addSiteDays, siteNights } from './hotel-site-content.service';
import { HotelSiteRequestsService } from './hotel-site-requests.service';
import { HotelSiteLimiter, isUuid, newBookingCode, signSiteSession, siteBad, siteEmail, siteNum, siteRound, siteText, surnameMatches } from './hotel-site.util';

const HOUR = 3600_000;
const esc = (s: string) => String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
const PREFS: string[] = ['high_floor', 'low_floor', 'quiet_room', 'sea_view', 'twin_beds', 'double_bed', 'extra_pillow', 'baby_cot'];

/** Бронирование с сайта, «Моя бронь» и вход в клуб. Цены, места и условия считает PMS — сумму из запроса не принимаем. */
@Injectable()
export class HotelSiteBookingService {
  private readonly log = new Logger(HotelSiteBookingService.name);
  readonly limiter = new HotelSiteLimiter();

  constructor(
    @InjectRepository(HotelReservation) private readonly reservations: Repository<HotelReservation>,
    @InjectRepository(HotelRoomType) private readonly roomTypes: Repository<HotelRoomType>,
    @InjectRepository(HotelGuestProfile) private readonly profiles: Repository<HotelGuestProfile>,
    @InjectRepository(HotelLoyaltyMember) private readonly members: Repository<HotelLoyaltyMember>,
    @InjectRepository(HotelExtraService) private readonly extras: Repository<HotelExtraService>,
    @InjectRepository(HotelUpsellRequest) private readonly upsells: Repository<HotelUpsellRequest>,
    @InjectRepository(HotelSiteSettings) private readonly settings: Repository<HotelSiteSettings>,
    @InjectRepository(HotelSiteLogin) private readonly logins: Repository<HotelSiteLogin>,
    private readonly content: HotelSiteContentService,
    private readonly requests: HotelSiteRequestsService,
    private readonly res: HotelReservationsService,
    private readonly precheckin: HotelPrecheckinService,
    private readonly payLinks: HotelPaymentLinksService,
    private readonly folio: HotelFolioService,
    private readonly loyalty: HotelLoyaltyService,
    private readonly guests: HotelGuestProfilesService,
    private readonly mail: TenantMailService,
  ) {}

  // ─── бронирование ───

  private extraQuantity(e: HotelExtraService, asked: unknown, guests: number, nights: number) {
    const def = e.priceMode === 'per_night' ? nights : e.priceMode === 'per_person' ? guests : 1;
    return Math.min(99, Math.max(1, Math.round(siteNum(asked)) || def));
  }

  async book(ctx: HotelSiteContext, dto: any) {
    const hotel = await this.content.hotel(ctx.tenantId, ctx.hotelId);
    const stay = await this.content.stay(hotel, dto || {});
    const firstName = siteText(dto?.firstName, 90);
    const lastName = siteText(dto?.lastName, 90);
    const email = siteEmail(dto?.email);
    const phone = siteText(dto?.phone, 40);
    if (!firstName || !lastName) throw siteBad('HOTEL_SITE_NAME', 'Укажите имя и фамилию');
    if (!email) throw siteBad('HOTEL_SITE_EMAIL', 'Проверьте email');
    if (phone.replace(/\D/g, '').length < 7) throw siteBad('HOTEL_SITE_PHONE', 'Проверьте телефон');
    if (dto?.terms !== true) throw siteBad('HOTEL_SITE_TERMS', 'Нужно согласие с условиями бронирования');
    const room = isUuid(dto?.roomId) ? (await this.content.visibleRooms(ctx.tenantId, hotel.id)).find((t) => t.id === dto.roomId) : null;
    if (!room) throw siteBad('HOTEL_SITE_ROOM', 'Выберите номер');
    const plans = await this.content.websitePlans(ctx.tenantId, hotel.id, room.id);
    const plan = plans.find((p) => p.id === dto?.ratePlanId) || null;
    if (plans.length && !plan) throw siteBad('HOTEL_SITE_RATE', 'Выберите тариф');

    const quote = await this.content.quote(ctx.tenantId, room.id, stay, plan?.id ?? null);
    if (this.content.problem(quote)) throw siteBad('HOTEL_SITE_UNAVAILABLE', 'На эти даты номер уже не продаётся — выберите другие даты или номер');
    // гость видел другую цену (за это время её поменяли) — не бронируем молча дороже
    if (dto?.expectedTotal !== undefined && Math.abs(siteNum(dto.expectedTotal) - quote.total) > 0.01) {
      throw siteBad('HOTEL_SITE_PRICE_CHANGED', `Цена изменилась: сейчас ${quote.total} ${(hotel.currency || '').toUpperCase()}`);
    }

    // двойное нажатие или повтор после обрыва связи — отдаём ту же бронь
    const guestName = `${firstName} ${lastName}`;
    const twin = await this.reservations.findOne({
      where: { tenantId: ctx.tenantId, hotelId: hotel.id, roomTypeId: room.id, source: 'website', guestEmail: email, guestName, checkIn: stay.checkIn, checkOut: stay.checkOut, status: 'pending', createdAt: MoreThan(new Date(Date.now() - 3 * 60_000)) } as any,
    });
    if (twin) return this.bookedView(ctx, twin);

    const site = await this.settings.findOne({ where: { tenantId: ctx.tenantId, hotelId: hotel.id } });
    const r = await this.res.create(
      ctx.tenantId,
      {
        hotelId: hotel.id, roomTypeId: room.id, checkIn: stay.checkIn, checkOut: stay.checkOut, adults: stay.adults, childAges: stay.childAges, pax: stay.adults + stay.childAges.length,
        guestName, guestEmail: email, guestPhone: phone, priceMode: 'auto', status: 'pending', source: 'website', ratePlanId: plan?.id ?? 'none',
        notes: siteText(dto?.comment, 2000) || null, bookingCode: await this.freeCode(site?.bookingPrefix || 'RES'),
      } as any,
      null,
    );

    // дополнительные услуги — заявками к брони: отель подтверждает, сумма попадает в счёт гостя
    const list = Array.isArray(dto?.extras) ? dto.extras.slice(0, 20) : [];
    for (const w of list) await this.addExtra(ctx, r, w).catch((e) => this.log.warn(`Услуга к брони ${r.id}: ${(e as Error).message}`));

    if (dto?.club === true) await this.enroll(ctx, r.id).catch((e) => this.log.warn(`Клуб для брони ${r.id}: ${(e as Error).message}`));
    return this.bookedView(ctx, r);
  }

  private async bookedView(ctx: HotelSiteContext, r: HotelReservation) {
    return { code: r.bookingCode, session: signSiteSession({ kind: 'booking', hotelId: ctx.hotelId, sub: r.id }, 24), booking: await this.view(ctx, r) };
  }

  private async freeCode(prefix: string) {
    for (let i = 0; i < 10; i++) {
      const code = newBookingCode(prefix);
      if (!(await this.reservations.findOne({ where: { bookingCode: code }, select: ['id'] as any }))) return code;
    }
    throw new Error('Не удалось подобрать код брони');
  }

  private async enroll(ctx: HotelSiteContext, reservationId: string) {
    const program = await this.loyalty.programForHotel(ctx.tenantId, ctx.hotelId);
    const r = await this.reservations.findOne({ where: { id: reservationId, tenantId: ctx.tenantId } });
    if (program && r?.guestProfileId) await this.loyalty.enroll(ctx.tenantId, program.id, r.guestProfileId);
  }

  // ─── «Моя бронь» ───

  /** Код брони + фамилия. Неверный код и неверная фамилия — один ответ; перебор ограничен по коду и по посетителю. */
  async lookup(ctx: HotelSiteContext, dto: any, visitor: string) {
    const code = siteText(dto?.code, 64).toUpperCase().replace(/\s+/g, '');
    const fails = [`fail:${ctx.hotelId}:${code}`, `failv:${ctx.hotelId}:${visitor}`];
    if (this.limiter.count(fails[0], 15 * 60_000) >= 8 || this.limiter.count(fails[1], 15 * 60_000) >= 20) throw siteBad('HOTEL_SITE_LOOKUP_LIMIT', 'Слишком много попыток — повторите через 15 минут');
    const r = code.length >= 5 ? await this.reservations.findOne({ where: { tenantId: ctx.tenantId, hotelId: ctx.hotelId, bookingCode: code } }) : null;
    if (!r || !surnameMatches(r.guestName, siteText(dto?.lastName, 90))) {
      fails.forEach((k) => this.limiter.hit(k));
      throw new NotFoundException({ code: 'HOTEL_SITE_BOOKING_NOT_FOUND', message: 'Бронь не найдена: проверьте номер и фамилию' });
    }
    return this.bookedView(ctx, r);
  }

  /** Бронь текущей сессии: своя (вход по коду) или любая бронь профиля (вход в клуб) */
  async current(ctx: HotelSiteContext, id?: string): Promise<HotelReservation> {
    let r: HotelReservation | null = null;
    if (ctx.session?.kind === 'booking' && (!id || id === ctx.session.sub)) r = await this.requests.sessionReservation(ctx);
    if (ctx.session?.kind === 'club' && isUuid(id)) {
      const ids = await this.sameEmailProfiles(ctx, ctx.session.sub);
      r = ids.length ? await this.reservations.findOne({ where: { id, tenantId: ctx.tenantId, hotelId: ctx.hotelId, guestProfileId: In(ids) } }) : null;
    }
    if (!r) throw new UnauthorizedException({ code: 'HOTEL_SITE_SESSION', message: 'Войдите ещё раз: номер брони и фамилия' });
    return r;
  }

  /** Открыть свою бронь из кабинета клуба — выдаём сессию этой брони */
  async openFromClub(ctx: HotelSiteContext, id: string) {
    return this.bookedView(ctx, await this.current(ctx, id));
  }

  async view(ctx: HotelSiteContext, r: HotelReservation) {
    const hotel = await this.content.hotel(ctx.tenantId, ctx.hotelId);
    const [room, fo, ups, reqs, plans, pre, program] = await Promise.all([
      this.roomTypes.findOne({ where: { id: r.roomTypeId, tenantId: ctx.tenantId } }),
      this.folio.folio(ctx.tenantId, r.id),
      this.upsells.find({ where: { tenantId: ctx.tenantId, reservationId: r.id }, order: { createdAt: 'ASC' } }),
      this.requests.forReservations(ctx.tenantId, [r.id]),
      this.content.websitePlans(ctx.tenantId, hotel.id, r.roomTypeId),
      this.precheckin.link(ctx.tenantId, r.id).catch(() => null),
      this.loyalty.programForHotel(ctx.tenantId, hotel.id),
    ]);
    const open = ['pending', 'confirmed'].includes(r.status);
    const plan = plans.find((p) => p.id === r.ratePlanId) || null;
    const quote = open ? await this.res.cancellationQuote(ctx.tenantId, r.id).catch(() => null) : null;
    const g = fo.summary.folios.guest;
    const pay = open || r.status === 'checked_in' ? await this.payLinks.suggest(ctx.tenantId, r.id).catch(() => null) : null;
    const childAges = (r.childAges || []).filter((a): a is number => a !== null && a !== undefined);
    const waiting = ups.filter((u) => u.status === 'requested').reduce((s, u) => s + siteNum(u.amount), 0);
    const freeDays = plan?.refundable && plan.cancellationPolicy?.length ? Math.max(...plan.cancellationPolicy.map((x) => x.daysBefore)) : null;
    const freeUntil = freeDays !== null ? addSiteDays(r.checkIn, -freeDays) : null;
    const today = hotelToday(hotel);
    return {
      id: r.id, code: r.bookingCode, status: r.status, createdAt: r.createdAt, guestName: r.guestName, checkIn: r.checkIn, checkOut: r.checkOut, nights: siteNights(r.checkIn, r.checkOut),
      adults: Math.max(1, (r.pax || 1) - (r.childAges?.length || 0)), childAges, boardType: r.boardType, currency: (hotel.currency || '').toUpperCase(), notes: r.notes,
      room: { id: r.roomTypeId, name: room?.name || '', coverPhotoUrl: room?.coverPhotoUrl || null },
      rate: plan ? { name: plan.name, refundable: plan.refundable, freeCancelUntil: freeUntil } : null,
      times: { checkIn: hotel.checkInTime, checkOut: hotel.checkOutTime },
      money: {
        accommodation: fo.summary.accommodation, extras: g.extras, paid: g.payments, balance: Math.max(0, g.balance), requested: siteRound(waiting),
        prepayment: siteNum(r.depositAmount), prepaymentLeft: Math.max(0, siteRound(siteNum(r.depositAmount) - g.payments)), prepaymentDue: r.depositDueDate || null,
        payments: (r.payments || []).filter((p) => p.folio !== 'partner').map((p) => ({ date: p.date, amount: siteNum(p.amount), method: p.method })),
        payOnline: !!pay?.provider && pay.currencySupported && g.balance > 0,
      },
      cancel: { allowed: open && r.source === 'website' && r.checkIn > today, fee: quote ? siteRound(quote.suggestedFee) : 0, nonRefundable: !!quote?.nonRefundable },
      extras: [
        ...ups.map((u) => ({ id: u.id, name: u.name, quantity: siteNum(u.quantity), amount: siteNum(u.amount), status: u.status, kind: u.kind })),
        // начислено напрямую (на ресепшн, в ресторане) — гость видит в счёте
        ...(fo.lines || []).filter((l: any) => !l.voided && !l.voidOfId && l.folio !== 'partner' && !ups.some((u) => u.folioLineId === l.id) && !reqs.some((q) => q.title && String(l.description).startsWith(`${q.title} (сайт, №${q.number})`))).map((l: any) => ({ id: l.id, name: l.description, quantity: siteNum(l.quantity), amount: siteNum(l.amount), status: 'charged', kind: l.kind })),
      ],
      requests: reqs,
      checkin: pre
        ? {
            open, completedAt: pre.completedAt,
            // документы на сайт не возвращаем — только имена и «заполнено»
            guests: (r.guests || []).map((x) => ({ fullName: x.fullName, done: !!(x.fullName && x.birthDate && (x.passportNumber || x.tcKimlikNo)) })),
            total: Math.max(1, r.pax || 1),
          }
        : null,
      points: program?.settings.points.enabled ? Math.floor(siteNum(r.total) * siteNum(program.settings.points.earnPerUnit)) : 0,
    };
  }

  async addExtra(ctx: HotelSiteContext, r: HotelReservation, w: any) {
    if (!['pending', 'confirmed', 'checked_in'].includes(r.status)) throw siteBad('HOTEL_SITE_BOOKING_CLOSED', 'Бронь закрыта');
    const e = isUuid(w?.id) ? await this.extras.findOne({ where: { id: w.id, tenantId: ctx.tenantId, hotelId: ctx.hotelId, active: true, sellOnline: true } }) : null;
    if (!e) throw new NotFoundException({ code: 'HOTEL_SITE_EXTRA', message: 'Услуга не найдена' });
    const quantity = this.extraQuantity(e, w.quantity, Math.max(1, r.pax || 1), siteNights(r.checkIn, r.checkOut));
    const same = await this.upsells.findOne({ where: { tenantId: ctx.tenantId, reservationId: r.id, extraServiceId: e.id, status: 'requested' } });
    const row = same || this.upsells.create({ tenantId: ctx.tenantId, hotelId: ctx.hotelId, reservationId: r.id, kind: 'extra', extraServiceId: e.id, status: 'requested' });
    row.name = e.name.slice(0, 255);
    row.quantity = String(quantity);
    row.amount = String(siteRound(siteNum(e.price) * quantity));
    return this.upsells.save(row);
  }

  async removeExtra(ctx: HotelSiteContext, r: HotelReservation, id: string) {
    const row = isUuid(id) ? await this.upsells.findOne({ where: { id, tenantId: ctx.tenantId, reservationId: r.id } }) : null;
    if (!row) throw new NotFoundException({ code: 'HOTEL_SITE_EXTRA', message: 'Услуга не найдена' });
    if (row.status !== 'requested') throw siteBad('HOTEL_UPSELL_DECIDED', 'Отель уже ответил на эту заявку — напишите нам, чтобы её изменить');
    await this.upsells.delete({ id: row.id });
  }

  /** Онлайн-регистрация — та же, что по ссылке из письма: паспорта в бронь, прибытие и пожелания в регистрацию */
  async checkin(ctx: HotelSiteContext, r: HotelReservation, dto: any) {
    const { p } = await this.precheckin.ensure(ctx.tenantId, r.id);
    const guests = (Array.isArray(dto?.guests) ? dto.guests : []).slice(0, 12).map((g: any, i: number) => {
      const old = (r.guests || [])[i];
      // пустые поля уже заполненного гостя не стирают то, что есть в брони
      return {
        id: old?.id, fullName: siteText(g?.fullName, 200) || old?.fullName || '', birthDate: siteText(g?.birthDate, 10) || old?.birthDate || '', gender: siteText(g?.gender, 1) || old?.gender || '',
        nationalityCode: siteText(g?.nationalityCode, 3) || old?.nationalityCode || '', documentType: siteText(g?.documentType, 12) || old?.documentType || 'passport',
        passportNumber: siteText(g?.passportNumber, 40) || old?.passportNumber || '', passportExpiry: siteText(g?.passportExpiry, 10) || old?.passportExpiry || '', tcKimlikNo: old?.tcKimlikNo || '',
      };
    });
    await this.precheckin.publicSubmit(p.token, { consent: dto?.consent === true, guests, language: 'ru', needTransfer: p.needTransfer, preferences: p.preferences,
      // гостей заполняют по одному: пустые поля поездки не стирают указанное раньше
      eta: dto?.eta || p.eta, flight: dto?.flight || p.flight, requests: dto?.requests || p.requests,
    });
  }

  /** Ссылка на оплату: предоплата по тарифу или весь остаток */
  async payLink(ctx: HotelSiteContext, r: HotelReservation, dto: any) {
    const s = await this.payLinks.suggest(ctx.tenantId, r.id);
    const full = dto?.mode === 'full' || !(s.depositLeft > 0);
    const amount = full ? s.balance.guest : Math.min(s.depositLeft, s.balance.guest);
    const mine = (await this.payLinks.list(ctx.tenantId, { reservationId: r.id, status: 'pending' })).find((q: any) => q.origin === 'website' && Math.abs(q.amount - amount) < 0.01 && new Date(q.expiresAt).getTime() > Date.now());
    const q: any = mine || (await this.payLinks.create(ctx.tenantId, { reservationId: r.id, kind: full ? 'balance' : 'deposit', amount, expiresInDays: 2 }, null, 'website'));
    return { url: q.url, amount: q.amount, currency: q.currency };
  }

  async cancel(ctx: HotelSiteContext, r: HotelReservation, dto: any) {
    const v = await this.view(ctx, r);
    if (!v.cancel.allowed) throw siteBad('HOTEL_SITE_CANCEL', 'Эту бронь на сайте отменить нельзя — напишите отелю');
    if (siteNum(dto?.fee) !== v.cancel.fee) throw siteBad('HOTEL_SITE_CANCEL_FEE', `Штраф за отмену сейчас: ${v.cancel.fee} ${v.currency}`);
    await this.res.cancel(ctx.tenantId, r.id, { reason: 'guest_request', note: siteText(dto?.note, 500) || 'Гость отменил на сайте' }, null);
  }

  // ─── клуб ───

  private codeHash(hotelId: string, email: string, code: string) {
    return createHmac('sha256', process.env.SECRETS_ENCRYPTION_KEY || process.env.JWT_SECRET || '').update(`hotel-site-code:${hotelId}:${email}:${code}`).digest('hex');
  }

  /** Код входа на почту. Ответ одинаковый для знакомых и новых адресов. */
  async sendCode(ctx: HotelSiteContext, dto: any, visitor: string) {
    const email = siteEmail(dto?.email);
    if (!email) throw siteBad('HOTEL_SITE_EMAIL', 'Проверьте email');
    if (!(await this.loyalty.programForHotel(ctx.tenantId, ctx.hotelId))) throw siteBad('HOTEL_SITE_NO_CLUB', 'Программа лояльности у отеля не включена');
    this.limiter.take(`code:${ctx.hotelId}:${email}`, 4, HOUR);
    this.limiter.take(`codev:${ctx.hotelId}:${visitor}`, 12, HOUR);
    const hotel = await this.content.hotel(ctx.tenantId, ctx.hotelId);
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await this.logins.update({ tenantId: ctx.tenantId, hotelId: ctx.hotelId, email, usedAt: IsNull() }, { usedAt: new Date() });
    await this.logins.save(this.logins.create({ tenantId: ctx.tenantId, hotelId: ctx.hotelId, email, codeHash: this.codeHash(ctx.hotelId, email, code), expiresAt: new Date(Date.now() + 10 * 60_000) }));
    await this.mail.sendOrThrow(ctx.tenantId, {
      to: email,
      subject: `Код входа: ${code} — ${hotel.name}`,
      html: `<p>Ваш код для входа на сайт ${esc(hotel.name)}:</p><p style="font-size:28px;letter-spacing:6px"><b>${code}</b></p><p>Код действует 10 минут. Если вы его не запрашивали, ничего делать не нужно.</p>`,
    }).catch((e) => {
      this.log.error(`Код входа не отправлен: ${(e as Error).message}`);
      throw siteBad('HOTEL_SITE_MAIL', 'Письмо не отправилось. Войдите по номеру брони и фамилии или напишите отелю.');
    });
    return { ok: true };
  }

  async verifyCode(ctx: HotelSiteContext, dto: any) {
    const email = siteEmail(dto?.email);
    const code = siteText(dto?.code, 10).replace(/\D/g, '');
    const wrong = () => siteBad('HOTEL_SITE_CODE', 'Код не подходит или устарел');
    const row = email ? await this.logins.findOne({ where: { tenantId: ctx.tenantId, hotelId: ctx.hotelId, email, usedAt: IsNull(), expiresAt: MoreThan(new Date()) }, order: { createdAt: 'DESC' } }) : null;
    if (!row) throw wrong();
    // попытку занимаем до сравнения: параллельные запросы не получат больше пяти
    const taken = await this.logins.createQueryBuilder().update().set({ attempts: () => '"attempts" + 1' }).where('id = :id AND "attempts" < 5 AND "usedAt" IS NULL', { id: row.id }).execute();
    if (!taken.affected) throw wrong();
    if (code.length !== 6 || !timingSafeEqual(Buffer.from(row.codeHash), Buffer.from(this.codeHash(ctx.hotelId, email, code)))) throw wrong();
    await this.logins.update({ id: row.id }, { usedAt: new Date() });

    const program = await this.loyalty.programForHotel(ctx.tenantId, ctx.hotelId);
    if (!program) throw siteBad('HOTEL_SITE_NO_CLUB', 'Программа лояльности у отеля не включена');
    const same = await this.profiles.find({ where: { tenantId: ctx.tenantId, emailKey: email, anonymizedAt: IsNull() }, order: { createdAt: 'ASC' } });
    const cards = same.length ? await this.members.find({ where: { tenantId: ctx.tenantId, programId: program.id, profileId: In(same.map((p) => p.id)) } }) : [];
    let profile = same.find((p) => cards.some((c) => c.profileId === p.id)) || same[0] || null;
    if (!profile) profile = await this.guests.create(ctx.tenantId, { fullName: siteText(dto?.name, 200) || email.split('@')[0], email });
    await this.loyalty.enroll(ctx.tenantId, program.id, profile.id);
    return { session: signSiteSession({ kind: 'club', hotelId: ctx.hotelId, sub: profile.id }, 24 * 14), ...(await this.club({ ...ctx, session: { kind: 'club', hotelId: ctx.hotelId, sub: profile.id, exp: 0 } })) };
  }

  /** Профиль и его двойники с тем же подтверждённым адресом почты */
  private async sameEmailProfiles(ctx: HotelSiteContext, profileId: string): Promise<string[]> {
    const p = await this.profiles.findOne({ where: { id: profileId, tenantId: ctx.tenantId, anonymizedAt: IsNull() } });
    if (!p) return [];
    if (!p.emailKey) return [p.id];
    const same = await this.profiles.find({ where: { tenantId: ctx.tenantId, emailKey: p.emailKey, anonymizedAt: IsNull() }, select: ['id'] as any });
    return [...new Set([p.id, ...same.map((x) => x.id)])];
  }

  private async clubProfile(ctx: HotelSiteContext) {
    const p = ctx.session?.kind === 'club' ? await this.profiles.findOne({ where: { id: ctx.session.sub, tenantId: ctx.tenantId, anonymizedAt: IsNull() } }) : null;
    if (!p) throw new UnauthorizedException({ code: 'HOTEL_SITE_SESSION', message: 'Войдите в кабинет' });
    return p;
  }

  async club(ctx: HotelSiteContext) {
    const p = await this.clubProfile(ctx);
    const program = await this.loyalty.programForHotel(ctx.tenantId, ctx.hotelId);
    const member = program ? await this.members.findOne({ where: { tenantId: ctx.tenantId, programId: program.id, profileId: p.id } }) : null;
    const ids = await this.sameEmailProfiles(ctx, p.id);
    const rows = await this.reservations.find({ where: { tenantId: ctx.tenantId, hotelId: ctx.hotelId, guestProfileId: In(ids) }, order: { checkIn: 'DESC' }, take: 50 });
    const types = rows.length ? await this.roomTypes.find({ where: { tenantId: ctx.tenantId, id: In([...new Set(rows.map((r) => r.roomTypeId))]) } }) : [];
    return {
      profile: { fullName: p.fullName, email: p.email, phone: p.phone, language: p.language, preferences: p.preferences || [], preferenceOptions: PREFS },
      card: member ? await this.loyalty.publicGet(member.token) : null,
      bookings: rows.map((r) => ({ id: r.id, code: r.bookingCode, status: r.status, checkIn: r.checkIn, checkOut: r.checkOut, adults: Math.max(1, (r.pax || 1) - (r.childAges?.length || 0)), children: r.childAges?.length || 0, roomName: types.find((t) => t.id === r.roomTypeId)?.name || '' })),
      requests: (await this.requests.forReservations(ctx.tenantId, rows.map((r) => r.id))).filter((x) => x.type !== 'message').reverse(),
    };
  }

  async saveProfile(ctx: HotelSiteContext, dto: any) {
    const p = await this.clubProfile(ctx);
    // email — это вход в кабинет: меняет его только отель
    const known = Array.isArray(dto?.preferences) ? dto.preferences.filter((x: unknown) => PREFS.includes(String(x))) : null;
    const keep = (p.preferences || []).filter((x) => !PREFS.includes(x));
    await this.guests.update(ctx.tenantId, p.id, {
      ...(siteText(dto?.fullName, 200) ? { fullName: siteText(dto.fullName, 200) } : {}),
      ...(dto?.phone !== undefined ? { phone: siteText(dto.phone, 40) || null } : {}),
      ...(['ru', 'uk', 'en', 'tr', 'de'].includes(dto?.language) ? { language: dto.language } : {}),
      ...(known ? { preferences: [...keep, ...known] } : {}),
    });
    return this.club(ctx);
  }
}
