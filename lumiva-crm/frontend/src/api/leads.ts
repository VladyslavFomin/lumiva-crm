// src/api/leads.ts
import { api } from './client';

export interface LeadTask {
  id: string;
  title: string;
  done: boolean;
  deadline: string | null;
}

export interface LeadComment {
  id: string;
  author: string;
  createdAt: string;
  text: string;
  mentions?: string[];
  parentId?: string | null;
  likedBy?: string[];
}

/**
 * Статус лида — ключ статуса компании: встроенные new / in_progress / waiting / won / lost или
 * свои (c_…), см. Настройки → «Настройка CRM» → Лиды. Название, цвет и смысл (выигрыш/проигрыш)
 * берутся из useLeadStatuses(), а не из ключа.
 */
export type LeadStatusCode = string;
export type LeadStatus = string;

// DTO с бэка
export interface LeadDto {
  id: string;
  tenantId: string;
  siteId: string | null;
  name: string | null;
  phone: string | null;
  email: string | null;
  country: string | null;
  status: LeadStatusCode;
  lostReason?: string | null;
  lostReasonNote?: string | null;
  tags?: string[] | null;
  source: string | null;
  customFields?: Record<string, any> | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  utmContent?: string | null;
  utmTerm?: string | null;
  assignedTo: string | null;      // отображаемое имя
  assignedUserId: string | null;  // ссылка на сотрудника
  assignedUserIds?: string[] | null;
  assignedToList?: string[] | null;
  contactId: string | null;
  companyId: string | null;
  meta: any;
  amount: string;
  currency: string;
  tasks: LeadTask[] | null;
  comments?: LeadComment[] | null;
  commentsCount?: number;
  createdAt: string;
  updatedAt: string;
  /** Вычислено на бэке для текущего пользователя — см. LeadAccessService. */
  myAccessTier?: LeadAccessTier | 'none';
  canViewAnalytics?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
  canReassign?: boolean;
}

// ===== Доступ к лидам (LeadAccessGrant) =====

export type LeadAccessScopeType = 'source' | 'all';
export type LeadAccessTier = 'viewer' | 'analyst' | 'editor' | 'owner';

export interface LeadAccessGrant {
  id: string;
  tenantId: string;
  staffUserId: string;
  scopeType: LeadAccessScopeType;
  scopeValue: string | null;
  tier: LeadAccessTier;
  createdAt: string;
  updatedAt: string;
}

// То, чем оперируем во фронте
export interface Lead {
  id: string;
  name: string;
  phone: string;
  email: string;
  country: string;
  status: LeadStatus;
  /** Причина проигрыша (ключ справочника) и комментарий — только у проигранных. */
  lostReason?: string | null;
  lostReasonNote?: string | null;
  /** Метки — ключи справочника lead_tag (название/цвет — useLeadTags). */
  tags?: string[];
  /** Источник с бэкенда (woocommerce, manual, …). Для канала смотри также channel. */
  source?: string | null;
  channel: string;
  customFields?: Record<string, any> | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  utmContent?: string | null;
  utmTerm?: string | null;
  assignedTo?: string | null;
  assignedUserId?: string | null;
  assignedUserIds?: string[] | null;
  assignedToList?: string[] | null;
  contactId?: string | null;
  companyId?: string | null;
  meta?: any;
  /** Сумма сделки в валюте лида. */
  amount: number;
  currency: string;
  /** Лёгкий чек-лист шагов — прогресс и «следующий шаг» на карточке канбана. */
  tasks: LeadTask[];
  comments: LeadComment[];
  commentsCount: number;
  createdAt: string;
  updatedAt: string;
  /** Вычислено на бэке для текущего пользователя — см. LeadAccessService. */
  myAccessTier: LeadAccessTier | 'none';
  canViewAnalytics: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canReassign: boolean;
}

// ===== История лида (LeadActivity) =====

export type LeadActivityType =
  | 'created'
  | 'status_changed'
  | 'assignee_changed'
  | 'comment';

export interface LeadActivity {
  id: string;
  tenantId: string;
  leadId: string;
  type: LeadActivityType | string;
  fromValue: string | null;
  toValue: string | null;
  comment: string | null;
  userId: string | null;
  userEmail: string | null;
  userName: string | null;
  createdAt: string;
}

// Маппинг DTO -> UI модель
function mapLeadDtoToLead(dto: LeadDto): Lead {
  const status: LeadStatus = dto.status || 'new';

  const meta = dto.meta || {};
  const utmSource = dto.utmSource ?? meta.utm_source ?? meta.utmSource ?? null;
  const utmMedium = dto.utmMedium ?? meta.utm_medium ?? meta.utmMedium ?? null;
  const utmCampaign =
    dto.utmCampaign ?? meta.utm_campaign ?? meta.utmCampaign ?? null;
  const utmContent =
    dto.utmContent ?? meta.utm_content ?? meta.utmContent ?? null;
  const utmTerm = dto.utmTerm ?? meta.utm_term ?? meta.utmTerm ?? null;
  const channel =
    dto.source ||
    meta.channel ||
    meta.form_name ||
    utmSource ||
    meta.page ||
    'unknown';

  const assignedUserIds =
    dto.assignedUserIds && dto.assignedUserIds.length
      ? dto.assignedUserIds
      : dto.assignedUserId
        ? [dto.assignedUserId]
        : [];
  const assignedToList =
    dto.assignedToList && dto.assignedToList.length
      ? dto.assignedToList
      : dto.assignedTo
        ? dto.assignedTo.split(/[,;/]+/).map((v) => v.trim()).filter(Boolean)
        : [];

  return {
    id: dto.id,
    name: dto.name ?? '',
    phone: dto.phone ?? '',
    email: dto.email ?? '',
    country: dto.country ?? '',
    status,
    lostReason: dto.lostReason ?? null,
    lostReasonNote: dto.lostReasonNote ?? null,
    tags: Array.isArray(dto.tags) ? dto.tags : [],
    source: dto.source ?? null,
    channel,
    customFields: dto.customFields ?? null,
    utmSource,
    utmMedium,
    utmCampaign,
    utmContent,
    utmTerm,
    assignedTo: dto.assignedTo,
    assignedUserId: dto.assignedUserId,
    assignedUserIds,
    assignedToList,
    contactId: dto.contactId ?? null,
    companyId: dto.companyId ?? null,
    meta,
    amount: Number(dto.amount ?? 0),
    currency: dto.currency || 'TRY',
    tasks: dto.tasks ?? [],
    comments: dto.comments ?? [],
    commentsCount: dto.commentsCount ?? 0,
    createdAt: dto.createdAt,
    updatedAt: dto.updatedAt,
    // Бэк decorate()-ит каждый лид, попавший в ответ /leads*; если поля вдруг
    // отсутствуют — не блокируем UI зря, реальная проверка всё равно на бэке.
    myAccessTier: dto.myAccessTier ?? 'owner',
    canViewAnalytics: dto.canViewAnalytics ?? true,
    canEdit: dto.canEdit ?? true,
    canDelete: dto.canDelete ?? true,
    canReassign: dto.canReassign ?? true,
  };
}

// Обратный маппинг для записи (UI -> DTO payload)
export interface LeadPayload {
  name?: string;
  phone?: string;
  email?: string;
  country?: string;
  status?: LeadStatus;
  source?: string | null;
  assignedTo?: string | null;
  assignedUserId?: string | null;
  assignedUserIds?: string[] | null;
  assignedToList?: string[] | null;
  contactId?: string | null;
  companyId?: string | null;
  customFields?: Record<string, any> | null;
  meta?: any;
  amount?: number;
  currency?: string;
  tasks?: LeadTask[];
  comments?: LeadComment[];
  lostReason?: string | null;
  lostReasonNote?: string | null;
  tags?: string[];
}

function buildLeadRequestBody(payload: LeadPayload) {
  const body: any = {};

  if (payload.name !== undefined) body.name = payload.name;
  if (payload.phone !== undefined) body.phone = payload.phone;
  if (payload.email !== undefined) body.email = payload.email;
  if (payload.country !== undefined) body.country = payload.country;
  if (payload.source !== undefined) body.source = payload.source;
  if (payload.assignedTo !== undefined) body.assignedTo = payload.assignedTo;
  if (payload.assignedUserId !== undefined)
    body.assignedUserId = payload.assignedUserId;
  if (payload.assignedUserIds !== undefined)
    body.assignedUserIds = payload.assignedUserIds;
  if (payload.assignedToList !== undefined)
    body.assignedToList = payload.assignedToList;
  if (payload.contactId !== undefined) body.contactId = payload.contactId;
  if (payload.companyId !== undefined) body.companyId = payload.companyId;
  if (payload.customFields !== undefined)
    body.customFields = payload.customFields;
  if (payload.meta !== undefined) body.meta = payload.meta;
  if (payload.amount !== undefined) body.amount = String(payload.amount);
  if (payload.currency !== undefined) body.currency = payload.currency;
  if (payload.tasks !== undefined) body.tasks = payload.tasks;
  if (payload.comments !== undefined) body.comments = payload.comments;

  if (payload.status !== undefined) body.status = payload.status || 'new';
  if (payload.lostReason !== undefined) body.lostReason = payload.lostReason;
  if (payload.lostReasonNote !== undefined) body.lostReasonNote = payload.lostReasonNote;
  if (payload.tags !== undefined) body.tags = payload.tags;

  return body;
}

/** Лид в корзине (мягкое удаление) — не показывать в карточке контакта и т.п. */
export function isLeadInTrash(lead: Lead): boolean {
  return Boolean(lead.meta?.deleted);
}

/** Лиды из корзины и архива не участвуют в отчётах аналитики (как на дашборде). */
export function isLeadOmittedFromAnalytics(lead: Lead): boolean {
  const m = lead.meta as { deleted?: boolean; archived?: boolean } | null | undefined;
  return Boolean(m?.deleted || m?.archived);
}

// ------- API-функции -------

export async function fetchLeads(): Promise<Lead[]> {
  const data = await api.get<LeadDto[]>('/leads');
  return data.map(mapLeadDtoToLead);
}

export async function fetchLeadById(id: string): Promise<Lead> {
  const dto = await api.get<LeadDto>(`/leads/${id}`);
  return mapLeadDtoToLead(dto);
}

export async function createLead(payload: LeadPayload): Promise<Lead> {
  const body = buildLeadRequestBody({
    status: payload.status ?? 'new',
    source: payload.source ?? 'manual',
    ...payload,
  });
  const dto = await api.post<LeadDto>('/leads', body);
  return mapLeadDtoToLead(dto);
}

export async function updateLead(
  id: string,
  payload: LeadPayload,
): Promise<Lead> {
  const body = buildLeadRequestBody(payload);
  const dto = await api.patch<LeadDto>(`/leads/${id}`, body);
  return mapLeadDtoToLead(dto);
}

export async function updateLeadStatus(
  id: string,
  status: LeadStatus,
  extra?: { lostReason?: string | null; lostReasonNote?: string | null },
): Promise<Lead> {
  const dto = await api.patch<LeadDto>(`/leads/${id}`, { status, ...(extra || {}) });
  return mapLeadDtoToLead(dto);
}

export interface ConvertLeadPayload {
  companyName?: string;
  taxId?: string;
  industry?: string;
  size?: string;
  position?: string;
  city?: string;
  telegram?: string;
  linkedin?: string;
  markWon?: boolean;
}

export interface ConvertLeadResult {
  lead: LeadDto;
  contact: { id: string; fullName?: string | null } & Record<string, any>;
  company: ({ id: string; name?: string | null } & Record<string, any>) | null;
  contactCreated: boolean;
  companyCreated: boolean;
}

export async function convertLead(
  id: string,
  payload: ConvertLeadPayload,
): Promise<{ lead: Lead; contact: ConvertLeadResult['contact']; company: ConvertLeadResult['company']; contactCreated: boolean; companyCreated: boolean }> {
  const result = await api.post<ConvertLeadResult>(`/leads/${id}/convert`, payload);
  return { ...result, lead: mapLeadDtoToLead(result.lead) };
}

export async function fetchLeadsList(): Promise<Lead[]> {
  const data = await api.get<LeadDto[]>('/leads');
  return data.map(mapLeadDtoToLead);
}

// ===== История лида + комментарии =====

export async function fetchLeadHistory(
  leadId: string,
): Promise<LeadActivity[]> {
  try {
    return await api.get<LeadActivity[]>(`/leads/${leadId}/history`);
  } catch (e: any) {
    console.error('Ошибка загрузки истории лида', e);

    // Если бэк отдал 404 (лид не найден / pseudo-id analytics) — просто возвращаем пустой список
    const status =
      e?.statusCode ??
      e?.response?.status ??
      e?.data?.statusCode ??
      e?.data?.status;

    if (status === 404) {
      return [];
    }

    throw e;
  }
}

export async function addLeadComment(
  leadId: string,
  text: string,
): Promise<void> {
  // под наш backend: POST /leads/:id/comments { comment }
  await api.post(`/leads/${leadId}/comments`, { comment: text });
}

/* ════════════════
 * Поиск лидов для привязки к заказу
 * GET /leads/search?q=...&limit=...
 * ════════════════ */
export async function searchLeadsQuick(
  q: string,
  limit = 10,
): Promise<Lead[]> {
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (limit) params.set('limit', String(limit));

  const path = `/leads/search?${params.toString()}`;
  const data = await api.get<LeadDto[]>(path);
  return data.map(mapLeadDtoToLead);
}

// ===== Аналитика лидов (для дашборда) =====

export interface LeadStatusStat {
  status: string; // raw-код с бэка: new / in_progress / waiting / won / lost / ...
  count: number;
}

export interface LeadSourceStat {
  source: string;
  count: number;
}

export interface LeadCountryStat {
  country: string;
  count: number;
}

// Утраченные лиды
export interface LostLeadManagerStat {
  manager: string;
  lost: number;
  amount: number;
}

export interface LostLeadItem {
  leadId: string;
  leadName: string | null;
  manager: string | null;
  lostReason?: string | null;
  amount: number;
  currency: string;
  createdAt: string;
}

export interface LostLeadsStats {
  totalLost: number;
  totalAmount: number;
  currency: string;
  byManager: LostLeadManagerStat[];
  /** По причинам проигрыша (ключ справочника; null — без причины). */
  byReason?: Array<{ reason: string | null; lost: number; amount: number }>;
  items: LostLeadItem[];
}

export interface LeadManagerStat {
  manager: string; // assignedTo или "Без ответственного"
  total: number;
  won: number;
  lost: number;
}

export interface LeadStats {
  total: number;
  byStatus: LeadStatusStat[];
  bySource: LeadSourceStat[];
  byCountry: LeadCountryStat[];
  byManager: LeadManagerStat[];
}

export async function fetchLeadStats(params?: {
  from?: string; // YYYY-MM-DD
  to?: string;   // YYYY-MM-DD
}): Promise<LeadStats> {
  const search = new URLSearchParams();
  if (params?.from) search.append('from', params.from);
  if (params?.to) search.append('to', params.to);

  const qs = search.toString();
  const url = `/leads/stats${qs ? `?${qs}` : ''}`;

  return api.get<LeadStats>(url);
}

export async function fetchLostLeadsStats(params?: {
  from?: string; // YYYY-MM-DD
  to?: string;   // YYYY-MM-DD
}): Promise<LostLeadsStats> {
  const search = new URLSearchParams();
  if (params?.from) search.append('from', params.from);
  if (params?.to) search.append('to', params.to);

  const qs = search.toString();
  const url = `/leads/lost/stats${qs ? `?${qs}` : ''}`;

  return api.get<LostLeadsStats>(url);
}

// ===== ROI по лидам =====

export type LeadRoiMode = 'sales' | 'projects';

export interface LeadRoiRow {
  leadId: string;
  leadName: string | null;
  status: string | null;     // raw-код статуса (new / won / ...)
  channel: string | null;    // source / канал
  manager: string | null;    // assignedTo или "Без ответственного"
  totalRevenue: number;      // суммарная выручка по лиду
  currency: string;          // валюта (например, EUR)
  sourceCurrencies?: string[];
  dealsCount: number;        // сколько оплат / проектов
  firstDealAt: string | null;
  lastDealAt: string | null;
}

export interface LeadsRoiStats {
  currency: string;
  currencyMode?: 'native' | 'converted';
  displayCurrency?: string;
  totalRevenue: number;
  leadsWithRevenue: number;
  dealsCount: number;
  avgCheck: number;
  from?: string | null;
  to?: string | null;
  items: LeadRoiRow[];
}

export async function deleteLead(id: string): Promise<void> {
  await api.delete(`/leads/${id}`);
}

export async function fetchLeadRoi(params?: {
  from?: string;        // YYYY-MM-DD
  to?: string;          // YYYY-MM-DD
  mode?: LeadRoiMode;   // 'sales' | 'projects'
  currencyMode?: 'native' | 'converted';
  displayCurrency?: string;
  rates?: Record<string, number>;
}): Promise<LeadsRoiStats> {
  const search = new URLSearchParams();
  if (params?.from) search.append('from', params.from);
  if (params?.to) search.append('to', params.to);
  if (params?.mode) search.append('source', params.mode); // <-- ВАЖНО
  if (params?.currencyMode) search.append('currencyMode', params.currencyMode);
  if (params?.displayCurrency) search.append('displayCurrency', params.displayCurrency);
  if (params?.rates) search.append('rates', JSON.stringify(params.rates));

  const qs = search.toString();
  const url = `/leads/roi${qs ? `?${qs}` : ''}`;

  return api.get<LeadsRoiStats>(url);
}

// ========== CSV IMPORT ==========

export interface CsvImportPreviewResponse {
  headers: string[];
  rows: string[][];
  totalRows: number;
}

export interface CsvImportResult {
  imported: number;
  skipped: number;
  errors: number;
}

export async function previewCsvImport(
  csvData: string,
  hasHeaderRow: boolean = true,
): Promise<CsvImportPreviewResponse> {
  return api.post<CsvImportPreviewResponse>('/leads/import/preview', {
    csvData,
    hasHeaderRow,
  });
}

export async function importLeadsWithMapping(
  csvData: string,
  columnMapping: Record<string, string>,
): Promise<CsvImportResult> {
  return api.post<CsvImportResult>('/leads/import', { csvData, columnMapping });
}

// ===== Доступ к лидам (grants) — только для пользователей с полным доступом =====

export async function fetchLeadAccessGrants(): Promise<LeadAccessGrant[]> {
  return api.get<LeadAccessGrant[]>('/leads/access-grants');
}

export async function createLeadAccessGrant(payload: {
  staffUserId: string;
  scopeType: LeadAccessScopeType;
  scopeValue?: string | null;
  tier: LeadAccessTier;
}): Promise<LeadAccessGrant> {
  return api.post<LeadAccessGrant>('/leads/access-grants', payload);
}

export async function deleteLeadAccessGrant(grantId: string): Promise<void> {
  await api.delete(`/leads/access-grants/${grantId}`);
}


// ===== Итоги лидов по менеджерам (/leads/roi) =====

export interface ManagerRoiCell {
  leads: number;
  won: number;
  lost: number;
  revenue: number;
  deals: number;
  repeatRevenue: number;
  repeatDeals: number;
}

export interface ManagerRoiRow {
  key: string;
  userId: string | null;
  name: string | null;
  department: string | null;
  avatarUrl: string | null;
  inactive: boolean;
  months: Record<string, ManagerRoiCell>;
  topLeads: Array<{ leadId: string; name: string | null; status: string | null; revenue: number; deals: number; repeatDeals: number }>;
  leadsWithRevenue: number;
  repeatLeads: number;
  total: ManagerRoiCell;
}

export interface ManagerRoiReport {
  fromMonth: string;
  toMonth: string;
  months: string[];
  source: LeadRoiMode;
  displayCurrency: string;
  fxAsOf: string | null;
  missingRates: string[];
  managers: ManagerRoiRow[];
  total: ManagerRoiCell;
  repeatLeads: number;
  leadsWithRevenue: number;
}

export async function fetchManagerRoi(params: {
  from: string; // YYYY-MM
  to: string; // YYYY-MM
  source: LeadRoiMode;
  currency: string;
}): Promise<ManagerRoiReport> {
  const qs = new URLSearchParams(params as Record<string, string>).toString();
  return api.get<ManagerRoiReport>(`/leads/roi/managers?${qs}`);
}
