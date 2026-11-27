import { isItemIncludedInPlan, type AiUnit, type PriceCatalog } from '../billing/price-catalog';
import { effectiveQty, type ItemRow } from '../billing/billing-sync';
import { normalizeTenantPlan } from '../tenants/plan-entitlements';

/**
 * Лимиты ИИ в штуках на месяц (финмодель: «никакого безлимитного AI»):
 *  - employee_dialog — (ИИ-сотрудники в тарифе + купленные) × 500;
 *  - office_task     — ИИ-отделы × 2 000 + ИИ-офис × 6 000;
 *  - copilot_request — пользователи с ассистентом × 300 (на Enterprise/Ultimate — все активные пользователи).
 * Пакеты (+1 000) лежат в ai_unit_usage.extra текущего месяца и прибавляются отдельно.
 */
export function aiUnitLimits(cat: PriceCatalog, items: ItemRow[], planRaw: string | null | undefined, activeUsers: number): Record<AiUnit, number> {
  const plan = normalizeTenantPlan(planRaw);
  if (plan === 'free_locked') return { employee_dialog: 0, office_task: 0, copilot_request: 0 };
  const per = (k: 'ai_employee' | 'ai_department' | 'ai_office' | 'ai_copilot') => cat.items[k].limit?.perQty ?? 0;
  const includedEmployees = cat.plans[plan].includedAiEmployees || 0;
  const copilotUsers = isItemIncludedInPlan(cat, 'ai_copilot', plan) ? Math.max(1, activeUsers) : effectiveQty(items, 'ai_copilot');
  return {
    employee_dialog: (includedEmployees + effectiveQty(items, 'ai_employee')) * per('ai_employee'),
    office_task: effectiveQty(items, 'ai_department') * per('ai_department') + Math.min(1, effectiveQty(items, 'ai_office')) * per('ai_office'),
    copilot_request: copilotUsers * per('ai_copilot'),
  };
}
