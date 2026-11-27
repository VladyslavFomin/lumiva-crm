import { randomBytes, verify as cryptoVerify } from 'crypto';
import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PlatformSettingsService } from '../../platform-settings/platform-settings.service';
import type { Tenant } from '../../tenants/tenant.entity';
import { BillingAlertsService } from '../billing-alerts.service';
import { BillingProviderCheckout } from './billing-provider-checkout.entity';
import { buildProviderReturnUrl } from './billing-return-url';
import { TenantPlanActivationService, type BillingPeriod, type BillingPurchaseType, type PlanCode } from './tenant-plan-activation.service';
import { BillingPricingService } from '../billing-pricing.service';

const API = 'https://api.monobank.ua';
const CCY_NUM: Record<string, number> = { UAH: 980, EUR: 978, USD: 840 };

/**
 * plata by mono (monobank) — оплата тарифа на счёт ФОП в monobank (2026-11-22).
 * Поток как у WayForPay/iyzico: создаём invoice (сумма в копейках/центах) → покупатель платит на
 * pay.mbnk.biz → mono возвращает браузер GET-ом на наш /billing/mono/return?ref=… (query mono не
 * добавляет, поэтому ref — наш orderReference) → мы спрашиваем статус invoice в API и только
 * тогда активируем и редиректим на фронт с provider=mono&status=…. Вебхук (подпись X-Sign, ECDSA
 * по сырому телу, ключ — /api/merchant/pubkey) — страховка; в нём тоже перепроверяем статус.
 *
 * НДС покупателя mono за нас не платит (как и WayForPay) — для частных лиц из ЕС нужен MoR.
 */
@Injectable()
export class MonoBillingProvider {
  private readonly logger = new Logger(MonoBillingProvider.name);
  private pubKeyPem: string | null = null;

  constructor(
    private readonly settings: PlatformSettingsService,
    private readonly planActivation: TenantPlanActivationService,
    private readonly billingAlerts: BillingAlertsService,
    @InjectRepository(BillingProviderCheckout)
    private readonly checkoutsRepo: Repository<BillingProviderCheckout>,
    private readonly pricing: BillingPricingService,
  ) {}

  /** Кошелёк mono для токенов карт компании (один на компанию). */
  private walletId(tenantId: string) {
    return `lv-${tenantId}`;
  }

  async getConfig() {
    const cfg = await this.settings.getSettings();
    const token = (cfg?.monoToken || '').trim();
    if (!token) throw new BadRequestException('plata by mono is not configured');
    const currency = cfg?.monoCurrency === 'EUR' ? 'EUR' : 'UAH';
    return { token, currency: currency as 'UAH' | 'EUR' };
  }

  private async api<T = any>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
    const { token } = await this.getConfig();
    const res = await fetch(`${API}${path}`, {
      method: init.method || 'GET',
      headers: { 'X-Token': token, 'Content-Type': 'application/json' },
      body: init.body ? JSON.stringify(init.body) : undefined,
    });
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok) throw new BadRequestException(`mono: ${json?.errText || json?.errCode || res.status}`);
    return json as T;
  }

  async createCheckout(input: {
    tenant: Tenant;
    plan: PlanCode;
    period: BillingPeriod;
    purchaseType: BillingPurchaseType | null;
    extraSlots?: number | null;
    meta?: Record<string, string> | null;
    /** сумма в валюте списания (UAH или EUR — настройка pl1) */
    amount: number;
    currency: 'UAH' | 'EUR';
    lineName: string;
    successUrl: string;
    cancelUrl: string;
  }): Promise<{ url: string; ref: string }> {
    const amountMinor = Math.round(input.amount * 100);
    if (!(amountMinor > 0)) throw new BadRequestException('Amount must be positive');
    const orderReference = `lv-${input.tenant.id.slice(0, 8)}-${Date.now()}-${randomBytes(3).toString('hex')}`;
    const publicApiUrl = (process.env.PUBLIC_API_URL || '').replace(/\/$/, '');
    const r = await this.api<{ invoiceId: string; pageUrl: string }>('/api/merchant/invoice/create', {
      method: 'POST',
      body: {
        amount: amountMinor,
        ccy: CCY_NUM[input.currency],
        merchantPaymInfo: { reference: orderReference, destination: input.lineName.slice(0, 280) },
        redirectUrl: `${publicApiUrl}/v1/billing/mono/return?ref=${encodeURIComponent(orderReference)}`,
        webHookUrl: `${publicApiUrl}/v1/billing/mono/webhook`,
        validity: 24 * 3600,
        paymentType: 'debit',
        // автосписание (финмодель): при оплате тарифа сохраняем карту в кошелёк компании — продление спишется по токену.
        // Включается в pl1 → «Цены» после того, как mono включит токенизацию мерчанту.
        ...(this.pricing.isMonoAutopayEnabled() && !input.purchaseType
          ? { saveCardData: { saveCard: true, walletId: this.walletId(input.tenant.id) } }
          : {}),
      },
    });
    if (!r?.invoiceId || !r?.pageUrl) throw new BadRequestException('mono did not return a payment page');
    await this.checkoutsRepo.save({
      ref: `mono:${orderReference}`,
      provider: 'mono',
      tenantId: input.tenant.id,
      plan: input.plan,
      period: input.period,
      purchaseType: input.purchaseType,
      extraSlots: input.extraSlots ?? null,
      meta: { ...(input.meta || {}), _invoiceId: r.invoiceId },
      amountMinor,
      currency: input.currency,
      successUrl: input.successUrl,
      cancelUrl: input.cancelUrl,
      status: 'pending',
    });
    return { url: r.pageUrl, ref: orderReference };
  }

  /** Статус invoice из API mono + активация (идемпотентно через claimPayment в ядре). */
  async verifyAndActivate(orderReference: string): Promise<{ status: 'paid' | 'failed' | 'pending'; redirect: string; tenantId: string | null }> {
    const row = await this.checkoutsRepo.findOne({ where: { ref: `mono:${orderReference}` } });
    const invoiceId = row?.meta?._invoiceId;
    if (!row || !invoiceId) return { status: 'failed', redirect: buildProviderReturnUrl('', 'mono', 'failed'), tenantId: null };

    const st = await this.api<{
      status?: string; amount?: number; ccy?: number; reference?: string; failureReason?: string;
      walletData?: { cardToken?: string; walletId?: string; status?: string };
      paymentInfo?: { maskedPan?: string };
    }>(
      `/api/merchant/invoice/status?invoiceId=${encodeURIComponent(invoiceId)}`,
    );
    if (st.status !== 'success') {
      const pending = st.status === 'created' || st.status === 'processing' || st.status === 'hold';
      if (!pending && row.status === 'pending') {
        await this.checkoutsRepo.update({ ref: row.ref }, { status: 'failed' });
        if (st.status === 'failure') await this.billingAlerts.notifyPaymentFailed(row.tenantId, st.failureReason);
      }
      const status = pending ? 'pending' : 'failed';
      return { status, redirect: buildProviderReturnUrl(row.successUrl, 'mono', status), tenantId: row.tenantId };
    }
    if (Number(st.amount) !== row.amountMinor || Number(st.ccy) !== CCY_NUM[row.currency]) {
      this.logger.warn(`mono ${orderReference}: amount/currency mismatch (${st.amount} ${st.ccy}) — not applied`);
      return { status: 'failed', redirect: buildProviderReturnUrl(row.successUrl, 'mono', 'failed'), tenantId: row.tenantId };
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
      'mono',
      orderReference,
    );
    if (row.status !== 'paid') await this.checkoutsRepo.update({ ref: row.ref }, { status: 'paid' });
    // карта сохранена — запоминаем токен для автосписания продления
    if (st.walletData?.cardToken) {
      await this.checkoutsRepo.query(
        `UPDATE tenants SET mono_card_token = $2, mono_wallet_id = $3, mono_card_mask = $4, autopay_enabled = true WHERE id = $1`,
        [row.tenantId, st.walletData.cardToken, st.walletData.walletId || this.walletId(row.tenantId), (st.paymentInfo?.maskedPan || '').slice(0, 32) || null],
      ).catch((e) => this.logger.warn(`mono card token save failed: ${(e as Error).message}`));
    }
    return { status: 'paid', redirect: buildProviderReturnUrl(row.successUrl, 'mono', 'paid'), tenantId: row.tenantId };
  }

  /**
   * Автосписание продления с сохранённой карты (POST /api/merchant/wallet/payment, initiationKind=merchant).
   * Если банк требует 3-D Secure (tdsUrl) — без клиента не пройдёт: считаем неуспехом, клиенту уходит ссылка на оплату.
   * Статус перепроверяем тем же verifyAndActivate (идемпотентно), вебхук — страховка.
   */
  async chargeWithToken(input: {
    tenantId: string;
    cardToken: string;
    plan: PlanCode;
    period: BillingPeriod;
    amount: number;
    currency: 'UAH' | 'EUR';
    lineName: string;
  }): Promise<{ status: 'paid' | 'failed' | 'pending'; ref: string; failureReason?: string }> {
    const amountMinor = Math.round(input.amount * 100);
    if (!(amountMinor > 0)) throw new BadRequestException('Amount must be positive');
    const orderReference = `lv-${input.tenantId.slice(0, 8)}-${Date.now()}-${randomBytes(3).toString('hex')}-auto`;
    const publicApiUrl = (process.env.PUBLIC_API_URL || '').replace(/\/$/, '');
    const r = await this.api<{ invoiceId?: string; status?: string; tdsUrl?: string; failureReason?: string }>('/api/merchant/wallet/payment', {
      method: 'POST',
      body: {
        cardToken: input.cardToken,
        amount: amountMinor,
        ccy: CCY_NUM[input.currency],
        initiationKind: 'merchant',
        merchantPaymInfo: { reference: orderReference, destination: input.lineName.slice(0, 280) },
        webHookUrl: `${publicApiUrl}/v1/billing/mono/webhook`,
        redirectUrl: `${publicApiUrl}/v1/billing/mono/return?ref=${encodeURIComponent(orderReference)}`,
        paymentType: 'debit',
      },
    });
    if (!r?.invoiceId) return { status: 'failed', ref: orderReference, failureReason: r?.failureReason || 'no invoice' };
    await this.checkoutsRepo.save({
      ref: `mono:${orderReference}`,
      provider: 'mono',
      tenantId: input.tenantId,
      plan: input.plan,
      period: input.period,
      purchaseType: null,
      extraSlots: null,
      meta: { _invoiceId: r.invoiceId, _autopay: '1' },
      amountMinor,
      currency: input.currency,
      successUrl: '',
      cancelUrl: '',
      status: 'pending',
    });
    if (r.tdsUrl) return { status: 'failed', ref: orderReference, failureReason: '3DS required' };
    const v = await this.verifyAndActivate(orderReference);
    return { status: v.status, ref: orderReference, failureReason: r.failureReason };
  }

  private async getPubKey(force = false): Promise<string> {
    if (this.pubKeyPem && !force) return this.pubKeyPem;
    const r = await this.api<{ key: string }>('/api/merchant/pubkey');
    this.pubKeyPem = Buffer.from(r.key, 'base64').toString('utf8');
    return this.pubKeyPem;
  }

  private async verifySignature(rawBody: Buffer, xSign: string): Promise<boolean> {
    const sig = Buffer.from(xSign, 'base64');
    const check = (pem: string) => {
      try {
        return cryptoVerify('sha256', rawBody, pem, sig);
      } catch {
        return false;
      }
    };
    if (check(await this.getPubKey())) return true;
    // ключ мог смениться — перечитываем один раз
    return check(await this.getPubKey(true));
  }

  async handleWebhook(rawBody: Buffer, xSign?: string): Promise<void> {
    if (!xSign || !(await this.verifySignature(rawBody, xSign))) throw new BadRequestException('Invalid mono signature');
    const body = JSON.parse(rawBody.toString('utf8'));
    const reference = String(body?.reference || '');
    if (!reference) return;
    // тело не применяем — verifyAndActivate сам спрашивает статус в API (порядок вебхуков не гарантирован)
    await this.verifyAndActivate(reference);
  }
}
