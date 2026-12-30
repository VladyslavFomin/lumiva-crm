import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Patch, Query, Req, UseGuards } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { createHash } from 'crypto';
import { HotelSiteBookingService } from './hotel-site-booking.service';
import { HotelSiteContentService } from './hotel-site-content.service';
import { HotelSiteRequestsService } from './hotel-site-requests.service';
import { HotelSiteKeyGuard, SiteCtx, SiteScope, type HotelSiteContext } from './hotel-site-key.guard';

const HOUR = 3600_000;

/**
 * API сайта отеля: зовёт только сервер сайта с заголовком X-Site-Key (см. HotelSiteKeyGuard и md/hotel_website.md).
 * Отель определяется ключом. Гость на сайте входит кодом брони или кодом из письма — сессия в X-Guest-Session.
 */
@Controller('hotel-site')
// общий лимит «по адресу» не подходит: все посетители приходят с одного сервера сайта; свои потолки — ниже
@SkipThrottle({ short: true, medium: true, long: true })
@UseGuards(HotelSiteKeyGuard)
export class HotelSiteController {
  constructor(
    private readonly content: HotelSiteContentService,
    private readonly booking: HotelSiteBookingService,
    private readonly requests: HotelSiteRequestsService,
  ) {}

  /** Посетитель сайта (сервер сайта передаёт его адрес) — только для лимитов, в базу не пишем */
  private visitor(req: any) {
    return createHash('sha256').update(String(req.headers['x-site-visitor'] || '-').slice(0, 100)).digest('hex').slice(0, 16);
  }

  /** Потолок на ключ: если ключ украли, брони и заявки не сыплются без предела */
  private cap(ctx: HotelSiteContext, what: string, perHour: number) {
    this.booking.limiter.take(`${what}:${ctx.hotelId}`, perHour, HOUR);
  }

  @Get('content')
  @SiteScope('content')
  getContent(@SiteCtx() ctx: HotelSiteContext) {
    return this.content.content(ctx.tenantId, ctx.hotelId);
  }

  @Get('calendar')
  @SiteScope('content')
  calendar(@SiteCtx() ctx: HotelSiteContext, @Query() q: any) {
    return this.content.calendar(ctx.tenantId, ctx.hotelId, q);
  }

  @Get('offers')
  @SiteScope('content')
  offers(@SiteCtx() ctx: HotelSiteContext, @Query() q: any) {
    return this.content.offers(ctx.tenantId, ctx.hotelId, q);
  }

  @Get('slots')
  @SiteScope('content')
  slots(@SiteCtx() ctx: HotelSiteContext, @Query('itemId', new ParseUUIDPipe()) itemId: string, @Query('date') date: string) {
    return this.content.slots(ctx.tenantId, ctx.hotelId, itemId, date);
  }

  @Post('bookings')
  @SiteScope('booking')
  book(@SiteCtx() ctx: HotelSiteContext, @Body() dto: any) {
    this.cap(ctx, 'book', 60);
    return this.booking.book(ctx, dto);
  }

  @Post('requests')
  @SiteScope('requests')
  request(@SiteCtx() ctx: HotelSiteContext, @Body() dto: any) {
    this.cap(ctx, 'request', 300);
    return this.requests.create(ctx, dto || {});
  }

  // ─── «Моя бронь» ───

  @Post('guest/lookup')
  @HttpCode(200)
  @SiteScope('guest')
  lookup(@SiteCtx() ctx: HotelSiteContext, @Body() dto: any, @Req() req: any) {
    this.cap(ctx, 'lookup', 1000);
    return this.booking.lookup(ctx, dto, this.visitor(req));
  }

  @Get('guest/booking')
  @SiteScope('guest')
  async mine(@SiteCtx() ctx: HotelSiteContext) {
    return this.booking.view(ctx, await this.booking.current(ctx));
  }

  @Post('guest/extras')
  @SiteScope('guest')
  async addExtra(@SiteCtx() ctx: HotelSiteContext, @Body() dto: any) {
    this.cap(ctx, 'extra', 300);
    const r = await this.booking.current(ctx);
    await this.booking.addExtra(ctx, r, dto);
    return this.booking.view(ctx, r);
  }

  @Delete('guest/extras/:id')
  @SiteScope('guest')
  async removeExtra(@SiteCtx() ctx: HotelSiteContext, @Param('id', new ParseUUIDPipe()) id: string) {
    const r = await this.booking.current(ctx);
    await this.booking.removeExtra(ctx, r, id);
    return this.booking.view(ctx, r);
  }

  @Post('guest/checkin')
  @HttpCode(200)
  @SiteScope('guest')
  async checkin(@SiteCtx() ctx: HotelSiteContext, @Body() dto: any) {
    this.cap(ctx, 'checkin', 200);
    await this.booking.checkin(ctx, await this.booking.current(ctx), dto);
    return this.booking.view(ctx, await this.booking.current(ctx));
  }

  @Post('guest/pay')
  @HttpCode(200)
  @SiteScope('guest')
  async pay(@SiteCtx() ctx: HotelSiteContext, @Body() dto: any) {
    this.cap(ctx, 'pay', 200);
    return this.booking.payLink(ctx, await this.booking.current(ctx), dto);
  }

  @Post('guest/cancel')
  @HttpCode(200)
  @SiteScope('guest')
  async cancel(@SiteCtx() ctx: HotelSiteContext, @Body() dto: any) {
    this.cap(ctx, 'cancel', 30);
    await this.booking.cancel(ctx, await this.booking.current(ctx), dto);
    return this.booking.view(ctx, await this.booking.current(ctx));
  }

  @Post('guest/requests/:id/cancel')
  @HttpCode(200)
  @SiteScope('guest')
  cancelRequest(@SiteCtx() ctx: HotelSiteContext, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.requests.guestCancel(ctx, id);
  }

  // ─── клуб ───

  @Post('club/code')
  @HttpCode(200)
  @SiteScope('guest')
  code(@SiteCtx() ctx: HotelSiteContext, @Body() dto: any, @Req() req: any) {
    this.cap(ctx, 'code', 120);
    return this.booking.sendCode(ctx, dto, this.visitor(req));
  }

  @Post('club/verify')
  @HttpCode(200)
  @SiteScope('guest')
  verify(@SiteCtx() ctx: HotelSiteContext, @Body() dto: any) {
    this.cap(ctx, 'verify', 600);
    return this.booking.verifyCode(ctx, dto);
  }

  @Get('club/me')
  @SiteScope('guest')
  me(@SiteCtx() ctx: HotelSiteContext) {
    return this.booking.club(ctx);
  }

  @Patch('club/me')
  @SiteScope('guest')
  saveMe(@SiteCtx() ctx: HotelSiteContext, @Body() dto: any) {
    return this.booking.saveProfile(ctx, dto);
  }

  @Post('club/bookings/:id/open')
  @HttpCode(200)
  @SiteScope('guest')
  open(@SiteCtx() ctx: HotelSiteContext, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.booking.openFromClub(ctx, id);
  }
}
