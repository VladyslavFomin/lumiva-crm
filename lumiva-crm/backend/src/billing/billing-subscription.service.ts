import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Tenant } from '../tenants/tenant.entity';
import { StaffUser } from '../staff/staff-user.entity';
import { normalizeTenantPlan } from '../tenants/plan-entitlements';
import { BillingService } from './billing.service';
import { BillingPricingService } from './billing-pricing.service';
import { PaymentProviderResolverService } from './providers/payment-provider-resolver.service';
import { buildQuote, prorateEur, type BillingPeriod, type QuoteTenant } from './billing-quote';
import { loadItems, effectiveQty, type ItemRow } from './billing-sync';
import { currentPeriodYm, setGiftItemQty, setPaidItemQty } from './billing-apply';
import {
  isItemIncludedInPlan,
  ITEM_KEYS,
  localized,
  oneOffEur,
  ONE_OFF_KEYS,
  PLAN_CODES,
  type OneOffKey,
  type PlanCode,
  type SubscriptionItemKey,
} from './price-catalog';
import { getTenantAccessState } from '../tenants/tenant-status.util';
import { aiUnitLimits } from '../ai/ai-units.util';
import { BankInvoiceService } from './bank-invoice.service';

/** Компания в оплаченном периоде (не триал): позиции сверх оплаченного докупаются доплатой. */
export function isPaidActive(t: { activeUntil?: Date | null; trialEndsAt?: Date | null }): boolean {
  const until = t.activeUntil ? new Date(t.activeUntil).getTime() : 0;
  const trial = t.trialEndsAt ? new Date(t.trialEndsAt).getTime() > Date.now() : false;
  return until > Date.now() && !trial;
}

@Injectable()
export class BillingSubscriptionService {
  constructor(
    @InjectRepository(Tenant) private readonly tenants: Repository<Tenant>,
    @InjectRepository(StaffUser) private readonly staff: Repository<StaffUser>,
    private readonly billing: BillingService,
    private readonly pricing: BillingPricingService,
    private readonly resolver: PaymentProviderResolverService,
    private readonly bank: BankInvoiceService,
  ) {}

  private q = (sql: string, params?: unknown[]) => this.tenants.query(sql, params);

  private async tenant(tenantId?: string | null): Promise<Tenant & QuoteTenant & Record<string, any>> {
    if (!tenantId) throw new BadRequestException('Tenant required');
    const t = await this.tenants.findOne({ where: { id: tenantId } });
    if (!t) throw new NotFoundException('Tenant not found');
    const [extra] = await this.q(
      `SELECT billing_period, billing_discount_pct, billing_discount_until, billing_discount_note, autopay_enabled,
              mono_card_mask, custom_plan_month_eur, renewal_attempts
         FROM tenants WHERE id = $1`,
      [tenantId],
    );
    return Object.assign(t, extra || {});
  }

  private activeUsers(tenantId: string) {
    return this.staff.count({ where: { tenantId, isActive: true } });
  }

  private usage(tenantId: string) {
    return this.q(`SELECT "unit", "used", "extra" FROM ai_unit_usage WHERE "tenantId" = $1 AND "periodYm" = $2`, [tenantId, currentPeriodYm()]);
  }

  /** Всё для страницы «Тарифы»: прайс, текущая подписка, ближайшее списание, лимиты ИИ, счета, автосписание. */
  async overview(tenantId?: string | null) {
    const t = await this.tenant(tenantId);
    const cat = this.pricing.catalog();
    const lang = t.uiLanguage;
    const items = await loadItems(this.q, t.id);
    const plan = normalizeTenantPlan(t.plan);
    const period: BillingPeriod = t.billing_period === 'year' ? 'year' : 'month';
    const users = await this.activeUsers(t.id);
    const quote = plan === 'free_locked' ? null : buildQuote(cat, t, items, { plan: plan as PlanCode, period, useNext: true, activeUsers: users });
    const invoices = await this.q(
      `SELECT "id", "number", "kind", "period", "lines", "subtotalEurCents", "discountEurCents", "totalEurCents", "chargedMinor", "currency",
              "provider", "autopay", "status", "periodFrom", "periodTo", "createdAt", "paidAt", "dueAt", "months", "graceUntil"
         FROM billing_invoices WHERE "tenantId" = $1 AND status IN ('paid', 'pending', 'failed') ORDER BY "createdAt" DESC LIMIT 50`,
      [t.id],
    );
    const usageRows: Array<{ unit: string; used: number; extra: number }> = await this.usage(t.id);
    const limits = aiUnitLimits(cat, items, t.plan, users);
    const provider = await this.resolver.resolveForTenant(t);
    return {
      state: getTenantAccessState(t),
      plan,
      period,
      activeUntil: t.activeUntil,
      trialEndsAt: t.trialEndsAt,
      users,
      quote,
      items: items.map((i) => ({ ...i, title: localized(cat.items[i.itemKey].title, lang) })),
      usage: Object.fromEntries(
        (['employee_dialog', 'office_task', 'copilot_request'] as const).map((u) => {
          const row = usageRows.find((r) => r.unit === u);
          return [u, { used: Number(row?.used || 0), limit: limits[u] + Number(row?.extra || 0) }];
        }),
      ),
      discount: Number(t.billing_discount_pct) > 0 ? { pct: Number(t.billing_discount_pct), until: t.billing_discount_until, note: t.billing_discount_note } : null,
      autopay: {
        available: provider === 'mono' && this.pricing.isMonoAutopayEnabled(),
        enabled: t.autopay_enabled !== false,
        cardMask: t.mono_card_mask || null,
      },
      provider,
      invoices,
      bank: await this.bank.tenantInfo(t.id),
      catalog: this.publicCatalog(lang),
    };
  }

  /** Прайс для показа клиенту (на его языке). Публичный — без данных компании. */
  publicCatalog(lang?: string | null) {
    const cat = this.pricing.catalog();
    return {
      yearlyDiscountPct: cat.yearlyDiscountPct,
      trialDays: cat.trialDays,
      trialMaxUsers: cat.trialMaxUsers,
      graceDays: cat.graceDays,
      plans: PLAN_CODES.map((p) => ({ code: p, ...cat.plans[p] })),
      items: ITEM_KEYS.map((k) => {
        const it = cat.items[k];
        return {
          key: k,
          group: it.group,
          title: localized(it.title, lang),
          unit: it.unit,
          monthEur: it.monthEur,
          minMonthEur: it.minMonthEur ?? null,
          includedIn: it.includedIn || [],
          single: !!it.single,
          maxQty: it.maxQty,
          limit: it.limit || null,
          components: it.components || [],
        };
      }),
      oneOff: ONE_OFF_KEYS.map((k) => {
        const it = cat.oneOff[k];
        return { key: k, title: localized(it.title, lang), eur: it.eur, byPlan: it.byPlan || null, pack: it.pack || null };
      }),
    };
  }

  /** Сколько стоит изменение позиции прямо сейчас (для подтверждения в интерфейсе до оплаты). */
  async previewItem(tenantId: string | null | undefined, key: SubscriptionItemKey, qty: number) {
    const t = await this.tenant(tenantId);
    const { current, target, def } = await this.validateItem(t, key, qty);
    const period: BillingPeriod = t.billing_period === 'year' ? 'year' : 'month';
    if (!isPaidActive(t) || target <= current) return { current, target, payNowEur: 0, scheduled: target < current && isPaidActive(t), unit: def.unit };
    return { current, target, payNowEur: prorateEur(this.pricing.catalog(), t, key, current, target, period, new Date(t.activeUntil!)), scheduled: false, unit: def.unit };
  }

  private async validateItem(t: Tenant & QuoteTenant, key: SubscriptionItemKey, qty: number) {
    const cat = this.pricing.catalog();
    if (!ITEM_KEYS.includes(key)) throw new BadRequestException('Unknown item');
    const def = cat.items[key];
    const plan = normalizeTenantPlan(t.plan);
    if (plan === 'free_locked') throw new BadRequestException({ code: 'PLAN_REQUIRED', message: 'Choose a plan first' });
    if (isItemIncludedInPlan(cat, key, plan)) throw new BadRequestException({ code: 'ITEM_INCLUDED', message: 'Already included in your plan' });
    const target = Math.round(Number(qty));
    const max = def.single ? 1 : def.maxQty;
    if (!Number.isFinite(target) || target < 0 || target > max) throw new BadRequestException(`Quantity must be 0..${max}`);
    const items = await loadItems(this.q, t.id);
    const row = items.find((i) => i.itemKey === key && i.source === 'paid');
    return { current: Number(row?.quantity || 0), target, def, row };
  }

  /**
   * Изменить позицию подписки:
   *  - на триале / вне оплаченного периода — сразу (попадёт в первый счёт);
   *  - увеличение в оплаченном периоде — оплата доплаты пропорционально оставшимся дням, после оплаты применяется;
   *  - уменьшение / отключение в оплаченном периоде — с конца периода (до него всё работает).
   */
  async changeItem(input: { tenantId?: string | null; key: SubscriptionItemKey; qty: number; successUrl: string; cancelUrl: string }) {
    const t = await this.tenant(input.tenantId);
    const { current, target, row } = await this.validateItem(t, input.key, input.qty);
    if (!isPaidActive(t)) {
      await setPaidItemQty(this.q, t.id, input.key, target, { turnOn: true });
      return { applied: true, url: null };
    }
    if (target === current) {
      if (row?.nextQuantity != null) await this.q(`UPDATE billing_subscription_items SET "nextQuantity" = NULL WHERE id = $1`, [row.id]);
      return { applied: true, url: null };
    }
    if (target < current) {
      await this.q(`UPDATE billing_subscription_items SET "nextQuantity" = $2, "updatedAt" = now() WHERE id = $1`, [row!.id, target]);
      return { applied: false, scheduled: true, effectiveAt: t.activeUntil, url: null };
    }
    const cat = this.pricing.catalog();
    const period: BillingPeriod = t.billing_period === 'year' ? 'year' : 'month';
    const eur = prorateEur(cat, t, input.key, current, target, period, new Date(t.activeUntil!));
    const title = `${localized(cat.items[input.key].title, t.uiLanguage)} · ${current} → ${target} · до ${new Date(t.activeUntil!).toISOString().slice(0, 10)}`;
    const r = await this.billing.checkoutOwn(t, {
      plan: normalizeTenantPlan(t.plan) as PlanCode,
      period,
      purchaseType: 'items',
      meta: { itemKey: input.key, qty: String(target) },
      lineName: title,
      items: [{ name: title, unitCents: Math.round(eur * 100), quantity: 1 }],
      successUrl: input.successUrl,
      cancelUrl: input.cancelUrl,
      invoice: { kind: 'items', lines: [{ key: input.key, title, qty: target - current, periodEur: eur }], subtotalEur: eur, discountEur: 0, totalEur: eur, period },
    });
    return { applied: false, url: r.url, ref: r.ref, payNowEur: eur };
  }

  /**
   * Включить раздел, который уже входит в тариф (например «Счета клиентов» в Enterprise).
   * У новых компаний такие разделы выключены по умолчанию (COMPONENT_DEFAULT_OFF), а платить за них
   * не нужно — поэтому вместо «Подключить за деньги» клиент включает их сам. Синхронизация подписки
   * их не выключит: hasItem() учитывает includedIn.
   */
  async enableIncluded(tenantId: string | null | undefined, key: SubscriptionItemKey) {
    const t = await this.tenant(tenantId);
    const cat = this.pricing.catalog();
    if (!ITEM_KEYS.includes(key)) throw new BadRequestException('Unknown item');
    const plan = normalizeTenantPlan(t.plan);
    if (plan === 'free_locked' || !isItemIncludedInPlan(cat, key, plan)) {
      throw new BadRequestException({ code: 'NOT_INCLUDED', message: 'Not included in your plan' });
    }
    const comps = cat.items[key].components || [];
    if (comps.length) {
      const patch = Object.fromEntries(comps.map((c) => [c, true]));
      await this.q(
        `UPDATE tenants SET "enabledComponents" = COALESCE("enabledComponents", '{}'::jsonb) || $2::jsonb WHERE id = $1`,
        [t.id, JSON.stringify(patch)],
      );
    }
    return { applied: true, components: comps };
  }

  /** Разовая покупка: пакет лимита ИИ, настройка ИИ-отдела/офиса, внедрение (цена внедрения — по тарифу). */
  async buyOneOff(input: { tenantId?: string | null; key: OneOffKey; successUrl: string; cancelUrl: string }) {
    const t = await this.tenant(input.tenantId);
    if (!ONE_OFF_KEYS.includes(input.key)) throw new BadRequestException('Unknown purchase');
    const plan = normalizeTenantPlan(t.plan);
    if (plan === 'free_locked') throw new BadRequestException({ code: 'PLAN_REQUIRED', message: 'Choose a plan first' });
    const cat = this.pricing.catalog();
    const eur = oneOffEur(cat, input.key, plan);
    const title = localized(cat.oneOff[input.key].title, t.uiLanguage);
    const r = await this.billing.checkoutOwn(t, {
      plan: plan as PlanCode,
      period: 'month',
      purchaseType: 'one_off',
      meta: { oneOffKey: input.key, eur: String(eur) },
      lineName: title,
      items: [{ name: title, unitCents: Math.round(eur * 100), quantity: 1 }],
      successUrl: input.successUrl,
      cancelUrl: input.cancelUrl,
      invoice: { kind: 'one_off', lines: [{ key: input.key, title, qty: 1, periodEur: eur }], subtotalEur: eur, discountEur: 0, totalEur: eur, period: null },
    });
    return { url: r.url, ref: r.ref, eur };
  }

  async setAutopay(tenantId: string | null | undefined, enabled: boolean, forgetCard: boolean) {
    const t = await this.tenant(tenantId);
    await this.q(
      `UPDATE tenants SET autopay_enabled = $2,
              mono_card_token = CASE WHEN $3 THEN NULL ELSE mono_card_token END,
              mono_card_mask = CASE WHEN $3 THEN NULL ELSE mono_card_mask END
        WHERE id = $1`,
      [t.id, enabled, forgetCard],
    );
    return { ok: true };
  }

  // ───────── pl1 ─────────

  async adminView(tenantId: string) {
    const t = await this.tenant(tenantId);
    const cat = this.pricing.catalog();
    const items = await loadItems(this.q, t.id);
    const plan = normalizeTenantPlan(t.plan);
    const users = await this.activeUsers(t.id);
    const period: BillingPeriod = t.billing_period === 'year' ? 'year' : 'month';
    const invoices = await this.q(
      `SELECT * FROM billing_invoices WHERE "tenantId" = $1 ORDER BY "createdAt" DESC LIMIT 100`,
      [t.id],
    );
    return {
      plan,
      period,
      users,
      state: getTenantAccessState(t),
      activeUntil: t.activeUntil,
      trialEndsAt: t.trialEndsAt,
      items,
      quote: plan === 'free_locked' ? null : buildQuote(cat, t, items, { plan: plan as PlanCode, period, useNext: true, activeUsers: users }),
      discount: { pct: Number(t.billing_discount_pct) || 0, until: t.billing_discount_until, note: t.billing_discount_note },
      customPlanMonthEur: t.custom_plan_month_eur != null ? Number(t.custom_plan_month_eur) : null,
      autopay: { enabled: t.autopay_enabled !== false, cardMask: t.mono_card_mask || null, attempts: Number(t.renewal_attempts) || 0 },
      invoices,
      itemKeys: ITEM_KEYS.map((k) => ({ key: k, title: cat.items[k].title.ru, unit: cat.items[k].unit, single: !!cat.items[k].single })),
    };
  }

  async adminSetGift(tenantId: string, key: SubscriptionItemKey, qty: number, note: string | null) {
    await this.tenant(tenantId);
    if (!ITEM_KEYS.includes(key)) throw new BadRequestException('Unknown item');
    await setGiftItemQty(this.q, tenantId, key, Math.max(0, Math.round(Number(qty) || 0)), note);
    return this.adminView(tenantId);
  }

  async adminSetTerms(tenantId: string, body: { discountPct?: number | null; discountUntil?: string | null; discountNote?: string | null; customPlanMonthEur?: number | null; period?: 'month' | 'year' }) {
    await this.tenant(tenantId);
    const pct = body.discountPct == null ? 0 : Math.max(0, Math.min(100, Math.round(Number(body.discountPct) || 0)));
    const custom = body.customPlanMonthEur == null || body.customPlanMonthEur === ('' as any) ? null : Math.max(0, Number(body.customPlanMonthEur) || 0) || null;
    await this.q(
      `UPDATE tenants SET billing_discount_pct = $2, billing_discount_until = $3, billing_discount_note = $4, custom_plan_month_eur = $5,
              billing_period = COALESCE($6, billing_period)
        WHERE id = $1`,
      [tenantId, pct, body.discountUntil || null, body.discountNote ? String(body.discountNote).slice(0, 200) : null, custom, body.period === 'year' || body.period === 'month' ? body.period : null],
    );
    return this.adminView(tenantId);
  }
}

export type { ItemRow };
export { effectiveQty };
