import { All, Body, Controller, Get, Headers, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser, type CurrentUserPayload } from '../common/decorators/current-user.decorator';
import { getClientIp } from '../common/client-ip.util';
import { BillingService } from './billing.service';
import { PaddleBillingProvider } from './providers/paddle-billing.provider';
import { WayforpayBillingProvider } from './providers/wayforpay-billing.provider';
import { MonoBillingProvider } from './providers/mono-billing.provider';
import { BillingSubscriptionService } from './billing-subscription.service';

@Controller('billing')
export class BillingController {
  constructor(
    private readonly billing: BillingService,
    private readonly paddle: PaddleBillingProvider,
    private readonly wayforpay: WayforpayBillingProvider,
    private readonly mono: MonoBillingProvider,
    private readonly subs: BillingSubscriptionService,
  ) {}

  @Get('catalog')
  async catalog() {
    return this.billing.getCatalog();
  }

  @Get('plan-features')
  async planFeatures() {
    return this.billing.getPlanFeatureUnlocks();
  }

  @UseGuards(JwtAuthGuard)
  @Post('checkout-ai-addon')
  async createAiAddon(
    @CurrentUser() user: CurrentUserPayload,
    @Body()
    body: {
      kind: 'ai_prepaid' | 'storage_pack' | 'telephony_addon';
      successUrl: string;
      cancelUrl: string;
    },
  ) {
    if (body?.kind === 'telephony_addon') {
      return this.subs.changeItem({ tenantId: user?.tenantId, key: 'telephony', qty: 1, successUrl: body.successUrl, cancelUrl: body.cancelUrl });
    }
    return this.billing.createAiAddonCheckoutSession({
      tenantId: user?.tenantId,
      kind: body.kind,
      successUrl: body.successUrl,
      cancelUrl: body.cancelUrl,
    });
  }

  /**
   * Старые эндпоинты «доп. слотов» (страницы ИИ-офиса, ИИ-сотрудников, сотрудников) — теперь это позиции подписки
   * (финмодель 2026-11-22): extraSlots/extraSeats — сколько всего купить сверх тарифа.
   */
  @UseGuards(JwtAuthGuard)
  @Post('checkout-ai-office')
  async createAiOfficeSlots(@CurrentUser() user: CurrentUserPayload, @Body() body: { extraSlots: number; successUrl: string; cancelUrl: string }) {
    return this.subs.changeItem({ tenantId: user?.tenantId, key: 'ai_department', qty: Number(body?.extraSlots), successUrl: body?.successUrl, cancelUrl: body?.cancelUrl });
  }

  @UseGuards(JwtAuthGuard)
  @Post('checkout-ai-employees')
  async createAiEmployeeSlots(@CurrentUser() user: CurrentUserPayload, @Body() body: { extraSlots: number; successUrl: string; cancelUrl: string }) {
    return this.subs.changeItem({ tenantId: user?.tenantId, key: 'ai_employee', qty: Number(body?.extraSlots), successUrl: body?.successUrl, cancelUrl: body?.cancelUrl });
  }

  @UseGuards(JwtAuthGuard)
  @Post('checkout-user-seats')
  async createUserSeats(@CurrentUser() user: CurrentUserPayload, @Body() body: { extraSeats: number; successUrl: string; cancelUrl: string }) {
    return this.subs.changeItem({ tenantId: user?.tenantId, key: 'user_seat', qty: Number(body?.extraSeats), successUrl: body?.successUrl, cancelUrl: body?.cancelUrl });
  }

  @UseGuards(JwtAuthGuard)
  @Get('user-seats')
  async userSeats(@CurrentUser() user: CurrentUserPayload) {
    return this.billing.getUserSeats(user?.tenantId);
  }

  @UseGuards(JwtAuthGuard)
  @Get('provider-info')
  async providerInfo(@CurrentUser() user: CurrentUserPayload) {
    return this.billing.getProviderInfo(user?.tenantId);
  }

  @UseGuards(JwtAuthGuard)
  @Post('checkout-session')
  async createCheckout(
    @CurrentUser() user: CurrentUserPayload,
    @Req() req: Request,
    @Body()
    body: {
      plan: 'standard' | 'professional' | 'enterprise' | 'ultimate';
      period?: 'month' | 'year';
      successUrl: string;
      cancelUrl: string;
    },
  ) {
    return this.billing.createCheckoutSession({
      tenantId: user?.tenantId,
      plan: body.plan,
      period: body.period || 'month',
      successUrl: body.successUrl,
      cancelUrl: body.cancelUrl,
      ip: getClientIp(req) || undefined,
    });
  }

  @UseGuards(JwtAuthGuard)
  @Post('portal-session')
  async createPortal(
    @CurrentUser() user: CurrentUserPayload,
    @Body() body: { returnUrl: string },
  ) {
    return this.billing.createPortalSession({
      tenantId: user?.tenantId,
      returnUrl: body.returnUrl,
    });
  }

  @UseGuards(JwtAuthGuard)
  @Get('checkout-confirm')
  async confirm(
    @CurrentUser() user: CurrentUserPayload,
    @Query('session_id') sessionId?: string,
    @Query('provider') provider?: string,
    @Query('ref') ref?: string,
  ) {
    if (!provider || provider === 'stripe') {
      if (!sessionId) return { ok: false, message: 'session_id is required' };
      return this.billing.confirmCheckoutSession({
        tenantId: user?.tenantId,
        sessionId,
      });
    }
    if (provider === 'paddle' || provider === 'wayforpay' || provider === 'mono') {
      if (!ref) return { ok: false, message: 'ref is required' };
      return this.billing.confirmOwnProviderCheckout({ tenantId: user?.tenantId, provider, ref });
    }
    if (provider === 'yookassa') {
      if (!ref) return { ok: false, message: 'ref is required' };
      return this.billing.confirmYookassaCheckout({
        tenantId: user?.tenantId,
        paymentId: ref,
      });
    }
    return { ok: false, message: 'Unsupported provider' };
  }

  @Post('stripe/webhook')
  async webhook(
    @Req() req: Request,
    @Res() res: Response,
    @Headers('stripe-signature') signature?: string,
  ) {
    const rawBody = (req as any).rawBody as Buffer | undefined;
    const payload = rawBody || Buffer.from(JSON.stringify(req.body || {}));
    await this.billing.handleStripeEvent(payload, signature);
    return res.json({ received: true });
  }

  /**
   * Webhook ЮKassa для платформенного биллинга тарифа. Телу не доверяем (у ЮKassa нет
   * встроенной подписи по умолчанию) — сервис перезапрашивает статус по id платежа.
   * Отвечаем 200 на любой исход, иначе ЮKassa будет повторять запрос.
   */
  @Post('yookassa/webhook')
  async yookassaWebhook(
    @Body() body: { event?: string; object?: { id?: string } },
    @Res() res: Response,
  ) {
    try {
      await this.billing.handleYookassaWebhook(body);
    } catch {
      // swallow — see payments.controller.ts's yookassaCallback for why we still answer 200
    }
    res.status(200).send('');
  }

  /**
   * Публичный callback iyzico для платформенного биллинга тарифа: iyzico делает redirect
   * сюда после оплаты с полем token в теле формы. Мы всегда перепроверяем статус на сервере,
   * а не доверяем содержимому запроса.
   */
  @Post('iyzico/callback')
  async iyzicoCallback(@Body() body: { token?: string }, @Res() res: Response) {
    const frontend = (process.env.FRONTEND_URL || '').replace(/\/$/, '');
    const token = body?.token?.trim();
    if (!token) {
      return res.redirect(`${frontend}/app/billing?provider=iyzico&status=failed`);
    }
    try {
      const r = await this.billing.handleIyzicoCallback(token);
      if (r.purchaseType === 'ai_office_slots') {
        return res.redirect(`${frontend}/ai-office/plan?provider=iyzico&status=${r.status}`);
      }
      if (r.purchaseType === 'ai_employee_slots') {
        return res.redirect(`${frontend}/ai-employees?provider=iyzico&status=${r.status}`);
      }
      return res.redirect(`${frontend}/app/billing?provider=iyzico&status=${r.status}`);
    } catch {
      return res.redirect(`${frontend}/app/billing?provider=iyzico&status=failed`);
    }
  }

  // ───────── Paddle ─────────

  /** Default payment link Paddle (домен должен быть одобрен в Paddle). Paddle дописывает ?_ptxn=txn_… */
  @Get('paddle/pay')
  async paddlePay(@Query('_ptxn') txn: string | undefined, @Res() res: Response) {
    const frontend = (process.env.FRONTEND_URL || '').replace(/\/$/, '');
    try {
      const html = await this.paddle.renderPayPage(String(txn || ''));
      res.setHeader('Cache-Control', 'no-store');
      return res.type('html').send(html);
    } catch {
      return res.redirect(`${frontend}/billing?provider=paddle&status=failed`);
    }
  }

  /**
   * Вызывается страницей оплаты после checkout.completed. Публичный (у страницы нет JWT), но
   * ничего не принимает на веру: статус берётся из API Paddle по id транзакции, а покупка — из
   * нашей таблицы, созданной при чекауте. Ждём до ~8 с, пока Paddle переведёт транзакцию в paid.
   */
  @Post('paddle/complete')
  async paddleComplete(@Body() body: { txn?: string }) {
    const txn = String(body?.txn || '').trim();
    if (!/^txn_[a-z0-9]+$/i.test(txn)) return { redirect: null };
    const r = await this.paddle.verifyAndActivate(txn, { waitMs: 8000 });
    return { redirect: r.redirect };
  }

  @Post('paddle/webhook')
  async paddleWebhook(@Req() req: Request, @Res() res: Response, @Headers('paddle-signature') signature?: string) {
    const rawBody = (req as any).rawBody as Buffer | undefined;
    if (!rawBody) return res.status(400).json({ ok: false });
    await this.paddle.handleWebhook(rawBody, signature);
    return res.json({ received: true });
  }

  // ───────── WayForPay ─────────

  /** Автосабмит подписанной формы на secure.wayforpay.com (ссылка, которую мы отдали в checkout). */
  @Get('wayforpay/pay/:ref')
  async wayforpayPay(@Param('ref') ref: string, @Res() res: Response) {
    const frontend = (process.env.FRONTEND_URL || '').replace(/\/$/, '');
    try {
      const html = await this.wayforpay.renderPayPage(ref);
      res.setHeader('Cache-Control', 'no-store');
      return res.type('html').send(html);
    } catch {
      return res.redirect(`${frontend}/billing?provider=wayforpay&status=failed`);
    }
  }

  /** returnUrl: WayForPay возвращает браузер сюда (POST). Перепроверяем статус и редиректим на фронт. */
  @All('wayforpay/return')
  async wayforpayReturn(@Query('ref') ref: string | undefined, @Res() res: Response) {
    const frontend = (process.env.FRONTEND_URL || '').replace(/\/$/, '');
    if (!ref) return res.redirect(`${frontend}/billing?provider=wayforpay&status=failed`);
    try {
      const r = await this.wayforpay.verifyAndActivate(ref);
      return res.redirect(303, r.redirect);
    } catch {
      return res.redirect(303, `${frontend}/billing?provider=wayforpay&status=failed`);
    }
  }

  /** serviceUrl (server-to-server). Отвечаем подписанным accept, иначе WayForPay повторяет. */
  @Post('wayforpay/callback')
  async wayforpayCallback(@Req() req: Request, @Res() res: Response) {
    const raw = ((req as any).rawBody as Buffer | undefined)?.toString('utf8') || '';
    try {
      return res.json(await this.wayforpay.handleServiceCallback(raw));
    } catch {
      return res.status(400).json({ ok: false });
    }
  }

  // ───────── plata by mono ─────────

  /** redirectUrl: mono возвращает браузер GET-ом (без своих query) — статус спрашиваем в API сами. */
  @Get('mono/return')
  async monoReturn(@Query('ref') ref: string | undefined, @Res() res: Response) {
    const frontend = (process.env.FRONTEND_URL || '').replace(/\/$/, '');
    if (!ref) return res.redirect(`${frontend}/billing?provider=mono&status=failed`);
    try {
      const r = await this.mono.verifyAndActivate(ref);
      return res.redirect(303, r.redirect);
    } catch {
      return res.redirect(303, `${frontend}/billing?provider=mono&status=failed`);
    }
  }

  /** Вебхук mono: подпись X-Sign (ECDSA по сырому телу). Не 200 → mono повторит до 3 раз. */
  @Post('mono/webhook')
  async monoWebhook(@Req() req: Request, @Res() res: Response, @Headers('x-sign') xSign?: string) {
    const rawBody = (req as any).rawBody as Buffer | undefined;
    if (!rawBody) return res.status(400).json({ ok: false });
    try {
      await this.mono.handleWebhook(rawBody, xSign);
      return res.status(200).json({ ok: true });
    } catch {
      return res.status(400).json({ ok: false });
    }
  }
}
