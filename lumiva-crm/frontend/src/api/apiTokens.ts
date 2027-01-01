// src/api/apiTokens.ts
// Generic per-tenant API tokens (backend: src/api-tokens/). Minimal client — only what
// the Bookings "Коннектор" tab needs (list/create/delete), not a full management UI.
import { api } from './client';

export interface ApiTokenRecord {
  id: string;
  tenantId: string;
  /** Полный токен приходит только в ответе на создание. */
  token?: string;
  tokenPreview?: string;
  name: string;
  description: string | null;
  isActive: boolean;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export const fetchApiTokens = () => api.get<ApiTokenRecord[]>('/api-tokens');

export const createApiToken = (dto: { name: string; description?: string | null }) =>
  api.post<ApiTokenRecord & { token: string }>('/api-tokens', dto);

export const deleteApiToken = (id: string) => api.delete<void>(`/api-tokens/${id}`);

/** Toggle revoke/reinstate without deleting — used by the general token-management page. */
export const updateApiToken = (id: string, patch: { isActive?: boolean; name?: string; expiresAt?: string | null }) =>
  api.patch<ApiTokenRecord>(`/api-tokens/${id}`, patch);
