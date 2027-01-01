// src/api/client.ts
import {
  clearSession,
  getAccessToken,
  persistSessionExpired,
} from '../auth/session';
import i18n from '../i18n';

// БАЗОВЫЙ URL API:
export const API_BASE =
  import.meta.env.VITE_API_BASE ||
  import.meta.env.VITE_API_BASE_URL ||
  import.meta.env.VITE_CRM_API_URL ||
  '/v1';

/**
 * Публичные файлы из /v1/uploads/... — пересобираем URL относительно API_BASE,
 * чтобы не ломались ссылки на старый host:port из БД при смене домена.
 */
export function resolvePublicAssetUrl(url: string | null | undefined): string | null {
  if (!url || !String(url).trim()) return null;
  const u = String(url).trim();
  const marker = '/uploads/';
  const i = u.indexOf(marker);
  if (i === -1) return u;
  const rel = u
    .slice(i + marker.length)
    .split('?')[0]
    ?.replace(/^\/+/, '');
  if (!rel) return u;
  const base = API_BASE.replace(/\/$/, '');
  const path = `${base}/uploads/${rel.split('/').filter(Boolean).map(encodeURIComponent).join('/')}`;
  return path.replace(/([^:]\/)\/+/g, '$1');
}

export class ApiError extends Error {
  status: number;
  code?: string;
  payload?: any;

  constructor(message: string, status: number, code?: string, payload?: any) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.payload = payload;
  }
}

/**
 * A 403 from a widget's own fetch (a lead's WooCommerce orders, custom fields, etc.) — the
 * caller should show a friendly "ask the assignee" message instead of this raw ApiError's text
 * (NestJS's default is literally "Forbidden resource"), same spirit as the route-level fix in
 * MainLayout but for inline sections that keep loading independently after the page has mounted.
 */
export function isForbiddenError(e: unknown): boolean {
  return e instanceof ApiError && e.status === 403;
}

const TENANT_INACTIVE_KEY = 'lumiva_tenant_inactive';
const FORBIDDEN_KEY = 'lumiva_forbidden_notice';
type ApiRequestInit = RequestInit & { skipUnauthorizedRedirect?: boolean };

function handleUnauthorized() {
  clearSession();
  persistSessionExpired('unauthorized');
  if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
    window.location.href = '/login';
  }
}

/**
 * Shown once on the dashboard after MainLayout redirects a user away from a route their own
 * permission matrix says they can't see (see routeAllowed in MainLayout.tsx). Deliberately NOT
 * triggered reactively off a 403 response here — an incidental background fetch (nav badge
 * counts, notification polling, etc.) 403ing must never redirect the user off a page they DO
 * have access to just because some unrelated widget on it lacks permission for its own data.
 */
export function persistForbiddenNotice(path: string) {
  try {
    sessionStorage.setItem(FORBIDDEN_KEY, JSON.stringify({ path, ts: Date.now() }));
  } catch {
    // ignore
  }
}

export function readForbiddenNotice(): { path: string; ts: number } | null {
  try {
    const raw = sessionStorage.getItem(FORBIDDEN_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function clearForbiddenNotice() {
  try {
    sessionStorage.removeItem(FORBIDDEN_KEY);
  } catch {
    // ignore
  }
}

function persistTenantInactive(reason: any) {
  try {
    localStorage.setItem(
      TENANT_INACTIVE_KEY,
      JSON.stringify({
        ...reason,
        ts: Date.now(),
      }),
    );
  } catch {
    // ignore
  }
}

export function readTenantInactiveReason():
  | {
      reason?: string;
      message?: string;
      activeUntil?: string | null;
      ts?: number;
    }
  | null {
  try {
    const raw = localStorage.getItem(TENANT_INACTIVE_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function clearTenantInactiveReason() {
  try {
    localStorage.removeItem(TENANT_INACTIVE_KEY);
  } catch {
    // ignore
  }
}

/**
 * Перезапуск API при выкладке занимает ~10 с: nginx отвечает 502/503/504, а запрос не доходит.
 * Чтение (GET/HEAD) безопасно повторить — повторяем с паузами 1+2+3+4+5 с, и пользователь выкладки не замечает.
 * Запись не повторяем: сервер мог успеть её выполнить.
 */
const RESTART_RETRY_DELAYS_MS = [1000, 2000, 3000, 4000, 5000];
async function fetchWithRestartRetry(url: string, init: RequestInit): Promise<Response> {
  const method = (init.method || 'GET').toUpperCase();
  const idempotent = method === 'GET' || method === 'HEAD';
  for (let attempt = 0; ; attempt++) {
    const last = !idempotent || attempt >= RESTART_RETRY_DELAYS_MS.length;
    try {
      const res = await fetch(url, init);
      if (last || ![502, 503, 504].includes(res.status)) return res;
    } catch (e) {
      // AbortError — запрос отменил сам интерфейс, повторять нельзя
      if (last || (e as Error)?.name === 'AbortError') throw e;
    }
    await new Promise((r) => setTimeout(r, RESTART_RETRY_DELAYS_MS[attempt]));
    if (init.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  }
}

async function request<T>(path: string, options: ApiRequestInit = {}): Promise<T> {
  const { skipUnauthorizedRedirect, ...fetchOptions } = options;
  const token = getAccessToken();

  const isFormData =
    typeof FormData !== 'undefined' && fetchOptions.body instanceof FormData;

  const headers: HeadersInit = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(fetchOptions.headers || {}),
  };

  if (token) {
    (headers as any).Authorization = `Bearer ${token}`;
  }

  const res = await fetchWithRestartRetry(`${API_BASE}${path}`, {
    ...fetchOptions,
    headers,
    cache: 'no-store',
  });

  if (res.status === 401) {
    if (skipUnauthorizedRedirect) {
      throw new ApiError('Сессия недоступна или почтовый провайдер вернул 401', 401);
    }
    handleUnauthorized();
    return new Promise<T>(() => {});
  }

  // ✅ 204 No Content
  if (res.status === 204) {
    return undefined as T;
  }

  // ✅ Пытаемся прочитать тело как текст (бывает пустое при 200)
  const text = await res.text();

  // ✅ Пустое тело — ок, если статус успешный
  if (!text) {
    if (!res.ok) {
      throw new ApiError(
        `API error: ${res.status} ${res.statusText}`,
        res.status,
      );
    }
    return undefined as T;
  }

  // ✅ Если есть тело — пытаемся JSON
  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    // тело не JSON — если успех, просто вернём как строку
    if (res.ok) return text as unknown as T;
    throw new Error(`API error: ${res.status} ${res.statusText}`);
  }

  if (!res.ok) {
    console.error('API error response:', data);
    const msg =
      data?.message ||
      data?.error ||
      `API error: ${res.status} ${res.statusText}`;

    if (data?.code === 'TENANT_INACTIVE') {
      persistTenantInactive({
        reason: data?.reason,
        message: data?.message || msg,
        activeUntil: data?.activeUntil,
        status: res.status,
      });
      clearSession();
      window.location.href = '/tenant-inactive';
      return new Promise<T>(() => {});
    }

    // финмодель 2026-11-22: неоплаченная компания — только просмотр; лимит ИИ месяца исчерпан
    if (data?.code === 'TENANT_READ_ONLY') {
      throw new ApiError(i18n.t('crm.billingState.readOnlyError', { defaultValue: msg }), res.status, data.code, data);
    }
    if (data?.code === 'AI_LIMIT_REACHED') {
      throw new ApiError(i18n.t(`crm.billingState.aiLimit.${data?.unit}`, { defaultValue: msg }), res.status, data.code, data);
    }

    if (data?.code === 'STORAGE_FULL') {
      throw new ApiError(i18n.t('crm.errors.storageFull', { defaultValue: msg }), res.status, data.code, data);
    }

    // письма уходят с почты компании — не подключена / не отправила: понятный текст на языке интерфейса
    if (data?.code === 'TENANT_MAIL_NOT_CONNECTED') {
      throw new ApiError(i18n.t('crm.errors.tenantMailNotConnected', { defaultValue: msg }), res.status, data.code, data);
    }
    if (data?.code === 'TENANT_MAIL_SEND_FAILED') {
      throw new ApiError(i18n.t('crm.errors.tenantMailSendFailed', { defaultValue: msg, error: String(msg).replace(/^Your mailbox could not send the email:\s*/, '') }), res.status, data.code, data);
    }

    // Правила компании (Настройка CRM → Правила): что нужно заполнить для этого статуса.
    if (data?.code === 'crm_rule' && Array.isArray(data?.violations)) {
      const lines = (data.violations as string[]).map((v) => i18n.t(`crm.crmRules.violation.${v}`, { defaultValue: v }));
      throw new ApiError(`${i18n.t('crm.crmRules.violationTitle')} ${lines.join('; ')}`, res.status, 'CRM_RULE', data);
    }

    // Правила колонок рабочей таблицы: текст нарушения на языке интерфейса.
    if (data?.error === 'column_rule_violation' && Array.isArray(data?.violations)) {
      const lines = (data.violations as Array<Record<string, any>>).slice(0, 5).map((v) => {
        const p = (v.params || {}) as Record<string, any>;
        const expected = i18n.t(`crm.columnRules.expect.${v.op}`, {
          value: p.value ?? '',
          values: Array.isArray(p.values) ? p.values.join(', ') : '',
          min: p.min ?? '…',
          max: p.max ?? '…',
          defaultValue: v.expected,
        });
        if (!v.condition) return i18n.t('crm.columnRules.violation', { field: v.fieldLabel, expected });
        const c = v.condition as { fieldLabel: string; op: string; values: string[] };
        const condition = `${c.fieldLabel} ${i18n.t(`crm.columnRules.cond.${c.op}`)} ${(c.values || []).join(', ')}`.trim();
        return i18n.t('crm.columnRules.violationIf', { field: v.fieldLabel, expected, condition });
      });
      throw new ApiError(
        `${i18n.t('crm.columnRules.violationTitle')} ${lines.join('; ')}`,
        res.status,
        'COLUMN_RULE_VIOLATION',
        data,
      );
    }

    throw new ApiError(msg, res.status, data?.code, data);
  }

  return data as T;
}

// ---------- ЛОГИН ----------

export interface LoginRequest {
  clientKey: string;
  email: string;
  password: string;
}

export interface LoginResponse {
  token?: string;
  accessToken?: string;
  user: any;
  clientKey?: string;
  tenantId?: string;
  tenantPlan?: string;
  billingLocked?: boolean;
  tenantActiveUntil?: string | null;
  tenantName?: string | null;
  tenant?: { name?: string | null };
}

export interface TwoFactorRequiredResponse {
  twoFactorRequired: true;
  challengeToken: string;
}

export async function login(
  payload: LoginRequest,
): Promise<LoginResponse | TwoFactorRequiredResponse> {
  const res = await fetch(`${API_BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  let data: any;
  try {
    data = await res.json();
  } catch {
    throw new ApiError(`Login error: ${res.status}`, res.status);
  }

  if (!res.ok) {
    console.error('Login error response:', data);
    const msg =
      data?.message ||
      data?.error ||
      `Login error: ${res.status} ${res.statusText}`;

    if (data?.code === 'TENANT_INACTIVE') {
      persistTenantInactive({
        reason: data?.reason,
        message: data?.message || msg,
        activeUntil: data?.activeUntil,
        status: res.status,
      });
      if (typeof window !== 'undefined') {
        window.location.href = '/tenant-inactive';
      }
    }

    throw new ApiError(msg, res.status, data?.code, data);
  }

  return data as LoginResponse | TwoFactorRequiredResponse;
}

/**
 * Резолвит clientKey (и название компании) по кастомному домену тенанта (см. GET /tenants/by-domain) — используется
 * страницей логина, когда её открыли не с crm.lumiva.agency, чтобы не показывать клиенту поле
 * с его собственным company slug. Возвращает null, если домен не настроен/не активен — это
 * штатный случай (например для самого crm.lumiva.agency), а не ошибка.
 */
export async function resolveTenantByDomain(
  host: string,
): Promise<{ clientKey: string; companyName: string } | null> {
  try {
    const res = await fetch(`${API_BASE}/tenants/by-domain?host=${encodeURIComponent(host)}`);
    if (!res.ok) return null;
    const data = await res.json();
    if (!data?.clientKey) return null;
    return { clientKey: data.clientKey, companyName: data.companyName || '' };
  } catch {
    return null;
  }
}

/**
 * Сотрудник компании со своим доменом ключа обычно не знает: вместо ключа принимаем и адрес CRM
 * («crm.company.com», можно с https://).
 */
export async function resolveClientKey(input: string): Promise<string> {
  const value = input.trim();
  if (!value.includes('.')) return value;
  const host = value.replace(/^https?:\/\//i, '').replace(/[/:?#].*$/, '');
  return (await resolveTenantByDomain(host))?.clientKey ?? value;
}

export async function verifyTwoFactorLogin(payload: {
  challengeToken: string;
  code: string;
}): Promise<LoginResponse & { usedBackupCode?: boolean }> {
  const res = await fetch(`${API_BASE}/auth/verify-2fa`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  let data: any;
  try {
    data = await res.json();
  } catch {
    throw new ApiError(`2FA error: ${res.status}`, res.status);
  }
  if (!res.ok) {
    throw new ApiError(
      data?.message || `2FA error: ${res.status} ${res.statusText}`,
      res.status,
      data?.code,
      data,
    );
  }
  return data;
}

export interface SignupRequest {
  companyName: string;
  clientKey: string;
  email: string;
  password: string;
  phone?: string;
}

export interface SignupResponse {
  verificationRequired: boolean;
  clientKey: string;
  email: string;
  expiresAt?: string;
  message?: string;
}

export async function signup(payload: SignupRequest): Promise<SignupResponse> {
  const res = await fetch(`${API_BASE}/auth/signup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(
      data?.message || `Signup error: ${res.status} ${res.statusText}`,
      res.status,
      data?.code,
      data,
    );
  }
  return data as SignupResponse;
}

export async function verifySignupCode(payload: {
  clientKey: string;
  email: string;
  code: string;
}): Promise<LoginResponse> {
  const res = await fetch(`${API_BASE}/auth/verify-signup-code`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(
      data?.message || `Verify error: ${res.status} ${res.statusText}`,
      res.status,
      data?.code,
      data,
    );
  }
  return data as LoginResponse;
}

export async function resendSignupCode(payload: {
  clientKey: string;
  email: string;
}): Promise<{ ok: boolean; message?: string; expiresAt?: string }> {
  const res = await fetch(`${API_BASE}/auth/resend-signup-code`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(
      data?.message || `Resend error: ${res.status} ${res.statusText}`,
      res.status,
      data?.code,
      data,
    );
  }
  return data as { ok: boolean; message?: string; expiresAt?: string };
}

export async function requestPasswordReset(payload: {
  clientKey: string;
  email: string;
}): Promise<void> {
  const res = await fetch(`${API_BASE}/auth/request-reset`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    let msg: any;
    try {
      msg = await res.json();
    } catch {
      msg = null;
    }
    throw new Error(
      msg?.message || `Reset error: ${res.status} ${res.statusText}`,
    );
  }
}

export interface BillingCatalogPlan {
  code: 'standard' | 'professional' | 'enterprise' | 'ultimate';
  title: string;
  price: string;
  subtitle: string;
  description: string;
  features: string[];
  highlighted?: boolean;
  i18n?: {
    en?: {
      subtitle?: string;
      description?: string;
      features?: string[];
    };
    tr?: {
      subtitle?: string;
      description?: string;
      features?: string[];
    };
  };
}

export async function fetchBillingCatalog(): Promise<BillingCatalogPlan[]> {
  return request('/billing/catalog', { method: 'GET' });
}

export async function createCheckoutSession(payload: {
  plan: 'standard' | 'professional' | 'enterprise' | 'ultimate';
  period?: 'month' | 'year';
  successUrl: string;
  cancelUrl: string;
}): Promise<{ id: string; url: string | null; provider: 'stripe' | 'yookassa' | 'iyzico' | 'paddle' | 'wayforpay' | 'mono'; ref?: string }> {
  return request('/billing/checkout-session', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function createAiAddonCheckoutSession(payload: {
  kind: 'ai_prepaid' | 'storage_pack' | 'telephony_addon';
  successUrl: string;
  cancelUrl: string;
}): Promise<{ id: string; url: string | null }> {
  return request('/billing/checkout-ai-addon', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function confirmCheckoutSession(sessionId: string): Promise<{ ok: boolean }> {
  return request(`/billing/checkout-confirm?session_id=${encodeURIComponent(sessionId)}`, {
    method: 'GET',
  });
}

export async function confirmProviderCheckout(params: {
  provider: 'yookassa';
  ref: string;
}): Promise<{ ok: boolean }> {
  return request(
    `/billing/checkout-confirm?provider=${encodeURIComponent(params.provider)}&ref=${encodeURIComponent(params.ref)}`,
    { method: 'GET' },
  );
}

export async function createPortalSession(payload: { returnUrl: string }): Promise<{ url: string }> {
  return request('/billing/portal-session', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchBillingPlanFeatures(): Promise<
  Record<'standard' | 'professional' | 'enterprise' | 'ultimate', string[]>
> {
  return request('/billing/plan-features', { method: 'GET' });
}

// ---------- ОБЩИЙ API-ВРАППЕР ----------

/** Собирает query-string из плоского объекта (массивы → повторяющиеся ключи). */
function appendQueryToPath(path: string, params?: object): string {
  if (!params) return path;
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(params as Record<string, unknown>)) {
    if (value === undefined || value === null) continue;
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item === undefined || item === null) continue;
        sp.append(key, String(item));
      }
    } else {
      sp.set(key, String(value));
    }
  }
  const qs = sp.toString();
  if (!qs) return path;
  const joiner = path.includes('?') ? '&' : '?';
  return `${path}${joiner}${qs}`;
}

export type ApiGetParams = object;

export const api = {
  get: <T>(
    path: string,
    options?: { params?: ApiGetParams } & Pick<ApiRequestInit, 'skipUnauthorizedRedirect'>,
  ) => {
    const { params, skipUnauthorizedRedirect, ...rest } = options || {};
    return request<T>(appendQueryToPath(path, params), {
      ...rest,
      ...(skipUnauthorizedRedirect ? { skipUnauthorizedRedirect: true } : {}),
    });
  },

  post: <T>(
    path: string,
    body?: any,
    init?: ApiRequestInit & { timeout?: number },
  ) => {
    if (!init?.timeout) {
      return request<T>(path, {
        method: 'POST',
        body: body !== undefined ? JSON.stringify(body) : undefined,
        ...init,
      });
    }
    const { timeout, ...rest } = init;
    const timeoutSignal =
      typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal
        ? (AbortSignal as typeof AbortSignal & { timeout(ms: number): AbortSignal }).timeout(
            timeout,
          )
        : undefined;
    return request<T>(path, {
      method: 'POST',
      body: body !== undefined ? JSON.stringify(body) : undefined,
      ...rest,
      signal: rest.signal ?? timeoutSignal,
    });
  },

  /** multipart/form-data (не задавать Content-Type вручную) */
  postForm: <T>(path: string, formData: FormData) =>
    request<T>(path, {
      method: 'POST',
      body: formData,
    }),

  patch: <T>(path: string, body?: any) =>
    request<T>(path, {
      method: 'PATCH',
      body: body ? JSON.stringify(body) : undefined,
    }),

  put: <T>(path: string, body?: any) =>
    request<T>(path, {
      method: 'PUT',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),

  // было: del
  del: <T>(path: string) =>
    request<T>(path, {
      method: 'DELETE',
    }),

  // ✅ добавили нормальное имя (как ты уже используешь в коде)
  delete: <T>(path: string) =>
    request<T>(path, {
      method: 'DELETE',
    }),
};

/* ── Места пользователей сверх тарифа (2026-11-22) ── */
export interface UserSeatsInfo {
  included: number;
  extraActive: number;
  extraUntil: string | null;
  limit: number;
  used: number;
  priceMonthEur: number;
  priceMonthEurYearly: number;
}
export async function fetchUserSeats(): Promise<UserSeatsInfo> {
  return request('/billing/user-seats', { method: 'GET' });
}
export async function checkoutUserSeats(payload: { extraSeats: number; period: 'month' | 'year' }): Promise<{ url: string | null; provider: string }> {
  const origin = window.location.origin;
  return request('/billing/checkout-user-seats', {
    method: 'POST',
    body: JSON.stringify({
      ...payload,
      successUrl: `${origin}/staff?seatspaid=1&session_id={CHECKOUT_SESSION_ID}`,
      cancelUrl: `${origin}/staff`,
    }),
  });
}
export interface BillingProviderInfo {
  provider: string;
  chargeCurrency: 'EUR' | 'UAH' | 'RUB' | 'TRY';
  eurRate: number | null;
  hasCardPortal: boolean;
}
export async function fetchBillingProviderInfo(): Promise<BillingProviderInfo> {
  return request('/billing/provider-info', { method: 'GET' });
}

/** Запрос на подключение платного модуля «по запросу» → заявка в pl1 «Запросы». */
export async function requestModule(componentKey: string): Promise<{ ok: boolean }> {
  return request('/module-requests', { method: 'POST', body: JSON.stringify({ componentKey }) });
}

// ───────── Подписка по финмодели (2026-11-22): прайс, позиции, разовые покупки, автосписание ─────────

export type SubscriptionItemKey =
  | 'user_seat' | 'ai_copilot' | 'ai_employee' | 'ai_department' | 'ai_office'
  | 'client_accounts' | 'bookings' | 'pms' | 'reviews' | 'smm' | 'prospecting' | 'telephony';
export type OneOffKey = 'pack_employee_dialogs' | 'pack_department_tasks' | 'pack_office_tasks' | 'setup_ai_department' | 'setup_ai_office' | 'implementation';
export type TenantAccessState = 'trial' | 'active' | 'grace' | 'read_only' | 'blocked';

export interface PricingCatalog {
  yearlyDiscountPct: number;
  trialDays: number;
  trialMaxUsers: number;
  graceDays: number;
  plans: Array<{ code: 'standard' | 'professional' | 'enterprise' | 'ultimate'; monthEur: number; includedUsers: number; extraUserMonthEur: number; includedAiEmployees: number; onRequest?: boolean }>;
  items: Array<{
    key: SubscriptionItemKey; group: 'ai' | 'module' | 'addon'; title: string; unit: 'item' | 'user' | 'room' | 'object';
    monthEur: number; minMonthEur: number | null; includedIn: string[]; single: boolean; maxQty: number;
    limit: { unit: string; perQty: number } | null; components: string[];
  }>;
  oneOff: Array<{ key: OneOffKey; title: string; eur: number; byPlan: Record<string, number> | null; pack: { unit: string; units: number } | null }>;
}

export interface QuoteLine { key: string; kind: 'plan' | 'item'; title: string; qty: number; unit: string; monthEur: number; periodEur: number; source: 'paid' | 'gift' | 'included' }
export interface BillingQuote {
  plan: string; period: 'month' | 'year'; months: number; lines: QuoteLine[];
  subtotalEur: number; discountPct: number; discountEur: number; totalEur: number; totalMonthEur: number;
  upgradeHint: { plan: string; monthEur: number; currentMonthEur: number } | null;
}

export interface BillingOverview {
  state: TenantAccessState;
  plan: string;
  period: 'month' | 'year';
  activeUntil: string | null;
  trialEndsAt: string | null;
  users: number;
  quote: BillingQuote | null;
  items: Array<{ id: string; itemKey: SubscriptionItemKey; source: 'paid' | 'gift'; quantity: number; nextQuantity: number | null; title: string }>;
  usage: Record<'employee_dialog' | 'office_task' | 'copilot_request', { used: number; limit: number }>;
  discount: { pct: number; until: string | null; note: string | null } | null;
  autopay: { available: boolean; enabled: boolean; cardMask: string | null };
  provider: string;
  invoices: Array<{
    id: string; number: number; kind: string; period: string | null; lines: Array<{ key: string; title: string; qty: number; periodEur: number; source?: string }>;
    subtotalEurCents: number; discountEurCents: number; totalEurCents: number; chargedMinor: number | null; currency: string | null;
    provider: string; autopay: boolean; status: string; periodFrom: string | null; periodTo: string | null; createdAt: string; paidAt: string | null;
    dueAt?: string | null; months?: number | null; graceUntil?: string | null;
  }>;
  bank: BankInvoiceInfo;
  catalog: PricingCatalog;
}

/** Оплата по счёту для компаний (банковский перевод на счёт ФОП). */
export interface BankBuyer { name: string; taxId?: string; vatId?: string; address?: string; country: string; email?: string }
export interface BankInvoiceInfo { currencies: Array<'UAH' | 'EUR'>; months: number[]; requisites: BankBuyer | null }

export async function createBankInvoice(payload: { plan: string; months: number; currency?: 'UAH' | 'EUR'; buyer: BankBuyer }): Promise<{ id: string; number: number; no: string; total: number; currency: string; dueAt: string }> {
  return request('/billing/bank-invoices', { method: 'POST', body: JSON.stringify(payload) });
}

export async function cancelBankInvoice(id: string): Promise<{ ok: boolean }> {
  return request(`/billing/bank-invoices/${id}/cancel`, { method: 'POST' });
}

/** Скачать PDF счёта или акта (с токеном — ссылкой открыть нельзя). */
export async function downloadBankInvoicePdf(id: string, kind: 'invoice' | 'act', filename: string): Promise<void> {
  const token = getAccessToken();
  const res = await fetch(`${API_BASE}/billing/bank-invoices/${id}/pdf?kind=${kind}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) throw new Error(`PDF ${res.status}`);
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export async function fetchPricing(lang?: string): Promise<PricingCatalog> {
  return request(`/billing/pricing${lang ? `?lang=${encodeURIComponent(lang)}` : ''}`, { method: 'GET', skipUnauthorizedRedirect: true } as any);
}

export async function fetchBillingOverview(): Promise<BillingOverview> {
  return request('/billing/overview', { method: 'GET' });
}

export async function fetchBillingAccess(): Promise<{ state: TenantAccessState; activeUntil: string | null; trialEndsAt: string | null }> {
  return request('/billing/access', { method: 'GET' });
}

export async function previewBillingItem(key: SubscriptionItemKey, qty: number): Promise<{ current: number; target: number; payNowEur: number; scheduled: boolean; unit: string }> {
  return request(`/billing/items/${key}/preview?qty=${qty}`, { method: 'GET' });
}

export async function changeBillingItem(payload: { key: SubscriptionItemKey; qty: number; successUrl: string; cancelUrl: string }): Promise<{ applied: boolean; scheduled?: boolean; effectiveAt?: string; url: string | null; payNowEur?: number }> {
  return request('/billing/items', { method: 'POST', body: JSON.stringify(payload) });
}

export async function enableIncludedBillingItem(key: SubscriptionItemKey): Promise<{ applied: boolean; components: string[] }> {
  return request(`/billing/items/${key}/enable-included`, { method: 'POST' });
}

export async function buyBillingOneOff(payload: { key: OneOffKey; successUrl: string; cancelUrl: string }): Promise<{ url: string | null; eur: number }> {
  return request('/billing/one-off', { method: 'POST', body: JSON.stringify(payload) });
}

export async function setBillingAutopay(payload: { enabled: boolean; forgetCard?: boolean }): Promise<{ ok: boolean }> {
  return request('/billing/autopay', { method: 'POST', body: JSON.stringify(payload) });
}
