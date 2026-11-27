import { isTelephonyIncludedInPlan } from './plan-entitlements';

/**
 * Телефония доступна: Stripe-подписка (telephonyAddonEnabled), включена в тариф (Ultimate) или
 * оплачена предоплатой на месяц через mono / WayForPay / Paddle (telephonyUntil, 2026-11-22).
 */
export function isTelephonyActive(t: { telephonyAddonEnabled?: boolean | null; plan?: string | null; telephonyUntil?: Date | null } | null | undefined): boolean {
  if (!t) return false;
  if (t.telephonyAddonEnabled || isTelephonyIncludedInPlan(t.plan)) return true;
  return !!t.telephonyUntil && new Date(t.telephonyUntil).getTime() > Date.now();
}
