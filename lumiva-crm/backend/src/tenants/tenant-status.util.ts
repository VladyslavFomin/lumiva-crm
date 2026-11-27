// backend/src/tenants/tenant-status.util.ts
import type { Tenant } from './tenant.entity';
import { normalizeTenantPlan } from './plan-entitlements';
import { currentCatalog } from '../billing/price-catalog';

export type TenantBlockReason = 'blocked' | 'expired';

/**
 * Возвращает причину блокировки тенанта, если он неактивен.
 * - blocked  → статус не active
 * - expired  → есть activeUntil и дата в прошлом
 */
export function getTenantBlockReason(
  tenant: Tenant | null | undefined,
): TenantBlockReason | null {
  if (!tenant) return 'blocked';

  if (tenant.status && tenant.status !== 'active') {
    return 'blocked';
  }

  if (
    tenant.activeUntil &&
    tenant.activeUntil.getTime() <= Date.now()
  ) {
    return 'expired';
  }

  return null;
}

export function isTenantActive(tenant: Tenant | null | undefined): boolean {
  return !getTenantBlockReason(tenant);
}

/**
 * Состояние доступа по финмодели (2026-11-22):
 *  - trial     — пробный период идёт;
 *  - active    — оплаченный период идёт (или бессрочно);
 *  - grace     — период кончился, идёт отсрочка (graceDays, по умолчанию 7) — работает всё, ждём оплату;
 *  - read_only — триал кончился без оплаты / отсрочка прошла: данные видны, изменения и ИИ закрыты;
 *  - blocked   — заблокирован в pl1.
 */
export type TenantAccessState = 'trial' | 'active' | 'grace' | 'read_only' | 'blocked';

export function getTenantAccessState(
  tenant: { status?: string | null; plan?: string | null; activeUntil?: Date | null; trialEndsAt?: Date | null } | null | undefined,
): TenantAccessState {
  if (!tenant) return 'blocked';
  if (tenant.status && tenant.status !== 'active') return 'blocked';
  if (normalizeTenantPlan(tenant.plan) === 'free_locked') return 'read_only';
  const now = Date.now();
  const trial = tenant.trialEndsAt ? new Date(tenant.trialEndsAt).getTime() : null;
  if (trial != null && trial > now) return 'trial';
  if (!tenant.activeUntil) return 'active';
  const until = new Date(tenant.activeUntil).getTime();
  if (until > now) return 'active';
  // триал кончился, а оплаты не было — сразу только чтение (финмодель: «на 15-й день — read-only до оплаты»)
  if (trial != null) return 'read_only';
  return now < until + currentCatalog().graceDays * 86400_000 ? 'grace' : 'read_only';
}
