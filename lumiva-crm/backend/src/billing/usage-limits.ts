/**
 * Количественные лимиты платных позиций (2026-11-25): номера PMS и объекты «Отзывов».
 * Включён ли модуль, решает billing-sync; здесь проверяем «сколько» — нельзя завести больше,
 * чем оплачено (paid + gift). Блокируется только РОСТ сверх лимита: у кого уже больше
 * (старые клиенты с подарком на 1), существующее работает, уменьшать можно всегда.
 */
import { ForbiddenException } from '@nestjs/common';
import { currentCatalog, isItemIncludedInPlan, type SubscriptionItemKey } from './price-catalog';
import { effectiveQty, loadItems } from './billing-sync';
import { normalizeTenantPlan } from '../tenants/plan-entitlements';

type Q = (sql: string, params?: unknown[]) => Promise<any>;

/** Сколько единиц оплачено; null — без лимита (позиция входит в тариф). */
export async function paidLimit(q: Q, tenantId: string, key: SubscriptionItemKey): Promise<number | null> {
  const [t] = await q(`SELECT plan FROM tenants WHERE id = $1`, [tenantId]);
  if (isItemIncludedInPlan(currentCatalog(), key, normalizeTenantPlan(t?.plan))) return null;
  return effectiveQty(await loadItems(q, tenantId), key);
}

/** Номера PMS: по каждому типу — активные физические номера, а если их нет — «количество» типа. */
export async function countPmsRooms(q: Q, tenantId: string): Promise<number> {
  const [r] = await q(
    `SELECT COALESCE(SUM(CASE WHEN COALESCE(u.n, 0) > 0 THEN u.n ELSE GREATEST(rt.quantity, 0) END), 0)::int AS n
       FROM hotel_room_types rt
       LEFT JOIN (SELECT "roomTypeId", count(*)::int AS n FROM hotel_room_units
                   WHERE "tenantId" = $1 AND active = true GROUP BY 1) u ON u."roomTypeId" = rt.id
      WHERE rt."tenantId" = $1`,
    [tenantId],
  );
  return Number(r?.n || 0);
}

/** Объекты «Отзывов»: свои отели с хотя бы одним активным источником (конкуренты не считаются). */
export async function countReviewObjects(q: Q, tenantId: string): Promise<number> {
  const [r] = await q(
    `SELECT count(DISTINCT "hotelId")::int AS n FROM hotel_review_sources
      WHERE "tenantId" = $1 AND active = true AND "hotelId" IS NOT NULL`,
    [tenantId],
  );
  return Number(r?.n || 0);
}

const COPY: Record<'pms' | 'reviews', Record<string, (limit: number, after: number) => string>> = {
  pms: {
    ru: (l, a) => `Оплачено номеров PMS: ${l}, после изменения будет ${a}. Добавьте номера в тарифе (Настройки → Тариф).`,
    uk: (l, a) => `Оплачено номерів PMS: ${l}, після зміни буде ${a}. Додайте номери в тарифі (Налаштування → Тариф).`,
    en: (l, a) => `Paid PMS rooms: ${l}, this change would make ${a}. Add rooms to your plan (Settings → Billing).`,
    tr: (l, a) => `Ödenmiş PMS oda sayısı: ${l}, bu değişiklikle ${a} olur. Planınıza oda ekleyin (Ayarlar → Tarife).`,
  },
  reviews: {
    ru: (l, a) => `Оплачено объектов в «Отзывах»: ${l}, после изменения будет ${a}. Добавьте объекты в тарифе (Настройки → Тариф).`,
    uk: (l, a) => `Оплачено об'єктів у «Відгуках»: ${l}, після зміни буде ${a}. Додайте об'єкти в тарифі (Налаштування → Тариф).`,
    en: (l, a) => `Paid review properties: ${l}, this change would make ${a}. Add properties to your plan (Settings → Billing).`,
    tr: (l, a) => `Ödenmiş yorum tesisi sayısı: ${l}, bu değişiklikle ${a} olur. Planınıza tesis ekleyin (Ayarlar → Tarife).`,
  },
};

/**
 * Проверка перед изменением: delta — на сколько единиц вырастет счёт после изменения.
 * Пропускает, если не растёт или укладывается в оплаченное.
 */
export async function assertUsageLimit(q: Q, tenantId: string, key: 'pms' | 'reviews', delta: number): Promise<void> {
  if (!(delta > 0)) return;
  const limit = await paidLimit(q, tenantId, key);
  if (limit == null) return;
  const before = key === 'pms' ? await countPmsRooms(q, tenantId) : await countReviewObjects(q, tenantId);
  const after = before + delta;
  if (after <= limit) return;
  const [t] = await q(`SELECT "uiLanguage" FROM tenants WHERE id = $1`, [tenantId]);
  const lang = String(t?.uiLanguage || 'ru').slice(0, 2);
  const msg = (COPY[key][lang] || COPY[key].ru)(limit, after);
  throw new ForbiddenException({ code: key === 'pms' ? 'PMS_ROOMS_LIMIT' : 'REVIEW_OBJECTS_LIMIT', message: msg, limit, used: before, after });
}
