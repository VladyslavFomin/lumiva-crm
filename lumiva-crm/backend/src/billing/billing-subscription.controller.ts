import { Body, Controller, Get, Param, Post, Put, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { BankInvoiceService } from './bank-invoice.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser, type CurrentUserPayload } from '../common/decorators/current-user.decorator';
import { PlatformAdminGuard } from '../platform-admin/platform-admin.guard';
import { BillingSubscriptionService } from './billing-subscription.service';
import { BillingPricingService } from './billing-pricing.service';
import type { OneOffKey, SubscriptionItemKey } from './price-catalog';
import { getTenantAccessState } from '../tenants/tenant-status.util';
import { DataSource } from 'typeorm';

/** Подписка компании по финмодели (2026-11-22): прайс, позиции, разовые покупки, автосписание. */
@Controller('billing')
export class BillingSubscriptionController {
  constructor(
    private readonly subs: BillingSubscriptionService,
    private readonly ds: DataSource,
    private readonly bank: BankInvoiceService,
  ) {}

  /** Публичный прайс (сайт, страница цен) — на языке lang. */
  @Get('pricing')
  pricing(@Query('lang') lang?: string) {
    return this.subs.publicCatalog(lang);
  }

  @UseGuards(JwtAuthGuard)
  @Get('overview')
  overview(@CurrentUser() user: CurrentUserPayload) {
    return this.subs.overview(user?.tenantId);
  }

  /** Лёгкая проверка для шапки CRM: trial / active / grace / read_only / blocked. */
  @UseGuards(JwtAuthGuard)
  @Get('access')
  async access(@CurrentUser() user: CurrentUserPayload) {
    const [t] = await this.ds.query(
      `SELECT status, plan, "activeUntil", trial_ends_at AS "trialEndsAt" FROM tenants WHERE id = $1`,
      [user?.tenantId],
    );
    return { state: getTenantAccessState(t), activeUntil: t?.activeUntil ?? null, trialEndsAt: t?.trialEndsAt ?? null };
  }

  @UseGuards(JwtAuthGuard)
  @Get('items/:key/preview')
  preview(@CurrentUser() user: CurrentUserPayload, @Param('key') key: string, @Query('qty') qty: string) {
    return this.subs.previewItem(user?.tenantId, key as SubscriptionItemKey, Number(qty));
  }

  @UseGuards(JwtAuthGuard)
  @Post('items')
  changeItem(
    @CurrentUser() user: CurrentUserPayload,
    @Body() body: { key: SubscriptionItemKey; qty: number; successUrl: string; cancelUrl: string },
  ) {
    return this.subs.changeItem({ tenantId: user?.tenantId, key: body?.key, qty: Number(body?.qty), successUrl: body?.successUrl, cancelUrl: body?.cancelUrl });
  }

  @UseGuards(JwtAuthGuard)
  @Post('items/:key/enable-included')
  enableIncluded(@CurrentUser() user: CurrentUserPayload, @Param('key') key: string) {
    return this.subs.enableIncluded(user?.tenantId, key as SubscriptionItemKey);
  }

  @UseGuards(JwtAuthGuard)
  @Post('one-off')
  buyOneOff(@CurrentUser() user: CurrentUserPayload, @Body() body: { key: OneOffKey; successUrl: string; cancelUrl: string }) {
    return this.subs.buyOneOff({ tenantId: user?.tenantId, key: body?.key, successUrl: body?.successUrl, cancelUrl: body?.cancelUrl });
  }

  @UseGuards(JwtAuthGuard)
  @Post('autopay')
  autopay(@CurrentUser() user: CurrentUserPayload, @Body() body: { enabled?: boolean; forgetCard?: boolean }) {
    return this.subs.setAutopay(user?.tenantId, body?.enabled !== false, body?.forgetCard === true);
  }

  // ───── оплата по счёту (юрлица) ─────

  @UseGuards(JwtAuthGuard)
  @Get('bank')
  bankInfo(@CurrentUser() user: CurrentUserPayload) {
    return this.bank.tenantInfo(String(user?.tenantId));
  }

  @UseGuards(JwtAuthGuard)
  @Post('bank-invoices')
  bankCreate(@CurrentUser() user: CurrentUserPayload, @Body() body: { plan?: string; months?: number; currency?: string; buyer?: unknown }) {
    return this.bank.create(String(user?.tenantId), body || {});
  }

  @UseGuards(JwtAuthGuard)
  @Get('bank-invoices/:id/pdf')
  async bankPdf(@CurrentUser() user: CurrentUserPayload, @Param('id') id: string, @Query('kind') kind: string, @Res() res: Response) {
    const r = await this.bank.pdf(id, kind === 'act' ? 'act' : 'invoice', String(user?.tenantId));
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${r.filename}"`);
    res.send(r.buffer);
  }

  @UseGuards(JwtAuthGuard)
  @Post('bank-invoices/:id/cancel')
  bankCancel(@CurrentUser() user: CurrentUserPayload, @Param('id') id: string) {
    return this.bank.cancelOwn(String(user?.tenantId), id);
  }
}

/** pl1: прайс платформы и условия подписки конкретной компании. */
@Controller('platform/billing')
@UseGuards(PlatformAdminGuard)
export class PlatformBillingController {
  constructor(
    private readonly subs: BillingSubscriptionService,
    private readonly pricing: BillingPricingService,
    private readonly bank: BankInvoiceService,
  ) {}

  @Get('bank-requisites')
  bankRequisites() {
    return this.bank.seller();
  }

  @Put('bank-requisites')
  saveBankRequisites(@Body() body: unknown) {
    return this.bank.saveSeller(body);
  }

  @Get('bank-invoices')
  bankInvoices(@Query('status') status?: string) {
    return this.bank.adminList(status);
  }

  @Post('bank-invoices/:id/paid')
  bankPaid(@Param('id') id: string, @Body() body: { paidAt?: string; note?: string }) {
    return this.bank.adminMarkPaid(id, body || {});
  }

  @Post('bank-invoices/:id/grace')
  bankGrace(@Param('id') id: string, @Body() body: { days?: number }) {
    return this.bank.adminGrace(id, Number(body?.days));
  }

  @Post('bank-invoices/:id/cancel')
  bankCancel(@Param('id') id: string) {
    return this.bank.adminCancel(id);
  }

  @Get('bank-invoices/:id/pdf')
  async bankPdf(@Param('id') id: string, @Query('kind') kind: string, @Res() res: Response) {
    const r = await this.bank.pdf(id, kind === 'act' ? 'act' : 'invoice');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${r.filename}"`);
    res.send(r.buffer);
  }

  @Get('price-catalog')
  catalog() {
    return this.pricing.adminView();
  }

  @Put('price-catalog')
  saveCatalog(@Body() body: { overrides?: unknown; monoAutopay?: boolean }, @Req() req: Request) {
    const u = (req as any).user || {};
    return this.pricing.save(body?.overrides ?? {}, typeof body?.monoAutopay === 'boolean' ? body.monoAutopay : undefined, String(u.email || u.id || 'pl1'));
  }

  @Get('tenants/:id')
  tenant(@Param('id') id: string) {
    return this.subs.adminView(id);
  }

  @Put('tenants/:id/gift')
  gift(@Param('id') id: string, @Body() body: { key: SubscriptionItemKey; qty: number; note?: string | null }) {
    return this.subs.adminSetGift(id, body?.key, Number(body?.qty), body?.note ?? null);
  }

  @Put('tenants/:id/terms')
  terms(
    @Param('id') id: string,
    @Body() body: { discountPct?: number | null; discountUntil?: string | null; discountNote?: string | null; customPlanMonthEur?: number | null; period?: 'month' | 'year' },
  ) {
    return this.subs.adminSetTerms(id, body || {});
  }
}
