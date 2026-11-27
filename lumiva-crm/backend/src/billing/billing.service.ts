import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import Stripe from 'stripe';
import { Tenant } from '../tenants/tenant.entity';
import { PlatformSettingsService } from '../platform-settings/platform-settings.service';
import { buildPlanEntitlements, normalizeTenantPlan, isComponentAllowedByPlan } from '../tenants/plan-entitlements';
import { TenantPlanActivationService, type BillingProviderCode } from './providers/tenant-plan-activation.service';
import { PaymentProviderResolverService } from './providers/payment-provider-resolver.service';
import { YookassaBillingProvider } from './providers/yookassa-billing.provider';
import { IyzicoBillingProvider } from './providers/iyzico-billing.provider';
import { BillingAlertsService } from './billing-alerts.service';
import { PaddleBillingProvider, type PaddleLineItem } from './providers/paddle-billing.provider';
import { WayforpayBillingProvider } from './providers/wayforpay-billing.provider';
import { MonoBillingProvider } from './providers/mono-billing.provider';
import { sanitizeReturnUrl } from './providers/billing-return-url';
import type { BillingPurchaseType } from './providers/tenant-plan-activation.service';
import { StaffUser } from '../staff/staff-user.entity';
import { activeExtraUserSeats, includedUserSeats, userSeatLimit } from '../tenants/user-seats';
import { CurrencyRatesService } from '../currency/currency-rates.service';
import { currentCatalog, itemMonthEur } from './price-catalog';
import { buildQuote } from './billing-quote';
import { loadItems } from './billing-sync';

type PlanCode = 'standard' | 'professional' | 'enterprise' | 'ultimate';
type BillingPeriod = 'month' | 'year';

/** Счёт, который создаётся вместе с оплатой (billing_invoices) — история и «счета в кабинете клиента». */
export interface InvoiceDraft {
  kind: 'plan' | 'renewal' | 'items' | 'one_off';
  period: 'month' | 'year' | null;
  lines: Array<{ key: string; title: string; qty: number; periodEur: number; source?: string }>;
  subtotalEur: number;
  discountEur: number;
  totalEur: number;
  periodFrom?: Date | null;
  periodTo?: Date | null;
  autopay?: boolean;
}

/** Схлопывает гранулярные COMPONENT_KEYS в укрупнённые группы для витрины тарифов. */
const FEATURE_GROUPS: Record<string, string[]> = {
  contacts_companies: ['contacts', 'companies', 'notes'],
  leads: ['leads'],
  projects: ['projects', 'projects_analytics', 'projects_kanban', 'projects_calendar'],
  sales: ['sales', 'sales_pipeline', 'sales_analytics'],
  marketing: ['marketing', 'marketing_campaigns', 'marketing_analytics'],
  automation: ['tools', 'tools_settings', 'tools_integrations', 'tools_automation'],
  custom_objects: ['custom_objects'],
  email: ['email'],
  sms: ['sms'],
  deduplication: ['deduplication'],
  telegram: ['telegram'],
  chat: ['chat'],
  client_accounts: ['client_accounts'],
};

@Injectable()
export class BillingService {
  constructor(
    @InjectRepository(Tenant)
    private readonly tenantsRepo: Repository<Tenant>,
    @InjectRepository(StaffUser)
    private readonly staffRepo: Repository<StaffUser>,
    private readonly settings: PlatformSettingsService,
    private readonly planActivation: TenantPlanActivationService,
    private readonly providerResolver: PaymentProviderResolverService,
    private readonly yookassaProvider: YookassaBillingProvider,
    private readonly iyzicoProvider: IyzicoBillingProvider,
    private readonly billingAlerts: BillingAlertsService,
    private readonly currencyRates: CurrencyRatesService,
    private readonly paddleProvider: PaddleBillingProvider,
    private readonly wayforpayProvider: WayforpayBillingProvider,
    private readonly monoProvider: MonoBillingProvider,
  ) {}

  /**
   * Paddle / WayForPay — один путь для тарифа, слотов и допов. Суммы задаются в EUR
   * (как у Stripe); WayForPay списывает в UAH по курсу на день оплаты.
   */
  private async checkoutViaOwnProvider(
    provider: 'paddle' | 'wayforpay' | 'mono',
    tenant: Tenant,
    p: {
      plan: PlanCode;
      period: BillingPeriod;
      purchaseType: BillingPurchaseType | null;
      extraSlots?: number | null;
      meta?: Record<string, string> | null;
      lineName: string;
      items: PaddleLineItem[];
      successUrl: string;
      cancelUrl: string;
    },
  ): Promise<{ id: string; url: string | null; provider: BillingProviderCode; ref?: string }> {
    // для возврата из pl1: тариф до этой оплаты (откат плана — billing-refund.service.ts)
    if (!p.purchaseType) p = { ...p, meta: { ...(p.meta || {}), _prevPlan: String(tenant.plan || '') } };
    const domain = tenant.customDomainStatus === 'active' ? tenant.customDomain : null;
    const successUrl = sanitizeReturnUrl(p.successUrl, domain);
    const cancelUrl = sanitizeReturnUrl(p.cancelUrl, domain);
    if (provider === 'paddle') {
      const r = await this.paddleProvider.createCheckout({
        tenant, plan: p.plan, period: p.period, purchaseType: p.purchaseType, extraSlots: p.extraSlots, meta: p.meta,
        items: p.items, successUrl, cancelUrl,
      });
      return { id: r.ref, url: r.url, provider: 'paddle', ref: r.ref };
    }
    if (p.items.some((i) => i.recurringMonthly)) {
      throw new BadRequestException('This subscription is not available with this payment method yet — please contact support');
    }
    const eur = p.items.reduce((sum, i) => sum + i.unitCents * i.quantity, 0) / 100;
    if (provider === 'mono') {
      const { currency } = await this.monoProvider.getConfig();
      let amount = eur;
      if (currency === 'UAH') {
        const uah = Number((await this.currencyRates.getRates()).UAH);
        if (!uah) throw new BadRequestException('UAH rate is unavailable, try again later');
        amount = Math.ceil(eur * uah);
      }
      const r = await this.monoProvider.createCheckout({
        tenant, plan: p.plan, period: p.period, purchaseType: p.purchaseType, extraSlots: p.extraSlots, meta: p.meta,
        amount, currency, lineName: p.lineName, successUrl, cancelUrl,
      });
      return { id: r.ref, url: r.url, provider: 'mono', ref: r.ref };
    }
    const rates = await this.currencyRates.getRates();
    const rate = Number(rates.UAH);
    if (!rate) throw new BadRequestException('UAH rate is unavailable, try again later');
    const r = await this.wayforpayProvider.createCheckout({
      tenant, plan: p.plan, period: p.period, purchaseType: p.purchaseType, extraSlots: p.extraSlots, meta: p.meta,
      amountUah: Math.ceil(eur * rate), lineName: p.lineName, successUrl, cancelUrl,
    });
    return { id: r.ref, url: r.url, provider: 'wayforpay', ref: r.ref };
  }

  /** Записать счёт к созданной оплате (ref = `${provider}:${externalRef}`, как ключ идемпотентности активации). */
  async recordInvoice(tenantId: string, provider: string, ref: string | undefined, inv: InvoiceDraft, chargedMinor?: number | null, currency?: string | null) {
    if (!ref) return;
    await this.tenantsRepo.query(
      `INSERT INTO billing_invoices ("tenantId", "kind", "period", "lines", "subtotalEurCents", "discountEurCents", "totalEurCents",
                                    "chargedMinor", "currency", "provider", "ref", "autopay", "status", "periodFrom", "periodTo")
       VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8, $9, $10, $11, $12, 'pending', $13, $14)`,
      [
        tenantId, inv.kind, inv.period, JSON.stringify(inv.lines),
        Math.round(inv.subtotalEur * 100), Math.round(inv.discountEur * 100), Math.round(inv.totalEur * 100),
        chargedMinor ?? null, currency ?? null, provider, `${provider}:${ref}`.slice(0, 200), !!inv.autopay,
        inv.periodFrom ?? null, inv.periodTo ?? null,
      ],
    );
  }

  /**
   * Оплата позиций подписки и разовых покупок — только провайдеры с суммой «на лету» (mono / WayForPay / Paddle).
   * ЮKassa/iyzico/Stripe у ФОП не используются; если тенант закреплён за ними — просим связаться с поддержкой.
   */
  async checkoutOwn(
    tenant: Tenant,
    p: {
      plan: PlanCode;
      period: BillingPeriod;
      purchaseType: BillingPurchaseType | null;
      extraSlots?: number | null;
      meta?: Record<string, string> | null;
      lineName: string;
      items: PaddleLineItem[];
      successUrl: string;
      cancelUrl: string;
      invoice: InvoiceDraft;
    },
  ): Promise<{ id: string; url: string | null; provider: BillingProviderCode; ref?: string }> {
    const provider = await this.providerResolver.resolveForTenant(tenant);
    if (provider !== 'mono' && provider !== 'wayforpay' && provider !== 'paddle') {
      throw new BadRequestException('This purchase is not available with your payment method yet — please contact support');
    }
    const r = await this.checkoutViaOwnProvider(provider, tenant, p);
    await this.recordInvoice(tenant.id, provider, r.ref, p.invoice);
    return r;
  }

  /** Возврат/поллинг для Paddle и WayForPay: перепроверка у провайдера + защита от чужого ref. */
  async confirmOwnProviderCheckout(input: { tenantId?: string | null; provider: 'paddle' | 'wayforpay' | 'mono'; ref: string }) {
    const tenant = await this.getTenantOrFail(input.tenantId);
    const r = input.provider === 'paddle'
      ? await this.paddleProvider.verifyAndActivate(input.ref)
      : input.provider === 'mono'
        ? await this.monoProvider.verifyAndActivate(input.ref)
        : await this.wayforpayProvider.verifyAndActivate(input.ref);
    if (r.tenantId && r.tenantId !== tenant.id) throw new BadRequestException('Payment tenant mismatch');
    return { ok: r.status === 'paid', status: r.status };
  }

  private getStripeClient(secretKey: string) {
    return new Stripe(secretKey, { apiVersion: '2025-02-24.acacia' as any });
  }

  private async getTenantOrFail(tenantId?: string | null) {
    if (!tenantId) throw new UnauthorizedException('No tenant in auth payload');
    const tenant = await this.tenantsRepo.findOne({ where: { id: tenantId } });
    if (!tenant) throw new BadRequestException('Tenant not found');
    return tenant;
  }

  /** Возвращает существующий Stripe Customer тенанта или создаёт и сохраняет новый. */
  private async getOrCreateStripeCustomerId(tenant: Tenant, stripe: Stripe): Promise<string> {
    if (tenant.stripeCustomerId) return tenant.stripeCustomerId;
    const customer = await stripe.customers.create({
      email: tenant.ownerEmail || undefined,
      name: tenant.name,
      metadata: { tenantId: tenant.id },
    });
    tenant.stripeCustomerId = customer.id;
    await this.tenantsRepo.save(tenant);
    return customer.id;
  }

  private async resolvePriceId(plan: PlanCode): Promise<string> {
    const cfg = await this.settings.getSettings();
    const byPlan = {
      standard: cfg?.stripePriceStandard,
      professional: cfg?.stripePriceProfessional,
      enterprise: cfg?.stripePriceEnterprise,
      ultimate: cfg?.stripePriceUltimate,
    };
    const priceId = (byPlan[plan] || '').trim();
    if (!priceId || !priceId.startsWith('price_')) {
      throw new BadRequestException(
        `Stripe Price ID for "${plan}" is not configured. Expected value like "price_..."`,
      );
    }
    return priceId;
  }

  /** Скидка за год — одна для всех тарифов (финмодель: −15%), правится в pl1 → «Цены». */
  private getYearlyDiscount(_plan: PlanCode): number {
    return currentCatalog().yearlyDiscountPct / 100;
  }

  /** Тонкий Stripe-адаптер над провайдер-независимым ядром активации тарифа (см.
   * providers/tenant-plan-activation.service.ts) — раньше вся эта логика жила прямо здесь. */
  private async applyPaidSession(session: Stripe.Checkout.Session): Promise<{ applied: boolean }> {
    // любая покупка с purchaseType — не тариф (раньше telephony_addon проходил сюда и ставил
    // тенанту plan='standard' по умолчанию из metadata.plan)
    const pt = session.metadata?.purchaseType;
    if (pt) return { applied: false };

    const tenantId = session.metadata?.tenantId;
    const plan = (session.metadata?.plan || 'standard') as PlanCode;
    const period = (session.metadata?.period || 'month') as BillingPeriod;
    if (!tenantId) return { applied: false };

    return this.planActivation.activatePaidCheckout({
      tenantId,
      plan,
      period,
      provider: 'stripe',
      externalRef: session.id,
    });
  }

  private async applyAddonSession(session: Stripe.Checkout.Session): Promise<{ applied: boolean }> {
    const meta = session.metadata || {};
    const purchaseType = meta.purchaseType;
    const tenantId = meta.tenantId;
    if (tenantId && purchaseType === 'ai_office_slots') {
      return this.planActivation.activateAiOfficeSlots({ tenantId, extraSlots: Number(meta.extraSlots) || 0, provider: 'stripe', externalRef: session.id });
    }
    if (tenantId && purchaseType === 'user_seats') {
      return this.planActivation.activateUserSeats({ tenantId, extraSeats: Number(meta.extraSlots) || 0, period: meta.period === 'year' ? 'year' : 'month', provider: 'stripe', externalRef: session.id });
    }
    if (tenantId && purchaseType === 'ai_employee_slots') {
      return this.planActivation.activateAiEmployeeSlots({ tenantId, extraSlots: Number(meta.extraSlots) || 0, provider: 'stripe', externalRef: session.id });
    }
    if (
      !tenantId ||
      (purchaseType !== 'ai_prepaid' && purchaseType !== 'storage_pack' && purchaseType !== 'telephony_addon')
    ) {
      return { applied: false };
    }

    // Этот путь аддитивный (aiPrepaidCents/storageExtraBytes НАКАПЛИВАЮТСЯ, не присваиваются),
    // и до фикса вызывался из двух независимых HTTP-путей для одной и той же Stripe-сессии —
    // вебхука и клиентского checkout-confirm сразу после редиректа успеха. Обычный
    // check-then-save без блокировки строки давал окно: обе стороны читают
    // stripeAuxLastSessionId ДО того, как любая успела сохранить новое значение, обе видят
    // несовпадение и обе начисляют — тенант получает кредит дважды за одну покупку.
    // SELECT ... FOR UPDATE внутри транзакции сериализует конкурентные вызовы по этой строке:
    // вторая транзакция ждёт первую и видит уже обновлённый stripeAuxLastSessionId.
    return this.tenantsRepo.manager.transaction(async (manager) => {
      const tenant = await manager
        .createQueryBuilder(Tenant, 'tenant')
        .setLock('pessimistic_write')
        .where('tenant.id = :id', { id: tenantId })
        .getOne();
      if (!tenant) throw new BadRequestException('Tenant not found');
      if (tenant.stripeAuxLastSessionId && tenant.stripeAuxLastSessionId === session.id) {
        return { applied: false };
      }
      // Журнал всех применённых сессий (не только последней): иначе confirm со старыми
      // session id по очереди (A, B, A…) начислял кредиты/место повторно.
      const claimed: any[] = await manager.query(
        `INSERT INTO billing_applied_payments ("key", "tenantId") VALUES ($1, $2)
         ON CONFLICT ("key") DO NOTHING RETURNING "key"`,
        [`aux:stripe:${session.id}`.slice(0, 300), tenant.id],
      );
      if (!claimed.length) return { applied: false };

      if (purchaseType === 'ai_prepaid') {
        const cents = parseInt(String(meta.creditsCents || '0'), 10) || 0;
        if (cents > 0) {
          tenant.aiPrepaidCents = (tenant.aiPrepaidCents || 0) + cents;
        }
      } else if (purchaseType === 'storage_pack') {
        let bytes = BigInt(String(meta.storageBytes || '0'));
        if (bytes <= 0n) {
          bytes = BigInt(1024 * 1024 * 1024);
        }
        const cur = BigInt(tenant.storageExtraBytes || '0');
        tenant.storageExtraBytes = (cur + bytes).toString();
      } else if (purchaseType === 'telephony_addon') {
        tenant.telephonyAddonEnabled = true;
      }

      tenant.stripeAuxLastSessionId = session.id;
      await manager.save(tenant);
      return { applied: true };
    });
  }

  async getCatalog() {
    return this.settings.getBillingPlans();
  }

  /**
   * Для каждого тарифа — какие укрупнённые группы фич (FEATURE_GROUPS) открываются
   * именно на этом тарифе (не накопительно). Источник правды — isComponentAllowedByPlan
   * из plan-entitlements.ts, тот же, что реально решает видимость разделов CRM.
   */
  getPlanFeatureUnlocks(): Record<PlanCode, string[]> {
    const planOrder: PlanCode[] = ['standard', 'professional', 'enterprise', 'ultimate'];
    const result: Record<PlanCode, string[]> = {
      standard: [],
      professional: [],
      enterprise: [],
      ultimate: [],
    };
    for (const [group, keys] of Object.entries(FEATURE_GROUPS)) {
      const unlockPlan = planOrder.find((plan) => keys.every((key) => isComponentAllowedByPlan(key, plan)));
      if (unlockPlan) result[unlockPlan].push(group);
    }
    return result;
  }

  private async activatePlan(tenantId: string, plan: PlanCode) {
    const tenant = await this.getTenantOrFail(tenantId);
    tenant.plan = normalizeTenantPlan(plan);
    const ent = buildPlanEntitlements({
      plan: tenant.plan,
      enabledModules: tenant.enabledModules,
      enabledComponents: tenant.enabledComponents,
    });
    tenant.plan = ent.normalizedPlan;
    tenant.enabledModules = ent.enabledModules;
    tenant.enabledComponents = ent.enabledComponents;
    await this.tenantsRepo.save(tenant);
  }

  /** Считает итоговую сумму периода (месяц/год со скидкой) из месячной суммы в нужной валюте. */
  private computePeriodAmount(monthly: number, period: BillingPeriod, plan: PlanCode): number {
    const yearlyDiscount = this.getYearlyDiscount(plan);
    return period === 'year'
      ? Math.round(monthly * 12 * (1 - yearlyDiscount) * 100) / 100
      : monthly;
  }

  async createCheckoutSession(input: {
    tenantId?: string | null;
    plan: PlanCode;
    period: BillingPeriod;
    successUrl: string;
    cancelUrl: string;
    ip?: string;
  }): Promise<{ id: string; url: string | null; provider: BillingProviderCode; ref?: string }> {
    const tenant = await this.getTenantOrFail(input.tenantId);
    const period = input.period || 'month';
    // Ultimate «по запросу»: сам не покупается; продлить может только компания, которой его назначили в pl1
    if (currentCatalog().plans[input.plan]?.onRequest && normalizeTenantPlan(tenant.plan) !== input.plan) {
      throw new BadRequestException({ code: 'PLAN_ON_REQUEST', message: 'This plan is available on request — please contact us' });
    }
    const catalog = await this.settings.getBillingPlans();
    const fromCatalog = catalog.find((p) => p.code === input.plan);
    const provider = await this.providerResolver.resolveForTenant(tenant);
    const yearlyDiscount = this.getYearlyDiscount(input.plan);
    const lineName = `${fromCatalog?.title || input.plan} · ${
      period === 'year' ? `12 месяцев (-${Math.round(yearlyDiscount * 100)}%)` : '1 месяц'
    }`;

    if (provider === 'yookassa') {
      const monthlyRub = fromCatalog?.monthlyAmounts?.rub;
      if (!monthlyRub) {
        throw new BadRequestException(
          `YooKassa RUB price for "${input.plan}" is not configured`,
        );
      }
      const totalRub = this.computePeriodAmount(monthlyRub, period, input.plan);
      const result = await this.yookassaProvider.createCheckout({
        tenant,
        plan: input.plan,
        period,
        amountRub: totalRub,
        lineName,
        returnUrl: input.successUrl,
      });
      return { id: result.ref, url: result.url, provider: 'yookassa', ref: result.ref };
    }

    if (provider === 'iyzico') {
      const monthlyTry = fromCatalog?.monthlyAmounts?.try;
      if (!monthlyTry) {
        throw new BadRequestException(`iyzico TRY price for "${input.plan}" is not configured`);
      }
      const totalTry = this.computePeriodAmount(monthlyTry, period, input.plan);
      const result = await this.iyzicoProvider.createCheckout({
        tenant,
        plan: input.plan,
        period,
        amountTry: totalTry,
        lineName,
        ip: input.ip || '0.0.0.0',
        locale: tenant.uiLanguage === 'tr' ? 'tr' : 'en',
      });
      return { id: '', url: result.url, provider: 'iyzico' };
    }

    if (provider === 'paddle' || provider === 'wayforpay' || provider === 'mono') {
      // финмодель 2026-11-22: тариф + все позиции подписки (модули, ИИ, доп. пользователи) − скидка компании
      const q = (sql: string, params?: unknown[]) => this.tenantsRepo.query(sql, params);
      const [extra] = await q(`SELECT billing_discount_pct, billing_discount_until, custom_plan_month_eur FROM tenants WHERE id = $1`, [tenant.id]);
      const quote = buildQuote(currentCatalog(), { ...tenant, ...(extra || {}) } as any, await loadItems(q, tenant.id), { plan: input.plan, period, useNext: true });
      const months = period === 'year' ? 12 : 1;
      const base = tenant.activeUntil && tenant.activeUntil.getTime() > Date.now() ? tenant.activeUntil : new Date();
      const to = new Date(base.getTime());
      to.setMonth(to.getMonth() + months);
      const name = `Lumiva CRM · ${quote.lines.filter((l) => l.periodEur > 0).map((l) => (l.qty > 1 ? `${l.title} ×${l.qty}` : l.title)).join(', ')} · ${period === 'year' ? '12 мес.' : '1 мес.'}`;
      const r = await this.checkoutViaOwnProvider(provider, tenant, {
        plan: input.plan,
        period,
        purchaseType: null,
        lineName: name.slice(0, 250),
        items: [{ name: name.slice(0, 250), unitCents: Math.round(quote.totalEur * 100), quantity: 1 }],
        successUrl: input.successUrl,
        cancelUrl: input.cancelUrl,
      });
      await this.recordInvoice(tenant.id, provider, r.ref, {
        kind: 'plan',
        period,
        lines: quote.lines.map((l) => ({ key: l.key, title: l.title, qty: l.qty, periodEur: l.periodEur, source: l.source })),
        subtotalEur: quote.subtotalEur,
        discountEur: quote.discountEur,
        totalEur: quote.totalEur,
        periodFrom: base,
        periodTo: to,
      });
      return r;
    }
    // старые провайдеры (Stripe/ЮKassa/iyzico) умеют только тариф — позиции подписки ими не оплатить
    {
      const items = await loadItems((sql, params) => this.tenantsRepo.query(sql, params), tenant.id);
      if (items.some((i) => i.source === 'paid' && i.quantity > 0)) {
        throw new BadRequestException('Your subscription includes modules/AI that this payment method cannot charge yet — please contact support');
      }
    }

    const cfg = await this.settings.getSettings();
    const secretKey =
      cfg?.stripeSecretKey?.trim() || process.env.STRIPE_SECRET_KEY?.trim();
    if (!secretKey) {
      throw new BadRequestException('Stripe is not configured');
    }
    const stripe = this.getStripeClient(secretKey);
    const monthly = currentCatalog().plans[input.plan].monthEur;
    const totalEur = this.computePeriodAmount(monthly, period, input.plan);
    const amountCents = Math.max(1, Math.round(totalEur * 100));

    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: 'eur',
            unit_amount: amountCents,
            product_data: {
              name: lineName,
            },
          },
        },
      ],
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
      metadata: {
        tenantId: tenant.id,
        plan: input.plan,
        period,
        monthlyPrice: String(monthly),
        yearlyDiscount: String(yearlyDiscount),
      },
      // Дублируем tenantId и на PaymentIntent — событие payment_intent.payment_failed (отклонённая
      // карта) присылает PaymentIntent, а не Checkout Session, и своей metadata Session'а не видит.
      payment_intent_data: {
        metadata: { tenantId: tenant.id },
      },
      customer: await this.getOrCreateStripeCustomerId(tenant, stripe),
    });

    return {
      id: session.id,
      url: session.url,
      provider: 'stripe',
    };
  }

  /** Перепроверяет статус YooKassa-платежа server-to-server (никогда не доверяем вебхуку/query) и активирует тариф. */
  async confirmYookassaCheckout(input: { tenantId?: string | null; paymentId: string }) {
    const tenant = await this.getTenantOrFail(input.tenantId);
    const result = await this.yookassaProvider.verifyAndActivate(input.paymentId);
    if (result.tenantId && result.tenantId !== tenant.id) {
      throw new BadRequestException('Payment tenant mismatch');
    }
    return { ok: result.ok };
  }

  async handleYookassaWebhook(body: { object?: { id?: string } }): Promise<void> {
    const paymentId = body?.object?.id;
    if (!paymentId) return;
    await this.yookassaProvider.verifyAndActivate(paymentId);
  }

  async handleIyzicoCallback(token: string): Promise<{ status: 'paid' | 'failed'; purchaseType?: string | null }> {
    return this.iyzicoProvider.handleCallback(token);
  }

  async confirmCheckoutSession(input: { tenantId?: string | null; sessionId: string }) {
    const tenant = await this.getTenantOrFail(input.tenantId);
    const cfg = await this.settings.getSettings();
    const secretKey =
      cfg?.stripeSecretKey?.trim() || process.env.STRIPE_SECRET_KEY?.trim();
    if (!secretKey) {
      throw new BadRequestException('Stripe is not configured');
    }
    const stripe = this.getStripeClient(secretKey);
    const session = await stripe.checkout.sessions.retrieve(input.sessionId);
    const paid = session.payment_status === 'paid' || session.status === 'complete';
    if (!paid) return { ok: false, status: session.status, paymentStatus: session.payment_status };

    const plan = (session.metadata?.plan || 'standard') as PlanCode;
    if (session.metadata?.tenantId && session.metadata.tenantId !== tenant.id) {
      throw new BadRequestException('Session tenant mismatch');
    }
    if (session.metadata?.tenantId && session.metadata.tenantId !== tenant.id) {
      throw new BadRequestException('Session tenant mismatch');
    }
    const main = await this.applyPaidSession(session);
    if (!main.applied) {
      await this.applyAddonSession(session);
    }
    return { ok: true };
  }

  async handleStripeEvent(rawBody: Buffer, signature?: string) {
    const cfg = await this.settings.getSettings();
    const secretKey = cfg?.stripeSecretKey?.trim() || process.env.STRIPE_SECRET_KEY?.trim();
    const webhookSecret =
      cfg?.stripeWebhookSecret?.trim() || process.env.STRIPE_WEBHOOK_SECRET?.trim();
    if (!secretKey || !webhookSecret) {
      throw new BadRequestException('Stripe webhook is not configured');
    }

    const stripe = this.getStripeClient(secretKey);
    if (!signature) throw new BadRequestException('Missing stripe-signature');
    const event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);

    if (event.type === 'checkout.session.completed') {
      const session = event.data.object as Stripe.Checkout.Session;
      const paid = session.payment_status === 'paid' || session.status === 'complete';
      if (paid) {
        const main = await this.applyPaidSession(session);
        if (!main.applied) {
          await this.applyAddonSession(session);
        }
      }
    } else if (event.type === 'customer.subscription.deleted') {
      // The only Stripe Subscription in this system is the telephony addon (mode:'subscription')
      // — the main plan is prepaid one-time Checkout, so any subscription under a tenant's
      // customer id is unambiguously the telephony one.
      const subscription = event.data.object as Stripe.Subscription;
      await this.handleTelephonySubscriptionCancelled(subscription.customer as string);
    } else if (event.type === 'invoice.payment_failed') {
      const invoice = event.data.object as Stripe.Invoice;
      await this.handlePaymentFailed(invoice.customer as string);
    } else if (event.type === 'payment_intent.payment_failed') {
      // Отклонённая карта на разовом чекауте основного тарифа (main plan — mode:'payment', не
      // Subscription, поэтому invoice.payment_failed сюда не долетает — только этот ивент).
      const pi = event.data.object as Stripe.PaymentIntent;
      const tenantId = pi.metadata?.tenantId;
      if (tenantId) {
        await this.billingAlerts.notifyPaymentFailed(tenantId, pi.last_payment_error?.message);
      }
    } else if (event.type === 'checkout.session.async_payment_failed') {
      // Отложенные способы оплаты (например SEPA/iDEAL), которые не смогли списать средства.
      const session = event.data.object as Stripe.Checkout.Session;
      const tenantId = session.metadata?.tenantId;
      if (tenantId) {
        await this.billingAlerts.notifyPaymentFailed(tenantId);
      }
    }

    return { ok: true };
  }

  private async handleTelephonySubscriptionCancelled(stripeCustomerId: string) {
    if (!stripeCustomerId) return;
    const tenant = await this.tenantsRepo.findOne({ where: { stripeCustomerId } });
    if (!tenant || !tenant.telephonyAddonEnabled) return;
    tenant.telephonyAddonEnabled = false;
    await this.tenantsRepo.save(tenant);
  }

  private async handlePaymentFailed(stripeCustomerId: string) {
    if (!stripeCustomerId) return;
    const tenant = await this.tenantsRepo.findOne({ where: { stripeCustomerId } });
    if (!tenant) return;
    tenant.lastPaymentFailedAt = new Date();
    await this.tenantsRepo.save(tenant);
    await this.billingAlerts.notifyPaymentFailed(tenant.id);
  }

  async createAiAddonCheckoutSession(input: {
    tenantId?: string | null;
    kind: 'ai_prepaid' | 'storage_pack' | 'telephony_addon';
    successUrl: string;
    cancelUrl: string;
  }) {
    const tenant = await this.getTenantOrFail(input.tenantId);
    const cfg = await this.settings.getSettings();
    const creditsCents =
      cfg?.aiCreditsPackAmountCents != null && cfg.aiCreditsPackAmountCents > 0
        ? cfg.aiCreditsPackAmountCents
        : 1000;
    const storageBytes =
      cfg?.storagePackBytes != null && BigInt(cfg.storagePackBytes || '0') > 0n
        ? BigInt(cfg.storagePackBytes as string)
        : BigInt(1024 * 1024 * 1024);

    // Допы исторически всегда шли через Stripe (в т.ч. у ЮKassa/iyzico-тенантов) — это не меняем;
    // новые провайдеры Paddle/WayForPay принимают и допы, чтобы тенант не упирался в Stripe.
    const provider = await this.providerResolver.resolveForTenant(tenant);
    if (provider === 'paddle' || provider === 'wayforpay' || provider === 'mono') {
      const addon: { name: string; unitCents: number; meta: Record<string, string>; recurringMonthly?: boolean } =
        input.kind === 'ai_prepaid'
          ? { name: `AI credits · ${(creditsCents / 100).toFixed(2)} EUR`, unitCents: Math.max(50, Math.round(creditsCents)), meta: { creditsCents: String(creditsCents) } }
          : input.kind === 'storage_pack'
            ? { name: 'Extra storage · +1 GB', unitCents: 499, meta: { storageBytes: storageBytes.toString() } }
            : { name: 'IP telephony · 1 month', unitCents: 1400, meta: {} };
      return this.checkoutViaOwnProvider(provider, tenant, {
        plan: normalizeTenantPlan(tenant.plan) as PlanCode,
        period: 'month',
        // телефония у mono / WayForPay / Paddle — предоплата на месяц (telephony_until), не подписка
        purchaseType: input.kind === 'telephony_addon' ? 'telephony_month' : input.kind,
        meta: addon.meta,
        lineName: addon.name,
        items: [{ name: addon.name, unitCents: addon.unitCents, quantity: 1, recurringMonthly: addon.recurringMonthly }],
        successUrl: input.successUrl,
        cancelUrl: input.cancelUrl,
      });
    }

    const secretKey =
      cfg?.stripeSecretKey?.trim() || process.env.STRIPE_SECRET_KEY?.trim();
    if (!secretKey) {
      throw new BadRequestException('Stripe is not configured');
    }
    const stripe = this.getStripeClient(secretKey);
    const customerId = await this.getOrCreateStripeCustomerId(tenant, stripe);

    if (input.kind === 'ai_prepaid') {
      const priceId = (cfg?.stripePriceAiCredits || '').trim();
      if (priceId.startsWith('price_')) {
        const session = await stripe.checkout.sessions.create({
          mode: 'payment',
          line_items: [{ price: priceId, quantity: 1 }],
          success_url: input.successUrl,
          cancel_url: input.cancelUrl,
          metadata: {
            tenantId: tenant.id,
            purchaseType: 'ai_prepaid',
            creditsCents: String(creditsCents),
          },
          customer: customerId,
        });
        return { id: session.id, url: session.url };
      }
      const session = await stripe.checkout.sessions.create({
        mode: 'payment',
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: 'eur',
              unit_amount: Math.max(50, Math.round(creditsCents)),
              product_data: {
                name: `AI-кредиты · ${(creditsCents / 100).toFixed(2)} EUR экв.`,
              },
            },
          },
        ],
        success_url: input.successUrl,
        cancel_url: input.cancelUrl,
        metadata: {
          tenantId: tenant.id,
          purchaseType: 'ai_prepaid',
          creditsCents: String(creditsCents),
        },
        customer: customerId,
      });
      return { id: session.id, url: session.url };
    }

    if (input.kind === 'telephony_addon') {
      const telephonyPriceId = (cfg?.stripePriceTelephonyAddon || '').trim();
      if (telephonyPriceId.startsWith('price_')) {
        const session = await stripe.checkout.sessions.create({
          mode: 'subscription',
          line_items: [{ price: telephonyPriceId, quantity: 1 }],
          success_url: input.successUrl,
          cancel_url: input.cancelUrl,
          metadata: { tenantId: tenant.id, purchaseType: 'telephony_addon' },
          customer: customerId,
        });
        return { id: session.id, url: session.url };
      }
      const session = await stripe.checkout.sessions.create({
        mode: 'subscription',
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: 'eur',
              unit_amount: 1400,
              recurring: { interval: 'month' },
              product_data: { name: 'IP-телефония · запись, транскрипция, теги' },
            },
          },
        ],
        success_url: input.successUrl,
        cancel_url: input.cancelUrl,
        metadata: { tenantId: tenant.id, purchaseType: 'telephony_addon' },
        customer: customerId,
      });
      return { id: session.id, url: session.url };
    }

    const priceId = (cfg?.stripePriceStoragePack || '').trim();
    if (priceId.startsWith('price_')) {
      const session = await stripe.checkout.sessions.create({
        mode: 'payment',
        line_items: [{ price: priceId, quantity: 1 }],
        success_url: input.successUrl,
        cancel_url: input.cancelUrl,
        metadata: {
          tenantId: tenant.id,
          purchaseType: 'storage_pack',
          storageBytes: storageBytes.toString(),
        },
        customer: customerId,
      });
      return { id: session.id, url: session.url };
    }
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: 'eur',
            unit_amount: 499,
            product_data: {
              name: 'Доп. хранилище · +1 ГБ',
            },
          },
        },
      ],
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
      metadata: {
        tenantId: tenant.id,
        purchaseType: 'storage_pack',
        storageBytes: storageBytes.toString(),
      },
      customer: customerId,
    });
    return { id: session.id, url: session.url };
  }

  /**
   * Доп. слоты ИИ-отделов: extraSlots × 200 € за месяц (ручное продление, как тариф). Провайдер —
   * тот же, что закреплён за тенантом для тарифа; RUB/TRY — по курсу на день оплаты.
   */
  async createAiOfficeSlotsCheckout(input: {
    tenantId?: string | null;
    extraSlots: number;
    successUrl: string;
    cancelUrl: string;
    ip?: string;
  }): Promise<{ id: string; url: string | null; provider: BillingProviderCode; ref?: string }> {
    const tenant = await this.getTenantOrFail(input.tenantId);
    const plan = normalizeTenantPlan(tenant.plan);
    if (plan !== 'enterprise' && plan !== 'ultimate') {
      throw new BadRequestException({ code: 'AI_OFFICE_PLAN', message: 'AI departments are available on Enterprise and Ultimate plans' });
    }
    const included = plan === 'ultimate' ? 5 : 3;
    const n = Math.round(Number(input.extraSlots));
    // этажи офиса — отделов больше 8 (2026-11-22), всего до 40
    if (!Number.isFinite(n) || n < 1 || n > 40 - included) throw new BadRequestException(`extraSlots must be 1..${40 - included}`);
    const eur = n * 200;
    const lineName = `AI departments · +${n} × 200 € · 1 month`;
    const provider = await this.providerResolver.resolveForTenant(tenant);
    const purchase = { type: 'ai_office_slots' as const, extraSlots: n };

    if (provider === 'yookassa' || provider === 'iyzico') {
      const rates = await this.currencyRates.getRates();
      if (provider === 'yookassa') {
        const rate = Number(rates.RUB);
        if (!rate) throw new BadRequestException('RUB rate is unavailable, try again later');
        const r = await this.yookassaProvider.createCheckout({ tenant, plan: 'enterprise', period: 'month', amountRub: Math.ceil(eur * rate), lineName, returnUrl: input.successUrl, purchase });
        return { id: r.ref, url: r.url, provider: 'yookassa', ref: r.ref };
      }
      const rate = Number(rates.TRY);
      if (!rate) throw new BadRequestException('TRY rate is unavailable, try again later');
      const r = await this.iyzicoProvider.createCheckout({
        tenant, plan: 'enterprise', period: 'month', amountTry: Math.ceil(eur * rate), lineName, ip: input.ip || '0.0.0.0', locale: tenant.uiLanguage === 'tr' ? 'tr' : 'en', purchase,
      });
      return { id: '', url: r.url, provider: 'iyzico' };
    }

    if (provider === 'paddle' || provider === 'wayforpay' || provider === 'mono') {
      return this.checkoutViaOwnProvider(provider, tenant, {
        plan: 'enterprise', period: 'month', purchaseType: 'ai_office_slots', extraSlots: n, lineName,
        items: [{ name: 'AI department slot · 1 month', unitCents: 20000, quantity: n }],
        successUrl: input.successUrl, cancelUrl: input.cancelUrl,
      });
    }

    const cfg = await this.settings.getSettings();
    const secretKey = cfg?.stripeSecretKey?.trim() || process.env.STRIPE_SECRET_KEY?.trim();
    if (!secretKey) throw new BadRequestException('Stripe is not configured');
    const stripe = this.getStripeClient(secretKey);
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      line_items: [{ quantity: n, price_data: { currency: 'eur', unit_amount: 20000, product_data: { name: 'AI department slot · 1 month' } } }],
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
      metadata: { tenantId: tenant.id, purchaseType: 'ai_office_slots', extraSlots: String(n) },
      payment_intent_data: { metadata: { tenantId: tenant.id } },
      customer: await this.getOrCreateStripeCustomerId(tenant, stripe),
    });
    return { id: session.id, url: session.url, provider: 'stripe' };
  }

  /**
   * Доп. места ИИ-сотрудников (2026-11-22): extraSlots × цена из pl1 (aiEmployeeSlotEur, по умолчанию 60 €) за месяц,
   * ручное продление; провайдер — закреплённый за тенантом, RUB/TRY — по курсу на день оплаты.
   */
  async createAiEmployeeSlotsCheckout(input: {
    tenantId?: string | null;
    extraSlots: number;
    successUrl: string;
    cancelUrl: string;
    ip?: string;
  }): Promise<{ id: string; url: string | null; provider: BillingProviderCode; ref?: string }> {
    const tenant = await this.getTenantOrFail(input.tenantId);
    const plan = normalizeTenantPlan(tenant.plan);
    if (plan === 'free_locked') throw new BadRequestException({ code: 'AI_EMPLOYEE_PLAN', message: 'Choose a plan first' });
    const n = Math.round(Number(input.extraSlots));
    if (!Number.isFinite(n) || n < 1 || n > 50) throw new BadRequestException('extraSlots must be 1..50');
    const cfg = await this.settings.getSettings();
    const price = Number(cfg?.aiEmployeeSlotEur) > 0 ? Number(cfg!.aiEmployeeSlotEur) : 60;
    const eur = n * price;
    const lineName = `AI employees · +${n} × ${price} € · 1 month`;
    const provider = await this.providerResolver.resolveForTenant(tenant);
    const purchase = { type: 'ai_employee_slots' as const, extraSlots: n };

    if (provider === 'yookassa' || provider === 'iyzico') {
      const rates = await this.currencyRates.getRates();
      if (provider === 'yookassa') {
        const rate = Number(rates.RUB);
        if (!rate) throw new BadRequestException('RUB rate is unavailable, try again later');
        const r = await this.yookassaProvider.createCheckout({ tenant, plan: 'enterprise', period: 'month', amountRub: Math.ceil(eur * rate), lineName, returnUrl: input.successUrl, purchase });
        return { id: r.ref, url: r.url, provider: 'yookassa', ref: r.ref };
      }
      const rate = Number(rates.TRY);
      if (!rate) throw new BadRequestException('TRY rate is unavailable, try again later');
      const r = await this.iyzicoProvider.createCheckout({
        tenant, plan: 'enterprise', period: 'month', amountTry: Math.ceil(eur * rate), lineName, ip: input.ip || '0.0.0.0', locale: tenant.uiLanguage === 'tr' ? 'tr' : 'en', purchase,
      });
      return { id: '', url: r.url, provider: 'iyzico' };
    }

    if (provider === 'paddle' || provider === 'wayforpay' || provider === 'mono') {
      return this.checkoutViaOwnProvider(provider, tenant, {
        plan: 'enterprise', period: 'month', purchaseType: 'ai_employee_slots', extraSlots: n, lineName,
        items: [{ name: 'AI employee seat · 1 month', unitCents: price * 100, quantity: n }],
        successUrl: input.successUrl, cancelUrl: input.cancelUrl,
      });
    }

    const secretKey = cfg?.stripeSecretKey?.trim() || process.env.STRIPE_SECRET_KEY?.trim();
    if (!secretKey) throw new BadRequestException('Stripe is not configured');
    const stripe = this.getStripeClient(secretKey);
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      line_items: [{ quantity: n, price_data: { currency: 'eur', unit_amount: price * 100, product_data: { name: 'AI employee seat · 1 month' } } }],
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
      metadata: { tenantId: tenant.id, purchaseType: 'ai_employee_slots', extraSlots: String(n) },
      payment_intent_data: { metadata: { tenantId: tenant.id } },
      customer: await this.getOrCreateStripeCustomerId(tenant, stripe),
    });
    return { id: session.id, url: session.url, provider: 'stripe' };
  }

  /** Места пользователей: сколько входит в тариф, сколько докуплено, сколько занято (pl1 + страница сотрудников). */
  async getUserSeats(tenantId?: string | null) {
    const tenant = await this.getTenantOrFail(tenantId);
    const included = includedUserSeats(tenant.plan);
    const extraActive = activeExtraUserSeats(tenant);
    const limitNow = userSeatLimit(tenant);
    const used = await this.staffRepo.count({ where: { tenantId: tenant.id, isActive: true } });
    return {
      included,
      extraActive,
      extraUntil: extraActive ? tenant.userSeatsUntil : null,
      limit: limitNow,
      trial: !!tenant.trialEndsAt && tenant.trialEndsAt.getTime() > Date.now(),
      used,
      priceMonthEur: itemMonthEur(currentCatalog(), 'user_seat', 1, 'month', tenant.plan),
      priceMonthEurYearly: itemMonthEur(currentCatalog(), 'user_seat', 1, 'year', tenant.plan),
    };
  }

  /**
   * Покупка доп. мест пользователей: extraSeats — сколько мест сверх тарифа нужно ВСЕГО (как у
   * слотов ИИ). Месяц — €5 за место, год — €4×12 за место.
   */
  async createUserSeatsCheckout(input: {
    tenantId?: string | null;
    extraSeats: number;
    period: BillingPeriod;
    successUrl: string;
    cancelUrl: string;
  }): Promise<{ id: string; url: string | null; provider: BillingProviderCode; ref?: string }> {
    const tenant = await this.getTenantOrFail(input.tenantId);
    if (normalizeTenantPlan(tenant.plan) === 'free_locked') {
      throw new BadRequestException({ code: 'USER_SEATS_PLAN', message: 'Choose a plan first' });
    }
    const n = Math.round(Number(input.extraSeats));
    if (!Number.isFinite(n) || n < 1 || n > 500) throw new BadRequestException('extraSeats must be 1..500');
    const period: BillingPeriod = input.period === 'year' ? 'year' : 'month';
    const unitCents = Math.round(itemMonthEur(currentCatalog(), 'user_seat', 1, period, tenant.plan) * (period === 'year' ? 12 : 1) * 100);
    const itemName = period === 'year' ? 'User seat · 12 months' : 'User seat · 1 month';
    const lineName = `Users · +${n} × ${unitCents / 100} € · ${period === 'year' ? '12 months' : '1 month'}`;
    const provider = await this.providerResolver.resolveForTenant(tenant);

    if (provider === 'paddle' || provider === 'wayforpay' || provider === 'mono') {
      return this.checkoutViaOwnProvider(provider, tenant, {
        plan: normalizeTenantPlan(tenant.plan) as PlanCode, period, purchaseType: 'user_seats', extraSlots: n, lineName,
        items: [{ name: itemName, unitCents, quantity: n }],
        successUrl: input.successUrl, cancelUrl: input.cancelUrl,
      });
    }
    if (provider === 'yookassa' || provider === 'iyzico') {
      throw new BadRequestException('Extra user seats are not available with this payment method yet — please contact support');
    }
    const cfg = await this.settings.getSettings();
    const secretKey = cfg?.stripeSecretKey?.trim() || process.env.STRIPE_SECRET_KEY?.trim();
    if (!secretKey) throw new BadRequestException('Stripe is not configured');
    const stripe = this.getStripeClient(secretKey);
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      line_items: [{ quantity: n, price_data: { currency: 'eur', unit_amount: unitCents, product_data: { name: itemName } } }],
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
      metadata: { tenantId: tenant.id, purchaseType: 'user_seats', extraSlots: String(n), period },
      payment_intent_data: { metadata: { tenantId: tenant.id } },
      customer: await this.getOrCreateStripeCustomerId(tenant, stripe),
    });
    return { id: session.id, url: session.url, provider: 'stripe' };
  }

  /** Для страницы тарифов: кто примет оплату, в какой валюте спишет, курс EUR→валюта, есть ли портал карт. */
  async getProviderInfo(tenantId?: string | null) {
    const tenant = await this.getTenantOrFail(tenantId);
    const provider = await this.providerResolver.resolveForTenant(tenant);
    const chargeCurrency = await this.providerResolver.chargeCurrency(provider);
    let eurRate: number | null = null;
    if (chargeCurrency !== 'EUR') {
      const r = Number((await this.currencyRates.getRates())[chargeCurrency]);
      eurRate = r > 0 ? r : null;
    }
    return { provider, chargeCurrency, eurRate, hasCardPortal: provider === 'stripe' || provider === 'paddle' };
  }

  /** Сессия Stripe Customer Portal — просмотр/смена/удаление способов оплаты, история счетов. */
  async createPortalSession(input: { tenantId?: string | null; returnUrl: string }) {
    const tenant = await this.getTenantOrFail(input.tenantId);
    const provider = await this.providerResolver.resolveForTenant(tenant);
    if (provider === 'paddle') return { url: await this.paddleProvider.createPortalUrl(tenant) };
    if (provider === 'wayforpay' || provider === 'mono') {
      throw new BadRequestException('Saved cards are not used with this payment method — each payment is entered on the payment page');
    }
    const cfg = await this.settings.getSettings();
    const secretKey = cfg?.stripeSecretKey?.trim() || process.env.STRIPE_SECRET_KEY?.trim();
    if (!secretKey) {
      throw new BadRequestException('Stripe is not configured');
    }
    const stripe = this.getStripeClient(secretKey);
    const customerId = await this.getOrCreateStripeCustomerId(tenant, stripe);

    try {
      const session = await stripe.billingPortal.sessions.create({
        customer: customerId,
        return_url: input.returnUrl,
      });
      return { url: session.url };
    } catch (err: any) {
      const message = String(err?.message || '');
      if (message.toLowerCase().includes('no configuration') || message.toLowerCase().includes('default configuration')) {
        throw new BadRequestException(
          'Stripe Customer Portal is not configured yet. Open Stripe Dashboard → Settings → Billing → Customer portal and save the default configuration once.',
        );
      }
      throw err;
    }
  }
}
