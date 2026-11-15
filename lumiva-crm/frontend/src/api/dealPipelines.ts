// src/api/dealPipelines.ts — воронки сделок (основная + свои).
import { api } from './client';

export interface DealPipeline {
  /** null — основная воронка. */
  id: string | null;
  /** null у основной — показывается переводом. */
  name: string | null;
  /** Ключ набора этапов для /project-statuses?kind=… */
  statusKind: string;
  order: number;
  dealsCount: number;
}

export const fetchDealPipelines = () => api.get<DealPipeline[]>('/deal-pipelines');
export const createDealPipeline = (name: string) => api.post<DealPipeline>('/deal-pipelines', { name });
export const renameDealPipeline = (id: string, name: string) => api.patch<DealPipeline>(`/deal-pipelines/${id}`, { name });
export const deleteDealPipeline = (id: string, moveTo?: string) =>
  api.delete<{ moved: number }>(`/deal-pipelines/${id}${moveTo ? `?moveTo=${encodeURIComponent(moveTo)}` : ''}`);
