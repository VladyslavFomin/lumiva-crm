import { createHmac, randomBytes } from 'crypto';
import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PlatformSettingsService } from '../../platform-settings/platform-settings.service';
import type { Tenant } from '../../tenants/tenant.entity';
import { BillingAlertsService } from '../billing-alerts.service';
import { BillingProviderCheckout } from './billing-provider-checkout.entity';
import { buildProviderReturnUrl, escapeHtml } from './billing-return-url';
import { TenantPlanActivationService, type BillingPeriod, type BillingPurchaseType, type PlanCode } from './tenant-plan-activation.service';

const PAY_URL = 'https://secure.wayforpay.com/pay';
const API_URL = 'https://api.wayforpay.com/api';

/**
 * WayForPay — оплата тарифа украинскими тенантами (UAH, карты/Apple Pay/Google Pay).
 * Тот же поток, что iyzico: наш сервер собирает подписанную форму Purchase → покупатель платит
 * на secure.wayforpay.com → WayForPay POST-ит на returnUrl (наш API) → мы делаем CHECK_STATUS
 * server-to-server и только потом активируем и редиректим на фронт с provider=wayforpay&status=….
 * serviceUrl (callback) — страховка, если браузер не вернулся; в нём тоже перепроверяем статус.
 *
 * ВАЖНО: WayForPay НЕ платит НДС ЕС за нас — для клиентов из ЕС использовать Paddle.
 */
@Injectable()
export class WayforpayBillingProvider {
  private readonly logger = new Logger(WayforpayBillingProvider.name);

  constructor(
    private readonly settings: PlatformSettingsService,
    private readonly planActivation: TenantPlanActivationService,
    private readonly billingAlerts: BillingAlertsService,
    @InjectRepository(BillingProviderCheckout)
    private readonly checkoutsRepo: Repository<BillingProviderCheckout>,
  ) {}

  private async getCreds() {
    const cfg = await this.settings.getSettings();
    const merchantAccount = (cfg?.wayforpayMerchantAccount || '').trim();
    const secretKey = (cfg?.wayforpaySecretKey || '').trim();
    const domain = (cfg?.wayforpayMerchantDomain || '').trim() || new URL(process.env.FRONTEND_URL || 'https://crm.lumiva.agency').host;
    if (!merchantAccount || !secretKey) throw new BadRequestException('WayForPay is not configured');
    return { merchantAccount, secretKey, domain };
  }

  private sign(secret: string, parts: Array<string | number>): string {
    return createHmac('md5', secret).update(parts.map(String).join(';'), 'utf8').digest('hex');
  }

  /** Сумма в формате, который одинаково попадает и в форму, и в подпись (без лишних нулей). */
  private fmt(amount: number): string {
    return String(Math.round(amount * 100) / 100);
  }

  async createCheckout(input: {
    tenant: Tenant;
    plan: PlanCode;
    period: BillingPeriod;
    purchaseType: BillingPurchaseType | null;
    extraSlots?: number | null;
    meta?: Record<string, string> | null;
    amountUah: number;
    lineName: string;
    successUrl: string;
    cancelUrl: string;
  }): Promise<{ url: string; ref: string }> {
    await this.getCreds(); // fail fast, до записи в БД
    if (!(input.amountUah > 0)) throw new BadRequestException('Amount must be positive');
    const orderReference = `lv-${input.tenant.id.slice(0, 8)}-${Date.now()}-${randomBytes(3).toString('hex')}`;
    await this.checkoutsRepo.save({
      ref: `wayforpay:${orderReference}`,
      provider: 'wayforpay',
      tenantId: input.tenant.id,
      plan: input.plan,
      period: input.period,
      purchaseType: input.purchaseType,
      extraSlots: input.extraSlots ?? null,
      meta: {
        ...(input.meta || {}),
        _lineName: input.lineName,
        _orderDate: String(Math.floor(Date.now() / 1000)),
        _email: (input.tenant.ownerEmail || '').trim(),
        _lang: input.tenant.uiLanguage === 'en' || input.tenant.uiLanguage === 'tr' ? 'EN' : 'UA',
      },
      amountMinor: Math.round(input.amountUah * 100),
      currency: 'UAH',
      successUrl: input.successUrl,
      cancelUrl: input.cancelUrl,
      status: 'pending',
    });
    const publicApiUrl = (process.env.PUBLIC_API_URL || '').replace(/\/$/, '');
    return { url: `${publicApiUrl}/v1/billing/wayforpay/pay/${encodeURIComponent(orderReference)}`, ref: orderReference };
  }

  /** Автосабмит подписанной формы Purchase на secure.wayforpay.com. */
  async renderPayPage(orderReference: string): Promise<string> {
    const row = await this.checkoutsRepo.findOne({ where: { ref: `wayforpay:${orderReference}` } });
    if (!row || row.status !== 'pending') throw new NotFoundException('Checkout not found');
    const c = await this.getCreds();
    const publicApiUrl = (process.env.PUBLIC_API_URL || '').replace(/\/$/, '');
    const meta = row.meta || {};
    const amount = this.fmt(row.amountMinor / 100);
    const productName = meta._lineName || 'Lumiva CRM';
    const fields: Record<string, string> = {
      merchantAccount: c.merchantAccount,
      merchantAuthType: 'SimpleSignature',
      merchantDomainName: c.domain,
      merchantTransactionSecureType: 'AUTO',
      orderReference,
      orderDate: meta._orderDate,
      amount,
      currency: row.currency,
      'productName[]': productName,
      'productPrice[]': amount,
      'productCount[]': '1',
      returnUrl: `${publicApiUrl}/v1/billing/wayforpay/return?ref=${encodeURIComponent(orderReference)}`,
      serviceUrl: `${publicApiUrl}/v1/billing/wayforpay/callback`,
      language: meta._lang || 'UA',
      ...(meta._email ? { clientEmail: meta._email } : {}),
    };
    fields.merchantSignature = this.sign(c.secretKey, [
      c.merchantAccount, c.domain, orderReference, meta._orderDate, amount, row.currency, productName, 1, amount,
    ]);
    const inputs = Object.entries(fields)
      .map(([k, v]) => `<input type="hidden" name="${escapeHtml(k)}" value="${escapeHtml(v)}">`)
      .join('');
    return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Lumiva · Payment</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f6f6f4;color:#222;font:15px/1.5 system-ui,sans-serif}button{padding:10px 18px;border-radius:10px;border:0;background:#222;color:#fff;font:inherit}</style></head>
<body><form id="f" method="POST" action="${PAY_URL}" accept-charset="utf-8">${inputs}<noscript><button type="submit">Pay</button></noscript></form>
<div>Redirecting to secure payment…</div><script>document.getElementById('f').submit();</script></body></html>`;
  }

  private async checkStatus(orderReference: string): Promise<{ transactionStatus?: string; amount?: number; currency?: string; reason?: string }> {
    const c = await this.getCreds();
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transactionType: 'CHECK_STATUS',
        merchantAccount: c.merchantAccount,
        orderReference,
        merchantSignature: this.sign(c.secretKey, [c.merchantAccount, orderReference]),
        apiVersion: 1,
      }),
    });
    return (await res.json().catch(() => ({}))) as any;
  }

  /** Перепроверка CHECK_STATUS + активация. Идемпотентно (claimPayment в ядре активации). */
  async verifyAndActivate(orderReference: string): Promise<{ status: 'paid' | 'failed' | 'pending'; redirect: string; tenantId: string | null }> {
    const row = await this.checkoutsRepo.findOne({ where: { ref: `wayforpay:${orderReference}` } });
    if (!row) return { status: 'failed', redirect: buildProviderReturnUrl('', 'wayforpay', 'failed'), tenantId: null };

    const st = await this.checkStatus(orderReference);
    const ts = st.transactionStatus || '';
    if (ts !== 'Approved') {
      const pending = ['inProcessing', 'InProcessing', 'Pending', 'WaitingAuthComplete'].includes(ts);
      if (!pending && row.status === 'pending') {
        await this.checkoutsRepo.update({ ref: row.ref }, { status: 'failed' });
        await this.billingAlerts.notifyPaymentFailed(row.tenantId, st.reason);
      }
      const status = pending ? 'pending' : 'failed';
      return { status, redirect: buildProviderReturnUrl(row.successUrl, 'wayforpay', status), tenantId: row.tenantId };
    }
    const paidMinor = Math.round(Number(st.amount) * 100);
    if (paidMinor !== row.amountMinor || String(st.currency || '').toUpperCase() !== row.currency) {
      this.logger.warn(`WayForPay ${orderReference}: amount/currency mismatch (${st.amount} ${st.currency}) — not applied`);
      return { status: 'failed', redirect: buildProviderReturnUrl(row.successUrl, 'wayforpay', 'failed'), tenantId: row.tenantId };
    }

    await this.planActivation.activatePurchase(
      {
        tenantId: row.tenantId,
        plan: row.plan as PlanCode,
        period: row.period as BillingPeriod,
        purchaseType: (row.purchaseType as BillingPurchaseType) || null,
        extraSlots: row.extraSlots,
        meta: row.meta,
      },
      'wayforpay',
      orderReference,
    );
    if (row.status !== 'paid') await this.checkoutsRepo.update({ ref: row.ref }, { status: 'paid' });
    return { status: 'paid', redirect: buildProviderReturnUrl(row.successUrl, 'wayforpay', 'paid'), tenantId: row.tenantId };
  }

  /**
   * serviceUrl: WayForPay шлёт JSON (иногда как form-urlencoded, где весь JSON — это ключ).
   * Проверяем подпись, затем всё равно перепроверяем CHECK_STATUS. В ответ WayForPay ждёт
   * подписанный accept — иначе будет повторять callback.
   */
  async handleServiceCallback(raw: string): Promise<Record<string, unknown>> {
    let body: any = {};
    try {
      body = JSON.parse(raw);
    } catch {
      try {
        const params = new URLSearchParams(raw);
        const firstKey = [...params.keys()][0];
        body = firstKey ? JSON.parse(firstKey) : {};
      } catch {
        body = {};
      }
    }
    const c = await this.getCreds();
    const orderReference = String(body.orderReference || '');
    const expected = this.sign(c.secretKey, [
      body.merchantAccount ?? '', orderReference, body.amount ?? '', body.currency ?? '',
      body.authCode ?? '', body.cardPan ?? '', body.transactionStatus ?? '', body.reasonCode ?? '',
    ]);
    if (!orderReference || body.merchantSignature !== expected) {
      throw new BadRequestException('Invalid WayForPay signature');
    }
    await this.verifyAndActivate(orderReference);
    const time = Math.floor(Date.now() / 1000);
    return {
      orderReference,
      status: 'accept',
      time,
      signature: this.sign(c.secretKey, [orderReference, 'accept', time]),
    };
  }

  async cancelUrlFor(orderReference: string): Promise<string | null> {
    const row = await this.checkoutsRepo.findOne({ where: { ref: `wayforpay:${orderReference}` } });
    return row?.cancelUrl ?? null;
  }
}
