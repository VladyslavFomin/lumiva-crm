import { api } from './client';

export type AiKeyTotals = { micros: number; promptTokens: number; completionTokens: number; calls: number };
export type AiKeyGroup = AiKeyTotals & { key: string };

/** Свой ключ ИИ (Интеграции → OpenAI / LLM) и расход по нему — оценка по цене модели, в USD × 1e6. */
export interface AiKeyUsage {
  id: string;
  label: string;
  provider: 'openai' | 'anthropic';
  model: string | null;
  keyTail: string;
  isEnabled: boolean;
  isDefault: boolean;
  priceKnown: boolean;
  lastUsedAt: string | null;
  month: AiKeyTotals;
  prevMonth: AiKeyTotals;
  total: AiKeyTotals;
  bySource: AiKeyGroup[];
  byModel: Array<AiKeyGroup & { priceKnown: boolean }>;
  byDepartment: Array<AiKeyGroup & { name: string }>;
  usedBy: { employees: string[]; departmentAgents: string[] };
}

export const aiKeysApi = {
  list: () => api.get<{ keys: AiKeyUsage[]; monthStart: string }>('/ai/keys'),
  setDefault: (id: string) => api.post<{ keys: AiKeyUsage[]; monthStart: string }>(`/ai/keys/${id}/default`, {}),
};
