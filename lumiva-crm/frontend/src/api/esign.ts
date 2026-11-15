import { api, API_BASE } from './client';
import { getAccessToken } from '../auth/session';

export type EsignStatus = 'draft' | 'sent' | 'viewed' | 'signed' | 'declined' | 'expired';
export type EsignLinkType = 'lead' | 'company' | 'project';

export type EsignDocumentSource = 'generated' | 'uploaded';

export interface EsignDocumentRow {
  id: string;
  kind: string;
  status: EsignStatus;
  source: EsignDocumentSource;
  title: string;
  notes: string | null;
  companyId: string | null;
  companyName: string | null;
  contactId: string | null;
  contactName: string | null;
  contactCompany: string | null;
  docNo: string | null;
  amount: string | null;
  currency: string | null;
  fileName: string | null;
  fileSizeBytes: number | null;
  pageCount: number;
  sentAt: string | null;
  viewedAt: string | null;
  signedAt: string | null;
  createdAt: string;
}

export type EsignItemKind = 'product' | 'service';

export interface EsignItemPick {
  kind: EsignItemKind;
  refId: string;
  masterId?: string | null;
  quantity?: number;
  discountPercent?: number;
}

export interface EsignDocumentItem {
  kind: EsignItemKind;
  refId: string;
  name: string;
  sku?: string | null;
  price: string;
  currency: string;
  durationMinutes?: number | null;
  masterId?: string | null;
  masterName?: string | null;
  quantity?: number;
  discountPercent?: number;
}

export interface EsignDocumentDetail {
  id: string;
  title: string;
  kind: string;
  bodyText: string;
  status: EsignStatus;
  source: EsignDocumentSource;
  notes: string | null;
  contactId: string | null;
  contactName: string | null;
  contactCompany: string | null;
  templateId: string | null;
  extraFields: Record<string, string> | null;
  items: EsignDocumentItem[] | null;
  amount: string | null;
  currency: string | null;
  fileName: string | null;
  fileSizeBytes: number | null;
  entityType: EsignLinkType | null;
  entityId: string | null;
  entityLabel: string | null;
  pageCount: number;
  draftPdfUrl: string | null;
  signedPdfUrl: string | null;
  signerName: string | null;
  signerEmail: string | null;
  sentAt: string | null;
  viewedAt: string | null;
  signedAt: string | null;
  createdAt: string;
}

export interface EsignTemplate {
  id: string;
  name: string;
  description: string | null;
  kind: string;
  bodyTemplate: string;
  fileNamePattern: string;
  createdAt: string;
  updatedAt: string;
}

export interface EsignLinkOption {
  id: string;
  name: string;
}

export interface EsignKeyDef {
  key: string;
  label: string;
}

export interface EsignKeyGroup {
  group: 'client' | 'contract' | 'org' | 'product' | 'service' | 'quote';
  keys: EsignKeyDef[];
}

export interface EsignAmountSuggestion {
  source: 'lead' | 'project' | 'sale';
  refId: string;
  label: string;
  amount: string;
  currency: string;
}

export function fetchEsignDocuments(): Promise<EsignDocumentRow[]> {
  return api.get('/esign/documents');
}

export function fetchEsignDocument(id: string): Promise<EsignDocumentDetail> {
  return api.get(`/esign/documents/${id}`);
}

export function fetchEsignKeys(): Promise<EsignKeyGroup[]> {
  return api.get('/esign/documents/keys');
}

export function fetchEsignAutoValues(contactId: string | null): Promise<Record<string, string>> {
  const q = contactId ? `?contactId=${encodeURIComponent(contactId)}` : '';
  return api.get(`/esign/documents/auto-values${q}`);
}

/** Настройки документов компании (Настройки → «Настройка CRM» → Документы). */
export interface EsignDocumentSettings {
  numberFormat: string;
  padDigits: number;
  resetYearly: boolean;
  nextNumber: number;
  preview: string;
  defaultTaxPercent: number | null;
  quoteValidDays: number | null;
  /** Итог КП: 'whole' — до целых, null — до копеек. */
  totalRounding: 'whole' | null;
}
export const fetchEsignDocumentSettings = () => api.get<EsignDocumentSettings>('/esign/documents/settings');
export const saveEsignDocumentSettings = (patch: Partial<Omit<EsignDocumentSettings, 'preview'>>) =>
  api.put<EsignDocumentSettings>('/esign/documents/settings', patch);

export function fetchEsignNextContractNo(): Promise<{ preview: string }> {
  return api.get('/esign/documents/next-contract-no');
}

export function fetchEsignAmountSuggestions(contactId: string): Promise<EsignAmountSuggestion[]> {
  return api.get(`/esign/documents/amount-suggestions?contactId=${encodeURIComponent(contactId)}`);
}

export interface EsignLeadOption {
  id: string;
  name: string;
  status: string;
  amount: string;
  currency: string;
}

/** Open leads of a contact — a commercial offer (КП) can be attached to one of them. */
export function fetchEsignLeadOptions(contactId: string): Promise<EsignLeadOption[]> {
  return api.get(`/esign/documents/lead-options?contactId=${encodeURIComponent(contactId)}`);
}

export function issueEsignDocument(payload: {
  templateId: string;
  contactId: string;
  extraFields?: Record<string, string>;
  items?: EsignItemPick[];
  /** КП only: on signing, this lead becomes "won" with the offer's amount. */
  leadId?: string | null;
}): Promise<EsignDocumentDetail> {
  return api.post('/esign/documents', payload);
}

export function updateEsignDocument(id: string, payload: { bodyText?: string }): Promise<EsignDocumentDetail> {
  return api.patch(`/esign/documents/${id}`, payload);
}

/** Metadata of an archived (uploaded, already signed) document. */
export interface EsignUploadMeta {
  title: string;
  kind: string;
  companyId: string;
  signedAt: string; // YYYY-MM-DD
  docNo: string;
  amount: string;
  currency: string;
  notes: string;
}

export function uploadSignedEsignDocument(file: File, meta: EsignUploadMeta): Promise<EsignDocumentDetail> {
  const form = new FormData();
  form.append('file', file);
  (Object.keys(meta) as Array<keyof EsignUploadMeta>).forEach((k) => form.append(k, meta[k] ?? ''));
  return api.postForm('/esign/documents/upload', form);
}

export function updateUploadedEsignDocument(id: string, meta: EsignUploadMeta): Promise<EsignDocumentDetail> {
  return api.patch(`/esign/documents/${id}`, meta);
}

export function deleteEsignDocument(id: string): Promise<{ ok: true }> {
  return api.delete(`/esign/documents/${id}`);
}

export function sendEsignDocument(id: string): Promise<EsignDocumentDetail> {
  return api.post(`/esign/documents/${id}/send`);
}

export function duplicateEsignDocument(id: string): Promise<EsignDocumentDetail> {
  return api.post(`/esign/documents/${id}/duplicate`);
}

export async function downloadEsignDocumentFile(id: string, fileName: string): Promise<void> {
  const token = getAccessToken();
  const res = await fetch(`${API_BASE}/esign/documents/${id}/file?download=1`, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
  if (!res.ok) throw new Error(`Не удалось скачать файл: ${res.status}`);
  const blob = await res.blob();
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName || 'document.pdf';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.URL.revokeObjectURL(url);
}

export async function openEsignDocumentFile(id: string): Promise<void> {
  const token = getAccessToken();
  const res = await fetch(`${API_BASE}/esign/documents/${id}/file`, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
  if (!res.ok) throw new Error(`Не удалось открыть файл: ${res.status}`);
  const blob = await res.blob();
  const url = window.URL.createObjectURL(blob);
  window.open(url, '_blank', 'noopener');
  setTimeout(() => window.URL.revokeObjectURL(url), 60_000);
}

export function searchEsignLinkOptions(type: EsignLinkType, search?: string): Promise<EsignLinkOption[]> {
  const q = search?.trim() ? `?search=${encodeURIComponent(search.trim())}` : '';
  return api.get(`/esign/link-options/${type}${q}`);
}

export function fetchEsignTemplates(): Promise<EsignTemplate[]> {
  return api.get('/esign/templates');
}

export function createEsignTemplate(payload: {
  name: string;
  description?: string;
  kind?: string;
  bodyTemplate: string;
  fileNamePattern?: string;
}): Promise<EsignTemplate> {
  return api.post('/esign/templates', payload);
}

export function updateEsignTemplate(
  id: string,
  payload: Partial<{ name: string; description: string; kind: string; bodyTemplate: string; fileNamePattern: string }>,
): Promise<EsignTemplate> {
  return api.patch(`/esign/templates/${id}`, payload);
}

export function deleteEsignTemplate(id: string): Promise<{ ok: true }> {
  return api.delete(`/esign/templates/${id}`);
}
