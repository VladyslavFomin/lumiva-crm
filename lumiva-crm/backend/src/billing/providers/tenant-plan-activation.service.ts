import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Tenant } from '../../tenants/tenant.entity';
import { buildPlanEntitlements, normalizeTenantPlan } from '../../tenants/plan-entitlements';
import { applyOneOff, applyRenewal, markInvoicePaid, setPaidItemQty } from '../billing-apply';
import { ITEM_KEYS, ONE_OFF_KEYS, type OneOffKey, type SubscriptionItemKey } from '../price-catalog';

export type PlanCode = 'standard' | 'professional' | 'enterprise' | 'ultimate';
export type BillingPeriod = 'month' | 'year';
export type BillingProviderCode = 'stripe' | 'yookassa' | 'iyzico' | 'paddle' | 'wayforpay' | 'mono' | 'bank';

/** Что именно оплачено — общий формат для провайдеров, которые хранят покупку у себя (Paddle, WayForPay). */
export type BillingPurchaseType =
  | 'ai_office_slots'
  | 'ai_employee_slots'
  | 'user_seats'
  | 'telephony_month'
  | 'ai_prepaid'
  | 'storage_pack'
  | 'telephony_addon'
  // финмодель 2026-11-22: позиция подписки (доплата посреди периода) и разовые покупки
  | 'items'
  | 'one_off';
export interface BillingPurchase {
  tenantId: string;
  plan: PlanCode;
  period: BillingPeriod;
  purchaseType: BillingPurchaseType | null;
  extraSlots?: number | null;
  meta?: Record<string, string> | null;
}

/**
 * Провайдер-независимое ядро активации тарифа после успешной оплаты — вынесено из
 * BillingService.applyPaidSession, чтобы Stripe/YooKassa/iyzico делились одной и той же
 * логикой продления доступа вместо трёх копий. Идемпотентность — по
 * `${provider}:${externalRef}` в tenant.lastBillingSessionId (раньше там лежал голый
 * Stripe session.id; смена формата безопасна, т.к. поле сравнивается только само с собой).
 */
@Injectable()
export class TenantPlanActivationService {
  constructor(
    @InjectRepository(Tenant)
    private readonly tenantsRepo: Repository<Tenant>,
  ) {}

  /**
   * Застолбить платёж в журнале billing_applied_payments. true — платёж новый (применяем),
   * false — уже применялся раньше (повтор callback/confirm/вебхука). Раньше сравнивали только
   * с последним платежом, и чередование двух старых платежей продлевало тариф бесплатно.
   */
  async claimPayment(key: string, tenantId: string): Promise<boolean> {
    const rows = await this.tenantsRepo.query(
      `INSERT INTO billing_applied_payments ("key", "tenantId") VALUES ($1, $2)
       ON CONFLICT ("key") DO NOTHING RETURNING "key"`,
      [key.slice(0, 300), tenantId],
    );
    return Array.isArray(rows) && rows.length > 0;
  }

  /** Снять отметку, если применение после claimPayment упало — чтобы повтор смог довести дело. */
  async releasePayment(key: string): Promise<void> {
    await this.tenantsRepo.query(`DELETE FROM billing_applied_payments WHERE "key" = $1`, [key.slice(0, 300)]);
  }

  private addMonths(baseDate: Date, months: number): Date {
    const next = new Date(baseDate.getTime());
    next.setMonth(next.getMonth() + months);
    return next;
  }

  /**
   * Оплачены доп. слоты ИИ-отделов (ручное продление, как и сам тариф): count слотов на месяц.
   * Та же покупка того же количества при активных слотах продлевает срок, другое количество —
   * начинает новый месяц с новым количеством. Идемпотентно по ai_office_last_payment (отдельно
   * от lastBillingSessionId тарифа — чтобы не сломать идемпотентность оплаты тарифа).
   */
  async activateAiOfficeSlots(input: {
    tenantId: string;
    extraSlots: number;
    provider: BillingProviderCode;
    externalRef: string;
  }): Promise<{ applied: boolean }> {
    const key = `${input.provider}:${input.externalRef}`;
    // этажи офиса: отделов может быть больше 8 (2026-11-22)
    const n = Math.max(0, Math.min(40, Math.round(input.extraSlots)));
    if (!(await this.claimPayment(`slots:${key}`, input.tenantId))) return { applied: false };
    let rows: any;
    try {
    rows = await this.tenantsRepo.query(
      `UPDATE tenants
          SET ai_office_slots_until = CASE
                WHEN ai_office_slots_until > now() AND ai_office_extra_slots = $2 THEN ai_office_slots_until + interval '1 month'
                ELSE now() + interval '1 month' END,
              ai_office_extra_slots = $2,
              ai_office_last_payment = $3
        WHERE id = $1
        RETURNING id`,
      [input.tenantId, n, key],
    );
    } catch (e) {
      await this.releasePayment(`slots:${key}`);
      throw e;
    }
    const applied = Array.isArray(rows?.[0]) ? rows[0].length > 0 : (rows?.length ?? 0) > 0;
    return { applied };
  }

  /**
   * Оплачены доп. места ИИ-сотрудников (2026-11-22) — та же модель, что слоты ИИ-отделов: count мест на месяц,
   * та же покупка того же количества продлевает срок. Идемпотентно по ai_employee_last_payment / claimPayment.
   */
  async activateAiEmployeeSlots(input: { tenantId: string; extraSlots: number; provider: BillingProviderCode; externalRef: string }): Promise<{ applied: boolean }> {
    const key = `${input.provider}:${input.externalRef}`;
    const n = Math.max(0, Math.min(50, Math.round(input.extraSlots)));
    if (!(await this.claimPayment(`eslots:${key}`, input.tenantId))) return { applied: false };
    let rows: any;
    try {
      rows = await this.tenantsRepo.query(
        `UPDATE tenants
            SET ai_employee_slots_until = CASE
                  WHEN ai_employee_slots_until > now() AND ai_employee_extra_slots = $2 THEN ai_employee_slots_until + interval '1 month'
                  ELSE now() + interval '1 month' END,
                ai_employee_extra_slots = $2,
                ai_employee_last_payment = $3
          WHERE id = $1
          RETURNING id`,
        [input.tenantId, n, key],
      );
    } catch (e) {
      await this.releasePayment(`eslots:${key}`);
      throw e;
    }
    const applied = Array.isArray(rows?.[0]) ? rows[0].length > 0 : (rows?.length ?? 0) > 0;
    return { applied };
  }

  /**
   * Разовые допы (AI-кредиты, пакет хранилища, телефония) — те же правила, что Stripe-ветка
   * BillingService.applyAddonSession: начисления аддитивные, поэтому claimPayment обязателен
   * (вебхук и возврат пользователя приходят параллельно на один и тот же платёж).
   */
  async activateAuxPurchase(input: {
    tenantId: string;
    purchaseType: 'ai_prepaid' | 'storage_pack' | 'telephony_addon';
    meta?: Record<string, string> | null;
    provider: BillingProviderCode;
    externalRef: string;
  }): Promise<{ applied: boolean }> {
    const key = `aux:${input.provider}:${input.externalRef}`;
    if (!(await this.claimPayment(key, input.tenantId))) return { applied: false };
    try {
      const meta = input.meta || {};
      if (input.purchaseType === 'ai_prepaid') {
        const cents = parseInt(String(meta.creditsCents || '0'), 10) || 0;
        if (cents > 0) {
          await this.tenantsRepo.query(
            `UPDATE tenants SET ai_prepaid_cents = COALESCE(ai_prepaid_cents, 0) + $2 WHERE id = $1`,
            [input.tenantId, cents],
          );
        }
      } else if (input.purchaseType === 'storage_pack') {
        let bytes = BigInt(String(meta.storageBytes || '0'));
        if (bytes <= 0n) bytes = BigInt(1024 * 1024 * 1024);
        await this.tenantsRepo.query(
          `UPDATE tenants SET storage_extra_bytes = COALESCE(storage_extra_bytes, 0) + $2::bigint WHERE id = $1`,
          [input.tenantId, bytes.toString()],
        );
      } else {
        await this.tenantsRepo.update({ id: input.tenantId }, { telephonyAddonEnabled: true });
      }
    } catch (e) {
      await this.releasePayment(key);
      throw e;
    }
    return { applied: true };
  }

  /**
   * Доп. места пользователей (2026-11-22): extraSeats мест на месяц или год. Та же покупка того же
   * количества при действующих местах продлевает срок, другое количество — начинает новый период.
   */
  async activateUserSeats(input: { tenantId: string; extraSeats: number; period: BillingPeriod; provider: BillingProviderCode; externalRef: string }): Promise<{ applied: boolean }> {
    const key = `${input.provider}:${input.externalRef}`;
    const n = Math.max(0, Math.min(500, Math.round(input.extraSeats)));
    const months = input.period === 'year' ? 12 : 1;
    if (!(await this.claimPayment(`useats:${key}`, input.tenantId))) return { applied: false };
    try {
      await this.tenantsRepo.query(
        `UPDATE tenants
            SET user_seats_until = CASE
                  WHEN user_seats_until > now() AND user_extra_seats = $2 THEN user_seats_until + make_interval(months => $3)
                  ELSE now() + make_interval(months => $3) END,
                user_extra_seats = $2,
                user_seats_last_payment = $4
          WHERE id = $1`,
        [input.tenantId, n, months, key],
      );
    } catch (e) {
      await this.releasePayment(`useats:${key}`);
      throw e;
    }
    return { applied: true };
  }

  /** Телефония предоплатой на месяц (mono / WayForPay / Paddle): продлевает telephony_until. */
  async activateTelephonyMonth(input: { tenantId: string; provider: BillingProviderCode; externalRef: string }): Promise<{ applied: boolean }> {
    const key = `tel:${input.provider}:${input.externalRef}`;
    if (!(await this.claimPayment(key, input.tenantId))) return { applied: false };
    try {
      await this.tenantsRepo.query(
        `UPDATE tenants SET telephony_until = GREATEST(COALESCE(telephony_until, now()), now()) + interval '1 month' WHERE id = $1`,
        [input.tenantId],
      );
    } catch (e) {
      await this.releasePayment(key);
      throw e;
    }
    return { applied: true };
  }

  private q = (sql: string, params?: unknown[]) => this.tenantsRepo.query(sql, params);

  /** Доплата за позицию подписки посреди периода: meta.itemKey / meta.qty — итоговое количество. */
  async activateItems(input: { tenantId: string; meta?: Record<string, string> | null; provider: BillingProviderCode; externalRef: string }): Promise<{ applied: boolean }> {
    const key = `items:${input.provider}:${input.externalRef}`;
    const itemKey = String(input.meta?.itemKey || '') as SubscriptionItemKey;
    const qty = Math.max(0, Math.round(Number(input.meta?.qty) || 0));
    if (!ITEM_KEYS.includes(itemKey)) return { applied: false };
    if (!(await this.claimPayment(key, input.tenantId))) return { applied: false };
    try {
      await setPaidItemQty(this.q, input.tenantId, itemKey, qty, { turnOn: true });
      await markInvoicePaid(this.q, `${input.provider}:${input.externalRef}`);
    } catch (e) {
      await this.releasePayment(key);
      throw e;
    }
    return { applied: true };
  }

  /** Разовая покупка (пакет лимита, настройка ИИ, внедрение): meta.oneOffKey, meta.eur. */
  async activateOneOff(input: { tenantId: string; meta?: Record<string, string> | null; provider: BillingProviderCode; externalRef: string }): Promise<{ applied: boolean }> {
    const key = `oneoff:${input.provider}:${input.externalRef}`;
    const oneOffKey = String(input.meta?.oneOffKey || '') as OneOffKey;
    if (!ONE_OFF_KEYS.includes(oneOffKey)) return { applied: false };
    if (!(await this.claimPayment(key, input.tenantId))) return { applied: false };
    try {
      await applyOneOff(this.q, input.tenantId, oneOffKey, Number(input.meta?.eur) || 0);
      await markInvoicePaid(this.q, `${input.provider}:${input.externalRef}`);
    } catch (e) {
      await this.releasePayment(key);
      throw e;
    }
    return { applied: true };
  }

  /** Единая точка «платёж подтверждён» для провайдеров с собственной таблицей покупок. */
  async activatePurchase(p: BillingPurchase, provider: BillingProviderCode, externalRef: string): Promise<{ applied: boolean }> {
    if (p.purchaseType === 'items') {
      return this.activateItems({ tenantId: p.tenantId, meta: p.meta, provider, externalRef });
    }
    if (p.purchaseType === 'one_off') {
      return this.activateOneOff({ tenantId: p.tenantId, meta: p.meta, provider, externalRef });
    }
    if (p.purchaseType === 'ai_office_slots') {
      return this.activateAiOfficeSlots({ tenantId: p.tenantId, extraSlots: p.extraSlots ?? 0, provider, externalRef });
    }
    if (p.purchaseType === 'ai_employee_slots') {
      return this.activateAiEmployeeSlots({ tenantId: p.tenantId, extraSlots: p.extraSlots ?? 0, provider, externalRef });
    }
    if (p.purchaseType === 'user_seats') {
      return this.activateUserSeats({ tenantId: p.tenantId, extraSeats: p.extraSlots ?? 0, period: p.period, provider, externalRef });
    }
    if (p.purchaseType === 'telephony_month') {
      return this.activateTelephonyMonth({ tenantId: p.tenantId, provider, externalRef });
    }
    if (p.purchaseType === 'ai_prepaid' || p.purchaseType === 'storage_pack' || p.purchaseType === 'telephony_addon') {
      return this.activateAuxPurchase({ tenantId: p.tenantId, purchaseType: p.purchaseType, meta: p.meta, provider, externalRef });
    }
    return this.activatePaidCheckout({ tenantId: p.tenantId, plan: p.plan, period: p.period, provider, externalRef });
  }

  async activatePaidCheckout(input: {
    tenantId: string;
    plan: PlanCode;
    period: BillingPeriod;
    provider: BillingProviderCode;
    externalRef: string;
    /** оплата по счёту: 1/3/6/12 мес. (по умолчанию — из period) */
    months?: number;
    /** оплата по счёту после отсрочки из pl1: период считается от этой даты, а не от текущего activeUntil (дни отсрочки — не бесплатные) */
    baseOverride?: Date | null;
  }): Promise<{ applied: boolean }> {
    const tenant = await this.tenantsRepo.findOne({ where: { id: input.tenantId } });
    if (!tenant) return { applied: false };

    const idempotencyKey = `${input.provider}:${input.externalRef}`;
    if (!(await this.claimPayment(`plan:${idempotencyKey}`, tenant.id))) {
      return { applied: false };
    }

    tenant.plan = normalizeTenantPlan(input.plan);
    const ent = buildPlanEntitlements({
      plan: tenant.plan,
      enabledModules: tenant.enabledModules,
      enabledComponents: tenant.enabledComponents,
    });
    tenant.plan = ent.normalizedPlan;
    tenant.enabledModules = ent.enabledModules;
    tenant.enabledComponents = ent.enabledComponents;

    const months = input.months && input.months > 0 ? Math.round(input.months) : input.period === 'year' ? 12 : 1;
    const now = Date.now();
    const base = input.baseOverride
      ? input.baseOverride
      : tenant.activeUntil && tenant.activeUntil.getTime() > now ? tenant.activeUntil : new Date(now);
    tenant.activeUntil = this.addMonths(base, months);
    // Реальная оплата — триал (если он был) больше не актуален, см. applyPaidSession's исходный
    // комментарий в billing.service.ts для полного обоснования.
    tenant.trialEndsAt = null;
    // Сброс отметки "уведомление о просрочке уже отправлено" — при следующем истечении
    // activeUntil cron (tenant-access-expiry.scheduler.ts) должен уведомить заново.
    tenant.accessExpiredNotifiedAt = null;
    tenant.lastBillingSessionId = idempotencyKey;
    if (tenant.status !== 'blocked') {
      tenant.status = 'active';
    }

    try {
      await this.tenantsRepo.save(tenant);
      // продление = тариф + все позиции подписки за период (финмодель 2026-11-22)
      await applyRenewal(this.q, tenant.id, input.period);
      await markInvoicePaid(this.q, idempotencyKey, tenant.activeUntil);
    } catch (e) {
      await this.releasePayment(`plan:${idempotencyKey}`);
      throw e;
    }
    return { applied: true };
  }
}
