import { useCallback } from 'react';
import { useCrmLayout } from './useCrmLayout';
import { useTenantComponents } from './useTenantComponents';
import { blockAvailable } from './crmBlockAvailability';
import type { LeadBlock } from '../api/crmLayout';

/**
 * Включён ли блок карточки лида (Настройки → «Структура CRM» → Лиды → Карточка) с учётом модулей pl1.
 * Выключенный блок не должен всплывать нигде: ни в карточке, ни в канбане, ни в колонках списка.
 */
export function useLeadBlocks() {
  const { layout } = useCrmLayout();
  const { isEnabled } = useTenantComponents();
  const L = layout.lead as Record<string, boolean>;
  return useCallback((b: LeadBlock) => L[b] !== false && blockAvailable('lead', b, isEnabled), [L, isEnabled]);
}
