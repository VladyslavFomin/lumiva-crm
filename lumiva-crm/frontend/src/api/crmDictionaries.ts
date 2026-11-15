// src/api/crmDictionaries.ts — справочники компании (статусы лидов, причины проигрыша) и правила.
import { api } from './client';

export type CrmDictionary = 'lead_status' | 'lead_lost_reason' | 'sale_status' | 'lead_tag' | 'lead_source' | 'task_priority' | 'task_type';

export interface CrmDictionaryItem {
  id: string;
  dictionary: CrmDictionary;
  /** Хранится в записях (leads.status / leads.lostReason) и не меняется. */
  key: string;
  /** Название, которое видит команда; null у встроенного — перевод по умолчанию. */
  label: string | null;
  color: string;
  order: number;
  isBuiltIn: boolean;
  /** Смысл статуса: выигрыш / проигрыш / null — в работе. */
  outcome: 'won' | 'lost' | null;
  hidden: boolean;
  /** Только у встроенных источников: как этот канал может быть записан в leads.source ('web', 'online-chat'…). */
  aliases?: string[];
}

export const fetchCrmDictionary = (dict: CrmDictionary) => api.get<CrmDictionaryItem[]>(`/crm-dictionaries/${dict}`);

export const createCrmDictionaryItem = (dict: CrmDictionary, body: { label: string; color?: string; outcome?: 'won' | 'lost' | null }) =>
  api.post<CrmDictionaryItem>(`/crm-dictionaries/${dict}`, body);

export const updateCrmDictionaryItem = (
  dict: CrmDictionary,
  id: string,
  body: Partial<{ label: string | null; color: string; outcome: 'won' | 'lost' | null; hidden: boolean }>,
) => api.patch<CrmDictionaryItem>(`/crm-dictionaries/${dict}/${id}`, body);

export const reorderCrmDictionary = (dict: CrmDictionary, orderedIds: string[]) =>
  api.patch<CrmDictionaryItem[]>(`/crm-dictionaries/${dict}/reorder`, { orderedIds });

export const crmDictionaryItemUsage = (dict: CrmDictionary, id: string) =>
  api.get<{ count: number }>(`/crm-dictionaries/${dict}/${id}/usage`);

export const deleteCrmDictionaryItem = (dict: CrmDictionary, id: string, moveTo?: string) =>
  api.delete<{ moved: number }>(`/crm-dictionaries/${dict}/${id}${moveTo ? `?moveTo=${encodeURIComponent(moveTo)}` : ''}`);

/* ===== правила обязательности ===== */

export interface CrmRules {
  lead: { lostReasonRequired: boolean; wonAmountRequired: boolean; wonContactRequired: boolean };
  deal: { wonAmountRequired: boolean };
}

export const DEFAULT_CRM_RULES: CrmRules = {
  lead: { lostReasonRequired: false, wonAmountRequired: false, wonContactRequired: false },
  deal: { wonAmountRequired: false },
};

export const fetchCrmRules = () => api.get<CrmRules>('/crm-rules');
export const saveCrmRules = (patch: Partial<{ lead: Partial<CrmRules['lead']>; deal: Partial<CrmRules['deal']> }>) =>
  api.put<CrmRules>('/crm-rules', patch);

/* ===== приём новых лидов (статус и ответственный по источнику) ===== */

export type IntakeAssignMode = 'none' | 'user' | 'round_robin' | 'least_loaded';
export interface IntakeRule {
  /** Ключ источника или '*' — все остальные источники. */
  source: string;
  status: string | null;
  assign: { mode: IntakeAssignMode; userIds: string[]; departmentId: string | null };
}
export interface LeadIntakeConfig {
  rules: IntakeRule[];
  offHours: { mode: 'same' | 'user'; userId: string | null };
}

export const fetchLeadIntake = () => api.get<LeadIntakeConfig>('/lead-intake');
export const saveLeadIntake = (cfg: LeadIntakeConfig) => api.put<LeadIntakeConfig>('/lead-intake', cfg);
