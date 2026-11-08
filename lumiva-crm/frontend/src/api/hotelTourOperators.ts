// src/api/hotelTourOperators.ts — брони туроператоров → PMS (Sejour / Excel / письма)
import { api } from './client';

export type HotelToProvider = 'sejour' | 'excel' | 'email';
export type HotelToInboxState = 'pending' | 'needs_mapping' | 'needs_decision' | 'applied' | 'ignored' | 'failed';

export interface HotelToSettings {
  backDays?: number;
  aheadDays?: number;
  priceDiffPct?: number;
  autoConfirm?: boolean;
  defaultAgencyId?: string | null;
  baseUrl?: string | null;
  senders?: string[];
  mailAccountId?: string | null;
}

export interface HotelToConnection {
  id: string;
  hotelId: string;
  provider: HotelToProvider;
  name: string;
  status: 'active' | 'paused' | 'error';
  mode: 'manual' | 'auto';
  environment: string;
  login: string | null;
  hasPassword: boolean;
  passwordMask: string | null;
  externalHotelId: string | null;
  externalHotelName: string | null;
  settings: HotelToSettings;
  lastPullAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  failCount: number;
  backoffUntil: string | null;
  createdAt: string;
  waiting: Partial<Record<HotelToInboxState, number>>;
  unmapped: number;
}

export interface HotelToMapping {
  id: string;
  connectionId: string;
  kind: 'room' | 'board' | 'agency' | 'operator';
  externalCode: string;
  externalName: string | null;
  roomTypeId: string | null;
  occupancyTypeId: string | null;
  boardType: string | null;
  ratePlanId: string | null;
  agencyId: string | null;
  label: string | null;
  ignored: boolean;
  seenCount: number;
}

export interface HotelToGuest {
  fullName: string;
  birthDate?: string | null;
  age?: number | null;
  nationality?: string | null;
  arrivalFlight?: string | null;
  departureFlight?: string | null;
}

export interface HotelToRevision {
  externalKey: string;
  voucherNo: string;
  kind: 'new' | 'modify' | 'cancel';
  status: 'ok' | 'on_request' | 'option';
  agencyName?: string | null;
  operatorName?: string | null;
  roomCode: string;
  roomName?: string | null;
  boardCode?: string | null;
  boardName?: string | null;
  checkIn: string;
  checkOut: string;
  nights?: number | null;
  adults: number;
  childAges: number[];
  guests: HotelToGuest[];
  price?: number | null;
  currency?: string | null;
  quotaType?: 'guarantee' | 'normal' | 'request' | null;
  note?: string | null;
}

export interface HotelToBlocker {
  code: string;
  value?: string | null;
  candidates?: Array<{ id: string; guestName: string; checkIn: string; checkOut: string; status: string }>;
}

export interface HotelToInboxRow {
  id: string;
  hotelId: string;
  connectionId: string;
  externalKey: string;
  voucherNo: string | null;
  externalAgency: string | null;
  externalOperator: string | null;
  kind: 'new' | 'modify' | 'cancel';
  normalized: HotelToRevision;
  state: HotelToInboxState;
  blockers: HotelToBlocker[];
  flags: Array<{ code: string; value?: string | number | null }>;
  diff: Record<string, [unknown, unknown]> | null;
  ourAmount: string | null;
  error: string | null;
  sourceRef: string | null;
  reservationId: string | null;
  appliedAt: string | null;
  appliedBy: string | null;
  ackedAt: string | null;
  receivedAt: string;
  reservation: { id: string; guestName: string; status: string; checkIn: string; checkOut: string; total: string } | null;
}

export interface HotelToInboxList {
  total: number;
  page: number;
  counts: Partial<Record<HotelToInboxState, number>>;
  rows: HotelToInboxRow[];
}

export interface HotelToReservationInfo {
  connection: { id: string; name: string; provider: HotelToProvider } | null;
  externalKey: string;
  confirmationStatus: 'confirmed' | 'refused' | null;
  confirmationNote: string | null;
  confirmationSentAt: string | null;
  canConfirmRemote: boolean;
  history: Array<{ id: string; kind: string; state: string; receivedAt: string; appliedAt: string | null; appliedBy: string | null; flags: HotelToInboxRow['flags']; diff: HotelToInboxRow['diff']; ourAmount: string | null }>;
}

export interface HotelToSheetPreview {
  columns: string[];
  fields: string[];
  detected: Record<string, string>;
  rows: number;
  total: number;
  revisions: HotelToRevision[];
  errors: Array<{ row: number; message: string }>;
}

export interface HotelToIngestResult {
  received: number;
  created: number;
  duplicates: number;
  applied: number;
  waiting: number;
  failed: number;
  missing?: number;
  errors?: Array<{ row: number; message: string }>;
}

const B = '/hotels/tour-operators';

export const fetchToCounters = () => api.get<{ waiting: number }>(`${B}/counters`);
export const fetchToConnections = (hotelId?: string) => api.get<HotelToConnection[]>(`${B}/connections`, { params: hotelId ? { hotelId } : {} });
export const createToConnection = (dto: Partial<HotelToConnection> & { login?: string; password?: string }) => api.post<HotelToConnection>(`${B}/connections`, dto);
export const updateToConnection = (id: string, dto: Partial<HotelToConnection> & { login?: string; password?: string }) => api.patch<HotelToConnection>(`${B}/connections/${id}`, dto);
export const deleteToConnection = (id: string) => api.delete<{ ok: boolean }>(`${B}/connections/${id}`);
export const testToConnection = (id: string) => api.post<{ ok: boolean; error?: string; auth?: boolean; agencies?: Array<{ id: string; name: string }> }>(`${B}/connections/${id}/test`, {});
export const pullToConnection = (id: string) => api.post<HotelToIngestResult>(`${B}/connections/${id}/pull`, {});

export const previewToSheet = (id: string, file: File, columns?: Record<string, string>) => {
  const f = new FormData();
  f.append('file', file);
  if (columns) f.append('columns', JSON.stringify(columns));
  return api.postForm<HotelToSheetPreview>(`${B}/connections/${id}/sheet/preview`, f);
};
export const importToSheet = (id: string, file: File, columns?: Record<string, string>, detectMissing = true) => {
  const f = new FormData();
  f.append('file', file);
  if (columns) f.append('columns', JSON.stringify(columns));
  f.append('detectMissing', String(detectMissing));
  return api.postForm<HotelToIngestResult>(`${B}/connections/${id}/sheet/import`, f);
};
export const parseToMail = (id: string, dto: { text?: string; subject?: string; file?: File | null }) => {
  const f = new FormData();
  if (dto.text) f.append('text', dto.text);
  if (dto.subject) f.append('subject', dto.subject);
  if (dto.file) f.append('file', dto.file);
  return api.postForm<HotelToIngestResult>(`${B}/connections/${id}/mail`, f);
};

export const fetchToMappings = (connectionId: string) => api.get<HotelToMapping[]>(`${B}/connections/${connectionId}/mappings`);
export const saveToMapping = (id: string, dto: Partial<HotelToMapping>) => api.patch<HotelToMapping>(`${B}/mappings/${id}`, dto);

export const fetchToInbox = (q: { hotelId?: string; connectionId?: string; state?: string; search?: string; page?: number }) =>
  api.get<HotelToInboxList>(`${B}/inbox`, { params: Object.fromEntries(Object.entries(q).filter(([, v]) => v !== undefined && v !== '')) });
export const fetchToInboxItem = (id: string) => api.get<HotelToInboxRow & { payloadRaw: unknown }>(`${B}/inbox/${id}`);
export const acceptToInbox = (id: string, force = false) => api.post<HotelToInboxRow>(`${B}/inbox/${id}/accept`, { force });
export const acceptManyToInbox = (ids: string[]) => api.post<{ applied: number; waiting: number; failed: number }>(`${B}/inbox/accept-many`, { ids });
export const linkToInbox = (id: string, reservationId: string) => api.post<HotelToInboxRow>(`${B}/inbox/${id}/link`, { reservationId });
export const ignoreToInbox = (id: string) => api.post<HotelToInboxRow>(`${B}/inbox/${id}/ignore`, {});
export const retryToInbox = (id: string) => api.post<HotelToInboxRow>(`${B}/inbox/${id}/retry`, {});

export const fetchToReservationInfo = (reservationId: string) => api.get<HotelToReservationInfo | null>(`${B}/reservations/${reservationId}`);
export const confirmToOperator = (reservationId: string, dto: { answer: 'confirm' | 'refuse'; note?: string }) => api.post(`${B}/reservations/${reservationId}/confirm`, dto);
