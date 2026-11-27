import { currentCatalog, ITEM_KEYS, ONE_OFF_KEYS, localized, type OneOffKey, type SubscriptionItemKey } from './price-catalog';
import { syncTenantBillingState } from './billing-sync';

type Q = (sql: string, params?: unknown[]) => Promise<any>;

export function currentPeriodYm(d = new Date()): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Счёт оплачен (ref = `${provider}:${externalRef}`). */
export async function markInvoicePaid(q: Q, ref: string, periodTo?: Date | null): Promise<void> {
  await q(
    `UPDATE billing_invoices SET status = 'paid', "paidAt" = COALESCE("paidAt", now()), "periodTo" = COALESCE($2::timestamptz, "periodTo")
      WHERE "ref" = $1 AND status <> 'paid'`,
    [ref.slice(0, 200), periodTo ?? null],
  );
}

/**
 * Оплачено продление (тариф + все позиции за период): уменьшения, запланированные на конец периода,
 * вступают в силу; период оплаты запоминается для автосписания; счётчики напоминаний сбрасываются.
 */
export async function applyRenewal(q: Q, tenantId: string, period: 'month' | 'year'): Promise<void> {
  await q(
    `UPDATE billing_subscription_items SET "quantity" = "nextQuantity", "nextQuantity" = NULL, "updatedAt" = now()
      WHERE "tenantId" = $1 AND "source" = 'paid' AND "nextQuantity" IS NOT NULL`,
    [tenantId],
  );
  await q(`DELETE FROM billing_subscription_items WHERE "tenantId" = $1 AND "quantity" <= 0`, [tenantId]);
  await q(
    `UPDATE tenants SET billing_period = $2, renewal_attempts = 0, renewal_reminded_for = NULL, renewal_last_attempt_at = NULL WHERE id = $1`,
    [tenantId, period],
  );
  await syncTenantBillingState(q, tenantId);
}

/** Установить количество оплаченной позиции (покупка/доплата прошла или изменение на триале). */
export async function setPaidItemQty(q: Q, tenantId: string, key: SubscriptionItemKey, qty: number, opts: { turnOn?: boolean } = {}): Promise<void> {
  if (!ITEM_KEYS.includes(key)) return;
  if (qty <= 0) {
    await q(`DELETE FROM billing_subscription_items WHERE "tenantId" = $1 AND "itemKey" = $2 AND "source" = 'paid'`, [tenantId, key]);
  } else {
    await q(
      `INSERT INTO billing_subscription_items ("tenantId", "itemKey", "source", "quantity") VALUES ($1, $2, 'paid', $3)
       ON CONFLICT ("tenantId", "itemKey", "source") DO UPDATE SET "quantity" = EXCLUDED."quantity", "nextQuantity" = NULL, "updatedAt" = now()`,
      [tenantId, key, qty],
    );
  }
  await syncTenantBillingState(q, tenantId, { turnOn: opts.turnOn && qty > 0 ? [key] : [] });
}

/** Подарок из pl1 (не списывается): qty 0 — убрать подарок. */
export async function setGiftItemQty(q: Q, tenantId: string, key: SubscriptionItemKey, qty: number, note: string | null): Promise<void> {
  if (!ITEM_KEYS.includes(key)) return;
  if (qty <= 0) {
    await q(`DELETE FROM billing_subscription_items WHERE "tenantId" = $1 AND "itemKey" = $2 AND "source" = 'gift'`, [tenantId, key]);
  } else {
    await q(
      `INSERT INTO billing_subscription_items ("tenantId", "itemKey", "source", "quantity", "note") VALUES ($1, $2, 'gift', $3, $4)
       ON CONFLICT ("tenantId", "itemKey", "source") DO UPDATE SET "quantity" = EXCLUDED."quantity", "note" = EXCLUDED."note", "updatedAt" = now()`,
      [tenantId, key, qty, note ? note.slice(0, 300) : null],
    );
  }
  await syncTenantBillingState(q, tenantId, { turnOn: qty > 0 ? [key] : [] });
}

/**
 * Разовая покупка: пакет лимита — +единицы в текущий месяц; настройка ИИ / внедрение — заявка в pl1
 * «Запросы» (это работа команды Lumiva, её надо увидеть и сделать).
 */
export async function applyOneOff(q: Q, tenantId: string, key: OneOffKey, eur: number): Promise<void> {
  if (!ONE_OFF_KEYS.includes(key)) return;
  const def = currentCatalog().oneOff[key];
  if (def.pack) {
    await q(
      `INSERT INTO ai_unit_usage ("tenantId", "periodYm", "unit", "used", "extra") VALUES ($1, $2, $3, 0, $4)
       ON CONFLICT ("tenantId", "periodYm", "unit") DO UPDATE SET "extra" = ai_unit_usage."extra" + EXCLUDED."extra"`,
      [tenantId, currentPeriodYm(), def.pack.unit, def.pack.units],
    );
    return;
  }
  const [t] = await q(
    `SELECT t.name, t.plan, u.email, u.name AS "userName" FROM tenants t
       LEFT JOIN LATERAL (SELECT email, name FROM users WHERE "tenantId" = t.id ORDER BY "createdAt" ASC LIMIT 1) u ON true
      WHERE t.id = $1`,
    [tenantId],
  );
  await q(
    `INSERT INTO demo_requests ("firstName", "lastName", "email", "contactMethod", "topic", "company", "message", "status", "tenantId")
     VALUES ($1, '', $2, 'email', 'module', $3, $4, 'new', $5)`,
    [
      String(t?.userName || t?.email || 'CRM').slice(0, 120),
      String(t?.email || 'unknown@lumiva.agency').slice(0, 180),
      String(t?.name || '').slice(0, 200) || null,
      `[paid:${key}] ОПЛАЧЕНО: «${localized(def.title, 'ru')}» — ${eur} €. Компания: ${t?.name ?? tenantId} (тариф ${t?.plan ?? '?'}). Нужно связаться и выполнить работу.`,
      tenantId,
    ],
  );
}
