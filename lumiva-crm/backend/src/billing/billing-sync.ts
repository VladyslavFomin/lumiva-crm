import {
  currentCatalog,
  isItemIncludedInPlan,
  ITEM_KEYS,
  itemMonthEur,
  type PriceCatalog,
  type SubscriptionItemKey,
} from './price-catalog';
import { normalizeTenantPlan } from '../tenants/plan-entitlements';

type Q = (sql: string, params?: unknown[]) => Promise<any>;

export interface ItemRow {
  id: string;
  itemKey: SubscriptionItemKey;
  source: 'paid' | 'gift';
  quantity: number;
  nextQuantity: number | null;
  note: string | null;
}

export async function loadItems(q: Q, tenantId: string): Promise<ItemRow[]> {
  const rows = await q(
    `SELECT "id", "itemKey", "source", "quantity", "nextQuantity", "note" FROM billing_subscription_items WHERE "tenantId" = $1 ORDER BY "createdAt"`,
    [tenantId],
  );
  return (rows || []).filter((r: ItemRow) => ITEM_KEYS.includes(r.itemKey));
}

/** Сколько единиц позиции действует сейчас (оплачено + подарено), без учёта «входит в тариф». */
export function effectiveQty(items: ItemRow[], key: SubscriptionItemKey): number {
  return items.filter((i) => i.itemKey === key).reduce((s, i) => s + Math.max(0, Number(i.quantity) || 0), 0);
}

/** Действует ли позиция (куплена, подарена или входит в тариф). */
export function hasItem(cat: PriceCatalog, items: ItemRow[], key: SubscriptionItemKey, plan: string | null | undefined): boolean {
  return effectiveQty(items, key) > 0 || isItemIncludedInPlan(cat, key, normalizeTenantPlan(plan));
}

/** Компоненты CRM, которые открывают платные позиции (и которые надо закрыть, если позиции нет). */
export function paidComponentKeys(cat: PriceCatalog = currentCatalog()): Set<string> {
  const s = new Set<string>();
  for (const k of ITEM_KEYS) for (const c of cat.items[k].components || []) s.add(c);
  return s;
}

/**
 * Единственный писатель производных полей подписки (решение 2026-11-22: никаких параллельных
 * «доп. слотов до даты» — всё выводится из billing_subscription_items):
 *  - доп. места пользователей / ИИ-сотрудников / ИИ-отделов и срок их действия;
 *  - телефония;
 *  - тумблеры платных разделов: нет позиции → выключен; `turnOn` — включить только что купленное;
 *  - API-бюджет ИИ в центах (цена ИИ-позиций / наценку — правило финмодели «цена ИИ ≥ 4–5× API»).
 * Срок действия — до конца оплаченного периода (+ отсрочка), подарки — бессрочно.
 */
export async function syncTenantBillingState(q: Q, tenantId: string, opts: { turnOn?: SubscriptionItemKey[] } = {}): Promise<void> {
  const cat = currentCatalog();
  const [t] = await q(
    `SELECT plan, "activeUntil", trial_ends_at, "enabledComponents" FROM tenants WHERE id = $1`,
    [tenantId],
  );
  if (!t) return;
  const items = await loadItems(q, tenantId);
  const plan = normalizeTenantPlan(t.plan);
  const paidUntilMs = Math.max(
    t.activeUntil ? new Date(t.activeUntil).getTime() : 0,
    t.trial_ends_at ? new Date(t.trial_ends_at).getTime() : 0,
  );
  const graceMs = cat.graceDays * 86400_000;
  const anyGift = (key: SubscriptionItemKey) => items.some((i) => i.itemKey === key && i.source === 'gift' && i.quantity > 0);
  const until = (key: SubscriptionItemKey): Date | null => {
    if (effectiveQty(items, key) <= 0) return null;
    if (anyGift(key)) return new Date('2100-01-01T00:00:00Z');
    return paidUntilMs > 0 ? new Date(paidUntilMs + graceMs) : null;
  };

  const seats = effectiveQty(items, 'user_seat');
  const employees = effectiveQty(items, 'ai_employee');
  // ИИ-офис = 3 отдела (≈10 агентов) + BI
  const departments = effectiveQty(items, 'ai_department') + 3 * Math.min(1, effectiveQty(items, 'ai_office'));
  const officeUntil = until('ai_department') || until('ai_office');
  const telephony = hasItem(cat, items, 'telephony', plan) && !isItemIncludedInPlan(cat, 'telephony', plan) ? until('telephony') : null;

  // API-бюджет: всё ИИ компании (куплено и подарено) / наценку; ассистент на включённых тарифах — по пользователям тарифа
  let aiEur = 0;
  for (const k of ['ai_copilot', 'ai_employee', 'ai_department', 'ai_office'] as SubscriptionItemKey[]) {
    aiEur += itemMonthEur(cat, k, effectiveQty(items, k), 'month', plan);
  }
  if (isItemIncludedInPlan(cat, 'ai_copilot', plan)) aiEur += itemMonthEur(cat, 'ai_copilot', cat.plans[plan as 'enterprise']?.includedUsers || 0, 'month', plan);
  const budgetCents = Math.round((aiEur / Math.max(1, cat.aiMarkup)) * 100);

  // тумблеры платных разделов
  const comps: Record<string, boolean> = { ...(t.enabledComponents || {}) };
  const granted = new Set<string>();
  for (const k of ITEM_KEYS) {
    const def = cat.items[k];
    if (!def.components?.length) continue;
    if (hasItem(cat, items, k, plan)) def.components.forEach((c) => granted.add(c));
  }
  for (const c of paidComponentKeys(cat)) {
    if (!granted.has(c)) comps[c] = false;
  }
  for (const k of opts.turnOn || []) for (const c of cat.items[k]?.components || []) comps[c] = true;

  await q(
    `UPDATE tenants SET
        user_extra_seats = $2, user_seats_until = $3,
        ai_employee_extra_slots = $4, ai_employee_slots_until = $5,
        ai_office_extra_slots = $6, ai_office_slots_until = $7,
        telephony_until = CASE WHEN $8::timestamptz IS NULL THEN telephony_until ELSE GREATEST(COALESCE(telephony_until, $8::timestamptz), $8::timestamptz) END,
        ai_items_budget_cents = $9,
        "enabledComponents" = $10::jsonb
      WHERE id = $1`,
    [
      tenantId,
      seats, until('user_seat'),
      employees, until('ai_employee'),
      departments, officeUntil,
      telephony,
      budgetCents,
      JSON.stringify(comps),
    ],
  );
}
