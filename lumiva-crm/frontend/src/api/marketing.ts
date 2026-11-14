import { api } from './client';

export type MarketingTrafficProviderBreakdown = {
  dataSource: string;
  rowCount: number;
  sessions: number;
  clicks: number;
  leads: number;
  revenue: number;
  impressions: number;
  cost: number;
  /** Конверсии / их ценность по данным рекламных площадок (Google Ads, Meta). */
  conversions?: number;
  conversionValue?: number;
  /** Ценность корзин Google Ads — потенциальная выручка, в conversionValue не входит. */
  cartValue?: number;
  currency: string;
};

export type MarketingTrafficStats = {
  from: string | null;
  to: string | null;
  currency: string;
  totalSessions: number;
  totalLeads: number;
  totalRevenue: number;
  totalClicks: number;
  totalImpressions: number;
  totalCost: number;
  totalConversions?: number;
  totalConversionValue?: number;
  totalRows: number;
  dataSources: string[];
  /** Подписи к кодам источников (если пришли с API). */
  dataSourceLabels?: Record<string, string>;
  /** integrationId → название подключения (разбивка Meta Ads по рекламным кабинетам). */
  integrationLabels?: Record<string, string>;
  /** Уникальные валюты по строкам отчёта. */
  currenciesPresent?: string[];
  providerBreakdown: MarketingTrafficProviderBreakdown[];
  items: Array<{
    dataSource: string | null;
    /** Подключение-источник строки (сейчас только Meta Ads); null — без разбивки. */
    integrationId?: string | null;
    source: string | null;
    medium: string | null;
    campaign: string | null;
    sessions: number;
    clicks: number;
    leads: number;
    revenue: number;
    impressions: number;
    cost: number;
    conversions?: number;
    conversionValue?: number;
    cartValue?: number;
    /** Валюта строки (если известна). */
    currency?: string;
  }>;
};

function num(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function aggregateItemsToProviderBreakdown(
  items: MarketingTrafficStats['items'],
  currency: string,
): MarketingTrafficProviderBreakdown[] {
  if (!items.length) return [];
  const m = new Map<string, MarketingTrafficProviderBreakdown>();
  for (const it of items) {
    const dsRaw = it.dataSource?.trim();
    const ds = dsRaw && dsRaw !== '' ? dsRaw : 'unknown';
    const p =
      m.get(ds) ??
      ({
        dataSource: ds,
        rowCount: 0,
        sessions: 0,
        clicks: 0,
        leads: 0,
        revenue: 0,
        impressions: 0,
        cost: 0,
        currency,
      } satisfies MarketingTrafficProviderBreakdown);
    p.rowCount += 1;
    p.sessions += it.sessions || 0;
    p.clicks += it.clicks || 0;
    p.leads += it.leads || 0;
    p.revenue += it.revenue || 0;
    p.impressions += it.impressions || 0;
    p.cost += it.cost || 0;
    m.set(ds, p);
  }
  return [...m.values()].sort((a, b) => a.dataSource.localeCompare(b.dataSource));
}

/**
 * Шлюзы часто отдают цепочки вроде `{ data: { data: { items, providerBreakdown } } }`
 * или `{ body: { result: { ... } } }` — проходим по известным полям, пока не найдём полезную форму.
 */
function parseJsonIfString(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw;
  try {
    const once = JSON.parse(raw) as unknown;
    if (typeof once === 'string') {
      try {
        return JSON.parse(once) as unknown;
      } catch {
        return once;
      }
    }
    return once;
  } catch {
    return raw;
  }
}

/** Следующий слой обёртки (data/payload/…); строки пробуем как JSON. */
function pickNestedEnvelope(o: Record<string, unknown>): unknown {
  for (const key of [
    'data',
    'payload',
    'result',
    'body',
    'response',
    'json',
    'value',
  ]) {
    const v = parseJsonIfString(o[key]);
    if (v && typeof v === 'object' && !Array.isArray(v)) return v;
  }
  return undefined;
}

/** GET /marketing/integrations может прийти как массив или как { data: [...] } (прокси). */
function deepUnwrapToArray(raw: unknown): unknown[] {
  let cur: unknown = parseJsonIfString(raw);
  for (let depth = 0; depth < 14; depth++) {
    cur = parseJsonIfString(cur);
    if (Array.isArray(cur)) return cur;
    if (!cur || typeof cur !== 'object') return [];
    const o = cur as Record<string, unknown>;
    const asList = o.items ?? o.integrations ?? o.rows ?? o.results ?? o.list;
    if (Array.isArray(asList)) return asList;
    const nested = pickNestedEnvelope(o);
    if (nested === undefined) return [];
    cur = nested;
  }
  return [];
}

function unwrapTrafficPayload(raw: unknown): Record<string, unknown> {
  let cur: unknown = parseJsonIfString(raw);
  for (let depth = 0; depth < 14; depth++) {
    cur = parseJsonIfString(cur);
    if (!cur || typeof cur !== 'object' || Array.isArray(cur)) return {};
    const o = cur as Record<string, unknown>;
    const looksLikeTraffic =
      Array.isArray(o.items) ||
      Array.isArray(o.providerBreakdown) ||
      Array.isArray(o.provider_breakdown) ||
      o.totalRows != null ||
      o.total_rows != null ||
      o.totalSessions != null ||
      o.total_sessions != null;
    if (looksLikeTraffic) return o;
    const named = o.traffic ?? o.stats ?? o.report ?? o.channelStats ?? o.channelsStats;
    if (named && typeof named === 'object' && !Array.isArray(named)) {
      cur = named;
      continue;
    }
    const nested = pickNestedEnvelope(o);
    if (nested === undefined) return o;
    cur = nested;
  }
  return cur && typeof cur === 'object' && !Array.isArray(cur)
    ? (cur as Record<string, unknown>)
    : {};
}

/** Шлюз / старые клиенты могут отдавать snake_case — приводим к одному виду. */
export function normalizeMarketingTrafficStats(raw: unknown): MarketingTrafficStats {
  const r = unwrapTrafficPayload(raw);
  const pick = <T>(camel: string, snake: string): T | undefined =>
    (r[camel] ?? r[snake]) as T | undefined;

  let currency = String(r.currency ?? 'EUR').slice(0, 8) || 'EUR';

  const itemsRaw = pick<unknown[]>('items', 'items');
  const items: MarketingTrafficStats['items'] = [];
  if (Array.isArray(itemsRaw)) {
    for (const x of itemsRaw) {
      const o = x && typeof x === 'object' ? (x as Record<string, unknown>) : {};
      const dsRaw = o.dataSource ?? o.data_source;
      const rowCurrency =
        o.currency != null && String(o.currency).trim() !== ''
          ? String(o.currency).slice(0, 8)
          : currency;
      items.push({
        dataSource: dsRaw != null && String(dsRaw).trim() !== '' ? String(dsRaw) : null,
        integrationId:
          o.integrationId != null && String(o.integrationId).trim() !== ''
            ? String(o.integrationId)
            : null,
        source: o.source != null ? String(o.source) : null,
        medium: o.medium != null ? String(o.medium) : null,
        campaign: o.campaign != null ? String(o.campaign) : null,
        sessions: num(o.sessions),
        clicks: num(o.clicks),
        leads: num(o.leads),
        revenue: num(o.revenue),
        impressions: num(o.impressions),
        cost: num(o.cost),
        conversions: num(o.conversions),
        conversionValue: num(o.conversionValue ?? o.conversion_value),
        cartValue: num(o.cartValue ?? o.cart_value),
        currency: rowCurrency,
      });
    }
  }

  const dsRaw = pick<unknown[]>('dataSources', 'data_sources');
  const dataSources = Array.isArray(dsRaw) ? dsRaw.map((x) => String(x)) : [];

  const pbRaw = pick<unknown[]>('providerBreakdown', 'provider_breakdown');
  let providerBreakdown: MarketingTrafficProviderBreakdown[] = [];
  if (Array.isArray(pbRaw)) {
    providerBreakdown = pbRaw.map((x) => {
      const o = x && typeof x === 'object' ? (x as Record<string, unknown>) : {};
      const ds = String(o.dataSource ?? o.data_source ?? 'unknown');
      const rowCurrency = String(o.currency ?? currency).slice(0, 8) || currency;
      return {
        dataSource: ds,
        rowCount: num(o.rowCount ?? o.row_count),
        sessions: num(o.sessions),
        clicks: num(o.clicks),
        leads: num(o.leads),
        revenue: num(o.revenue),
        impressions: num(o.impressions),
        cost: num(o.cost),
        conversions: num(o.conversions),
        conversionValue: num(o.conversionValue ?? o.conversion_value),
        cartValue: num(o.cartValue ?? o.cart_value),
        currency: rowCurrency,
      };
    });
  }

  if (!providerBreakdown.length) {
    providerBreakdown = aggregateItemsToProviderBreakdown(items, currency);
  }

  let totalRows = num(pick('totalRows', 'total_rows'));
  if (!totalRows && providerBreakdown.length) {
    totalRows = providerBreakdown.reduce((s, p) => s + p.rowCount, 0);
  }

  const dslRaw = pick<Record<string, unknown>>('dataSourceLabels', 'data_source_labels');
  const dataSourceLabels =
    dslRaw && typeof dslRaw === 'object' && !Array.isArray(dslRaw)
      ? Object.fromEntries(
          Object.entries(dslRaw).map(([k, v]) => [k, String(v ?? '')]),
        )
      : undefined;

  const ilRaw = pick<Record<string, unknown>>('integrationLabels', 'integration_labels');
  const integrationLabels =
    ilRaw && typeof ilRaw === 'object' && !Array.isArray(ilRaw)
      ? Object.fromEntries(Object.entries(ilRaw).map(([k, v]) => [k, String(v ?? '')]))
      : undefined;

  const currRaw = pick<unknown[]>('currenciesPresent', 'currencies_present');
  const currenciesPresent = Array.isArray(currRaw)
    ? currRaw.map((x) => String(x).slice(0, 8)).filter(Boolean)
    : Array.from(new Set(items.map((i) => i.currency).filter(Boolean))) as string[];

  return {
    from: (pick('from', 'from') as string | null | undefined) ?? null,
    to: (pick('to', 'to') as string | null | undefined) ?? null,
    currency,
    totalSessions: num(pick('totalSessions', 'total_sessions')),
    totalLeads: num(pick('totalLeads', 'total_leads')),
    totalRevenue: num(pick('totalRevenue', 'total_revenue')),
    totalClicks: num(pick('totalClicks', 'total_clicks')),
    totalImpressions: num(pick('totalImpressions', 'total_impressions')),
    totalCost: num(pick('totalCost', 'total_cost')),
    totalConversions: num(pick('totalConversions', 'total_conversions')),
    totalConversionValue: num(pick('totalConversionValue', 'total_conversion_value')),
    totalRows,
    dataSources,
    dataSourceLabels,
    integrationLabels,
    currenciesPresent,
    providerBreakdown,
    items,
  };
}

export async function fetchMarketingTraffic(params?: {
  from?: string;
  to?: string;
  dataSource?: string;
  itemsLimit?: number;
}): Promise<MarketingTrafficStats> {
  const qs = params
    ? `?${new URLSearchParams({
        ...(params.from ? { from: params.from } : {}),
        ...(params.to ? { to: params.to } : {}),
        ...(params.dataSource ? { dataSource: params.dataSource } : {}),
        ...(params.itemsLimit != null
          ? { itemsLimit: String(params.itemsLimit) }
          : {}),
      }).toString()}`
    : '';
  const raw = await api.get<unknown>(`/marketing/traffic${qs}`);
  return normalizeMarketingTrafficStats(raw);
}

export type MarketingTrafficDailyPoint = {
  date: string;
  sessions: number;
  clicks: number;
  leads: number;
  revenue: number;
  cost: number;
  impressions: number;
};

export type MarketingTrafficCountryRow = {
  country: string | null;
  sessions: number;
  clicks: number;
  impressions: number;
  cost?: number;
  currency?: string;
};

/** Страна × кабинет × кампания — раскрытие строки страны в окне канала. */
export type MarketingTrafficCountryDetail = MarketingTrafficCountryRow & {
  integrationId: string | null;
  source?: string | null;
  medium?: string | null;
  campaign: string | null;
  leads?: number;
  revenue?: number;
};

function appendMarketingTrafficQuery(
  p: URLSearchParams,
  params: {
    from?: string;
    to?: string;
    dataSource?: string;
    onlyUnattributed?: boolean;
    integrationId?: string;
    q?: string;
    country?: string;
  },
) {
  if (params.from) p.set('from', params.from);
  if (params.to) p.set('to', params.to);
  if (params.onlyUnattributed) p.set('onlyUnattributed', '1');
  else if (params.dataSource) p.set('dataSource', params.dataSource);
  if (params.integrationId) p.set('integrationId', params.integrationId);
  if (params.q) p.set('q', params.q);
  if (params.country) p.set('country', params.country);
}

/** GET /marketing/traffic/daily — дневной ряд для графиков в модалке канала. */
export async function fetchMarketingTrafficDaily(params: {
  from?: string;
  to?: string;
  dataSource?: string;
  onlyUnattributed?: boolean;
  integrationId?: string;
  q?: string;
  country?: string;
}): Promise<{ series: MarketingTrafficDailyPoint[] }> {
  const p = new URLSearchParams();
  appendMarketingTrafficQuery(p, params);
  const qs = p.toString();
  return api.get<{ series: MarketingTrafficDailyPoint[] }>(
    `/marketing/traffic/daily${qs ? `?${qs}` : ''}`,
  );
}

export type Ga4HostAlert = {
  type: 'revenue_stopped' | 'purchases_without_value' | 'no_revenue';
  dataSource: string;
  host: string | null;
  lastRevenueDate?: string;
  daysSince?: number;
  sessionsSince?: number;
  purchases?: number;
  sessions?: number;
};

export type Ga4HostBreakdown = {
  items: Array<{ dataSource: string; host: string; sessions: number; purchases: number; revenue: number; currency: string }>;
  alerts: Ga4HostAlert[];
  dataSourceLabels: Record<string, string>;
};

/** GET /marketing/traffic/ga4-hosts — GA4 по доменам (модули бронирования) + сигналы об обрыве выручки. */
export async function fetchGa4HostBreakdown(params: { from?: string; to?: string }): Promise<Ga4HostBreakdown> {
  const p = new URLSearchParams();
  if (params.from) p.set('from', params.from);
  if (params.to) p.set('to', params.to);
  const qs = p.toString();
  return api.get<Ga4HostBreakdown>(`/marketing/traffic/ga4-hosts${qs ? `?${qs}` : ''}`);
}

/** GET /marketing/traffic/by-country — агрегат по странам для карты / таблицы. */
export async function fetchMarketingTrafficByCountry(params: {
  from?: string;
  to?: string;
  dataSource?: string;
  onlyUnattributed?: boolean;
  integrationId?: string;
  q?: string;
  country?: string;
}): Promise<{ rows: MarketingTrafficCountryRow[]; details?: MarketingTrafficCountryDetail[] }> {
  const p = new URLSearchParams();
  appendMarketingTrafficQuery(p, params);
  const qs = p.toString();
  return api.get<{ rows: MarketingTrafficCountryRow[]; details?: MarketingTrafficCountryDetail[] }>(
    `/marketing/traffic/by-country${qs ? `?${qs}` : ''}`,
  );
}

export type MarketingFxRatesResponse = {
  display: string;
  asOf: string;
  source: string;
  /** amount_in_display = amount_in_src * multiplyToDisplay[src] */
  multiplyToDisplay: Record<string, number>;
  /** Все валюты, доступные как валюта отчёта в текущем ответе Frankfurter/ECB. */
  availableDisplayCurrencies: string[];
};

/** GET /marketing/fx-rates — курсы для пересчёта валют в маркетинге (Frankfurter, полный набор ECB). */
export async function fetchMarketingFxRates(
  displayRaw: string,
  opts?: { force?: boolean },
): Promise<MarketingFxRatesResponse> {
  const d = (displayRaw || 'EUR').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
  const display = /^[A-Z]{3}$/.test(d) ? d : 'EUR';
  const p = new URLSearchParams({ display });
  if (opts?.force) p.set('force', '1');
  return api.get<MarketingFxRatesResponse>(`/marketing/fx-rates?${p}`);
}

export interface MarketingUtmTemplate {
  id: string;
  tenantId: string;
  name: string;
  baseUrl: string | null;
  channelType: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmContent: string | null;
  utmTerm: string | null;
  meta: unknown;
  createdAt: string;
  updatedAt: string;
}

export async function fetchUtmTemplates(): Promise<MarketingUtmTemplate[]> {
  return api.get<MarketingUtmTemplate[]>('/marketing/utm-templates');
}

export async function createUtmTemplate(payload: {
  name: string;
  baseUrl?: string;
  channelType?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
}): Promise<MarketingUtmTemplate> {
  return api.post<MarketingUtmTemplate>('/marketing/utm-templates', payload);
}

export async function updateUtmTemplate(
  id: string,
  payload: {
    name?: string;
    baseUrl?: string;
    channelType?: string;
    utmSource?: string;
    utmMedium?: string;
    utmCampaign?: string;
    utmContent?: string;
    utmTerm?: string;
  },
): Promise<MarketingUtmTemplate> {
  return api.patch<MarketingUtmTemplate>(`/marketing/utm-templates/${id}`, payload);
}

export async function deleteUtmTemplate(id: string): Promise<void> {
  await api.delete(`/marketing/utm-templates/${id}`);
}

export type SegmentTrafficPreset = {
  dataSource: string;
  source: string | null;
  medium: string | null;
  campaign: string;
};

export type LeadSegmentFilters = {
  statuses?: string[];
  sources?: string[];
  countries?: string[];
  managers?: string[];
  createdFrom?: string;
  createdTo?: string;
  /** Кампании из marketing_traffic (синк Google Ads / Meta Ads) */
  trafficPresets?: SegmentTrafficPreset[];
};

export interface MarketingSegment {
  id: string;
  entityType: string;
  name: string;
  description: string | null;
  leadStatuses: string[] | null;
  source: string | null;
  country: string | null;
  manager: string | null;
  createdFrom: string | null;
  createdTo: string | null;
  trafficPresets?: SegmentTrafficPreset[] | null;
  lastMatchedCount: number;
  lastRunAt: string | null;
  createdAt: string;
}

export type AdsTrafficPresetRow = {
  key: string;
  label: string;
  dataSource: string;
  source: string | null;
  medium: string | null;
  campaign: string;
  totalClicks: number;
  totalImpressions: number;
  lastDate: string | null;
};

export async function fetchAdsTrafficPresets(): Promise<AdsTrafficPresetRow[]> {
  return api.get<AdsTrafficPresetRow[]>('/marketing/segments/ads-presets');
}

export async function fetchSegments(): Promise<MarketingSegment[]> {
  return api.get<MarketingSegment[]>('/marketing/segments');
}

export async function fetchSegmentById(id: string): Promise<MarketingSegment> {
  return api.get<MarketingSegment>(`/marketing/segments/${id}`);
}

export async function createSegment(payload: {
  entityType: string;
  name: string;
  description?: string;
  filters?: LeadSegmentFilters;
}): Promise<MarketingSegment> {
  return api.post<MarketingSegment>('/marketing/segments', payload);
}

export async function runSegment(id: string): Promise<unknown[]> {
  return api.post<unknown[]>(`/marketing/segments/${id}/run`, {});
}

export type MarketingIntegrationRow = {
  id: string;
  tenantId: string;
  provider: string;
  kind: string;
  name: string;
  isActive: boolean;
  primaryId: string | null;
  settings: Record<string, unknown> | null;
  /** Состояние последней синхронизации (cron, кнопка, ИИ) */
  lastSyncAt?: string | null;
  lastSyncStatus?: 'never' | 'ok' | 'error' | string;
  lastError?: string | null;
  lastSyncRows?: number | null;
  failingSince?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type IntegrationHealthStatus = 'ok' | 'error' | 'stale' | 'never' | 'expiring' | 'expired';

export type IntegrationHealthItem = {
  source: 'marketing' | 'connection' | 'telegram' | 'instagram';
  id: string;
  name: string;
  provider: string;
  status: IntegrationHealthStatus;
  lastSyncAt: string | null;
  lastError: string | null;
  since: string | null;
  tokenExpiresAt: string | null;
  link: string;
};

export async function fetchIntegrationHealth(): Promise<{ items: IntegrationHealthItem[]; problems: number }> {
  const raw = await api.get<{ items?: IntegrationHealthItem[]; problems?: number }>('/marketing/integration-health');
  const items = Array.isArray(raw?.items) ? raw.items : [];
  return { items, problems: typeof raw?.problems === 'number' ? raw.problems : 0 };
}

/** Статус для бейджа по строке маркетинговой интеграции — та же логика, что IntegrationHealthService.marketingStatus. */
export function marketingRowHealth(row: MarketingIntegrationRow, now = Date.now()): IntegrationHealthStatus {
  const expRaw = row.settings?.tokenExpiresAt;
  const exp = typeof expRaw === 'string' ? Date.parse(expRaw) : NaN;
  if (Number.isFinite(exp) && exp <= now) return 'expired';
  if (row.lastSyncStatus === 'error') return 'error';
  if (!row.lastSyncAt) return 'never';
  if (now - Date.parse(row.lastSyncAt) > 48 * 3600e3) return 'stale';
  if (Number.isFinite(exp) && exp - now <= 7 * 864e5) return 'expiring';
  return 'ok';
}

export async function fetchMarketingIntegrations(): Promise<
  MarketingIntegrationRow[]
> {
  const raw = await api.get<unknown>('/marketing/integrations');
  const rows = deepUnwrapToArray(raw);
  return rows as MarketingIntegrationRow[];
}

export type MarketingIntegrationSetupHints = {
  googleAds: {
    platformGoogleOAuth: boolean;
    platformDeveloperToken: boolean;
    oauthWizardAvailable: boolean;
  };
  googleAnalyticsGa4: {
    oauthWizardAvailable: boolean;
  };
  metaAds: {
    platformMetaOAuth: boolean;
  };
};

function parseMarketingIntegrationSetupHints(raw: unknown): MarketingIntegrationSetupHints {
  const fallback: MarketingIntegrationSetupHints = {
    googleAds: {
      platformGoogleOAuth: false,
      platformDeveloperToken: false,
      oauthWizardAvailable: false,
    },
    googleAnalyticsGa4: { oauthWizardAvailable: false },
    metaAds: { platformMetaOAuth: false },
  };
  let cur: unknown = raw;
  for (let depth = 0; depth < 10; depth++) {
    if (!cur || typeof cur !== 'object' || Array.isArray(cur)) return fallback;
    const o = cur as Record<string, unknown>;
    const g = o.googleAds;
    const m = o.metaAds;
    const g4 = o.googleAnalyticsGa4;
    if (g && typeof g === 'object' && !Array.isArray(g)) {
      const ga = g as Record<string, unknown>;
      const ma =
        m && typeof m === 'object' && !Array.isArray(m) ? (m as Record<string, unknown>) : {};
      const g4o =
        g4 && typeof g4 === 'object' && !Array.isArray(g4) ? (g4 as Record<string, unknown>) : {};
      return {
        googleAds: {
          platformGoogleOAuth: Boolean(ga.platformGoogleOAuth),
          platformDeveloperToken: Boolean(ga.platformDeveloperToken),
          oauthWizardAvailable: Boolean(ga.oauthWizardAvailable),
        },
        googleAnalyticsGa4: {
          oauthWizardAvailable: Boolean(g4o.oauthWizardAvailable),
        },
        metaAds: {
          platformMetaOAuth: Boolean(ma.platformMetaOAuth),
        },
      };
    }
    const nested = pickNestedEnvelope(o);
    if (nested === undefined) return fallback;
    cur = nested;
  }
  return fallback;
}

export async function fetchMarketingIntegrationSetupHints(): Promise<MarketingIntegrationSetupHints> {
  const raw = await api.get<unknown>('/marketing/integrations/setup-hints');
  return parseMarketingIntegrationSetupHints(raw);
}

export type GoogleAdsMarketingOAuthStartBody =
  | {
      intent: 'create';
      redirectPath?: string;
      name: string;
      primaryId: string;
      currency?: string;
      loginCustomerId?: string;
      source?: string;
      medium?: string;
      googleAdsAccountMode?: 'customer' | 'mcc_managed';
    }
  | {
      intent: 'reconnect';
      redirectPath?: string;
      integrationId: string;
    };

export async function startGoogleAdsMarketingOAuth(
  body: GoogleAdsMarketingOAuthStartBody,
): Promise<{ url: string }> {
  return api.post<{ url: string }>('/marketing/integrations/google-ads/oauth/start', body);
}

export type Ga4MarketingOAuthStartBody =
  | {
      intent: 'create';
      redirectPath?: string;
      name: string;
      primaryId: string;
      currency?: string;
    }
  | {
      intent: 'reconnect';
      redirectPath?: string;
      integrationId: string;
    };

export async function startGa4MarketingOAuth(
  body: Ga4MarketingOAuthStartBody,
): Promise<{ url: string }> {
  return api.post<{ url: string }>('/marketing/integrations/ga4/oauth/start', body);
}

export type MarketingIntegrationSyncResult = {
  ok: boolean;
  /** Сколько строк записано в marketing_traffic за этот прогон (0 = API без строк или пустой период). */
  rowsSaved: number;
  /** Синк не уложился в ожидание — продолжается на сервере в фоне. */
  background?: boolean;
};

function readRowsSavedFromObject(o: Record<string, unknown>): number | undefined {
  const candidates = [
    o.rowsSaved,
    o.rows_saved,
    o.syncedRows,
    o.synced_rows,
    o.saved,
    o.inserted,
  ];
  for (const c of candidates) {
    if (typeof c === 'number' && Number.isFinite(c)) return c;
    if (c != null && c !== '' && Number.isFinite(Number(c))) return Number(c);
  }
  const text = [o.message, o.syncSummary].find((x) => typeof x === 'string') as
    | string
    | undefined;
  if (text) {
    const m =
      text.match(/строк[а-яё]*\s*:\s*(\d+)/i) ||
      text.match(/rows?\s*:\s*(\d+)/i) ||
      text.match(/:\s*(\d+)\s*$/);
    if (m?.[1] && Number.isFinite(Number(m[1]))) return Number(m[1]);
  }
  return undefined;
}

function unwrapIntegrationSyncPayload(raw: unknown): Record<string, unknown> {
  let cur: unknown = parseJsonIfString(raw);
  for (let depth = 0; depth < 14; depth++) {
    cur = parseJsonIfString(cur);
    if (!cur || typeof cur !== 'object' || Array.isArray(cur)) return {};
    const o = cur as Record<string, unknown>;
    const found = readRowsSavedFromObject(o);
    if (found !== undefined) {
      return { ...o, rowsSaved: found };
    }
    const nested = pickNestedEnvelope(o);
    if (nested === undefined) return o;
    cur = nested;
  }
  return {};
}

export async function syncMarketingIntegration(
  id: string,
): Promise<MarketingIntegrationSyncResult> {
  const raw = await api.post<unknown>(`/marketing/integrations/${id}/sync`, {});
  const o = unwrapIntegrationSyncPayload(raw);
  const parsed = readRowsSavedFromObject(o);
  const n = parsed !== undefined && Number.isFinite(parsed) ? parsed : 0;
  return { ok: o.ok !== false, rowsSaved: n, background: o.background === true };
}

export type GoogleAdsManagedCustomersResponse = {
  mode: string;
  managerId: string;
  loginCustomerId: string;
  customers: Array<{ customerId: string; descriptiveName: string | null }>;
};

export async function fetchGoogleAdsManagedCustomers(
  integrationId: string,
): Promise<GoogleAdsManagedCustomersResponse> {
  return api.get<GoogleAdsManagedCustomersResponse>(
    `/marketing/integrations/${integrationId}/google-ads/managed-customers`,
  );
}

export type CreateMarketingIntegrationBody = {
  provider: string;
  kind?: string;
  name: string;
  isActive?: boolean;
  primaryId?: string;
  ga4ServiceAccountJson?: string;
  settings?: Record<string, unknown>;
};

export async function createMarketingIntegration(
  body: CreateMarketingIntegrationBody,
): Promise<MarketingIntegrationRow> {
  return api.post<MarketingIntegrationRow>('/marketing/integrations', body);
}

export async function deleteMarketingIntegration(id: string): Promise<void> {
  await api.delete(`/marketing/integrations/${id}`);
}

export async function updateMarketingIntegration(
  id: string,
  body: Partial<CreateMarketingIntegrationBody>,
): Promise<MarketingIntegrationRow> {
  return api.patch<MarketingIntegrationRow>(`/marketing/integrations/${id}`, body);
}

/** Маскированное отображение (GET) — без полного токена. */
export type MarketingApiTokenMasked = {
  preview: string;
  suffix: string;
};

export async function fetchMarketingApiTokenMasked(): Promise<MarketingApiTokenMasked> {
  return api.get<MarketingApiTokenMasked>('/api-tokens/marketing');
}

export async function revealMarketingApiToken(password: string): Promise<string> {
  const res = await api.post<{ token: string }>('/api-tokens/marketing/reveal', {
    password,
  });
  return res.token;
}

export async function regenerateMarketingApiToken(password: string): Promise<string> {
  const res = await api.post<{ token: string }>(
    '/api-tokens/marketing/regenerate',
    { password },
  );
  return res.token;
}

/** Созданная ссылка с метками + статистика (хранилище «Ссылки с метками»). */
export interface MarketingUtmLink {
  id: string;
  name: string;
  baseUrl: string;
  channelType: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmContent: string | null;
  utmTerm: string | null;
  createdByName: string | null;
  createdAt: string;
  /** Сессии из подключённой аналитики; null — аналитика не подключена. */
  clicks: number | null;
  leads: number;
}

export async function fetchUtmLinks(): Promise<{ items: MarketingUtmLink[]; hasTraffic: boolean }> {
  return api.get('/marketing/utm-links');
}

export async function createUtmLink(payload: {
  name: string;
  baseUrl: string;
  channelType?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
}): Promise<MarketingUtmLink> {
  return api.post<MarketingUtmLink>('/marketing/utm-links', payload);
}

export async function deleteUtmLink(id: string): Promise<void> {
  await api.delete(`/marketing/utm-links/${id}`);
}

/* ── Meta Ads: подключение «одной кнопкой» (OAuth → выбор рекламных аккаунтов) ── */
export interface MetaAdsOAuthStatus {
  /** На платформе настроено приложение Meta (App ID / Secret). */
  configured: boolean;
  connected: boolean;
  connectedAt: string | null;
  expiresAt: string | null;
  expired: boolean;
}

export interface MetaAdsAccount {
  id: string;
  name: string;
  currency: string | null;
  /** account_status Meta: 1 — активен. */
  status: number | null;
  business: string | null;
  /** Интеграция CRM, если аккаунт уже подключён. */
  connectedIntegrationId: string | null;
}

export async function startMetaAdsOAuth(redirectPath?: string): Promise<{ url: string }> {
  return api.post<{ url: string }>('/marketing/integrations/meta-ads/oauth/start', { redirectPath });
}

export async function fetchMetaAdsOAuthStatus(): Promise<MetaAdsOAuthStatus> {
  return api.get<MetaAdsOAuthStatus>('/marketing/integrations/meta-ads/oauth/status');
}

export async function fetchMetaAdsAccounts(): Promise<{ accounts: MetaAdsAccount[] }> {
  return api.get('/marketing/integrations/meta-ads/accounts');
}

export async function connectMetaAdsAccounts(
  accounts: Array<{ id: string; name?: string; currency?: string | null }>,
): Promise<{ results: Array<{ id: string; integrationId: string; rows: number; error?: string }> }> {
  return api.post('/marketing/integrations/meta-ads/connect', {
    accounts: accounts.map((a) => ({ id: a.id, name: a.name, currency: a.currency || undefined })),
  });
}

/* ── ROI по клиентам (кабинет → компания CRM, выручка по месяцам) ── */

export type RoiMetrics = {
  spend: number;
  revenue: number;
  clicks: number;
  impressions: number;
  roi: number | null;
  roas: number | null;
  cpc: number | null;
  conversions: number;
  cpa: number | null;
};

export type RoiClientRow = {
  companyId: string | null;
  name: string | null;
  /** Город компании из CRM (подзаголовок клиента). */
  city?: string | null;
  accounts: Array<{ key: string; label: string; provider: string; spend: number; clicks?: number; conversions?: number }>;
  months: Record<string, RoiMetrics & { revenueBySource: Record<string, number> }>;
  /** Месяцы с выручкой и в конверсиях площадок, и в GA4 — возможен двойной учёт. */
  overlapMonths?: string[];
  /** Кабинеты с условной ценностью конверсий (≈1 за конверсию) — не считается выручкой. */
  placeholderValueAccounts?: string[];
  total: RoiMetrics;
};

export type RoiReport = {
  fromMonth: string;
  toMonth: string;
  months: string[];
  displayCurrency: string;
  fxAsOf: string | null;
  missingRates: string[];
  sources: string[];
  clients: RoiClientRow[];
  unassigned: RoiClientRow | null;
  crmUnattributed?: { amount: number; count: number };
  total: RoiMetrics;
};

export type RoiAccount = {
  key: string;
  label: string;
  provider: string;
  cost: number;
  currency: string;
  lastDate: string | null;
  companyId: string | null;
  suggestedCompanyId: string | null;
  /** Только кабинеты Meta: какие действия считаются конверсией / ценностью. */
  metaActions: null | {
    available: Record<string, number>;
    conversionAction: string[];
    revenueAction: string[];
  };
};

export async function fetchRoiReport(params: { from?: string; to?: string; currency?: string; sources?: string[] }) {
  const p = new URLSearchParams();
  if (params.from) p.set('from', params.from);
  if (params.to) p.set('to', params.to);
  if (params.currency) p.set('currency', params.currency);
  if (params.sources?.length) p.set('sources', params.sources.join(','));
  return api.get<RoiReport>(`/marketing/roi?${p.toString()}`);
}

export async function fetchRoiAccounts() {
  return api.get<{ accounts: RoiAccount[]; companies: Array<{ id: string; name: string }> }>('/marketing/roi/accounts');
}

export async function setRoiAccountClient(accountKey: string, companyId: string | null) {
  return api.put<{ ok: boolean }>('/marketing/roi/accounts', { accountKey, companyId });
}

/** Автообновляемая таблица «ROI по клиентам» в рабочей области. */
export async function createRoiWorkspaceTable(dto: { tableName?: string; displayCurrency?: string; sources?: string[] }) {
  return api.post<{ ok: boolean; objectId?: string; tableUrlPath?: string; error?: string; hint?: string }>(
    '/ai/workspace-tables/roi',
    dto,
  );
}

export async function setRoiMetaActions(accountKey: string, conversionAction: string[], revenueAction: string[]) {
  return api.put<{ ok: boolean; resyncStarted: boolean }>('/marketing/roi/accounts/meta-actions', {
    accountKey,
    conversionAction,
    revenueAction,
  });
}

export async function upsertRoiRevenue(dto: {
  companyId: string;
  month: string;
  amount: number | string | null;
  currency?: string;
  note?: string | null;
}) {
  return api.put<{ ok: boolean }>('/marketing/roi/revenue', dto);
}

export async function importRoiRevenue(
  rows: Array<{ company?: string; month?: string; amount?: number | string; currency?: string }>,
) {
  return api.post<{ imported: number; skipped: Array<{ row: number; reason: string }> }>(
    '/marketing/roi/revenue/import',
    { rows },
  );
}

/* ===== Таблица кампаний (страница «Кампании»): фильтры, сортировка, постранично на сервере ===== */

export interface CampaignsTableRow {
  dataSource: string | null;
  campaign: string | null;
  source: string | null;
  medium: string | null;
  /** Сколько разных источников у кампании (при группировке по кампании). */
  sourcesCount: number;
  impressions: number;
  clicks: number;
  sessions: number;
  leads: number;
  conversions: number;
  cost: number;
  /** Выручка (GA4) + ценность конверсий (рекламные кабинеты). */
  value: number;
  roas: number | null;
  currency: string;
}

export interface CampaignsTableResponse {
  total: number;
  page: number;
  pageSize: number;
  pages: number;
  rows: CampaignsTableRow[];
  facets: { sources: string[]; mediums: string[] };
}

export type CampaignsTableSort = 'campaign' | 'impressions' | 'clicks' | 'sessions' | 'conversions' | 'cost' | 'value' | 'roas';

export async function fetchCampaignsTable(params: {
  from?: string;
  to?: string;
  dataSource?: string;
  q?: string;
  source?: string;
  medium?: string;
  onlySpend?: boolean;
  group?: 'campaign' | 'full';
  sort?: CampaignsTableSort;
  dir?: 'asc' | 'desc';
  page?: number;
  pageSize?: number;
}): Promise<CampaignsTableResponse> {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '' || v === false) continue;
    qs.set(k, v === true ? '1' : String(v));
  }
  return api.get<CampaignsTableResponse>(`/marketing/campaigns-table${qs.toString() ? `?${qs}` : ''}`);
}
