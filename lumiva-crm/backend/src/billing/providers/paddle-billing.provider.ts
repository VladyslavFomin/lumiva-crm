import { createHmac, timingSafeEqual } from 'crypto';
import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PlatformSettingsService } from '../../platform-settings/platform-settings.service';
import { Tenant } from '../../tenants/tenant.entity';
import { BillingAlertsService } from '../billing-alerts.service';
import { BillingProviderCheckout } from './billing-provider-checkout.entity';
import { buildProviderReturnUrl, escapeHtml } from './billing-return-url';
import { TenantPlanActivationService, type BillingPeriod, type BillingPurchaseType, type PlanCode } from './tenant-plan-activation.service';

export interface PaddleLineItem {
  name: string;
  /** Цена за единицу в евроцентах */
  unitCents: number;
  quantity: number;
  /** Ежемесячное автосписание (сейчас только аддон телефонии) */
  recurringMonthly?: boolean;
}

/**
 * Paddle Billing как Merchant of Record — замена Stripe для международных тенантов.
 * Продавец формально Paddle: он считает и платит НДС/sales tax покупателя, а нам (ФОП) делает
 * выплаты по одному B2B-договору.
 *
 * Поток: сервер создаёт транзакцию с неклиентскими (non-catalog) ценами — так суммы остаются в
 * pl1, как и сейчас со Stripe price_data, без заведения продуктов в кабинете Paddle → Paddle
 * отдаёт ссылку на «default payment link» (наша страница /v1/billing/paddle/pay?_ptxn=…, домен
 * должен быть одобрен в Paddle) → Paddle.js открывает оверлей → по checkout.completed страница
 * зовёт /paddle/complete, а сервер ПЕРЕЗАПРАШИВАЕТ транзакцию в API (браузеру не доверяем).
 * Вебхук transaction.completed — страховка, если пользователь закрыл вкладку.
 */
@Injectable()
export class PaddleBillingProvider {
  private readonly logger = new Logger(PaddleBillingProvider.name);

  constructor(
    private readonly settings: PlatformSettingsService,
    private readonly planActivation: TenantPlanActivationService,
    private readonly billingAlerts: BillingAlertsService,
    @InjectRepository(BillingProviderCheckout)
    private readonly checkoutsRepo: Repository<BillingProviderCheckout>,
    @InjectRepository(Tenant)
    private readonly tenantsRepo: Repository<Tenant>,
  ) {}

  private async getCreds() {
    const cfg = await this.settings.getSettings();
    const apiKey = (cfg?.paddleApiKey || '').trim();
    const clientToken = (cfg?.paddleClientToken || '').trim();
    if (!apiKey || !clientToken) throw new BadRequestException('Paddle is not configured');
    const sandbox = cfg?.paddleSandbox !== false;
    return {
      apiKey,
      clientToken,
      sandbox,
      webhookSecret: (cfg?.paddleWebhookSecret || '').trim(),
      base: sandbox ? 'https://sandbox-api.paddle.com' : 'https://api.paddle.com',
    };
  }

  private async api<T = any>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
    const c = await this.getCreds();
    const res = await fetch(`${c.base}${path}`, {
      method: init.method || 'GET',
      headers: {
        Authorization: `Bearer ${c.apiKey}`,
        'Content-Type': 'application/json',
        'Paddle-Version': '1',
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
    });
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new BadRequestException(`Paddle: ${json?.error?.detail || json?.error?.code || res.status}`);
      (err as any).paddleCode = json?.error?.code;
      (err as any).paddleDetail = json?.error?.detail;
      throw err;
    }
    return json as T;
  }

  /** Один Paddle customer на тенанта — для портала (карта, счета, отмена подписки). */
  private async ensureCustomer(tenant: Tenant): Promise<string | null> {
    if (tenant.paddleCustomerId) return tenant.paddleCustomerId;
    const email = (tenant.ownerEmail || '').trim();
    if (!email) return null; // Paddle сам спросит e-mail в оверлее
    let id: string | null = null;
    try {
      const r = await this.api<{ data: { id: string } }>('/customers', {
        method: 'POST',
        body: { email, name: tenant.name || undefined, custom_data: { tenantId: tenant.id } },
      });
      id = r.data.id;
    } catch (e: any) {
      if (e?.paddleCode !== 'customer_already_exists') throw e;
      const m = String(e.paddleDetail || '').match(/ctm_[a-z0-9]+/i);
      if (m) id = m[0];
      else {
        const list = await this.api<{ data: Array<{ id: string }> }>(`/customers?email=${encodeURIComponent(email)}`);
        id = list.data?.[0]?.id ?? null;
      }
    }
    if (id) {
      tenant.paddleCustomerId = id;
      await this.tenantsRepo.update({ id: tenant.id }, { paddleCustomerId: id });
    }
    return id;
  }

  async createCheckout(input: {
    tenant: Tenant;
    plan: PlanCode;
    period: BillingPeriod;
    purchaseType: BillingPurchaseType | null;
    extraSlots?: number | null;
    meta?: Record<string, string> | null;
    items: PaddleLineItem[];
    successUrl: string;
    cancelUrl: string;
  }): Promise<{ url: string; ref: string }> {
    const publicApiUrl = (process.env.PUBLIC_API_URL || '').replace(/\/$/, '');
    const customerId = await this.ensureCustomer(input.tenant);
    const customData: Record<string, string> = {
      tenantId: input.tenant.id,
      plan: input.plan,
      period: input.period,
      ...(input.purchaseType ? { purchaseType: input.purchaseType } : {}),
    };
    const r = await this.api<{ data: { id: string; checkout?: { url?: string | null } } }>('/transactions', {
      method: 'POST',
      body: {
        items: input.items.map((it) => ({
          quantity: it.quantity,
          price: {
            name: it.name,
            description: it.name,
            unit_price: { amount: String(Math.max(1, Math.round(it.unitCents))), currency_code: 'EUR' },
            product: { name: it.name, tax_category: 'saas' },
            ...(it.recurringMonthly ? { billing_cycle: { interval: 'month', frequency: 1 } } : {}),
          },
        })),
        currency_code: 'EUR',
        collection_mode: 'automatic',
        custom_data: customData,
        ...(customerId ? { customer_id: customerId } : {}),
        checkout: { url: `${publicApiUrl}/v1/billing/paddle/pay` },
      },
    });
    const txnId = r.data.id;
    const url = r.data.checkout?.url;
    if (!url) {
      throw new BadRequestException(
        'Paddle did not return a checkout URL — set a default payment link (Paddle → Checkout → Checkout settings) and approve the domain',
      );
    }
    await this.checkoutsRepo.save({
      ref: `paddle:${txnId}`,
      provider: 'paddle',
      tenantId: input.tenant.id,
      plan: input.plan,
      period: input.period,
      purchaseType: input.purchaseType,
      extraSlots: input.extraSlots ?? null,
      meta: input.meta ?? null,
      amountMinor: input.items.reduce((s, it) => s + Math.round(it.unitCents) * it.quantity, 0),
      currency: 'EUR',
      successUrl: input.successUrl,
      cancelUrl: input.cancelUrl,
      status: 'pending',
    });
    return { url, ref: txnId };
  }

  /** HTML-страница default payment link: грузит Paddle.js и открывает оверлей по _ptxn. */
  async renderPayPage(txnId: string): Promise<string> {
    const row = txnId ? await this.checkoutsRepo.findOne({ where: { ref: `paddle:${txnId}` } }) : null;
    if (!row) throw new NotFoundException('Checkout not found');
    const c = await this.getCreds();
    const publicApiUrl = (process.env.PUBLIC_API_URL || '').replace(/\/$/, '');
    const cfg = {
      token: c.clientToken,
      sandbox: c.sandbox,
      txn: txnId,
      completeUrl: `${publicApiUrl}/v1/billing/paddle/complete`,
      cancelUrl: row.cancelUrl,
    };
    // JSON внутри <script>: экранируем "<", чтобы значение не могло закрыть тег
    const cfgJson = JSON.stringify(cfg).replace(/</g, '\\u003c');
    return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Lumiva · ${escapeHtml('Payment')}</title>
<script src="https://cdn.paddle.com/paddle/v2/paddle.js"></script>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f6f6f4;color:#222;font:15px/1.5 system-ui,-apple-system,Segoe UI,sans-serif}
.box{text-align:center;padding:24px}button{margin-top:14px;padding:10px 18px;border-radius:10px;border:0;background:#222;color:#fff;font:inherit;cursor:pointer}</style>
</head><body><div class="box"><div id="msg">Opening secure checkout…</div><button id="open" type="button" hidden>Open checkout</button></div>
<script>
(function(){
  var cfg=${cfgJson}; var done=false;
  var msg=document.getElementById('msg'), btn=document.getElementById('open');
  function finish(){
    done=true; msg.textContent='Confirming payment…';
    fetch(cfg.completeUrl,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({txn:cfg.txn})})
      .then(function(r){return r.json();}).then(function(j){ location.href=j.redirect||cfg.cancelUrl; })
      .catch(function(){ location.href=cfg.cancelUrl; });
  }
  if(cfg.sandbox) Paddle.Environment.set('sandbox');
  Paddle.Initialize({token:cfg.token, eventCallback:function(e){
    if(!e||!e.name) return;
    if(e.name==='checkout.loaded'){ msg.textContent=''; }
    if(e.name==='checkout.completed'){ finish(); }
    if(e.name==='checkout.closed' && !done){ location.href=cfg.cancelUrl; }
  }});
  btn.onclick=function(){ Paddle.Checkout.open({transactionId:cfg.txn}); };
  setTimeout(function(){ if(!done){ btn.hidden=false; } },2500);
})();
</script></body></html>`;
  }

  private isPaidStatus(status?: string) {
    return status === 'paid' || status === 'completed';
  }

  /**
   * Перепроверить транзакцию в API Paddle и применить покупку (идемпотентно через claimPayment).
   * Возвращает статус и URL возврата на фронт.
   */
  async verifyAndActivate(txnId: string, opts: { waitMs?: number } = {}): Promise<{ status: 'paid' | 'failed' | 'pending'; redirect: string; tenantId: string | null }> {
    const row = await this.checkoutsRepo.findOne({ where: { ref: `paddle:${txnId}` } });
    if (!row) return { status: 'failed', redirect: buildProviderReturnUrl('', 'paddle', 'failed'), tenantId: null };

    const deadline = Date.now() + (opts.waitMs ?? 0);
    let txn: any = null;
    for (;;) {
      const r = await this.api<{ data: any }>(`/transactions/${encodeURIComponent(txnId)}`);
      txn = r.data;
      if (this.isPaidStatus(txn?.status) || txn?.status === 'canceled' || Date.now() >= deadline) break;
      await new Promise((res) => setTimeout(res, 1500));
    }

    const sameTenant = txn?.custom_data?.tenantId === row.tenantId;
    const sameCurrency = String(txn?.currency_code || '').toUpperCase() === row.currency;
    if (!sameTenant || !sameCurrency) {
      this.logger.warn(`Paddle txn ${txnId} mismatch (tenant/currency) — not applied`);
      return { status: 'failed', redirect: buildProviderReturnUrl(row.successUrl, 'paddle', 'failed'), tenantId: row.tenantId };
    }

    if (!this.isPaidStatus(txn?.status)) {
      const status = txn?.status === 'canceled' ? 'failed' : 'pending';
      return { status, redirect: buildProviderReturnUrl(row.successUrl, 'paddle', status), tenantId: row.tenantId };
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
      'paddle',
      txnId,
    );
    if (row.status !== 'paid') await this.checkoutsRepo.update({ ref: row.ref }, { status: 'paid' });
    return { status: 'paid', redirect: buildProviderReturnUrl(row.successUrl, 'paddle', 'paid'), tenantId: row.tenantId };
  }

  /** Paddle-Signature: `ts=…;h1=…`, h1 = HMAC-SHA256(secret, `${ts}:${rawBody}`). */
  private verifySignature(rawBody: Buffer, header: string | undefined, secret: string): boolean {
    if (!header || !secret) return false;
    const parts = Object.fromEntries(header.split(';').map((p) => p.split('=') as [string, string]));
    const ts = parts.ts;
    const h1 = parts.h1;
    if (!ts || !h1) return false;
    // окно 5 минут — защита от повтора перехваченного запроса
    if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;
    const expected = createHmac('sha256', secret).update(`${ts}:${rawBody.toString('utf8')}`).digest('hex');
    const a = Buffer.from(expected, 'hex');
    const b = Buffer.from(h1, 'hex');
    return a.length === b.length && timingSafeEqual(a, b);
  }

  async handleWebhook(rawBody: Buffer, signature?: string): Promise<void> {
    const c = await this.getCreds();
    if (!c.webhookSecret) throw new BadRequestException('Paddle webhook secret is not configured');
    if (!this.verifySignature(rawBody, signature, c.webhookSecret)) {
      throw new BadRequestException('Invalid Paddle signature');
    }
    const event = JSON.parse(rawBody.toString('utf8'));
    const type: string = event?.event_type || '';
    const data = event?.data || {};
    const tenantId: string | undefined = data?.custom_data?.tenantId;

    if (type === 'transaction.completed' || type === 'transaction.paid') {
      // Подписочные продления (телефония) приходят новыми транзакциями без нашей строки — их
      // просто пропускаем: флаг телефонии уже стоит, пока подписка активна.
      const row = await this.checkoutsRepo.findOne({ where: { ref: `paddle:${data.id}` } });
      if (row) await this.verifyAndActivate(String(data.id));
    } else if (type === 'transaction.payment_failed') {
      if (tenantId) await this.billingAlerts.notifyPaymentFailed(tenantId);
    } else if (type === 'subscription.canceled') {
      // Единственная Paddle-подписка в системе — аддон телефонии (тариф — разовая предоплата).
      if (tenantId) await this.tenantsRepo.update({ id: tenantId }, { telephonyAddonEnabled: false });
    } else if (type === 'subscription.past_due') {
      if (tenantId) {
        await this.tenantsRepo.update({ id: tenantId }, { lastPaymentFailedAt: new Date() });
        await this.billingAlerts.notifyPaymentFailed(tenantId);
      }
    }
  }

  /** Портал покупателя Paddle: способы оплаты, счета/инвойсы, отмена подписки телефонии. */
  async createPortalUrl(tenant: Tenant): Promise<string> {
    const customerId = await this.ensureCustomer(tenant);
    if (!customerId) throw new BadRequestException('No Paddle customer yet — make a first payment');
    const r = await this.api<{ data: { urls?: { general?: { overview?: string } } } }>(
      `/customers/${encodeURIComponent(customerId)}/portal-sessions`,
      { method: 'POST', body: {} },
    );
    const url = r.data?.urls?.general?.overview;
    if (!url) throw new BadRequestException('Paddle did not return a portal URL');
    return url;
  }
}
