import { apiClient, getApiErrorMessage } from "./client";

/** Доступ компании к ИИ платформы (ключ Lumiva). Свой ключ клиента это не трогает. */
export type TenantAiAccess = {
  tenantId: string;
  disabled: boolean;
  reason: string | null;
  updatedBy: string | null;
  updatedAt: string | null;
  /** расход ИИ платформы за текущий месяц, центы */
  monthCents: number;
  monthCalls: number;
};

export async function fetchTenantAiAccess(tenantId: string): Promise<TenantAiAccess> {
  try {
    return (await apiClient.get<TenantAiAccess>(`/platform/ai-access/${tenantId}`)).data;
  } catch (err) {
    throw new Error(getApiErrorMessage(err));
  }
}

export async function setTenantAiAccess(tenantId: string, disabled: boolean, reason: string | null): Promise<TenantAiAccess> {
  try {
    return (await apiClient.patch<TenantAiAccess>(`/platform/ai-access/${tenantId}`, { disabled, reason })).data;
  } catch (err) {
    throw new Error(getApiErrorMessage(err));
  }
}
