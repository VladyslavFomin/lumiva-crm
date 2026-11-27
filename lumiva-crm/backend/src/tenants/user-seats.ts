import { normalizeTenantPlan } from './plan-entitlements';
import { currentCatalog, type PlanCode } from '../billing/price-catalog';

/**
 * Места пользователей по финмодели (модель monday, md/billing_finmodel_plan.md): в тариф входит
 * N пользователей (прайс: plans[p].includedUsers), каждый сверх — позиция подписки `user_seat`
 * по цене тарифа. На пробном периоде — не больше trialMaxUsers (5), какой бы тариф ни стоял.
 */
export function includedUserSeats(plan: string | null | undefined): number {
  const p = normalizeTenantPlan(plan as any);
  if (p === 'free_locked') return 1;
  return currentCatalog().plans[p as PlanCode]?.includedUsers ?? currentCatalog().plans.standard.includedUsers;
}

/** Доп. места, которые сейчас действуют (оплачены и не истекли). */
export function activeExtraUserSeats(t: { userExtraSeats?: number | null; userSeatsUntil?: Date | null }): number {
  const until = t.userSeatsUntil ? new Date(t.userSeatsUntil).getTime() : 0;
  return until > Date.now() ? Math.max(0, Number(t.userExtraSeats) || 0) : 0;
}

/** Компания на пробном периоде (ещё ни разу не платила за текущий период). */
export function isOnTrial(t: { trialEndsAt?: Date | null }): boolean {
  return !!t.trialEndsAt && new Date(t.trialEndsAt).getTime() > Date.now();
}

export function userSeatLimit(t: { plan?: string | null; userExtraSeats?: number | null; userSeatsUntil?: Date | null; trialEndsAt?: Date | null }): number {
  if (isOnTrial(t)) return currentCatalog().trialMaxUsers;
  return includedUserSeats(t.plan) + activeExtraUserSeats(t);
}
