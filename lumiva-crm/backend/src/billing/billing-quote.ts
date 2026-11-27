import {
  cheaperPlanFor,
  isItemIncludedInPlan,
  ITEM_KEYS,
  itemMonthEur,
  localized,
  planMonthEur,
  PLAN_CODES,
  type PlanCode,
  type PriceCatalog,
  type SubscriptionItemKey,
} from './price-catalog';
import type { ItemRow } from './billing-sync';

export type BillingPeriod = 'month' | 'year';

export interface QuoteLine {
  key: string;
  kind: 'plan' | 'item';
  title: string;
  qty: number;
  unit: string;
  /** € за месяц (уже со скидкой за год, если период — год) */
  monthEur: number;
  /** € за весь период */
  periodEur: number;
  source: 'paid' | 'gift' | 'included';
}

export interface Quote {
  plan: PlanCode;
  period: BillingPeriod;
  months: number;
  lines: QuoteLine[];
  subtotalEur: number;
  discountPct: number;
  discountEur: number;
  totalEur: number;
  /** то же в пересчёте на месяц — для «≈ N € в месяц» */
  totalMonthEur: number;
  upgradeHint: { plan: PlanCode; monthEur: number; currentMonthEur: number } | null;
}

export interface QuoteTenant {
  plan: string | null;
  billing_discount_pct?: number | null;
  billing_discount_until?: Date | string | null;
  custom_plan_month_eur?: string | number | null;
  uiLanguage?: string | null;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function activeDiscountPct(t: QuoteTenant): number {
  const pct = Math.max(0, Math.min(100, Number(t.billing_discount_pct) || 0));
  if (!pct) return 0;
  if (t.billing_discount_until && new Date(t.billing_discount_until).getTime() <= Date.now()) return 0;
  return pct;
}

/** € в месяц за тариф для компании: индивидуальная цена из pl1 (Ultimate по запросу) важнее прайса. */
export function tenantPlanMonthEur(cat: PriceCatalog, t: QuoteTenant, plan: PlanCode, period: BillingPeriod): number {
  const custom = Number(t.custom_plan_month_eur);
  const samePlan = (t.plan || '').toLowerCase() === plan;
  if (samePlan && custom > 0) return r2(period === 'year' ? custom * (1 - cat.yearlyDiscountPct / 100) : custom);
  return planMonthEur(cat, plan, period);
}

/**
 * Счёт за период: тариф + все позиции подписки (подарки — 0 €, входящие в тариф — 0 €) − скидка компании.
 * useNext — для продления: учитывать уменьшения, запланированные на конец периода (nextQuantity).
 */
export function buildQuote(
  cat: PriceCatalog,
  t: QuoteTenant,
  items: ItemRow[],
  opts: { plan: PlanCode; period: BillingPeriod; useNext?: boolean; activeUsers?: number },
): Quote {
  const { plan, period } = opts;
  const lang = t.uiLanguage;
  const months = period === 'year' ? 12 : 1;
  const planM = tenantPlanMonthEur(cat, t, plan, period);
  const lines: QuoteLine[] = [
    {
      key: plan,
      kind: 'plan',
      title: plan.charAt(0).toUpperCase() + plan.slice(1),
      qty: 1,
      unit: 'item',
      monthEur: planM,
      periodEur: r2(planM * months),
      source: 'paid',
    },
  ];
  for (const key of ITEM_KEYS) {
    const def = cat.items[key];
    const rows = items.filter((i) => i.itemKey === key);
    const paidQty = rows
      .filter((i) => i.source === 'paid')
      .reduce((s, i) => s + Math.max(0, Number(opts.useNext && i.nextQuantity != null ? i.nextQuantity : i.quantity) || 0), 0);
    const giftQty = rows.filter((i) => i.source === 'gift').reduce((s, i) => s + Math.max(0, Number(i.quantity) || 0), 0);
    const title = localized(def.title, lang);
    if (isItemIncludedInPlan(cat, key, plan)) {
      if (paidQty + giftQty > 0) lines.push({ key, kind: 'item', title, qty: paidQty + giftQty, unit: def.unit, monthEur: 0, periodEur: 0, source: 'included' });
      continue;
    }
    if (paidQty > 0) {
      const m = itemMonthEur(cat, key, paidQty, period, plan);
      lines.push({ key, kind: 'item', title, qty: paidQty, unit: def.unit, monthEur: m, periodEur: r2(m * months), source: 'paid' });
    }
    if (giftQty > 0) lines.push({ key, kind: 'item', title, qty: giftQty, unit: def.unit, monthEur: 0, periodEur: 0, source: 'gift' });
  }
  const subtotalEur = r2(lines.reduce((s, l) => s + l.periodEur, 0));
  const discountPct = activeDiscountPct(t);
  const discountEur = r2((subtotalEur * discountPct) / 100);
  const totalEur = r2(subtotalEur - discountEur);
  const users = opts.activeUsers ?? cat.plans[plan].includedUsers + (items.filter((i) => i.itemKey === 'user_seat').reduce((s, i) => s + i.quantity, 0));
  return {
    plan,
    period,
    months,
    lines,
    subtotalEur,
    discountPct,
    discountEur,
    totalEur,
    totalMonthEur: r2(totalEur / months),
    upgradeHint: PLAN_CODES.includes(plan) ? cheaperPlanFor(cat, plan, users) : null,
  };
}

/**
 * Доплата за увеличение позиции посреди оплаченного периода: разница в цене × доля оставшегося периода.
 * Возвращает € (не меньше 1 €, если вообще есть что доплачивать).
 */
export function prorateEur(
  cat: PriceCatalog,
  t: QuoteTenant,
  key: SubscriptionItemKey,
  fromQty: number,
  toQty: number,
  period: BillingPeriod,
  periodEnd: Date,
): number {
  const plan = ((t.plan || 'standard').toLowerCase()) as PlanCode;
  // месячная цена разницы (для годовой подписки — уже со скидкой за год) × оставшиеся месяцы до конца оплаченного
  // периода. Без потолка: если доступ оплачен/выдан далеко вперёд, доплата покрывает весь этот срок.
  const diffMonth = itemMonthEur(cat, key, toQty, period, plan) - itemMonthEur(cat, key, fromQty, period, plan);
  if (diffMonth <= 0) return 0;
  const leftMonths = Math.max(0, (periodEnd.getTime() - Date.now()) / 86400_000) / 30.4375;
  const discount = 1 - activeDiscountPct(t) / 100;
  return Math.max(1, r2(diffMonth * leftMonths * discount));
}
