// src/marketing/marketing.service.ts
import * as crypto from 'crypto';

import {
  BadRequestException,
  forwardRef,
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import axios from 'axios';
import * as jwt from 'jsonwebtoken';
import {
  Between,
  Brackets,
  EntityManager,
  Repository,
  SelectQueryBuilder,
} from 'typeorm';

import { Lead } from '../leads/lead.entity';
import { LeadsService } from '../leads/leads.service';
import { PlatformSettingsService } from '../platform-settings/platform-settings.service';

import { CurrencyRatesService } from '../currency/currency-rates.service';
import { MarketingTraffic } from './marketing-traffic.entity';
import { MarketingGa4Host } from './marketing-ga4-host.entity';
import {
  buildMarketRegexPatterns,
  marketLabel,
  resolveRowMarket,
} from './marketing-market-catalog';
import { MarketingUtmTemplate } from './marketing-utm-template.entity';
import { MarketingUtmLink } from './marketing-utm-link.entity';
import { MarketingIntegration } from './marketing-integration.entity';
import { MarketingAutomation } from './marketing-automation.entity';
import { MarketingSegment } from './marketing-segment.entity';
import { SeoSettings } from './seo-settings.entity';
import { SeoGscMetric } from './seo-gsc-metric.entity';
import { SeoGscDaily } from './seo-gsc-daily.entity';
import { SeoPageSpeedMetric } from './seo-pagespeed-metric.entity';

import { CreateUtmLinkDto, CreateUtmTemplateDto, UpdateUtmTemplateDto } from './dto/utm-template.dto';
import { CreateAutomationDto } from './dto/create-automation.dto';
import { UpdateAutomationDto } from './dto/update-automation.dto';
import { CreateSegmentBodyDto } from './dto/create-segment-body.dto';
import { SegmentDto, SegmentTrafficPresetDto } from './dto/segment.dto';
import { CreateMarketingIntegrationDto } from './dto/create-marketing-integration.dto';
import { UpdateMarketingIntegrationDto } from './dto/update-marketing-integration.dto';
import { GoogleAdsOAuthStartDto } from './dto/google-ads-oauth-start.dto';
import { Ga4OAuthStartDto } from './dto/ga4-oauth-start.dto';
import { YandexDirectApiService } from './yandex-direct/yandex-direct-api.service';
import { VkAdsApiService } from './vk-ads/vk-ads-api.service';

/** Актуальная версия REST Google Ads API (v14 и ниже сняты → 404). */
export const GOOGLE_ADS_API_VERSION = 'v23';

/**
 * Валюта группы строк трафика — по строкам с деньгами (расход/выручка/ценность конверсий), а не
 * MAX(currency): у одного источника бывают строки в разных валютах (GA4: старые строки только с
 * сессиями записаны в валюте из настроек, новые с выручкой — в валюте ресурса), и алфавитный MAX
 * подписывал выручку в EUR как «TRY» без пересчёта.
 */
const CURRENCY_BY_MONEY_SQL = `(ARRAY_AGG(t.currency ORDER BY ABS(COALESCE(t.cost, 0)) + ABS(COALESCE(t.revenue, 0)) + ABS(COALESCE(t."conversionValue", 0)) DESC))[1]`;

/** Если по `campaign` строк нет — дневная сводка по `customer`; подпись строки включает CID и имя счёта. */

const GOOGLE_ADS_MARKETING_OAUTH_STATE_TYP = 'lumiva_ga_mkt_oauth_v1' as const;
const GOOGLE_ADS_MARKETING_OAUTH_TTL_SEC = 900;

/** Подписанный state в callback Google Ads marketing OAuth. */
export type GoogleAdsMarketingOAuthStateDecoded = {
  typ: typeof GOOGLE_ADS_MARKETING_OAUTH_STATE_TYP;
  exp: number;
  tenantId: string;
  userId: string;
  redirect: string;
  intent: 'create' | 'reconnect';
  integrationId?: string;
  draft?: {
    name: string;
    primaryId: string;
    currency: string;
    loginCustomerId?: string;
    source?: string;
    medium?: string;
    googleAdsAccountMode?: 'customer' | 'mcc_managed';
  };
};

const GA4_MARKETING_OAUTH_STATE_TYP = 'lumiva_ga4_mkt_oauth_v1' as const;
const GA4_MARKETING_OAUTH_TTL_SEC = 900;

export type Ga4MarketingOAuthStateDecoded = {
  typ: typeof GA4_MARKETING_OAUTH_STATE_TYP;
  exp: number;
  tenantId: string;
  userId: string;
  redirect: string;
  intent: 'create' | 'reconnect';
  integrationId?: string;
  draft?: {
    name: string;
    primaryId: string;
    currency: string;
  };
};

/** Разбор тела ответа googleAds:search / OAuth при ошибке (GoogleAdsFailure в details). */
function extractGoogleAdsRestErrorPayload(data: unknown): string {
  if (data == null) return '';
  if (typeof data === 'string') return data.slice(0, 1200);
  if (typeof data !== 'object') return String(data);
  const root = data as Record<string, unknown>;
  const errObj = root.error as Record<string, unknown> | undefined;
  const top = typeof errObj?.message === 'string' ? errObj.message : '';
  const pieces: string[] = [];
  if (top) pieces.push(top);
  const details = errObj?.details;
  if (Array.isArray(details)) {
    for (const det of details) {
      if (!det || typeof det !== 'object') continue;
      const errors = (det as Record<string, unknown>).errors;
      if (!Array.isArray(errors)) continue;
      for (const ge of errors) {
        if (!ge || typeof ge !== 'object') continue;
        const g = ge as Record<string, unknown>;
        if (typeof g.message === 'string') pieces.push(g.message);
        const ec = g.errorCode;
        if (ec && typeof ec === 'object') {
          for (const [k, v] of Object.entries(ec as Record<string, unknown>)) {
            if (v != null && String(v).trim() !== '') pieces.push(`${k}=${String(v)}`);
          }
        }
      }
    }
  }
  const joined = pieces.filter(Boolean).join(' | ');
  if (joined) return joined.slice(0, 2000);
  try {
    return JSON.stringify(data).slice(0, 800);
  } catch {
    return 'unknown error body';
  }
}

function googleAdsSyncFailureHint(detail: string): string {
  const u = detail.toUpperCase();
  if (u.includes('USER_PERMISSION_DENIED')) {
    return (
      ' Если доступ к аккаунту через менеджерский (MCC), в интеграции укажите Login Customer ID — 10 цифр ID менеджерского аккаунта без дефисов (заголовок login-customer-id). ' +
      'См. https://developers.google.com/google-ads/api/docs/concepts/call-structure#login-customer-id'
    );
  }
  if (
    u.includes('CUSTOMER_NOT_FOUND') ||
    u.includes('CLIENT_CUSTOMER_ID_INVALID') ||
    u.includes('CLIENT_CUSTOMER_ID_IS_REQUIRED')
  ) {
    return ' Проверьте Customer ID (primary ID в CRM): 10 цифр без дефисов, аккаунт должен быть доступен пользователю OAuth.';
  }
  if (u.includes('ORGANIZATION_NOT_ASSOCIATED_WITH_DEVELOPER_TOKEN')) {
    return ' Developer token из API Center должен быть в той же организации Google, что и доступ к рекламному аккаунту.';
  }
  if (u.includes('DEVELOPER_TOKEN_INVALID') || u.includes('DEVELOPER_TOKEN_PROHIBITED')) {
    return ' Проверьте developer token в интеграции или env GOOGLE_ADS_DEVELOPER_TOKEN.';
  }
  if (u.includes('OAUTH_TOKEN_INVALID')) {
    return ' Выпустите новый refresh token со scope https://www.googleapis.com/auth/adwords.';
  }
  if (u.includes('ACCESS_TOKEN_SCOPE_INSUFFICIENT')) {
    return ' Недостаточно прав OAuth: нужен scope adwords / https://www.googleapis.com/auth/adwords.';
  }
  if (u.includes('REQUESTED_METRICS_FOR_MANAGER')) {
    return (
      ' В поле Customer ID (primary ID) указан менеджерский аккаунт (MCC). Метрики по MCC недоступны — укажите ID конкретного клиентского (рекламного) аккаунта (10 цифр). ' +
      'Login Customer ID при этом остаётся ID менеджера, если доступ через MCC.'
    );
  }
  if (u.includes('INVALID_ARGUMENT') || u.includes('REQUEST CONTAINS AN INVALID ARGUMENT')) {
    return (
      ' Возможная причина — некорректная GAQL-строка (например, сортировка по полю, не входящему в SELECT) или запрос списка клиентов не с Customer ID менеджерского (MCC) счёта; проверьте login-customer-id.'
    );
  }
  return '';
}

/** Ключ marketing_traffic для конкретного клиентского Google Ads CID (позволяет несколько аккаунтов в одном tenant). */
export function marketingTrafficGoogleAdsDataSource(customerDigits: string): string {
  const d = String(customerDigits || '').replace(/\D/g, '').trim();
  return (`google_ads_${d}`).slice(0, 80);
}

export function trafficPresetIsGoogleAds(dataSource: string): boolean {
  const t = String(dataSource || '').trim();
  return t === 'google_ads' || /^google_ads_\d{4,15}$/.test(t);
}

function normTrafficCurrency(raw: string | null | undefined): string {
  const c = (raw || 'EUR').trim().toUpperCase().slice(0, 8);
  return c || 'EUR';
}

function addCurWeight(weights: Record<string, number>, cur: string, w: number) {
  const k = normTrafficCurrency(cur);
  weights[k] = (weights[k] || 0) + w;
}

function pickDominantCurrency(weights: Record<string, number>): string {
  let best = 'EUR';
  let max = 0;
  for (const [code, w] of Object.entries(weights)) {
    if (w > max) {
      max = w;
      best = code;
    }
  }
  return best;
}

/** Не сохраняем в БД строки-ключи i18n (ошибочно пришедшие с клиента). */
function sanitizeTrafficText(value: string | null | undefined): string | null {
  const s = value?.trim();
  if (!s) return null;
  if (s.startsWith('crm.') && /^crm\.[a-z0-9_.]+$/i.test(s)) return null;
  if (
    /^[\w.]+$/i.test(s) &&
    /\.common\.(noCampaign|unknown|none|noData)$/i.test(s)
  ) {
    return null;
  }
  return s;
}

export interface MarketingTrafficProviderBreakdown {
  /** Совпадает с полем dataSource в marketing_traffic (meta_ads, yandex_metrika, …). */
  dataSource: string;
  rowCount: number;
  sessions: number;
  clicks: number;
  leads: number;
  revenue: number;
  impressions: number;
  cost: number;
  conversions?: number;
  conversionValue?: number;
  /** Ценность корзин Google Ads — потенциальная выручка, в conversionValue не входит. */
  cartValue?: number;
  /** Доминирующая валюта строк группы (по весу расхода+выручки). */
  currency: string;
}

export interface MarketingTrafficChannelsStats {
  from: string | null;
  to: string | null;
  /**
   * Одна валюта, если в периоде только она; иначе «MIXED» (суммы по разным валютам нельзя смешивать без конвертации).
   */
  currency: string;
  /** Уникальные валюты сырых строк (верхний регистр). */
  currenciesPresent: string[];
  totalSessions: number;
  totalLeads: number;
  totalRevenue: number;
  /** Суммы по всем строкам выборки (нужны для рекламных / Метрики провайдеров). */
  totalClicks: number;
  totalImpressions: number;
  totalCost: number;
  totalConversions?: number;
  totalConversionValue?: number;
  totalCartValue?: number;
  /** Число сырых строк в marketing_traffic за период (до агрегации по каналам). */
  totalRows: number;
  dataSources: string[];
  providerBreakdown: MarketingTrafficProviderBreakdown[];
  /** Подписи dataSource (ga4_… → имя ресурса из интеграции). */
  dataSourceLabels?: Record<string, string>;
  /** integrationId → название подключения (для разбивки Meta Ads по рекламным кабинетам). */
  integrationLabels?: Record<string, string>;
  items: Array<{
    dataSource: string | null;
    /** Подключение-источник строки; null — старые строки и источники без разбивки. */
    integrationId: string | null;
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
    /** Доминирующая валюта в агрегате (по весу расхода+выручки). */
  currency: string;
  }>;
}

export interface MarketingTrafficDailyPoint {
  date: string;
  sessions: number;
  clicks: number;
  leads: number;
  revenue: number;
  cost: number;
  impressions: number;
}

@Injectable()
export class MarketingService {
  private readonly log = new Logger(MarketingService.name);

  constructor(
    @InjectRepository(MarketingTraffic)
    private readonly trafficRepo: Repository<MarketingTraffic>,
    @InjectRepository(MarketingGa4Host)
    private readonly ga4HostRepo: Repository<MarketingGa4Host>,
    @InjectRepository(MarketingUtmTemplate)
    private readonly utmRepo: Repository<MarketingUtmTemplate>,
    @InjectRepository(MarketingUtmLink)
    private readonly utmLinkRepo: Repository<MarketingUtmLink>,
    @InjectRepository(MarketingAutomation)
    private readonly automationRepo: Repository<MarketingAutomation>,
    @InjectRepository(MarketingSegment)
    private readonly segmentRepo: Repository<MarketingSegment>,
    @InjectRepository(MarketingIntegration)
    private readonly integrationRepo: Repository<MarketingIntegration>,
    @InjectRepository(SeoSettings)
    private readonly seoRepo: Repository<SeoSettings>,
    @InjectRepository(SeoGscMetric)
    private readonly gscMetricRepo: Repository<SeoGscMetric>,
    @InjectRepository(SeoGscDaily)
    private readonly gscDailyRepo: Repository<SeoGscDaily>,
    @InjectRepository(SeoPageSpeedMetric)
    private readonly psiRepo: Repository<SeoPageSpeedMetric>,
    @InjectRepository(Lead)
    private readonly leadRepo: Repository<Lead>,
    private readonly platformSettings: PlatformSettingsService,
    private readonly currencyRates: CurrencyRatesService,
    @Inject(forwardRef(() => LeadsService))
    private readonly leadsService: LeadsService,
    private readonly yandexDirect: YandexDirectApiService,
    private readonly vkAds: VkAdsApiService,
  ) {}

  /**
   * Добавляет в query builder WHERE-условие по рынку: точный ISO2 из GA4 (t.country),
   * ИЛИ префикс-тег кампании ("LV - ..."), ИЛИ вхождение имени страны как слова в тексте
   * кампании (мультиязычно). Нужно, т.к. country заполнен только у GA4-строк — у Google
   * Ads/Meta/Yandex/VK гео есть только в свободном тексте campaign (см. marketing-market-catalog.ts).
   */
  /**
   * Приоритет намеренный: тег/текст названия КАМПАНИИ (то, что рекламодатель таргетировал и
   * оплачивал) важнее страны визита из GA4 (t.country) — иначе клик из Британии по кампании
   * "RO - ..." (Румыния) засчитался бы в бюджет GB. country используется только как запасной
   * вариант для строк БЕЗ содержательного названия кампании (direct/referral/organic/не задано/
   * голый числовой id) — единственный случай, когда у строки нет иного сигнала о рынке.
   */
  private applyMarketFilter(
    qb: SelectQueryBuilder<MarketingTraffic>,
    market: string | undefined,
  ): SelectQueryBuilder<MarketingTraffic> {
    if (!market) return qb;
    const code = market.toUpperCase();
    const { prefix, names } = buildMarketRegexPatterns(code);
    const genericCampaign =
      `(t.campaign IS NULL OR t.campaign = '' OR t.campaign ~ '^\(.*\)$' OR t.campaign ~ '^[0-9]+$')`;
    // LOWER(t.campaign) + регистро-чувствительный ~ (не ~*): у Postgres ~* не приводит турецкую
    // заглавную İ к "i" (в отличие от LOWER(), которая в локали en_US.utf8 это делает верно) —
    // с ~* кампании вида "İngiltere" молча не матчились, хотя JS-классификатор их ловил.
    const params: Record<string, string> = { mCode: code, mPrefix: prefix };
    let sql = `(LOWER(t.campaign) ~ :mPrefix`;
    if (names) {
      sql += ` OR LOWER(t.campaign) ~ :mNames`;
      params.mNames = names;
    }
    sql += ` OR (UPPER(COALESCE(t.country,'')) = :mCode AND ${genericCampaign}))`;
    // Meta Ads: country — реальная страна показа (см. resolveRowMarket), догадка по названию не нужна.
    const metaWithCountry = `(COALESCE(t.dataSource, '') = 'meta_ads' AND NULLIF(TRIM(COALESCE(t.country, '')), '') IS NOT NULL)`;
    sql = `((${metaWithCountry} AND UPPER(TRIM(t.country)) = :mCode) OR (NOT ${metaWithCountry} AND ${sql}))`;
    qb.andWhere(sql, params);
    return qb;
  }

  /**
   * Ключ источника «как у Google Ads»: у Meta все кабинеты пишутся под одним dataSource 'meta_ads'
   * (различаются только integrationId), поэтому для ИИ/выгрузок каждый кабинет виртуально
   * получает свой ключ meta_ads_<id рекламного кабинета> — аналог google_ads_<cid>. Данные в БД
   * не меняются; интерфейс карточек продолжает группировать по реальному dataSource.
   */
  effectiveDataSourceSql(): string {
    return `CASE WHEN t."dataSource" = 'meta_ads' AND t."integrationId" IS NOT NULL THEN COALESCE('meta_ads_' || NULLIF((SELECT regexp_replace(COALESCE(mi."primaryId", ''), '\\D', '', 'g') FROM marketing_integrations mi WHERE mi.id = t."integrationId"), ''), 'meta_ads') ELSE t."dataSource" END`;
  }

  /**
   * Итоги по рекламному аккаунту × календарному месяцу (кабинеты Meta — отдельными ключами).
   * Для ИИ-сотрудников/ИИ-офиса: без этого у них были только итоги «за всё время» или «30 дней»,
   * и на задачу «расход за август по брендам» модель придумывала цифры (реальный случай 2026-10-08).
   */
  async getAccountMonthlyBreakdown(
    tenantId: string,
    from: string,
    to: string,
  ): Promise<Array<{ month: string; dataSource: string; account: string; currency: string; cost: number; clicks: number; impressions: number; conversions: number }>> {
    const dsExpr = this.effectiveDataSourceSql();
    const raw = await this.trafficRepo
      .createQueryBuilder('t')
      .select(`to_char(t.date, 'YYYY-MM')`, 'month')
      .addSelect(dsExpr, 'dataSource')
      .addSelect('t.currency', 'currency')
      .addSelect('COALESCE(SUM(t.cost), 0)', 'cost')
      .addSelect('COALESCE(SUM(t.clicks), 0)', 'clicks')
      .addSelect('COALESCE(SUM(t.impressions), 0)', 'impressions')
      .addSelect('COALESCE(SUM(t.conversions), 0)', 'conversions')
      .where('t.tenantId = :tenantId', { tenantId })
      .andWhere('t.date >= :from AND t.date <= :to', { from, to })
      .groupBy(`to_char(t.date, 'YYYY-MM')`)
      .addGroupBy(dsExpr)
      .addGroupBy('t.currency')
      .having('COALESCE(SUM(t.cost), 0) > 0 OR COALESCE(SUM(t.clicks), 0) > 0')
      .orderBy('1', 'ASC')
      .addOrderBy('COALESCE(SUM(t.cost), 0)', 'DESC')
      .getRawMany();
    const labels = await this.buildMarketingDataSourceLabels(tenantId);
    const r2 = (v: unknown) => Math.round((Number(v) || 0) * 100) / 100;
    return raw.map((r) => ({
      month: String(r.month),
      dataSource: String(r.dataSource || ''),
      account: labels[String(r.dataSource || '')] || String(r.dataSource || ''),
      currency: String(r.currency || 'EUR'),
      cost: r2(r.cost),
      clicks: Number(r.clicks) || 0,
      impressions: Number(r.impressions) || 0,
      conversions: r2(r.conversions),
    }));
  }

  /**
   * Фильтр по dataSource с учётом "семей" тегов: у Google Ads (и потенциально других MCC/мульти-
   * аккаунтных провайдеров) на один тенант приходится НЕСКОЛЬКО строк вида google_ads_<CID> —
   * ни одна из них не совпадает буквально со строкой "google_ads". Если вызывающий код (в т.ч.
   * ИИ-инструменты, которые видят провайдера в crm_list_integrations как один "Google Ads", а не
   * как список CID) передаёт родовое имя без суффикса — матчим и его как точное значение, и как
   * префикс "<value>_...".
   */
  private applyDataSourceFilter(
    qb: SelectQueryBuilder<MarketingTraffic>,
    dataSource: string | undefined,
  ): SelectQueryBuilder<MarketingTraffic> {
    const ds = dataSource?.trim();
    if (!ds) return qb;
    // Один кабинет Meta: meta_ads_<id кабинета> (см. effectiveDataSourceSql).
    const metaAcct = /^meta_ads_(?:act_)?(\d+)$/i.exec(ds);
    if (metaAcct) {
      qb.andWhere(
        `t.dataSource = 'meta_ads' AND t."integrationId" IN (SELECT mi.id FROM marketing_integrations mi WHERE mi."tenantId" = t."tenantId" AND regexp_replace(COALESCE(mi."primaryId", ''), '\\D', '', 'g') = :metaAcct)`,
        { metaAcct: metaAcct[1] },
      );
      return qb;
    }
    const escaped = ds.replace(/[\\%_]/g, (c) => `\\${c}`);
    qb.andWhere(
      new Brackets((b) => {
        b.where('t.dataSource = :dsExact', { dsExact: ds }).orWhere(
          `t.dataSource LIKE :dsPrefix ESCAPE '\\'`,
          { dsPrefix: `${escaped}\\_%` },
        );
      }),
    );
    return qb;
  }

  /**
   * Массовый `save` по десяткам тысяч сущностей даёт один INSERT с огромным числом параметров
   * и падает в PostgreSQL (лимит ~65535). Пишем чанками.
   */
  private async saveMarketingTrafficChunked(
    rows: MarketingTraffic[],
    chunkSize = 350,
  ): Promise<void> {
    if (!rows.length) return;
    for (let i = 0; i < rows.length; i += chunkSize) {
      await this.trafficRepo.save(rows.slice(i, i + chunkSize));
    }
  }

  /** Кэш вычисленного ответа по валюте отчёта (display). TTL 1 ч; `force` обходит кэш. */
  private readonly marketingFxCache = new Map<
    string,
    {
      at: number;
      data: {
        display: string;
        asOf: string;
        source: string;
        multiplyToDisplay: Record<string, number>;
        availableDisplayCurrencies: string[];
      };
    }
  >();

  private readonly marketingFxTtlMs = 60 * 60 * 1000;

  /** Сырые курсы Frankfurter (EUR → *) — один HTTP на TTL, пересчёт multiply под любую display без повторной загрузки. */
  private frankfurterRawCache: {
    at: number;
    ratesVsEur: Record<string, number>;
    asOf: string;
    source: string;
  } | null = null;

  /**
   * Полный список курсов ECB с api.frankfurter.app/latest?from=EUR (без /v1).
   * RUB в наборе .app часто отсутствует — добираем с api.frankfurter.dev/v2.
   */
  private async fetchFrankfurterMergedRates(): Promise<{
    ratesVsEur: Record<string, number>;
    asOf: string;
    source: string;
  }> {
    const res = await axios.get<{ rates?: Record<string, number>; date?: string }>(
      'https://api.frankfurter.app/latest?from=EUR',
      { timeout: 12_000 },
    );
    const ratesVsEur: Record<string, number> = { ...(res.data?.rates || {}) };
    let asOf = String(res.data?.date ?? '');
    let source = 'Frankfurter api.frankfurter.app (ECB)';
    const needRub = !(Number(ratesVsEur.RUB) > 0);
    if (needRub) {
      try {
        const r2 = await axios.get<
          Array<{ date?: string; quote?: string; rate?: number }>
        >('https://api.frankfurter.dev/v2/rates?base=EUR&quotes=RUB', {
          timeout: 10_000,
        });
        if (Array.isArray(r2.data)) {
          for (const row of r2.data) {
            if (row.quote === 'RUB' && row.rate != null && Number(row.rate) > 0) {
              ratesVsEur.RUB = Number(row.rate);
              if (row.date) asOf = row.date;
            }
          }
          source += ' + RUB (frankfurter.dev v2)';
        }
      } catch (e: unknown) {
        this.log.warn(
          `FX: не удалось подтянуть RUB с frankfurter.dev: ${e instanceof Error ? e.message : e}`,
        );
      }
    }
    if (!asOf) asOf = new Date().toISOString().slice(0, 10);
    if (!ratesVsEur || Object.keys(ratesVsEur).length === 0) {
      throw new BadRequestException('FX: пустой ответ курсов');
    }
    return { ratesVsEur, asOf, source };
  }

  /** Один запрос Frankfurter на TTL либо взять из кэша. */
  private async loadFrankfurterRaw(force: boolean): Promise<{
    ratesVsEur: Record<string, number>;
    asOf: string;
    source: string;
  }> {
    const now = Date.now();
    if (!force && this.frankfurterRawCache && now - this.frankfurterRawCache.at < this.marketingFxTtlMs) {
      return this.frankfurterRawCache;
    }
    try {
      const m = await this.fetchFrankfurterMergedRates();
      this.frankfurterRawCache = { at: now, ...m };
      return this.frankfurterRawCache;
    } catch (e: unknown) {
      const msg = axios.isAxiosError(e) ? e.message : String(e);
      throw new BadRequestException(`FX: Frankfurter недоступен (${msg})`);
    }
  }

  /**
   * Курсы для экранов маркетинга: все валюты из ответа ECB (Frankfurter).
   * Множитель: amount_in_display = amount_in_src * multiplyToDisplay[src].
   */
  async getMarketingFxRates(
    displayRaw: string,
    opts?: { force?: boolean },
  ): Promise<{
    display: string;
    asOf: string;
    source: string;
    multiplyToDisplay: Record<string, number>;
    availableDisplayCurrencies: string[];
  }> {
    const display = (displayRaw || 'EUR')
      .toUpperCase()
      .replace(/[^A-Z]/g, '')
      .slice(0, 3);
    if (!/^[A-Z]{3}$/.test(display)) {
      throw new BadRequestException(
        `Unsupported display currency code: ${displayRaw}. Use a 3-letter ISO code (e.g. CHF, PLN).`,
      );
    }
    const now = Date.now();
    const force = opts?.force === true;
    if (force) {
      this.marketingFxCache.clear();
    }
    if (!force) {
      const cached = this.marketingFxCache.get(display);
      if (cached && now - cached.at < this.marketingFxTtlMs) {
        return cached.data;
      }
    }
    const { ratesVsEur, asOf, source } = await this.loadFrankfurterRaw(force);

    /** Сколько EUR в 1 единице валюты F (1 EUR = r units of F ⇒ 1 F = 1/r EUR). */
    const eurPerUnit: Record<string, number> = { EUR: 1 };
    for (const code of Object.keys(ratesVsEur)) {
      if (!/^[A-Z]{3}$/.test(code)) continue;
      if (code === 'EUR') continue;
      const r = Number(ratesVsEur[code]);
      if (Number.isFinite(r) && r > 0) eurPerUnit[code] = 1 / r;
    }

    const availableDisplayCurrencies = Object.keys(eurPerUnit)
      .filter((c) => Number(eurPerUnit[c]) > 0)
      .sort();

    if (!(display in eurPerUnit) || !(Number(eurPerUnit[display]) > 0)) {
      const sample = availableDisplayCurrencies.slice(0, 12).join(', ');
      throw new BadRequestException(
        `Unsupported display currency: ${display}. Not in current ECB set. Examples: ${sample}${
          availableDisplayCurrencies.length > 12 ? ', …' : ''
        }`,
      );
    }

    const multiplyToDisplay: Record<string, number> = {};
    for (const f of Object.keys(eurPerUnit)) {
      if (Number(eurPerUnit[f]) > 0 && Number(eurPerUnit[display]) > 0) {
        multiplyToDisplay[f] = eurPerUnit[f] / eurPerUnit[display];
      }
    }

    const data = {
      display,
      asOf,
      source,
      multiplyToDisplay,
      availableDisplayCurrencies,
    };
    this.marketingFxCache.set(display, { at: now, data });
    return data;
  }

  // --- Traffic (каналы / импорт) ---


  /**
   * Несколько провайдеров разом (google_ads, meta_ads, yandex_direct, vk_ads, ga4, yandex_metrika):
   * каждый — точное значение dataSource или префикс "<value>_..." (семьи тегов google_ads_<CID>).
   */
  private applyDataSourcesFilter(
    qb: SelectQueryBuilder<MarketingTraffic>,
    dataSources: string[] | undefined,
  ): SelectQueryBuilder<MarketingTraffic> {
    const list = (dataSources || []).map((d) => d.trim()).filter(Boolean);
    if (!list.length) return qb;
    qb.andWhere(
      new Brackets((b) => {
        list.forEach((ds, i) => {
          const escaped = ds.replace(/[\\%_]/g, (c) => `\\${c}`);
          b.orWhere(`t.dataSource = :dsE${i}`, { [`dsE${i}`]: ds });
          b.orWhere(`t.dataSource LIKE :dsP${i} ESCAPE '\\'`, { [`dsP${i}`]: `${escaped}\\_%` });
        });
      }),
    );
    return qb;
  }

  /**
   * Строки marketing_traffic для выгрузки в таблицу рабочей области (workspace-sync, kind
   * marketing_rows): дата × кампания (daily), кампания (campaign) или канал (channel). Валюта —
   * в GROUP BY, чтобы суммы разных валют не смешивались в одной строке.
   */
  async getTrafficRows(
    tenantId: string,
    opts: {
      from?: string;
      to?: string;
      dataSources?: string[];
      market?: string;
      grain: 'daily' | 'campaign' | 'channel';
      limit?: number;
    },
  ): Promise<{
    rows: Array<{
      date: string | null;
      dataSource: string;
      source: string;
      medium: string;
      campaign: string;
      country: string;
      sessions: number;
      clicks: number;
      impressions: number;
      leads: number;
      revenue: number;
      cost: number;
      currency: string;
    }>;
    truncated: boolean;
  }> {
    const limit = Math.min(Math.max(opts.limit ?? 20_000, 100), 100_000);
    const qb = this.trafficRepo
      .createQueryBuilder('t')
      .where('t.tenantId = :tenantId', { tenantId });
    if (opts.from) qb.andWhere('t.date >= :from', { from: opts.from });
    if (opts.to) qb.andWhere('t.date <= :to', { to: opts.to });
    this.applyDataSourcesFilter(qb, opts.dataSources);
    this.applyMarketFilter(qb, opts.market);

    // Кабинеты Meta — отдельными ключами meta_ads_<id> (колонка «Кабинет» в рабочей области).
    const dsExpr = this.effectiveDataSourceSql();
    qb.select(dsExpr, 'dataSource')
      .addSelect('COALESCE(t.source, \'\')', 'source')
      .addSelect('COALESCE(t.medium, \'\')', 'medium')
      .addSelect('t.currency', 'currency')
      .addSelect('COALESCE(SUM(t.sessions), 0)', 'sessions')
      .addSelect('COALESCE(SUM(t.clicks), 0)', 'clicks')
      .addSelect('COALESCE(SUM(t.impressions), 0)', 'impressions')
      .addSelect('COALESCE(SUM(t.leads), 0)', 'leads')
      .addSelect('COALESCE(SUM(t.revenue), 0)', 'revenue')
      .addSelect('COALESCE(SUM(t.cost), 0)', 'cost')
      .groupBy(dsExpr)
      .addGroupBy('t.source')
      .addGroupBy('t.medium')
      .addGroupBy('t.currency');
    if (opts.grain !== 'channel') {
      qb.addSelect('COALESCE(t.campaign, \'\')', 'campaign').addGroupBy('t.campaign');
    }
    if (opts.grain === 'daily') {
      qb.addSelect('t.date', 'date')
        .addSelect('COALESCE(t.country, \'\')', 'country')
        .addGroupBy('t.date')
        .addGroupBy('t.country')
        .orderBy('t.date', 'DESC');
    } else {
      qb.orderBy(
        'COALESCE(SUM(t.cost), 0) + COALESCE(SUM(t.clicks), 0) + COALESCE(SUM(t.sessions), 0)',
        'DESC',
      );
    }
    const raw = await qb.limit(limit + 1).getRawMany();
    const num = (v: unknown) => Number(v != null && v !== '' ? v : 0) || 0;
    const rows = raw.slice(0, limit).map((r) => ({
      date:
        opts.grain === 'daily' && r.date
          ? r.date instanceof Date
            ? r.date.toISOString().slice(0, 10)
            : String(r.date).slice(0, 10)
          : null,
      dataSource: String(r.dataSource || ''),
      source: String(r.source || ''),
      medium: String(r.medium || ''),
      campaign: String(r.campaign || ''),
      country: String(r.country || ''),
      sessions: num(r.sessions),
      clicks: num(r.clicks),
      impressions: num(r.impressions),
      leads: num(r.leads),
      revenue: Math.round(num(r.revenue) * 100) / 100,
      cost: Math.round(num(r.cost) * 100) / 100,
      currency: String(r.currency || 'EUR'),
    }));
    return { rows, truncated: raw.length > limit };
  }
  async getTrafficChannelsStats(
    tenantId: string,
    from?: string,
    to?: string,
    dataSource?: string,
    /** Лимит строк детализации (после GROUP BY); тоталы и провайдеры — полные. */
    itemsLimit = 14_000,
    /** ISO2 код рынка (см. marketing-market-catalog.ts) — уже разрешённый, не свободный текст. */
    market?: string,
    /** Для ИИ: кабинеты Meta отдельными ключами meta_ads_<id> (как google_ads_<cid>). UI — без. */
    opts?: { splitMetaAccounts?: boolean },
  ): Promise<MarketingTrafficChannelsStats> {
    const dsExpr = opts?.splitMetaAccounts ? this.effectiveDataSourceSql() : 't.dataSource';
    const qb = this.trafficRepo
      .createQueryBuilder('t')
      .where('t.tenantId = :tenantId', { tenantId });
    if (from) qb.andWhere('t.date >= :from', { from });
    if (to) qb.andWhere('t.date <= :to', { to });
    this.applyDataSourceFilter(qb, dataSource);
    this.applyMarketFilter(qb, market);

    const num = (v: string | number | null | undefined) =>
      Number(v != null && v !== '' ? v : 0) || 0;

    const [totalRows, totalsRaw, curRaw, itemRaw, provRaw, dataSourceLabels, integrationLabels] =
      await Promise.all([
        qb.clone().getCount(),
        qb
          .clone()
          .select('COALESCE(SUM(t.sessions), 0)', 'totalSessions')
          .addSelect('COALESCE(SUM(t.clicks), 0)', 'totalClicks')
          .addSelect('COALESCE(SUM(t.leads), 0)', 'totalLeads')
          .addSelect('COALESCE(SUM(t.revenue), 0)', 'totalRevenue')
          .addSelect('COALESCE(SUM(t.impressions), 0)', 'totalImpressions')
          .addSelect('COALESCE(SUM(t.cost), 0)', 'totalCost')
          .addSelect('COALESCE(SUM(t.conversions), 0)', 'totalConversions')
          .addSelect('COALESCE(SUM(t."conversionValue"), 0)', 'totalConversionValue')
          .addSelect('COALESCE(SUM(t."cartValue"), 0)', 'totalCartValue')
          .getRawOne(),
        qb
          .clone()
          .select('t.currency', 'currency')
          .distinct(true)
          .orderBy('t.currency', 'ASC')
          .getRawMany(),
        qb
          .clone()
          .select(dsExpr, 'dataSource')
          .addSelect('t.integrationId', 'integrationId')
          .addSelect('t.source', 'source')
          .addSelect('t.medium', 'medium')
          .addSelect('t.campaign', 'campaign')
          .addSelect('COALESCE(SUM(t.sessions), 0)', 'sessions')
          .addSelect('COALESCE(SUM(t.clicks), 0)', 'clicks')
          .addSelect('COALESCE(SUM(t.leads), 0)', 'leads')
          .addSelect('COALESCE(SUM(t.revenue), 0)', 'revenue')
          .addSelect('COALESCE(SUM(t.impressions), 0)', 'impressions')
          .addSelect('COALESCE(SUM(t.cost), 0)', 'cost')
          .addSelect('COALESCE(SUM(t.conversions), 0)', 'conversions')
          .addSelect('COALESCE(SUM(t."conversionValue"), 0)', 'conversionValue')
          .addSelect('COALESCE(SUM(t."cartValue"), 0)', 'cartValue')
          .addSelect(CURRENCY_BY_MONEY_SQL, 'currency')
          .groupBy(dsExpr)
          .addGroupBy('t.integrationId')
          .addGroupBy('t.source')
          .addGroupBy('t.medium')
          .addGroupBy('t.campaign')
          // Иначе при GA4 с сотнями тысяч комбинаций UI и JSON «захлёбываются»; тоталы/провайдеры — отдельными запросами.
          .orderBy(
            'COALESCE(SUM(t.sessions), 0) + COALESCE(SUM(t.clicks), 0) + COALESCE(SUM(t.impressions), 0) + ABS(COALESCE(SUM(t.revenue), 0)) + ABS(COALESCE(SUM(t.cost), 0))',
            'DESC',
          )
          .limit(Math.min(Math.max(itemsLimit, 2_000), 80_000))
          .getRawMany(),
        qb
          .clone()
          .select(dsExpr, 'dataSource')
          .addSelect('COUNT(*)', 'rowCount')
          .addSelect('COALESCE(SUM(t.sessions), 0)', 'sessions')
          .addSelect('COALESCE(SUM(t.clicks), 0)', 'clicks')
          .addSelect('COALESCE(SUM(t.leads), 0)', 'leads')
          .addSelect('COALESCE(SUM(t.revenue), 0)', 'revenue')
          .addSelect('COALESCE(SUM(t.impressions), 0)', 'impressions')
          .addSelect('COALESCE(SUM(t.cost), 0)', 'cost')
          .addSelect('COALESCE(SUM(t.conversions), 0)', 'conversions')
          .addSelect('COALESCE(SUM(t."conversionValue"), 0)', 'conversionValue')
          .addSelect('COALESCE(SUM(t."cartValue"), 0)', 'cartValue')
          .addSelect(CURRENCY_BY_MONEY_SQL, 'currency')
          .groupBy(dsExpr)
          .getRawMany(),
        this.buildMarketingDataSourceLabels(tenantId),
        this.buildMarketingIntegrationLabels(tenantId),
      ]);

    const currenciesPresent = (curRaw as { currency?: string }[])
      .map((r) => normTrafficCurrency(r.currency))
      .filter((c, i, a) => c && a.indexOf(c) === i)
      .sort();
    const currency =
      currenciesPresent.length === 0
        ? 'EUR'
        : currenciesPresent.length === 1
          ? currenciesPresent[0]
          : 'MIXED';

    const items = (itemRaw as Record<string, unknown>[]).map((r) => {
      const dsRaw = r.dataSource != null ? String(r.dataSource).trim() : '';
      const ds = dsRaw || '_none';
      return {
        dataSource: ds && ds !== '_none' ? ds : null,
        integrationId:
          r.integrationId != null && String(r.integrationId).trim() !== ''
            ? String(r.integrationId)
            : null,
        source:
          r.source != null && String(r.source).trim() !== ''
            ? String(r.source)
            : null,
        medium:
          r.medium != null && String(r.medium).trim() !== ''
            ? String(r.medium)
            : null,
        campaign: sanitizeTrafficText(
          r.campaign != null ? String(r.campaign) : undefined,
        ),
        sessions: num(r.sessions as string),
        clicks: num(r.clicks as string),
        leads: num(r.leads as string),
        revenue: num(r.revenue as string),
        impressions: num(r.impressions as string),
        cost: num(r.cost as string),
        conversions: num(r.conversions as string),
        conversionValue: num(r.conversionValue as string),
        cartValue: num(r.cartValue as string),
        currency: normTrafficCurrency(r.currency as string),
      };
    });

    const providerBreakdown: MarketingTrafficProviderBreakdown[] = (
      provRaw as Record<string, unknown>[]
    )
      .map((r) => {
        const dsRaw = r.dataSource != null ? String(r.dataSource).trim() : '';
        const key = dsRaw || '_none';
      return {
          dataSource: key === '_none' ? 'unknown' : key,
          rowCount: num(r.rowCount as string),
          sessions: num(r.sessions as string),
          clicks: num(r.clicks as string),
          leads: num(r.leads as string),
          revenue: num(r.revenue as string),
          impressions: num(r.impressions as string),
          cost: num(r.cost as string),
          conversions: num(r.conversions as string),
          conversionValue: num(r.conversionValue as string),
          cartValue: num(r.cartValue as string),
          currency: normTrafficCurrency(r.currency as string),
        };
      })
      .sort((a, b) => a.dataSource.localeCompare(b.dataSource));

    const dsSet = new Set<string>();
    for (const it of items) {
      if (it.dataSource) dsSet.add(it.dataSource);
    }
    for (const p of providerBreakdown) {
      dsSet.add(p.dataSource);
    }

    const tr = totalsRaw as Record<string, unknown> | undefined;
    return {
      from: from ?? null,
      to: to ?? null,
      currency,
      currenciesPresent,
      totalSessions: num(tr?.totalSessions as string),
      totalLeads: num(tr?.totalLeads as string),
      totalRevenue: num(tr?.totalRevenue as string),
      totalClicks: num(tr?.totalClicks as string),
      totalImpressions: num(tr?.totalImpressions as string),
      totalCost: num(tr?.totalCost as string),
      /** Конверсии и их ценность по данным рекламных площадок (Google Ads / Meta). */
      totalConversions: num(tr?.totalConversions as string),
      totalConversionValue: num(tr?.totalConversionValue as string),
      totalCartValue: num(tr?.totalCartValue as string),
      totalRows,
      dataSources: [...dsSet].sort(),
      providerBreakdown,
      dataSourceLabels,
      integrationLabels,
      items,
    };
  }

  /**
   * Список кампаний для страницы «Кампании»: группировка, фильтры, сортировка и постраничная
   * выдача на сервере — в браузер уходит одна страница (кампаний бывают тысячи, особенно из GA4).
   * value = выручка + ценность конверсий: у GA4 заполнена выручка, у рекламных кабинетов — ценность
   * конверсий, у одной строки обычно только одно из двух.
   */
  async getCampaignsTable(
    tenantId: string,
    p: {
      from?: string;
      to?: string;
      dataSource?: string;
      q?: string;
      source?: string;
      medium?: string;
      onlySpend?: boolean;
      group?: 'campaign' | 'full';
      sort?: string;
      dir?: 'asc' | 'desc';
      page?: number;
      pageSize?: number;
    },
  ) {
    const num = (v: unknown) => Number(v != null && v !== '' ? v : 0) || 0;
    const base = this.trafficRepo.createQueryBuilder('t').where('t.tenantId = :tenantId', { tenantId });
    if (p.from) base.andWhere('t.date >= :from', { from: p.from });
    if (p.to) base.andWhere('t.date <= :to', { to: p.to });
    this.applyDataSourceFilter(base, p.dataSource);

    // варианты для фильтров источника и канала — по периоду и источнику данных, без остальных фильтров
    const facetOf = (col: 'source' | 'medium') =>
      base
        .clone()
        .select(`t.${col}`, 'v')
        .addSelect('COALESCE(SUM(t.sessions), 0) + COALESCE(SUM(t.clicks), 0) + COALESCE(SUM(t.impressions), 0)', 'w')
        .andWhere(`COALESCE(t.${col}, '') <> ''`)
        .groupBy(`t.${col}`)
        .orderBy('w', 'DESC')
        .limit(80)
        .getRawMany();

    const qb = base.clone();
    const q = (p.q ?? '').trim().slice(0, 120);
    if (q) qb.andWhere(`t.campaign ILIKE :q ESCAPE '\\'`, { q: `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` });
    if (p.source) qb.andWhere('t.source = :src', { src: p.source });
    if (p.medium) qb.andWhere('t.medium = :med', { med: p.medium });

    const full = p.group === 'full';
    const valueSql = 'COALESCE(SUM(t.revenue), 0) + COALESCE(SUM(t."conversionValue"), 0)';
    const costSql = 'COALESCE(SUM(t.cost), 0)';
    // для сортировки деньги в евро по курсу — иначе 20 000 TRY «больше» 1 000 EUR
    const rates = await this.currencyRates.getRates().catch(() => ({} as Record<string, number>));
    const fxCases = Object.entries(rates)
      .filter(([c, r]) => /^[A-Z]{3}$/.test(c) && Number(r) > 0)
      .map(([c, r]) => `WHEN '${c}' THEN ${Number(r)}`)
      .join(' ');
    const fx = fxCases ? `(CASE UPPER(COALESCE(t.currency, 'EUR')) ${fxCases} ELSE 1 END)` : '1';
    const costEurSql = `COALESCE(SUM(t.cost / ${fx}), 0)`;
    const valueEurSql = `COALESCE(SUM((COALESCE(t.revenue, 0) + COALESCE(t."conversionValue", 0)) / ${fx}), 0)`;
    const grouped = qb
      .clone()
      .select('t.dataSource', 'dataSource')
      .addSelect('t.campaign', 'campaign')
      .addSelect(full ? 't.source' : `(ARRAY_AGG(t.source ORDER BY COALESCE(t.sessions,0) + COALESCE(t.clicks,0) DESC))[1]`, 'source')
      .addSelect(full ? 't.medium' : `(ARRAY_AGG(t.medium ORDER BY COALESCE(t.sessions,0) + COALESCE(t.clicks,0) DESC))[1]`, 'medium')
      .addSelect(full ? '1' : 'COUNT(DISTINCT t.source)', 'sourcesCount')
      .addSelect('COALESCE(SUM(t.impressions), 0)', 'impressions')
      .addSelect('COALESCE(SUM(t.clicks), 0)', 'clicks')
      .addSelect('COALESCE(SUM(t.sessions), 0)', 'sessions')
      .addSelect('COALESCE(SUM(t.leads), 0)', 'leads')
      .addSelect('COALESCE(SUM(t.conversions), 0)', 'conversions')
      .addSelect(costSql, 'cost')
      .addSelect(valueSql, 'value')
      .addSelect(CURRENCY_BY_MONEY_SQL, 'currency')
      .groupBy('t.dataSource')
      .addGroupBy('t.campaign');
    if (full) grouped.addGroupBy('t.source').addGroupBy('t.medium');
    // пустые комбинации (ни трафика, ни денег) не показываем
    grouped.having(
      `COALESCE(SUM(t.sessions), 0) + COALESCE(SUM(t.clicks), 0) + COALESCE(SUM(t.impressions), 0) + ${costSql} + ABS(${valueSql}) > 0`,
    );
    if (p.onlySpend) grouped.andHaving(`${costSql} > 0`);

    const SORTS: Record<string, string> = {
      campaign: 'LOWER(COALESCE(t.campaign, \'\'))',
      impressions: 'COALESCE(SUM(t.impressions), 0)',
      clicks: 'COALESCE(SUM(t.clicks), 0)',
      sessions: 'COALESCE(SUM(t.sessions), 0)',
      conversions: 'COALESCE(SUM(t.conversions), 0) + COALESCE(SUM(t.leads), 0)',
      cost: costEurSql,
      value: valueEurSql,
      roas: `(${valueSql}) / NULLIF(${costSql}, 0)`,
    };
    const sortExpr = SORTS[p.sort || ''] || costEurSql;
    const dir = p.dir === 'asc' ? 'ASC' : 'DESC';
    const pageSize = Math.min(Math.max(Number(p.pageSize) || 50, 10), 200);
    const page = Math.max(Number(p.page) || 1, 1);

    const [countRaw, rowsRaw, sources, mediums] = await Promise.all([
      this.trafficRepo.manager
        .createQueryBuilder()
        .select('COUNT(*)', 'n')
        .from(`(${grouped.getQuery()})`, 'x')
        .setParameters(grouped.getParameters())
        .getRawOne(),
      grouped
        .clone()
        .orderBy(sortExpr, dir, 'NULLS LAST')
        .addOrderBy('t.campaign', 'ASC')
        .offset((page - 1) * pageSize)
        .limit(pageSize)
        .getRawMany(),
      facetOf('source'),
      facetOf('medium'),
    ]);

    const total = num(countRaw?.n);
    const rows = (rowsRaw as Record<string, unknown>[]).map((r) => {
      const cost = num(r.cost);
      const value = num(r.value);
      return {
        dataSource: r.dataSource != null && String(r.dataSource).trim() ? String(r.dataSource) : null,
        campaign: sanitizeTrafficText(r.campaign != null ? String(r.campaign) : undefined),
        source: r.source != null && String(r.source).trim() ? String(r.source) : null,
        medium: r.medium != null && String(r.medium).trim() ? String(r.medium) : null,
        sourcesCount: num(r.sourcesCount),
        impressions: num(r.impressions),
        clicks: num(r.clicks),
        sessions: num(r.sessions),
        leads: num(r.leads),
        conversions: num(r.conversions),
        cost,
        value,
        roas: cost > 0 && value > 0 ? Math.round((value / cost) * 100) / 100 : null,
        currency: normTrafficCurrency(r.currency as string),
      };
    });
    return {
      total,
      page,
      pageSize,
      pages: Math.max(1, Math.ceil(total / pageSize)),
      rows,
      facets: {
        sources: (sources as Array<{ v: string }>).map((x) => String(x.v)),
        mediums: (mediums as Array<{ v: string }>).map((x) => String(x.v)),
      },
    };
  }

  private async buildMarketingIntegrationLabels(
    tenantId: string,
  ): Promise<Record<string, string>> {
    const rows = await this.integrationRepo.find({
      where: { tenantId },
      select: ['id', 'name', 'primaryId'],
    });
    const out: Record<string, string> = {};
    for (const r of rows) {
      out[r.id] = (r.name || '').trim() || (r.primaryId || '').trim() || r.id;
    }
    return out;
  }

  /** Фильтр окна канала: подстрока в названии кампании и/или страна (ISO2, '-' — не определена). */
  private applyDrilldownFilter(
    qb: SelectQueryBuilder<MarketingTraffic>,
    drill?: { q?: string; country?: string },
  ): void {
    // Турецкие буквы сворачиваем с обеих сторон: «ingiltere» находит «İngiltere», «kampanyasi» — «Kampanyası».
    const fold = (v: string) =>
      v
        .toLocaleLowerCase('tr')
        .replace(/\u0307/g, '')
        .replace(/[ışçğöüâîû]/g, (ch) => 'iscgouaiu'['ışçğöüâîû'.indexOf(ch)]);
    const q = fold((drill?.q ?? '').trim().slice(0, 120));
    if (q) {
      const esc = q.replace(/[\\%_]/g, (c) => `\\${c}`);
      qb.andWhere(
        `translate(lower(COALESCE(t.campaign, '')), 'ışçğöüâîû' || chr(775), 'iscgouaiu') LIKE :drillQ`,
        { drillQ: `%${esc}%` },
      );
    }
    const c = (drill?.country ?? '').trim().toUpperCase();
    if (c === '-') {
      qb.andWhere(`NULLIF(TRIM(COALESCE(t.country, '')), '') IS NULL`);
    } else if (/^[A-Z]{2}$/.test(c)) {
      qb.andWhere('UPPER(TRIM(t.country)) = :drillCountry', { drillCountry: c });
    }
  }

  /**
   * Дневные агрегаты по marketing_traffic для графиков в UI (один канал или только строки без dataSource).
   */
  async getTrafficDailySeries(
    tenantId: string,
    from?: string,
    to?: string,
    dataSource?: string,
    onlyUnattributed?: boolean,
    market?: string,
    /** Один кабинет Meta Ads (marketing_traffic.integrationId). */
    integrationId?: string,
    /** Поиск по кампании / страна из окна канала. */
    drill?: { q?: string; country?: string },
  ): Promise<{ series: MarketingTrafficDailyPoint[] }> {
    const qb = this.trafficRepo
      .createQueryBuilder('t')
      .where('t.tenantId = :tenantId', { tenantId });
    if (from) qb.andWhere('t.date >= :from', { from });
    if (to) qb.andWhere('t.date <= :to', { to });
    this.applyMarketFilter(qb, market);
    if (onlyUnattributed) {
      qb.andWhere('(t.dataSource IS NULL OR t.dataSource = :empty)', {
        empty: '',
      });
    } else {
      this.applyDataSourceFilter(qb, dataSource);
    }
    if (integrationId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(integrationId)) {
      qb.andWhere('t.integrationId = :integrationId', { integrationId });
    }
    this.applyDrilldownFilter(qb, drill);

    const num = (v: string | number | null | undefined) =>
      Number(v != null && v !== '' ? v : 0) || 0;

    const raw = await qb
      // Cast to text in SQL rather than relying on JS-side String(dateObject) — the pg driver
      // returns DATE columns from getRawMany() as JS Date objects (raw results skip TypeORM's
      // own entity-hydration string transformer), and String(date).slice(0, 10) on a Date's
      // default toString() ("Tue Sep 01 2026 ...") silently produces a garbage/wrong-year
      // string instead of "2026-09-01".
      .select("to_char(t.date, 'YYYY-MM-DD')", 'date')
      .addSelect('COALESCE(SUM(t.sessions), 0)', 'sessions')
      .addSelect('COALESCE(SUM(t.clicks), 0)', 'clicks')
      .addSelect('COALESCE(SUM(t.leads), 0)', 'leads')
      .addSelect('COALESCE(SUM(t.revenue), 0)', 'revenue')
      .addSelect('COALESCE(SUM(t.cost), 0)', 'cost')
      .addSelect('COALESCE(SUM(t.impressions), 0)', 'impressions')
      .groupBy('t.date')
      .orderBy('t.date', 'ASC')
      .getRawMany();

    const series: MarketingTrafficDailyPoint[] = (raw as Record<string, unknown>[]).map(
      (r) => ({
        date: String(r.date ?? ''),
        sessions: num(r.sessions as string),
        clicks: num(r.clicks as string),
        leads: num(r.leads as string),
        revenue: num(r.revenue as string),
        cost: num(r.cost as string),
        impressions: num(r.impressions as string),
      }),
    );

    return { series };
  }

  /**
   * Расход/выручка по месяцам В РАЗРЕЗЕ каждого dataSource (аккаунта/канала) за период —
   * готовая сводная таблица (месяцы × источники), а не сырые дневные точки. Так ИИ-ассистенту
   * не нужно самому суммировать десятки дневных точек по 5-10 аккаунтам в уме — источник частых
   * ошибок (неверные суммы по месяцам, "додуманные" нули), которые не ловятся на уровне данных.
   */
  async getTrafficMonthlyBreakdown(
    tenantId: string,
    from?: string,
    to?: string,
    dataSource?: string,
    market?: string,
    groupBy: 'dataSource' | 'market' = 'dataSource',
  ): Promise<{
    months: string[];
    rows: Array<{
      dataSource: string;
      label: string;
      currency: string;
      monthly: Record<string, number>;
      totalCost: number;
    }>;
  }> {
    if (groupBy === 'market') {
      return this.getTrafficMonthlyMarketBreakdown(tenantId, from, to, dataSource);
    }

    const qb = this.trafficRepo
      .createQueryBuilder('t')
      .where('t.tenantId = :tenantId', { tenantId });
    if (from) qb.andWhere('t.date >= :from', { from });
    if (to) qb.andWhere('t.date <= :to', { to });
    this.applyDataSourceFilter(qb, dataSource);
    this.applyMarketFilter(qb, market);

    // Кабинеты Meta — отдельными строками (meta_ads_<id>), как аккаунты Google Ads.
    const dsExpr = this.effectiveDataSourceSql();
    const raw = await qb
      .select(dsExpr, 'dataSource')
      .addSelect("to_char(date_trunc('month', t.date), 'YYYY-MM')", 'month')
      .addSelect('COALESCE(SUM(t.cost), 0)', 'cost')
      .addSelect(CURRENCY_BY_MONEY_SQL, 'currency')
      .groupBy(dsExpr)
      .addGroupBy("date_trunc('month', t.date)")
      .orderBy(dsExpr, 'ASC')
      .addOrderBy("date_trunc('month', t.date)", 'ASC')
      .getRawMany();

    const dataSourceLabels = await this.buildMarketingDataSourceLabels(tenantId);

    const monthsSet = new Set<string>();
    const byDs = new Map<string, { monthly: Record<string, number>; currency: string }>();
    for (const r of raw as Record<string, unknown>[]) {
      const dsRaw = r.dataSource != null ? String(r.dataSource).trim() : '';
      const ds = dsRaw || '_none';
      const month = String(r.month ?? '');
      if (!month) continue;
      monthsSet.add(month);
      const cost = Number(r.cost) || 0;
      const cur = normTrafficCurrency(r.currency as string);
      if (!byDs.has(ds)) byDs.set(ds, { monthly: {}, currency: cur });
      const entry = byDs.get(ds)!;
      entry.monthly[month] = (entry.monthly[month] || 0) + cost;
      if (cur) entry.currency = cur;
    }

    const months = [...monthsSet].sort();
    const rows = [...byDs.entries()]
      .map(([ds, v]) => ({
        dataSource: ds,
        label: ds === '_none' ? 'Без источника' : dataSourceLabels[ds] || ds,
        currency: v.currency,
        monthly: v.monthly,
        totalCost: Object.values(v.monthly).reduce((s, x) => s + x, 0),
      }))
      .sort((a, b) => b.totalCost - a.totalCost);

    return { months, rows };
  }

  /**
   * То же самое, что getTrafficMonthlyBreakdown, но строки — рынки (та же эвристика, что и
   * getMarketingMarketsBreakdown: resolveRowMarket по campaign/country), а не dataSource.
   * У большинства источников нет отдельного поля страны в БД, поэтому классификация идёт
   * построчно в JS после агрегации по (campaign, country, месяц) — считать это одним SQL
   * GROUP BY по стране нельзя, т.к. "страна" не сама колонка, а вывод из имени кампании.
   * Раньше модель пыталась собрать эту же таблицу сама — вызывая инструмент отдельно на каждую
   * страну (10+ вызовов) и упираясь в лимит раундов, из-за чего часть строк заполнялась нулями
   * вместо реальных данных. Здесь всё считается одним проходом по всем строкам сразу.
   */
  private async getTrafficMonthlyMarketBreakdown(
    tenantId: string,
    from?: string,
    to?: string,
    dataSource?: string,
  ): Promise<{
    months: string[];
    rows: Array<{
      dataSource: string;
      label: string;
      currency: string;
      monthly: Record<string, number>;
      totalCost: number;
    }>;
  }> {
    const qb = this.trafficRepo
      .createQueryBuilder('t')
      .where('t.tenantId = :tenantId', { tenantId });
    if (from) qb.andWhere('t.date >= :from', { from });
    if (to) qb.andWhere('t.date <= :to', { to });
    this.applyDataSourceFilter(qb, dataSource);

    const raw = await qb
      .select('t.campaign', 'campaign')
      .addSelect('t.country', 'country')
      .addSelect('t.dataSource', 'dataSource')
      .addSelect("to_char(date_trunc('month', t.date), 'YYYY-MM')", 'month')
      .addSelect('COALESCE(SUM(t.cost), 0)', 'cost')
      .addSelect(CURRENCY_BY_MONEY_SQL, 'currency')
      .groupBy('t.campaign')
      .addGroupBy('t.country')
      .addGroupBy('t.dataSource')
      .addGroupBy("date_trunc('month', t.date)")
      .limit(80_000)
      .getRawMany();

    const monthsSet = new Set<string>();
    const byMarket = new Map<string, { monthly: Record<string, number>; currency: string }>();
    for (const r of raw as Record<string, unknown>[]) {
      const month = String(r.month ?? '');
      if (!month) continue;
      monthsSet.add(month);
      const campaign = r.campaign != null ? String(r.campaign) : null;
      const country = r.country != null ? String(r.country) : null;
      const code =
        resolveRowMarket(campaign, country, r.dataSource != null ? String(r.dataSource) : null) || 'UNCLASSIFIED';
      const cost = Number(r.cost) || 0;
      const cur = normTrafficCurrency(r.currency as string);
      if (!byMarket.has(code)) byMarket.set(code, { monthly: {}, currency: cur });
      const entry = byMarket.get(code)!;
      entry.monthly[month] = (entry.monthly[month] || 0) + cost;
      if (cur) entry.currency = cur;
    }

    const months = [...monthsSet].sort();
    const rows = [...byMarket.entries()]
      .map(([code, v]) => ({
        dataSource: code,
        label: code === 'UNCLASSIFIED' ? 'Без определённого рынка' : marketLabel(code),
        currency: v.currency,
        monthly: v.monthly,
        totalCost: Object.values(v.monthly).reduce((s, x) => s + x, 0),
      }))
      .sort((a, b) => b.totalCost - a.totalCost);

    return { months, rows };
  }

  /**
   * Агрегат по стране (ISO2 в поле country) за период и канал — для карты и таблицы в UI.
   */
  /**
   * GA4 по доменам: разбивка за период + сигналы об обрыве выручки (всегда по последним 90 дням,
   * независимо от выбранного периода — обрыв важен «сейчас»).
   */
  async getGa4HostBreakdown(
    tenantId: string,
    from?: string,
    to?: string,
  ): Promise<{
    items: Array<{ dataSource: string; host: string; sessions: number; purchases: number; revenue: number; currency: string }>;
    alerts: Array<{
      type: 'revenue_stopped' | 'purchases_without_value' | 'no_revenue';
      dataSource: string;
      host: string | null;
      lastRevenueDate?: string;
      daysSince?: number;
      sessionsSince?: number;
      purchases?: number;
      sessions?: number;
    }>;
    dataSourceLabels: Record<string, string>;
  }> {
    const qb = this.ga4HostRepo
      .createQueryBuilder('h')
      .select('h.dataSource', 'dataSource')
      .addSelect('h.host', 'host')
      .addSelect('COALESCE(SUM(h.sessions), 0)', 'sessions')
      .addSelect('COALESCE(SUM(h.purchases), 0)', 'purchases')
      .addSelect('COALESCE(SUM(h.revenue), 0)', 'revenue')
      .addSelect('MAX(h.currency)', 'currency')
      .where('h.tenantId = :tenantId', { tenantId })
      .groupBy('h.dataSource')
      .addGroupBy('h.host')
      .orderBy('COALESCE(SUM(h.sessions), 0)', 'DESC');
    if (from) qb.andWhere('h.date >= :from', { from });
    if (to) qb.andWhere('h.date <= :to', { to });
    const num = (v: unknown) => Number(v) || 0;
    const items = (await qb.getRawMany()).map((r: Record<string, unknown>) => ({
      dataSource: String(r.dataSource),
      host: String(r.host),
      sessions: num(r.sessions),
      purchases: num(r.purchases),
      revenue: num(r.revenue),
      currency: String(r.currency || 'EUR'),
    }));

    const since = new Date();
    since.setUTCDate(since.getUTCDate() - 90);
    const daily = (await this.ga4HostRepo
      .createQueryBuilder('h')
      .select(['h.dataSource AS "dataSource"', 'h.host AS host', 'h.date AS date', 'h.sessions AS sessions', 'h.purchases AS purchases', 'h.revenue AS revenue'])
      .where('h.tenantId = :tenantId', { tenantId })
      .andWhere('h.date >= :since', { since: since.toISOString().slice(0, 10) })
      .orderBy('h.date', 'ASC')
      .getRawMany()) as Array<{ dataSource: string; host: string; date: string | Date; sessions: unknown; purchases: unknown; revenue: unknown }>;

    const DAY = 86_400_000;
    const iso = (d: string | Date) => (typeof d === 'string' ? d.slice(0, 10) : d.toISOString().slice(0, 10));
    const byHost = new Map<string, Array<{ date: string; sessions: number; purchases: number; revenue: number }>>();
    const lastDateByDs = new Map<string, string>();
    for (const r of daily) {
      const d = iso(r.date);
      const k = `${r.dataSource}\t${r.host}`;
      if (!byHost.has(k)) byHost.set(k, []);
      byHost.get(k)!.push({ date: d, sessions: num(r.sessions), purchases: num(r.purchases), revenue: num(r.revenue) });
      if ((lastDateByDs.get(r.dataSource) || '') < d) lastDateByDs.set(r.dataSource, d);
    }

    const alerts: Awaited<ReturnType<MarketingService['getGa4HostBreakdown']>>['alerts'] = [];
    const dsTotals = new Map<string, { sessions: number; purchases: number; revenue: number }>();
    for (const [k, days] of byHost) {
      const [dataSource, host] = k.split('\t');
      const t = dsTotals.get(dataSource) || { sessions: 0, purchases: 0, revenue: 0 };
      for (const d of days) {
        t.sessions += d.sessions;
        t.purchases += d.purchases;
        t.revenue += d.revenue;
      }
      dsTotals.set(dataSource, t);

      const today = Date.parse(`${lastDateByDs.get(dataSource)}T00:00:00Z`);
      const revDays = days.filter((d) => d.revenue > 0);
      if (revDays.length >= 3) {
        const first = Date.parse(`${revDays[0].date}T00:00:00Z`);
        const last = Date.parse(`${revDays[revDays.length - 1].date}T00:00:00Z`);
        const avgGap = (last - first) / DAY / (revDays.length - 1);
        const threshold = Math.max(4, Math.ceil(avgGap * 3));
        const daysSince = Math.round((today - last) / DAY);
        const before = days.filter((d) => Date.parse(`${d.date}T00:00:00Z`) <= last);
        const sessionsSince = days.filter((d) => Date.parse(`${d.date}T00:00:00Z`) > last).reduce((s, d) => s + d.sessions, 0);
        // Сколько покупок ожидалось бы при обычной конверсии домена — иначе в низкий сезон
        // несколько тихих дней на малом трафике выглядели бы как обрыв.
        const sessBefore = before.reduce((s, d) => s + d.sessions, 0);
        const buysBefore = before.reduce((s, d) => s + (d.purchases || (d.revenue > 0 ? 1 : 0)), 0);
        const expected = sessBefore > 0 ? (sessionsSince * buysBefore) / sessBefore : 0;
        if (daysSince >= threshold && sessionsSince >= 100 && expected >= 5) {
          alerts.push({ type: 'revenue_stopped', dataSource, host, lastRevenueDate: revDays[revDays.length - 1].date, daysSince, sessionsSince });
        }
      }
      const recent = days.filter((d) => Date.parse(`${d.date}T00:00:00Z`) > today - 14 * DAY);
      const recentPurchases = recent.reduce((s, d) => s + d.purchases, 0);
      if (recentPurchases >= 3 && recent.every((d) => d.revenue <= 0)) {
        alerts.push({ type: 'purchases_without_value', dataSource, host, purchases: Math.round(recentPurchases) });
      }
    }
    for (const [dataSource, t] of dsTotals) {
      if (t.sessions >= 1000 && t.purchases <= 0 && t.revenue <= 0) {
        alerts.push({ type: 'no_revenue', dataSource, host: null, sessions: t.sessions });
      }
    }

    return { items, alerts, dataSourceLabels: await this.buildMarketingDataSourceLabels(tenantId) };
  }

  async getTrafficByCountry(
    tenantId: string,
    from?: string,
    to?: string,
    dataSource?: string,
    onlyUnattributed?: boolean,
    /** Один кабинет Meta Ads (marketing_traffic.integrationId). */
    integrationId?: string,
    /** Поиск по кампании из окна канала (страну UI фильтрует сам по details). */
    drill?: { q?: string; country?: string },
  ): Promise<{
    rows: Array<{
      country: string | null;
      sessions: number;
      clicks: number;
      impressions: number;
      cost: number;
      currency: string;
    }>;
    /** Разбивка страны по кабинету и кампании (для раскрытия строки страны в UI). */
    details: Array<{
      country: string | null;
      integrationId: string | null;
      source: string | null;
      medium: string | null;
      campaign: string | null;
      sessions: number;
      clicks: number;
      leads: number;
      revenue: number;
      impressions: number;
      cost: number;
      currency: string;
    }>;
  }> {
    const qb = this.trafficRepo
      .createQueryBuilder('t')
      .where('t.tenantId = :tenantId', { tenantId });
    if (from) qb.andWhere('t.date >= :from', { from });
    if (to) qb.andWhere('t.date <= :to', { to });
    if (onlyUnattributed) {
      qb.andWhere('(t.dataSource IS NULL OR t.dataSource = :empty)', {
        empty: '',
      });
    } else {
      this.applyDataSourceFilter(qb, dataSource);
    }
    if (integrationId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(integrationId)) {
      qb.andWhere('t.integrationId = :integrationId', { integrationId });
    }
    this.applyDrilldownFilter(qb, drill);

    const num = (v: string | number | null | undefined) =>
      Number(v != null && v !== '' ? v : 0) || 0;

    const countryKeyExpr = `NULLIF(TRIM(UPPER(COALESCE(t.country, ''))), '')`;

    const [raw, detailRaw] = await Promise.all([
      qb
        .clone()
        .select(countryKeyExpr, 'country')
        .addSelect('COALESCE(SUM(t.sessions), 0)', 'sessions')
        .addSelect('COALESCE(SUM(t.clicks), 0)', 'clicks')
        .addSelect('COALESCE(SUM(t.impressions), 0)', 'impressions')
        .addSelect('COALESCE(SUM(t.cost), 0)', 'cost')
        .addSelect(CURRENCY_BY_MONEY_SQL, 'currency')
        .groupBy(countryKeyExpr)
        .orderBy('COALESCE(SUM(t.sessions), 0)', 'DESC')
        .getRawMany(),
      qb
        .clone()
        .select(countryKeyExpr, 'country')
        .addSelect('t.integrationId', 'integrationId')
        .addSelect('t.source', 'source')
        .addSelect('t.medium', 'medium')
        .addSelect('t.campaign', 'campaign')
        .addSelect('COALESCE(SUM(t.sessions), 0)', 'sessions')
        .addSelect('COALESCE(SUM(t.clicks), 0)', 'clicks')
        .addSelect('COALESCE(SUM(t.leads), 0)', 'leads')
        .addSelect('COALESCE(SUM(t.revenue), 0)', 'revenue')
        .addSelect('COALESCE(SUM(t.impressions), 0)', 'impressions')
        .addSelect('COALESCE(SUM(t.cost), 0)', 'cost')
        .addSelect(CURRENCY_BY_MONEY_SQL, 'currency')
        .groupBy(countryKeyExpr)
        .addGroupBy('t.integrationId')
        .addGroupBy('t.source')
        .addGroupBy('t.medium')
        .addGroupBy('t.campaign')
        .orderBy('COALESCE(SUM(t.cost), 0) + COALESCE(SUM(t.sessions), 0)', 'DESC')
        .limit(8000)
        .getRawMany(),
    ]);

    const rows = (raw as Record<string, unknown>[]).map((r) => {
      const c = r.country as string | null;
    return {
        country: c && String(c).trim() !== '' ? String(c).trim().toUpperCase() : null,
        sessions: num(r.sessions as string),
        clicks: num(r.clicks as string),
        impressions: num(r.impressions as string),
        cost: num(r.cost as string),
        currency: normTrafficCurrency(r.currency as string),
      };
    });

    const details = (detailRaw as Record<string, unknown>[]).map((r) => {
      const c = r.country as string | null;
      return {
        country: c && String(c).trim() !== '' ? String(c).trim().toUpperCase() : null,
        integrationId: r.integrationId != null ? String(r.integrationId) : null,
        source: r.source != null && String(r.source).trim() !== '' ? String(r.source) : null,
        medium: r.medium != null && String(r.medium).trim() !== '' ? String(r.medium) : null,
        campaign: sanitizeTrafficText(r.campaign != null ? String(r.campaign) : undefined),
        sessions: num(r.sessions as string),
        clicks: num(r.clicks as string),
        leads: num(r.leads as string),
        revenue: num(r.revenue as string),
        impressions: num(r.impressions as string),
        cost: num(r.cost as string),
        currency: normTrafficCurrency(r.currency as string),
      };
    });

    return { rows, details };
  }

  /**
   * Реальный список рынков, присутствующих в рекламных данных за период — для AI-чата:
   * определяет рынок каждой сгруппированной строки (GA4 country / префикс-тег кампании /
   * имя страны в тексте, см. marketing-market-catalog.ts) и агрегирует cost/sessions/etc
   * по рынку. Строки, для которых рынок не удалось определить, попадают в market:null
   * ("unclassified") — они НЕ должны молча растворяться в общих итогах отчёта по одной стране.
   */
  async getMarketingMarketsBreakdown(
    tenantId: string,
    from?: string,
    to?: string,
    dataSource?: string,
    /** Множители «исходная валюта → валюта отображения» (getMarketingFxRates().multiplyToDisplay):
     * если заданы, cost/revenue каждой строки пересчитываются ДО суммирования. */
    fxMultiply?: Record<string, number> | null,
  ): Promise<{
    /** Валюты исходных строк (до пересчёта) — больше одной значит, что без fxMultiply суммы смешаны. */
    currencies: string[];
    markets: Array<{
      code: string;
      label: string;
      campaigns: number;
      sessions: number;
      clicks: number;
      impressions: number;
      leads: number;
      revenue: number;
      cost: number;
    }>;
    unclassified: {
      campaigns: number;
      sessions: number;
      cost: number;
      sampleCampaigns: string[];
    };
  }> {
    const qb = this.trafficRepo
      .createQueryBuilder('t')
      .where('t.tenantId = :tenantId', { tenantId });
    if (from) qb.andWhere('t.date >= :from', { from });
    if (to) qb.andWhere('t.date <= :to', { to });
    this.applyDataSourceFilter(qb, dataSource);

    const num = (v: string | number | null | undefined) =>
      Number(v != null && v !== '' ? v : 0) || 0;

    const raw = await qb
      .select('t.campaign', 'campaign')
      .addSelect('t.country', 'country')
      .addSelect('t.dataSource', 'dataSource')
      .addSelect('t.currency', 'currency')
      .addSelect('COALESCE(SUM(t.sessions), 0)', 'sessions')
      .addSelect('COALESCE(SUM(t.clicks), 0)', 'clicks')
      .addSelect('COALESCE(SUM(t.impressions), 0)', 'impressions')
      .addSelect('COALESCE(SUM(t.leads), 0)', 'leads')
      .addSelect('COALESCE(SUM(t.revenue), 0)', 'revenue')
      .addSelect('COALESCE(SUM(t.cost), 0)', 'cost')
      .groupBy('t.campaign')
      .addGroupBy('t.country')
      .addGroupBy('t.dataSource')
      .addGroupBy('t.currency')
      .limit(20_000)
      .getRawMany();

    const byMarket = new Map<
      string,
      { campaigns: number; sessions: number; clicks: number; impressions: number; leads: number; revenue: number; cost: number }
    >();
    const unclassified = { campaigns: 0, sessions: 0, cost: 0, sampleCampaigns: [] as string[] };

    const currencies = new Set<string>();
    for (const r of raw as Record<string, unknown>[]) {
      const campaign = r.campaign != null ? String(r.campaign) : null;
      const country = r.country != null ? String(r.country) : null;
      const code = resolveRowMarket(campaign, country, r.dataSource != null ? String(r.dataSource) : null);
      const cur = (r.currency != null ? String(r.currency) : 'EUR').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3) || 'EUR';
      const rawCost = num(r.cost as string);
      if (rawCost) currencies.add(cur);
      const mult = fxMultiply ? fxMultiply[cur] : undefined;
      const k = mult != null && Number.isFinite(mult) ? mult : 1;
      const row = {
        sessions: num(r.sessions as string),
        clicks: num(r.clicks as string),
        impressions: num(r.impressions as string),
        leads: num(r.leads as string),
        revenue: num(r.revenue as string) * k,
        cost: rawCost * k,
      };
      if (!code) {
        unclassified.campaigns += 1;
        unclassified.sessions += row.sessions;
        unclassified.cost += row.cost;
        if (unclassified.sampleCampaigns.length < 15 && campaign) {
          unclassified.sampleCampaigns.push(campaign);
        }
        continue;
      }
      const acc = byMarket.get(code) || {
        campaigns: 0,
        sessions: 0,
        clicks: 0,
        impressions: 0,
        leads: 0,
        revenue: 0,
        cost: 0,
      };
      acc.campaigns += 1;
      acc.sessions += row.sessions;
      acc.clicks += row.clicks;
      acc.impressions += row.impressions;
      acc.leads += row.leads;
      acc.revenue += row.revenue;
      acc.cost += row.cost;
      byMarket.set(code, acc);
    }

    const markets = [...byMarket.entries()]
      .map(([code, acc]) => ({ code, label: marketLabel(code), ...acc }))
      .sort((a, b) => b.cost - a.cost || b.sessions - a.sessions);

    return { currencies: [...currencies].sort(), markets, unclassified };
  }

  /** Имена ресурсов GA4 из настроек интеграций (ключ dataSource = ga4_{propertyId}). */
  /** Подписи ключей источников (ga4_…, google_ads_…, meta_ads_<кабинет>) — для выгрузок в рабочую область. */
  getMarketingDataSourceLabels(tenantId: string): Promise<Record<string, string>> {
    return this.buildMarketingDataSourceLabels(tenantId);
  }

  private async buildMarketingDataSourceLabels(
    tenantId: string,
  ): Promise<Record<string, string>> {
    const rows = await this.integrationRepo.find({
      where: { tenantId },
      select: ['provider', 'primaryId', 'settings', 'name'],
    });
    const out: Record<string, string> = {};
    for (const r of rows) {
      const p = this.normalizeMarketingIntegrationProvider(r.provider);
      const isGa =
        p === 'ga4' ||
        p === 'google_analytics' ||
        p === 'google_analytics_4' ||
        p === 'google_analytics_ga4';
      if (!isGa) continue;
      const flat = this.flattenNestedIntegrationSettings(
        this.parseSettingsObject(r.settings),
      );
      const pid = this.pickFirstNonEmptyString([
        r.primaryId,
        flat.propertyId,
        flat.ga4PropertyId,
        flat.ga_property_id,
      ])
        ?.replace(/^properties\//i, '')
        .trim();
      if (!pid || !/^\d+$/.test(pid)) continue;
      const key = `ga4_${pid}`.slice(0, 80);
      const display = this.pickFirstNonEmptyString([
        flat.ga4PropertyDisplayName,
        flat.ga4_property_display_name,
        r.name,
      ]);
      if (display) out[key] = display;
    }

    for (const r of rows) {
      const p = this.normalizeMarketingIntegrationProvider(r.provider);
      if (p !== 'google_ads') continue;
      const flat = this.flattenNestedIntegrationSettings(
        this.parseSettingsObject(r.settings),
      );
      const pid = this.pickFirstNonEmptyString([
        r.primaryId,
        flat.customerId,
        flat.customer_id,
      ])?.replace(/\D/g, '');
      if (!pid || !/^\d{6,15}$/.test(pid)) continue;
      const mode = String(flat.googleAdsAccountMode || '').trim().toLowerCase();
      if (mode !== 'mcc_managed') {
        const key = marketingTrafficGoogleAdsDataSource(pid);
        if (!out[key]) {
          const lbl = String(r.name || '').trim();
          if (lbl) out[key] = lbl.slice(0, 200);
        }
        continue;
      }
      const lblMap = flat.googleAdsManagedAccountLabels ?? flat.google_ads_managed_account_labels;
      if (lblMap && typeof lblMap === 'object' && !Array.isArray(lblMap)) {
        for (const [cid, name] of Object.entries(lblMap as Record<string, unknown>)) {
          const d = String(cid).replace(/\D/g, '').trim();
          if (!d || !/^\d{6,15}$/.test(d)) continue;
          const nm = typeof name === 'string' ? name.trim() : String(name ?? '').trim();
          const key = marketingTrafficGoogleAdsDataSource(d);
          // Use the stored name; if absent fall back to the CID so every sub-account
          // tracked in settings gets an explicit entry in dataSourceLabels.
          if (!out[key]) out[key] = (nm || `Google Ads · ${d}`).slice(0, 200);
        }
      }
    }
    // Кабинеты Meta: meta_ads_<id кабинета> → название подключения (см. effectiveDataSourceSql).
    for (const r of rows) {
      if (!this.isMetaAdsProvider(this.normalizeMarketingIntegrationProvider(r.provider))) continue;
      const act = String(r.primaryId || '').replace(/\D/g, '');
      if (!act) continue;
      out[`meta_ads_${act}`.slice(0, 80)] = (r.name || '').trim() || `Meta Ads · ${act}`;
    }

    return out;
  }

  async importTraffic(
    tenantId: string,
    body: {
      items: Array<{
        date: string;
        source?: string;
        medium?: string;
        campaign?: string;
        country?: string;
        sessions?: number;
        clicks?: number;
        leads?: number;
        projects?: number;
        cost?: number;
        revenue?: number;
        currency?: string;
        impressions?: number;
        dataSource?: string;
      }>;
    },
  ): Promise<{ imported: number }> {
    const raw = Array.isArray(body?.items) ? body.items : [];
    const rows: MarketingTraffic[] = [];

    for (const it of raw) {
      if (!it?.date) continue;
      const ctry = it.country != null ? String(it.country).trim().toUpperCase().slice(0, 8) : '';
      const row = this.trafficRepo.create({
        tenantId,
        date: String(it.date).slice(0, 10),
        dataSource: it.dataSource?.trim() || 'import',
        source: sanitizeTrafficText(it.source),
        medium: sanitizeTrafficText(it.medium),
        campaign: sanitizeTrafficText(it.campaign),
        country: ctry || null,
        sessions: Math.max(0, Number(it.sessions) || 0),
        clicks: Math.max(0, Number(it.clicks) || 0),
        leads: Math.max(0, Number(it.leads) || 0),
        projects: Math.max(0, Number(it.projects) || 0),
        cost: String(Math.max(0, Number(it.cost) || 0)),
        revenue: String(Math.max(0, Number(it.revenue) || 0)),
        currency: (it.currency || 'EUR').slice(0, 8),
        impressions: Math.max(0, Number(it.impressions) || 0),
      });
      rows.push(row);
    }

    if (rows.length) await this.saveMarketingTrafficChunked(rows);
    return { imported: rows.length };
  }

  /**
   * WordPress Lumiva CRM Connector / Lumiva Wizard: POST с X-Api-Token и телом { items: [...] }.
   * Совместимо с плагином на сайте (send_to_crm).
   */
  async importCf7WordpressLeads(
    tenantId: string,
    body: { items?: unknown[] },
  ): Promise<{ created: number; skipped: number }> {
    const raw = Array.isArray(body?.items) ? body.items : [];
    let created = 0;
    let skipped = 0;
    for (const it of raw) {
      if (!it || typeof it !== 'object' || Array.isArray(it)) {
        skipped++;
        continue;
      }
      const o = it as Record<string, unknown>;
      const email = String(o.email ?? '').trim();
      const phone = String(o.phone ?? '').trim();
      if (!email && !phone) {
        skipped++;
        continue;
      }
      const name = String(o.name ?? 'Website form').slice(0, 250);
      const source = String(o.source ?? 'wordpress_cf7').slice(0, 120);
      const meta: Record<string, unknown> = {
        ...(typeof o.meta === 'object' && o.meta !== null && !Array.isArray(o.meta)
          ? (o.meta as Record<string, unknown>)
          : {}),
        site: o.site,
        form: o.form,
        message: o.message,
        lumivaWizardCf7: true,
      };
      await this.leadsService.createForTenant(tenantId, {
        name,
        email: email || undefined,
        phone: phone || undefined,
        source,
        status: 'new',
        meta,
      });
      created++;
    }
    return { created, skipped };
  }

  // --- UTM ---

  // ===== Ссылки с метками (хранилище + статистика) =====

  /**
   * Список ссылок со статистикой.
   *  - Лиды: заявки тенанта с теми же source / medium / campaign (и content / term, если они заданы у ссылки),
   *    созданные с даты создания ссылки; регистр не важен, лиды из корзины не считаются.
   *  - Переходы: сессии из подключённой аналитики (GA4 / Яндекс.Метрика) с теми же метками с даты создания.
   *    Если аналитика к CRM не подключена вовсе — `clicks: null` (в интерфейсе «—»), а не ложный ноль.
   */
  async listUtmLinks(tenantId: string) {
    const links = await this.utmLinkRepo.find({
      where: { tenantId },
      order: { createdAt: 'DESC' },
      take: 500,
    });
    const em = this.utmLinkRepo.manager;

    const [{ n }] = (await em.query(
      `SELECT COUNT(*)::int AS n FROM marketing_traffic
        WHERE "tenantId" = $1 AND ("dataSource" LIKE 'ga4%' OR "dataSource" = 'yandex_metrika')`,
      [tenantId],
    )) as Array<{ n: number }>;
    const hasTraffic = n > 0;

    const eq = (col: string, param: string) =>
      `(${param}::text IS NULL OR lower(coalesce(${col}, '')) = lower(${param}::text))`;

    const items = await Promise.all(
      links.map(async (l) => {
        const src = l.utmSource || null;
        const med = l.utmMedium || null;
        const camp = l.utmCampaign || null;
        const cont = l.utmContent || null;
        const term = l.utmTerm || null;
        const tagged = Boolean(src || med || camp);

        let leads = 0;
        let clicks: number | null = hasTraffic ? 0 : null;
        if (tagged) {
          const [lr] = (await em.query(
            `SELECT COUNT(*)::int AS n FROM leads
              WHERE "tenantId" = $1 AND "createdAt" >= $2
                AND NOT (COALESCE(meta::jsonb, '{}'::jsonb) @> '{"deleted":true}'::jsonb
                      OR COALESCE(meta::jsonb, '{}'::jsonb) @> '{"deleted":"true"}'::jsonb)
                AND ${eq('"utmSource"', '$3')} AND ${eq('"utmMedium"', '$4')}
                AND ${eq('"utmCampaign"', '$5')} AND ${eq('"utmContent"', '$6')}
                AND ${eq('"utmTerm"', '$7')}`,
            [tenantId, l.createdAt, src, med, camp, cont, term],
          )) as Array<{ n: number }>;
          leads = lr?.n ?? 0;

          if (hasTraffic) {
            // в аналитике нет разбивки по content / term — считаем по source / medium / campaign
            const [tr] = (await em.query(
              `SELECT COALESCE(SUM(sessions), 0)::bigint AS n FROM marketing_traffic
                WHERE "tenantId" = $1 AND date >= $2::date
                  AND ("dataSource" LIKE 'ga4%' OR "dataSource" = 'yandex_metrika')
                  AND ${eq('source', '$3')} AND ${eq('medium', '$4')} AND ${eq('campaign', '$5')}`,
              [tenantId, l.createdAt, src, med, camp],
            )) as Array<{ n: string }>;
            clicks = Number(tr?.n ?? 0);
          }
        }
        return { ...l, clicks, leads };
      }),
    );
    return { items, hasTraffic };
  }

  async createUtmLink(
    tenantId: string,
    user: { userId?: string | null; email?: string | null },
    dto: CreateUtmLinkDto,
  ) {
    const name = dto.name.trim();
    const baseUrl = dto.baseUrl.trim();
    if (!name) throw new BadRequestException('Name is required');
    if (!baseUrl) throw new BadRequestException('Base URL is required');

    // автор — имя пользователя CRM (для колонки «Создана»)
    let createdByName: string | null = null;
    if (user.userId) {
      const rows = (await this.utmLinkRepo.manager.query(
        `SELECT COALESCE(NULLIF(name, ''), email) AS n FROM users WHERE id = $1`,
        [user.userId],
      )) as Array<{ n: string | null }>;
      createdByName = rows[0]?.n ?? user.email ?? null;
    }

    const row = this.utmLinkRepo.create({
      tenantId,
      name,
      baseUrl,
      channelType: dto.channelType || null,
      utmSource: dto.utmSource?.trim() || null,
      utmMedium: dto.utmMedium?.trim() || null,
      utmCampaign: dto.utmCampaign?.trim() || null,
      utmContent: dto.utmContent?.trim() || null,
      utmTerm: dto.utmTerm?.trim() || null,
      createdByUserId: user.userId ?? null,
      createdByName,
    });
    const saved = await this.utmLinkRepo.save(row);
    return { ...saved, clicks: null, leads: 0 };
  }

  async deleteUtmLink(tenantId: string, id: string) {
    const row = await this.utmLinkRepo.findOne({ where: { id, tenantId } });
    if (!row) throw new NotFoundException('UTM link not found');
    await this.utmLinkRepo.remove(row);
    return { success: true };
  }

  listUtmTemplates(tenantId: string) {
    return this.utmRepo.find({
      where: { tenantId },
      order: { createdAt: 'DESC' },
    });
  }

  async createUtmTemplate(tenantId: string, dto: CreateUtmTemplateDto) {
    const row = this.utmRepo.create({
      tenantId,
      name: dto.name,
      baseUrl: dto.baseUrl ?? null,
      channelType: dto.channelType ?? null,
      utmSource: dto.utmSource ?? null,
      utmMedium: dto.utmMedium ?? null,
      utmCampaign: dto.utmCampaign ?? null,
      utmContent: dto.utmContent ?? null,
      utmTerm: dto.utmTerm ?? null,
    });
    return this.utmRepo.save(row);
  }

  async updateUtmTemplate(
    tenantId: string,
    id: string,
    dto: UpdateUtmTemplateDto,
  ) {
    const row = await this.utmRepo.findOne({ where: { id, tenantId } });
    if (!row) throw new NotFoundException('Template not found');

    if (dto.name !== undefined) row.name = dto.name;
    if (dto.baseUrl !== undefined) row.baseUrl = dto.baseUrl ?? null;
    if (dto.channelType !== undefined) row.channelType = dto.channelType ?? null;
    if (dto.utmSource !== undefined) row.utmSource = dto.utmSource ?? null;
    if (dto.utmMedium !== undefined) row.utmMedium = dto.utmMedium ?? null;
    if (dto.utmCampaign !== undefined) row.utmCampaign = dto.utmCampaign ?? null;
    if (dto.utmContent !== undefined) row.utmContent = dto.utmContent ?? null;
    if (dto.utmTerm !== undefined) row.utmTerm = dto.utmTerm ?? null;

    return this.utmRepo.save(row);
  }

  async deleteUtmTemplate(tenantId: string, id: string) {
    const res = await this.utmRepo.delete({ id, tenantId });
    if (!res.affected) throw new NotFoundException('Template not found');
    return { success: true };
  }

  // --- Интеграции (GA4, Метрика, Google Ads, …) ---

  /** jsonb иногда приходит строкой; UI может класть поля во вложенные объекты. */
  private parseSettingsObject(raw: unknown): Record<string, unknown> {
    if (raw == null) return {};
    if (typeof raw === 'string') {
      const t = raw.trim();
      if (!t) return {};
      try {
        const p = JSON.parse(t) as unknown;
        return typeof p === 'object' && p !== null && !Array.isArray(p)
          ? (p as Record<string, unknown>)
          : {};
      } catch {
        return {};
      }
    }
    if (typeof raw === 'object' && !Array.isArray(raw)) {
      return { ...(raw as Record<string, unknown>) };
    }
    return {};
  }

  /**
   * Провайдер в БД/UI может содержать пробелы, дефисы, невидимые символы (копипаст).
   */
  private normalizeMarketingIntegrationProvider(raw: unknown): string {
    return String(raw ?? '')
      .normalize('NFKC')
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, '_')
      .replace(/-/g, '_');
  }

  private isMetaAdsProvider(normalized: string): boolean {
    return (
      normalized === 'meta_ads' ||
      normalized === 'facebook_ads' ||
      normalized === 'meta' ||
      normalized === 'facebook_marketing' ||
      normalized === 'instagram_ads' ||
      normalized === 'fb_ads'
    );
  }

  private isYandexDirectProvider(normalized: string): boolean {
    return normalized === 'yandex_direct' || normalized === 'yandexdirect' || normalized === 'direct';
  }

  private isVkAdsProvider(normalized: string): boolean {
    return (
      normalized === 'vk_ads' ||
      normalized === 'vkads' ||
      normalized === 'vk' ||
      normalized === 'vk_reklama' ||
      normalized === 'vk_реклама'
    );
  }

  private isGa4MarketingProvider(normalized: string): boolean {
    return (
      normalized === 'google_analytics' ||
      normalized === 'ga4' ||
      normalized === 'google_analytics_4' ||
      normalized === 'google_analytics_ga4'
    );
  }

  private flattenNestedIntegrationSettings(
    s: Record<string, unknown>,
  ): Record<string, unknown> {
    const out = { ...s };
    const nest = [
      'metrika',
      'yandex',
      'metrica',
      'yandexMetrika',
      'yandex_metrika',
      'yandexDirect',
      'yandex_direct',
      'vkAds',
      'vk_ads',
      'config',
      'credentials',
      'auth',
      'ga4',
      'googleAnalytics',
      'google_analytics',
      'meta',
      'facebook',
      'metaAds',
      'meta_ads',
      'google_ads',
      'googleAds',
      'adwords',
    ];
    for (const k of nest) {
      const inner = out[k];
      if (inner && typeof inner === 'object' && !Array.isArray(inner)) {
        Object.assign(out, inner as Record<string, unknown>);
      }
    }
    return out;
  }

  /**
   * Окно выгрузки рекламных интеграций (Google Ads, Meta): строго календарные дни UTC, включительно [from .. to].
   * Настройка JSON: syncLookbackDays (или наследованные ключи googleAdsSyncLookbackDays / adsSyncLookbackDays), 30–731, по умолчанию ~2 года.
   */
  private resolveAdvertisingSyncInclusiveUtcRange(
    flatSettings: Record<string, unknown>,
  ): { from: string; to: string; lookbackDays: number } {
    const minD = 30;
    const maxD = 731;
    const defaultD = 730;
    const raw =
      flatSettings.syncLookbackDays ??
      flatSettings.googleAdsSyncLookbackDays ??
      flatSettings.adsSyncLookbackDays;
    let n = Number(raw);
    if (!Number.isFinite(n)) n = defaultD;
    n = Math.floor(n);
    n = Math.min(Math.max(n, minD), maxD);

    const now = new Date();
    const y = now.getUTCFullYear();
    const m = now.getUTCMonth();
    const d = now.getUTCDate();
    const to = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const startUtcMs = Date.UTC(y, m, d) - (n - 1) * 864e5;
    const st = new Date(startUtcMs);
    const from = `${st.getUTCFullYear()}-${String(st.getUTCMonth() + 1).padStart(2, '0')}-${String(st.getUTCDate()).padStart(2, '0')}`;
    return { from, to, lookbackDays: n };
  }

  private pickFirstNonEmptyString(values: unknown[]): string {
    for (const v of values) {
      if (v === null || v === undefined) continue;
      const t = String(v).trim();
      if (t) return t;
    }
    return '';
  }

  private normalizeMetrikaOAuthToken(raw: string): string {
    let t = raw.trim();
    if (/^oauth\s+/i.test(t)) t = t.replace(/^oauth\s+/i, '').trim();
    if (/^bearer\s+/i.test(t)) t = t.replace(/^bearer\s+/i, '').trim();
    return t;
  }

  /**
   * Что уже настроено на уровне платформы (pl1 / env), без секретов —
   * чтобы CRM мог скрыть поля client id / developer token для конечного пользователя.
   */
  async getMarketingIntegrationSetupHints() {
    const g = await this.platformSettings.getGoogleOAuthConfig();
    const m = await this.platformSettings.getMetaOAuthConfig();
    const platformDeveloperToken = Boolean(
      String(process.env.GOOGLE_ADS_DEVELOPER_TOKEN || '').trim(),
    );
    const publicApi = Boolean(String(process.env.PUBLIC_API_URL || '').trim());
    const platformGoogleOAuth = Boolean(g.clientId && g.clientSecret);
    return {
      googleAds: {
        platformGoogleOAuth,
        platformDeveloperToken,
        /** Готов полный браузерный OAuth: платформа + callback host. */
        oauthWizardAvailable: platformGoogleOAuth && publicApi,
      },
      googleAnalyticsGa4: {
        oauthWizardAvailable: platformGoogleOAuth && publicApi,
      },
      metaAds: {
        platformMetaOAuth: Boolean(m.appId && m.appSecret),
      },
    };
  }

  async listMarketingIntegrations(tenantId: string) {
    const rows = await this.integrationRepo.find({
      where: { tenantId },
      order: { createdAt: 'DESC' },
    });
    // токен, полученный через OAuth, клиенту никогда не нужен (его никто не вводил) — наружу не отдаём
    return rows.map((r) => {
      const s = r.settings;
      if (s && typeof s === 'object' && (s as Record<string, unknown>).oauth === true) {
        const { accessToken: _a, access_token: _b, ...rest } = s as Record<string, unknown>;
        return { ...r, settings: rest };
      }
      return r;
    });
  }

  async createMarketingIntegration(
    tenantId: string,
    dto: CreateMarketingIntegrationDto,
  ) {
    const settings: Record<string, unknown> = {
      ...this.parseSettingsObject(dto.settings as unknown),
    };
    if (dto.ga4ServiceAccountJson?.trim()) {
      settings.serviceAccountJson = dto.ga4ServiceAccountJson.trim();
    }
    const row = this.integrationRepo.create({
        tenantId,
      provider: dto.provider,
      kind: dto.kind ?? 'analytics',
      name: dto.name,
      isActive: dto.isActive ?? true,
      primaryId: dto.primaryId?.trim() || null,
      settings: Object.keys(settings).length ? settings : null,
    });
    return this.integrationRepo.save(row);
  }

  async updateMarketingIntegration(
    tenantId: string,
    id: string,
    dto: UpdateMarketingIntegrationDto,
  ) {
    const row = await this.integrationRepo.findOne({ where: { id, tenantId } });
    if (!row) throw new NotFoundException('Integration not found');

    if (dto.provider !== undefined) row.provider = dto.provider;
    if (dto.kind !== undefined) row.kind = dto.kind;
    if (dto.name !== undefined) row.name = dto.name;
    if (dto.isActive !== undefined) row.isActive = dto.isActive;
    if (dto.primaryId !== undefined) {
      row.primaryId = dto.primaryId?.trim() || null;
    }

    const prevFlat = this.flattenNestedIntegrationSettings(this.parseSettingsObject(row.settings));
    const patchSettings =
      dto.settings !== undefined || dto.ga4ServiceAccountJson !== undefined;
    if (patchSettings) {
      const base: Record<string, unknown> = {
        ...this.parseSettingsObject(row.settings),
      };
      if (dto.settings !== undefined && typeof dto.settings === 'object') {
        Object.assign(base, dto.settings);
      }
      if (dto.ga4ServiceAccountJson !== undefined) {
        const j = dto.ga4ServiceAccountJson?.trim();
        if (j) base.serviceAccountJson = j;
        else delete base.serviceAccountJson;
      }
      row.settings = Object.keys(base).length ? base : null;
    }

    const prevCurrency = String(prevFlat.currency || '').toUpperCase();
    const saved = await this.integrationRepo.save(row);
    const nextCurrency = String(
      this.flattenNestedIntegrationSettings(this.parseSettingsObject(saved.settings)).currency || '',
    )
      .slice(0, 8)
      .toUpperCase();
    const prov = this.normalizeMarketingIntegrationProvider(saved.provider);
    if (nextCurrency && nextCurrency !== prevCurrency && this.isMetaAdsProvider(prov)) {
      // Валюта у строк Meta — только метка (суммы уже в валюте кабинета), поэтому меняем её у всех загруженных строк.
      const peers = (await this.integrationRepo.find({ where: { tenantId } as any })).filter((r) =>
        this.isMetaAdsProvider(this.normalizeMarketingIntegrationProvider(r.provider)),
      ).length;
      await this.relabelMetaTrafficCurrency(saved, nextCurrency, peers);
    }
    return saved;
  }

  /** Метка валюты у строк marketing_traffic Meta-кабинета; старые непомеченные строки — только если кабинет один. */
  private async relabelMetaTrafficCurrency(row: MarketingIntegration, currency: string, metaPeers: number) {
    const qb = this.trafficRepo
      .createQueryBuilder()
      .update(MarketingTraffic)
      .set({ currency })
      .where('tenantId = :tenantId', { tenantId: row.tenantId })
      .andWhere('dataSource = :ds', { ds: 'meta_ads' })
      .andWhere('currency <> :currency', { currency });
    if (metaPeers > 1) qb.andWhere('integrationId = :id', { id: row.id });
    else qb.andWhere('(integrationId = :id OR integrationId IS NULL)', { id: row.id });
    const res = await qb.execute();
    if (res.affected) this.log.log(`Meta Ads: валюта ${currency} у ${res.affected} строк (${row.id})`);
  }

  async deleteMarketingIntegration(tenantId: string, id: string) {
    await this.integrationRepo.manager.transaction(async (em: EntityManager) => {
      const row = await em.findOne(MarketingIntegration, { where: { id, tenantId } });
      if (!row) {
        throw new NotFoundException('Integration not found');
      }
      await this.deleteMarketingTrafficTiedToIntegration(em, row);
      const del = await em.delete(MarketingIntegration, { id, tenantId });
      if (!del.affected) throw new NotFoundException('Integration not found');
    });
    return { success: true };
  }

  /**
   * По возможности удалить строки marketing_traffic этого подключения.
   * Google Ads / GA4 — по точным тегам; Meta и Метрика делят один dataSource между интеграциями —
   * очищаем весь пул метрик только если других интеграций этого типа у тенанта не останется.
   */
  private async deleteMarketingTrafficTiedToIntegration(
    em: EntityManager,
    row: MarketingIntegration,
  ): Promise<void> {
    const tenantId = row.tenantId;
    const prov = this.normalizeMarketingIntegrationProvider(row.provider);

    if (prov === 'google_ads') {
      const flat = this.flattenNestedIntegrationSettings(
        this.parseSettingsObject(row.settings),
      );
      const mode = String(
        flat.googleAdsAccountMode || flat.google_ads_account_mode || 'customer',
      )
        .trim()
        .toLowerCase();

      const googleAdsPeers = await this.marketingIntegrationPeersCount(em, tenantId, row.id, [
        'google_ads',
      ]);

      if (mode === 'mcc_managed' && googleAdsPeers === 0) {
        // No other Google Ads integrations — safely remove all google_ads_* and google_ads rows
        // (covers both tracked accounts and any that were synced before name tracking was added).
        await em
          .createQueryBuilder()
          .delete()
          .from(MarketingTraffic)
          .where('tenantId = :tenantId', { tenantId })
          .andWhere("dataSource LIKE 'google_ads_%'")
          .execute();
        await this.marketingTrafficDeleteExactDataSource(em, tenantId, 'google_ads');
        return;
      }

      // Either non-MCC mode or there are peer Google Ads integrations.
      // Use the settings-based tag list (contains all CIDs written by this integration).
      const tags = this.collectGoogleAdsTrafficDataSourcesForIntegration(row);
      if (mode === 'mcc_managed' && !tags.length) {
        this.log.warn(
          `Удаление Google Ads MCC ${row.id}: в настройках нет googleAdsManagedAccountLabels / whitelist — строки marketing_traffic с тегами google_ads_<cid> не удалены автоматически; при необходимости удалите их вручную из БД.`,
        );
      }
      if (tags.length) await this.marketingTrafficDeleteByDataSources(em, tenantId, tags);
      if (googleAdsPeers === 0) {
        await this.marketingTrafficDeleteExactDataSource(em, tenantId, 'google_ads');
      }
      return;
    }

    if (this.isGa4MarketingProvider(prov)) {
      const pid = String(row.primaryId || '').replace(/\D/g, '').trim();
      if (pid.length >= 4) {
        const tag = (`ga4_${pid}`).slice(0, 80);
        await this.marketingTrafficDeleteExactDataSource(em, tenantId, tag);
      }
      return;
    }

    if (
      prov === 'yandex_metrika' ||
      prov === 'yandex_metrica' ||
      prov === 'yandex_metrika_web'
    ) {
      const ymPeers = await this.marketingIntegrationPeersCount(em, tenantId, row.id, [
        'yandex_metrika',
        'yandex_metrica',
        'yandex_metrika_web',
      ]);
      if (ymPeers === 0) {
        await this.marketingTrafficDeleteExactDataSource(em, tenantId, 'yandex_metrika');
      }
      return;
    }

    if (this.isMetaAdsProvider(prov)) {
      const metaPeers = await this.metaMarketingIntegrationPeersCount(em, tenantId, row.id);
      if (metaPeers === 0) {
        await this.marketingTrafficDeleteExactDataSource(em, tenantId, 'meta_ads');
      } else {
        await em
          .createQueryBuilder()
          .delete()
          .from(MarketingTraffic)
          .where('tenantId = :tenantId', { tenantId })
          .andWhere('dataSource = :ds', { ds: 'meta_ads' })
          .andWhere('integrationId = :integrationId', { integrationId: row.id })
          .execute();
      }
      return;
    }
  }

  /** Список ключей google_ads_<cid>, которые синк мог сохранять для этого подключения. */
  private collectGoogleAdsTrafficDataSourcesForIntegration(
    row: MarketingIntegration,
  ): string[] {
    const flat = this.flattenNestedIntegrationSettings(
      this.parseSettingsObject(row.settings),
    );
    const mode = String(flat.googleAdsAccountMode || flat.google_ads_account_mode || 'customer')
      .trim()
      .toLowerCase();
    const tags = new Set<string>();

    const addCidDigits = (raw: unknown) => {
      const d = String(raw ?? '')
        .replace(/\D/g, '')
        .trim();
      if (/^\d{6,15}$/.test(d)) tags.add(marketingTrafficGoogleAdsDataSource(d));
    };

    if (mode === 'mcc_managed') {
      const labels =
        flat.googleAdsManagedAccountLabels ?? flat.google_ads_managed_account_labels;
      if (labels && typeof labels === 'object' && !Array.isArray(labels)) {
        for (const k of Object.keys(labels as Record<string, unknown>)) {
          addCidDigits(k);
        }
      }
      const wl =
        flat.googleAdsManagedCustomerIds ?? flat.google_ads_managed_customer_ids;
      if (Array.isArray(wl)) {
        for (const it of wl) addCidDigits(it);
      }
    } else {
      addCidDigits(flat.customerId || flat.customer_id || row.primaryId);
      if (row.primaryId) addCidDigits(row.primaryId);
    }
    return [...tags];
  }

  private async marketingIntegrationPeersCount(
    em: EntityManager,
    tenantId: string,
    excludeId: string,
    normalizedProviders: string[],
  ): Promise<number> {
    const peers = await em.find(MarketingIntegration, {
      where: { tenantId },
      select: ['id', 'provider'],
    });
    const want = new Set(normalizedProviders);
    let n = 0;
    for (const r of peers) {
      if (r.id === excludeId) continue;
      if (want.has(this.normalizeMarketingIntegrationProvider(r.provider))) n += 1;
    }
    return n;
  }

  private async metaMarketingIntegrationPeersCount(
    em: EntityManager,
    tenantId: string,
    excludeId: string,
  ): Promise<number> {
    const peers = await em.find(MarketingIntegration, {
      where: { tenantId },
      select: ['id', 'provider'],
    });
    let n = 0;
    for (const r of peers) {
      if (r.id === excludeId) continue;
      if (this.isMetaAdsProvider(this.normalizeMarketingIntegrationProvider(r.provider)))
        n += 1;
    }
    return n;
  }

  private async marketingTrafficDeleteByDataSources(
    em: EntityManager,
    tenantId: string,
    dataSources: string[],
  ): Promise<void> {
    const ds = [...new Set(dataSources.map((s) => String(s || '').trim()).filter(Boolean))];
    if (!ds.length) return;
    await em
      .createQueryBuilder()
      .delete()
      .from(MarketingTraffic)
      .where('tenantId = :tenantId', { tenantId })
      .andWhere('dataSource IN (:...ds)', { ds })
      .execute();
  }

  private async marketingTrafficDeleteExactDataSource(
    em: EntityManager,
    tenantId: string,
    dataSource: string,
  ): Promise<void> {
    const ds = String(dataSource || '').trim();
    if (!ds) return;
    await em
      .createQueryBuilder()
      .delete()
      .from(MarketingTraffic)
      .where('tenantId = :tenantId', { tenantId })
      .andWhere('dataSource = :ds', { ds })
      .execute();
  }

  /**
   * Ручная синхронизация одной интеграции (UI: «Синхронизировать» для Google Ads).
   * @returns сколько строк трафика записано (0 — ок, но данных за период нет или синк пропущен).
   */
  async syncMarketingIntegrationById(tenantId: string, id: string): Promise<number> {
    const row = await this.integrationRepo.findOne({ where: { id, tenantId } });
    if (!row) throw new NotFoundException('Integration not found');
    if (!row.isActive) {
      throw new BadRequestException('Integration is inactive');
    }
    const provider = this.normalizeMarketingIntegrationProvider(row.provider);
    try {
      if (provider === 'google_ads') {
        return await this.syncGoogleAdsIntegration(row);
      }
      if (
        provider === 'yandex_metrika' ||
        provider === 'yandex_metrica' ||
        provider === 'yandex_metrika_web'
      ) {
        return await this.syncYandexMetrikaIntegration(row);
      }
      if (
        provider === 'ga4' ||
        provider === 'google_analytics' ||
        provider === 'google_analytics_4' ||
        provider === 'google_analytics_ga4'
      ) {
        return await this.syncGa4Integration(row);
      }
      if (this.isMetaAdsProvider(provider)) {
        return await this.syncMetaAdsIntegration(row);
      }
      if (this.isYandexDirectProvider(provider)) {
        return await this.syncYandexDirectIntegration(row);
      }
      if (this.isVkAdsProvider(provider)) {
        return await this.syncVkAdsIntegration(row);
      }
      throw new BadRequestException(
        `Синхронизация недоступна для провайдера «${row.provider}». Обновите backend или проверьте значение поля provider в интеграции.`,
      );
    } catch (e: unknown) {
      if (e instanceof HttpException) {
        throw e;
      }
      const msg = e instanceof Error ? e.message : String(e);
      this.log.error(
        `syncMarketingIntegrationById failed id=${id} provider=${row.provider}: ${msg}`,
        e instanceof Error ? e.stack : undefined,
      );
      throw new BadRequestException(
        `Синхронизация не удалась (${row.provider}): ${msg}`,
      );
    }
  }

  // --- Automations ---

  listAutomations(tenantId: string) {
    return this.automationRepo.find({
      where: { tenantId },
      order: { createdAt: 'DESC' },
    });
  }

  createAutomation(tenantId: string, dto: CreateAutomationDto) {
    const row = this.automationRepo.create({
      tenantId,
      name: dto.name,
      type: dto.type ?? 'n8n_webhook',
      webhookUrl: dto.webhookUrl ?? null,
      isActive: dto.isActive ?? true,
      meta: dto.meta ?? null,
    });
    return this.automationRepo.save(row);
  }

  async updateAutomation(tenantId: string, id: string, dto: UpdateAutomationDto) {
    const row = await this.automationRepo.findOne({ where: { id, tenantId } });
    if (!row) throw new NotFoundException('Automation not found');
    if (dto.name !== undefined) row.name = dto.name;
    if (dto.type !== undefined) row.type = dto.type;
    if (dto.webhookUrl !== undefined) row.webhookUrl = dto.webhookUrl ?? null;
    if (dto.isActive !== undefined) row.isActive = dto.isActive;
    if (dto.meta !== undefined) row.meta = dto.meta ?? null;
    return this.automationRepo.save(row);
  }

  async deleteAutomation(tenantId: string, id: string) {
    const res = await this.automationRepo.delete({ id, tenantId });
    if (!res.affected) throw new NotFoundException('Automation not found');
    return { success: true };
  }

  // --- Segments ---

  private toSegmentDto(e: MarketingSegment): SegmentDto {
      return {
      id: e.id,
      entityType: 'lead',
      name: e.name,
      description: e.description,
      leadStatuses: e.leadStatuses,
      source: e.source,
      country: e.country,
      manager: e.manager,
      createdFrom: e.createdFrom
        ? String(e.createdFrom).slice(0, 10)
        : null,
      createdTo: e.createdTo ? String(e.createdTo).slice(0, 10) : null,
      trafficPresets: (e.trafficPresets as SegmentTrafficPresetDto[] | null) ?? null,
      lastMatchedCount: e.lastMatchedCount,
      lastRunAt: e.lastRunAt ? e.lastRunAt.toISOString() : null,
      createdAt: e.createdAt.toISOString(),
    };
  }

  /**
   * Агрегаты по кампаниям из синка Google Ads / Meta Ads (marketing_traffic).
   * Используется на странице сегментов: чекбоксы = реальные кампании.
   */
  async listAdsTrafficPresets(tenantId: string) {
    const raw = await this.trafficRepo
      .createQueryBuilder('t')
      .select('t.dataSource', 'dataSource')
      .addSelect('t.source', 'source')
      .addSelect('t.medium', 'medium')
      .addSelect('t.campaign', 'campaign')
      .addSelect('SUM(t.clicks)', 'totalClicks')
      .addSelect('SUM(t.impressions)', 'totalImpressions')
      .addSelect('MAX(t.date)', 'lastDate')
      .where('t.tenantId = :tenantId', { tenantId })
      .andWhere(
        '(t.dataSource = :g OR t.dataSource LIKE :gprefix OR t.dataSource = :m)',
        { g: 'google_ads', gprefix: 'google_ads_%', m: 'meta_ads' },
      )
      .andWhere("COALESCE(TRIM(t.campaign), '') <> ''")
      .groupBy('t.dataSource')
      .addGroupBy('t.source')
      .addGroupBy('t.medium')
      .addGroupBy('t.campaign')
      .orderBy('MAX(t.date)', 'DESC')
      .addOrderBy('t.campaign', 'ASC')
      .getRawMany<{
        dataSource: string;
        source: string | null;
        medium: string | null;
        campaign: string | null;
        totalClicks: string;
        totalImpressions: string;
        lastDate: string;
      }>();

    return raw.map((r) => {
      const campaign = r.campaign || '';
      const key = `${r.dataSource}|${r.source || ''}|${r.medium || ''}|${campaign}`;
      const clicks = Number(r.totalClicks) || 0;
      const imps = Number(r.totalImpressions) || 0;
      const lastDate = r.lastDate ? String(r.lastDate).slice(0, 10) : null;
      const label = trafficPresetIsGoogleAds(r.dataSource)
        ? `Google Ads · ${campaign}`
        : `Meta Ads · ${campaign}`;
      return {
        key,
        label,
        dataSource: r.dataSource,
        source: r.source,
        medium: r.medium,
        campaign,
        totalClicks: clicks,
        totalImpressions: imps,
        lastDate,
      };
    });
  }

  async listSegments(tenantId: string): Promise<SegmentDto[]> {
    const list = await this.segmentRepo.find({
      where: { tenantId },
      order: { createdAt: 'DESC' },
    });
    return list.map((e) => this.toSegmentDto(e));
  }

  async getSegment(tenantId: string, id: string): Promise<SegmentDto> {
    const seg = await this.segmentRepo.findOne({ where: { tenantId, id } });
    if (!seg) throw new NotFoundException('Сегмент не найден');
    return this.toSegmentDto(seg);
  }

  async createSegment(
    tenantId: string,
    body: CreateSegmentBodyDto,
  ): Promise<SegmentDto> {
    if (body.entityType !== 'lead') {
      throw new BadRequestException('Only entityType=lead is supported');
    }
    const f = body.filters ?? {};
    const trafficRaw = f.trafficPresets ?? [];
    const trafficPresets: SegmentTrafficPresetDto[] = trafficRaw
      .filter(
        (p) =>
          p &&
          (trafficPresetIsGoogleAds(String(p.dataSource || '')) ||
            p.dataSource === 'meta_ads') &&
          String(p.campaign || '').trim(),
      )
      .map((p) => ({
        dataSource: p.dataSource,
        source: p.source?.trim() || null,
        medium: p.medium?.trim() || null,
        campaign: String(p.campaign).trim(),
      }));

    const hasLegacy =
      (f.statuses && f.statuses.length > 0) ||
      Boolean(f.sources?.[0]?.trim()) ||
      Boolean(f.countries?.[0]?.trim()) ||
      Boolean(f.managers?.[0]?.trim()) ||
      Boolean(f.createdFrom?.trim()) ||
      Boolean(f.createdTo?.trim());

    if (!trafficPresets.length && !hasLegacy) {
      throw new BadRequestException(
        'Select at least one Google/Meta campaign from synced traffic, or set lead filters (statuses, dates, etc.)',
      );
    }

    const row = this.segmentRepo.create({
      tenantId,
      name: body.name,
      description: body.description?.trim() || null,
      leadStatuses: f.statuses?.length ? f.statuses : null,
      source: f.sources?.[0]?.trim() || null,
      country: f.countries?.[0]?.trim()?.slice(0, 8) || null,
      manager: f.managers?.[0]?.trim() || null,
      createdFrom: f.createdFrom?.trim()?.slice(0, 10) || null,
      createdTo: f.createdTo?.trim()?.slice(0, 10) || null,
      trafficPresets: trafficPresets.length ? trafficPresets : null,
      lastMatchedCount: 0,
      lastRunAt: null,
    });
    const saved = await this.segmentRepo.save(row);
    return this.toSegmentDto(saved);
  }

  async runSegment(
    tenantId: string,
    segmentId: string,
  ): Promise<
    Array<{
      id: string;
      name: string | null;
      email: string | null;
      phone: string | null;
      status: string;
    }>
  > {
    const seg = await this.segmentRepo.findOne({
      where: { id: segmentId, tenantId },
    });
    if (!seg) throw new NotFoundException('Segment not found');

    const qb = this.leadRepo
      .createQueryBuilder('l')
      .where('l.tenantId = :tenantId', { tenantId });

    if (seg.leadStatuses?.length) {
      qb.andWhere('l.status IN (:...st)', { st: seg.leadStatuses });
    }
    if (seg.source) {
      qb.andWhere('l.source = :source', { source: seg.source });
    }
    if (seg.country) {
      qb.andWhere('l.country = :country', { country: seg.country });
    }
    if (seg.manager) {
      qb.andWhere('l.assignedTo ILIKE :mgr', { mgr: `%${seg.manager}%` });
    }
    if (seg.createdFrom) {
      qb.andWhere('l.createdAt >= :cf', { cf: seg.createdFrom });
    }
    if (seg.createdTo) {
      const ctEnd = new Date(`${seg.createdTo}T23:59:59.999Z`);
      qb.andWhere('l.createdAt <= :ctEnd', { ctEnd });
    }

    const presets = (seg.trafficPresets || []).filter(
      (p) =>
        p &&
        String(p.campaign || '').trim() &&
        (trafficPresetIsGoogleAds(String(p.dataSource || '')) ||
          p.dataSource === 'meta_ads'),
    );
    if (presets.length) {
      qb.andWhere(
        new Brackets((outer) => {
          for (let i = 0; i < presets.length; i++) {
            const p = presets[i];
            const campaign = String(p.campaign).trim();
            const campParam = `utmCamp${i}`;
            const medParam = `utmMed${i}`;
            outer.orWhere(
              new Brackets((inner) => {
                inner.andWhere(
                  `LOWER(TRIM(COALESCE(l.utmCampaign, ''))) = LOWER(TRIM(:${campParam}))`,
                  { [campParam]: campaign },
                );
                if (trafficPresetIsGoogleAds(String(p.dataSource || ''))) {
                  inner.andWhere(
                    `(LOWER(TRIM(COALESCE(l.utmSource, ''))) IN ('google', 'adwords') OR LOWER(TRIM(COALESCE(l.utmSource, ''))) LIKE 'google%')`,
                  );
                  inner.andWhere(
                    `(LOWER(TRIM(COALESCE(l.utmMedium, ''))) IN ('cpc', 'ppc', 'paid_search') OR LOWER(TRIM(COALESCE(l.utmMedium, ''))) = LOWER(TRIM(:${medParam})))`,
                    { [medParam]: String(p.medium || 'cpc').trim() },
                  );
                } else {
                  inner.andWhere(
                    `LOWER(TRIM(COALESCE(l.utmSource, ''))) IN ('meta', 'facebook', 'fb', 'instagram', 'ig')`,
                  );
                  inner.andWhere(
                    `(LOWER(TRIM(COALESCE(l.utmMedium, ''))) IN ('paid', 'cpc', 'paid_social', 'ppc') OR LOWER(TRIM(COALESCE(l.utmMedium, ''))) = LOWER(TRIM(:${medParam})))`,
                    { [medParam]: String(p.medium || 'paid').trim() },
                  );
                }
              }),
            );
          }
        }),
      );
    }

    const leads = await qb
      .orderBy('l.createdAt', 'DESC')
      .take(5000)
      .getMany();

    seg.lastMatchedCount = leads.length;
    seg.lastRunAt = new Date();
    await this.segmentRepo.save(seg);

    return leads.map((l) => ({
      id: l.id,
      name: l.name,
      email: l.email,
      phone: l.phone,
      status: l.status,
    }));
  }

  // --- Google Ads (REST v23, unary search) ---

  private normalizeGoogleAdsCustomerId(id: string): string {
    return String(id || '').replace(/-/g, '').trim();
  }

  private googleAdsSearchUrl(customerId: string): string {
    const cid = this.normalizeGoogleAdsCustomerId(customerId);
    return `https://googleads.googleapis.com/${GOOGLE_ADS_API_VERSION}/customers/${cid}/googleAds:search`;
  }

  /** Разбор одной строки ответа unary search (camelCase / PascalCase). */
  private pickGoogleAdsSearchRowFields(r: unknown): {
    date?: string;
    campaignName?: string;
    impressions: number;
    clicks: number;
    costMicros: number;
    conversions: number;
    conversionsValue: number;
    allConversions: number;
  } {
    if (!r || typeof r !== 'object') {
      return { impressions: 0, clicks: 0, costMicros: 0, conversions: 0, conversionsValue: 0, allConversions: 0 };
    }
    const row = r as Record<string, unknown>;
    const segBlock = (row.segments || row.Segments) as Record<string, unknown> | undefined;
    const dateRaw = segBlock?.date ?? segBlock?.Date;
    const campaign = (row.campaign || row.Campaign) as Record<string, unknown> | undefined;
    const nameRaw = campaign?.name ?? campaign?.Name;
    const metrics = (row.metrics || row.Metrics) as Record<string, unknown> | undefined;
    return {
      date: typeof dateRaw === 'string' ? dateRaw.trim().slice(0, 10) : undefined,
      campaignName: typeof nameRaw === 'string' ? nameRaw.trim() : undefined,
      impressions: Number(metrics?.impressions ?? 0),
      clicks: Number(metrics?.clicks ?? 0),
      costMicros: Number(metrics?.costMicros ?? metrics?.cost_micros ?? 0),
      conversions: Number(metrics?.conversions ?? 0) || 0,
      conversionsValue: Number(metrics?.conversionsValue ?? metrics?.conversions_value ?? 0) || 0,
      allConversions: Number(metrics?.allConversions ?? metrics?.all_conversions ?? 0) || 0,
    };
  }

  private googleAdsGaqlCampaignDailyStats(from: string, to: string): string {
    // Include REMOVED campaigns so historical spend/impressions are not lost when a
    // campaign was later deleted (Google Ads excludes REMOVED resources by default;
    // without the explicit IN clause, accounts where all campaigns are REMOVED would
    // return 0 rows here and fall back to the customer-level summary).
    return `
      SELECT campaign.id, campaign.name, segments.date, metrics.impressions, metrics.clicks, metrics.cost_micros,
        metrics.conversions, metrics.conversions_value, metrics.all_conversions
      FROM campaign
      WHERE segments.date BETWEEN '${from}' AND '${to}'
        AND campaign.status IN (ENABLED, PAUSED, REMOVED)
      ORDER BY segments.date, campaign.id
    `.trim();
  }

  /** Дневные итоги по аккаунту — запасной вариант, если отчёт по campaign пуст при ненулевых метриках в UI. */
  private googleAdsGaqlCustomerDailyStats(from: string, to: string): string {
    return `
      SELECT segments.date, metrics.impressions, metrics.clicks, metrics.cost_micros,
        metrics.conversions, metrics.conversions_value, metrics.all_conversions
      FROM customer
      WHERE segments.date BETWEEN '${from}' AND '${to}'
      ORDER BY segments.date
    `.trim();
  }

  private async googleAdsSearchCampaignOrCustomerDailyMetrics(
    customerIdDigits: string,
    headers: Record<string, string>,
    from: string,
    to: string,
    logHint: string,
  ): Promise<{ results: any[]; level: 'campaign' | 'customer' }> {
    const qc = this.googleAdsGaqlCampaignDailyStats(from, to);
    const campaignRows = await this.googleAdsSearchAllPages(
      customerIdDigits,
      headers,
      qc,
    );
    if (campaignRows.length) {
      await this.attachGoogleAdsValueSplit(customerIdDigits, headers, from, to, 'campaign', campaignRows, logHint);
      return { results: campaignRows, level: 'campaign' };
    }
    const qu = this.googleAdsGaqlCustomerDailyStats(from, to);
    const customerRows = await this.googleAdsSearchAllPages(customerIdDigits, headers, qu);
    if (customerRows.length) {
      this.log.log(
        `${logHint}: customer ${customerIdDigits} — отчёт campaign пуст за ${from}…${to}, берём сводку customer (${customerRows.length} строк GAQL).`,
      );
      await this.attachGoogleAdsValueSplit(customerIdDigits, headers, from, to, 'customer', customerRows, logHint);
    }
    return { results: customerRows, level: 'customer' };
  }

  /**
   * conversions_value у Google Ads — сумма по ВСЕМ основным действиям: туда попадают и корзины
   * (AddToCart с ценой номера), и клики/звонки со значением 1. Выручкой считаем только категории
   * покупки, корзины/начатые бронирования — отдельно как потенциальную. Основные действия берём,
   * если по ним есть ценность; иначе — все (покупка может быть заведена второстепенной, напр.
   * импорт purchase из GA4, чтобы не менять ставки). Результат кладётся в row._valueSplit.
   */
  private async attachGoogleAdsValueSplit(
    customerIdDigits: string,
    headers: Record<string, string>,
    from: string,
    to: string,
    level: 'campaign' | 'customer',
    rows: any[],
    logHint: string,
  ): Promise<void> {
    const purchaseCats = new Set(['PURCHASE', 'STORE_SALE']);
    const cartCats = new Set(['ADD_TO_CART', 'BEGIN_CHECKOUT']);
    let split: any[];
    try {
      split = await this.googleAdsSearchAllPages(
        customerIdDigits,
        headers,
        level === 'campaign'
          ? `SELECT campaign.id, segments.date, segments.conversion_action_category, metrics.conversions_value, metrics.all_conversions_value
             FROM campaign
             WHERE segments.date BETWEEN '${from}' AND '${to}' AND campaign.status IN (ENABLED, PAUSED, REMOVED)`
          : `SELECT segments.date, segments.conversion_action_category, metrics.conversions_value, metrics.all_conversions_value
             FROM customer
             WHERE segments.date BETWEEN '${from}' AND '${to}'`,
      );
    } catch (e: unknown) {
      // Без разбивки строки остаются как раньше (вся ценность основных действий).
      this.log.warn(`${logHint}: разбивка ценности по категориям для ${customerIdDigits} не получена: ${e instanceof Error ? e.message : String(e)}`);
      return;
    }
    type Acc = { pPrimary: number; pAll: number; cPrimary: number; cAll: number };
    const byKey = new Map<string, Acc>();
    const tot = { pPrimary: 0, cPrimary: 0 };
    const keyOf = (r: any) => {
      const date = String(r?.segments?.date || '').slice(0, 10);
      return level === 'campaign' ? `${String(r?.campaign?.id ?? '')}|${date}` : date;
    };
    for (const r of split) {
      const cat = String(r?.segments?.conversionActionCategory || '').toUpperCase();
      const isP = purchaseCats.has(cat);
      if (!isP && !cartCats.has(cat)) continue;
      const v = Number(r?.metrics?.conversionsValue) || 0;
      const va = Number(r?.metrics?.allConversionsValue) || 0;
      const k = keyOf(r);
      const a = byKey.get(k) || { pPrimary: 0, pAll: 0, cPrimary: 0, cAll: 0 };
      if (isP) {
        a.pPrimary += v;
        a.pAll += va;
        tot.pPrimary += v;
      } else {
        a.cPrimary += v;
        a.cAll += va;
        tot.cPrimary += v;
      }
      byKey.set(k, a);
    }
    for (const r of rows) {
      const a = byKey.get(keyOf(r));
      r._valueSplit = {
        purchase: a ? (tot.pPrimary > 0 ? a.pPrimary : a.pAll) : 0,
        cart: a ? (tot.cPrimary > 0 ? a.cPrimary : a.cAll) : 0,
      };
    }
  }

  /** Из resourceName вида \"customers/1234567890\" — только цифры. */
  private parseGoogleAdsCustomerResourceCid(resourceName: unknown): string | null {
    if (typeof resourceName !== 'string') return null;
    const m = /customers\/(\d{4,15})/i.exec(resourceName.trim());
    return m?.[1]?.trim() || null;
  }

  /**
   * POST googleAds:search с постраничным обходом; при status>=400 бросает BadRequestException.
   */
  private async googleAdsSearchAllPages(
    customerIdDigits: string,
    headers: Record<string, string>,
    query: string,
  ): Promise<any[]> {
    const url = this.googleAdsSearchUrl(customerIdDigits);
    const out: any[] = [];
    let pageToken: string | undefined;
    do {
      const body: Record<string, unknown> = { query };
      if (pageToken) body.pageToken = pageToken;
      const res = await axios.post(url, body, {
        headers,
        timeout: 180_000,
        validateStatus: (s) => s < 500,
      });
      if (res.status >= 400) {
        const detail = extractGoogleAdsRestErrorPayload(res.data);
        const hint = googleAdsSyncFailureHint(detail);
        const reqId =
          (typeof res.headers?.['request-id'] === 'string' && res.headers['request-id']) ||
          (typeof res.headers?.['Request-Id'] === 'string' && res.headers['Request-Id']) ||
          '';
        const rid = reqId ? ` [request-id: ${reqId}]` : '';
        if (detail.includes('DEVELOPER_TOKEN_NOT_APPROVED')) {
          throw new BadRequestException(
            'Developer token Google Ads только для тестовых аккаунтов. ' +
              'В Google Ads: Инструменты → API Center подайте заявку на Basic или Standard access для работы с боевым Customer ID. ' +
              'Интеграцию в CRM заново создавать не нужно — после одобрения токена синк заработает с теми же настройками.' +
              rid,
          );
        }
        throw new BadRequestException(
          `Google Ads API: запрос отклонён (${res.status})${detail ? ` — ${detail}` : ''}${hint}${rid}`,
        );
      }
      const results = (res.data?.results || []) as any[];
      pageToken = res.data?.nextPageToken as string | undefined;
      out.push(...results);
    } while (pageToken);
    return out;
  }

  /**
   * Реальная валюта биллинга аккаунта (customer.currency_code) — источник истины вместо
   * ручной настройки "Валюта сумм" в интеграции, которую легко оставить по умолчанию
   * и получить неверно подписанные суммы (репорт был в USD, хотя счёт в TRY).
   * Любая ошибка — не критично, синк продолжится с currencyNorm из настроек интеграции.
   */
  private async googleAdsFetchCustomerCurrency(
    customerIdDigits: string,
    headers: Record<string, string>,
  ): Promise<string | null> {
    try {
      const rows = await this.googleAdsSearchAllPages(
        customerIdDigits,
        headers,
        'SELECT customer.currency_code FROM customer LIMIT 1',
      );
      const first = rows[0] as Record<string, unknown> | undefined;
      const customer = (first?.customer ?? (first as any)?.Customer) as
        | Record<string, unknown>
        | undefined;
      const raw = customer?.currencyCode ?? customer?.currency_code;
      const code = typeof raw === 'string' ? raw.trim().toUpperCase().slice(0, 8) : '';
      return /^[A-Z]{3}$/.test(code) ? code : null;
    } catch (e: unknown) {
      this.log.warn(
        `Google Ads: не удалось получить currency_code для customer ${customerIdDigits}, использую валюту из настроек интеграции: ${
          e instanceof Error ? e.message : String(e)
        }`,
      );
      return null;
    }
  }

  /** Рекламные (не‑менеджерские, не тестовые) клиенты под указанным MCC. */
  private async googleAdsListManagedAdvertisingAccounts(
    managerCid: string,
    headers: Record<string, string>,
    opts: {
      maxAccounts: number;
      includeOnlyCids?: Set<string>;
    },
  ): Promise<Array<{ cid: string; descriptiveName: string }>> {
    // Поля в ORDER BY обязаны быть в SELECT (иначе 400 INVALID_ARGUMENT).
    const q = `
      SELECT
        customer_client.id,
        customer_client.client_customer,
        customer_client.descriptive_name,
        customer_client.manager,
        customer_client.status,
        customer_client.test_account
      FROM customer_client
      WHERE customer_client.status = ENABLED
      ORDER BY customer_client.id
    `.trim();
    const rows = await this.googleAdsSearchAllPages(managerCid, headers, q);
    const picked: Array<{ cid: string; descriptiveName: string }> = [];
    const seen = new Set<string>();
    for (const raw of rows) {
      const cc = (raw?.customerClient ?? raw?.customer_client) as Record<string, unknown> | undefined;
      if (!cc || typeof cc !== 'object') continue;
      if (cc.manager === true || String(cc.manager) === 'true') continue;
      if (cc.testAccount === true || cc.test_account === true) continue;
      const cidRaw = cc.clientCustomer ?? cc.client_customer;
      const cid =
        typeof cidRaw === 'string'
          ? this.parseGoogleAdsCustomerResourceCid(cidRaw)
          : null;
      if (!cid || !/^\d{6,15}$/.test(cid)) continue;
      if (opts.includeOnlyCids?.size && !opts.includeOnlyCids.has(cid)) continue;
      if (seen.has(cid)) continue;
      seen.add(cid);
      picked.push({
        cid,
        descriptiveName: String(cc.descriptiveName ?? cc.descriptive_name ?? '').trim(),
      });
      if (picked.length >= opts.maxAccounts) break;
    }
    return picked;
  }

  /**
   * Одна строка marketing_traffic на день при GAQL `FROM customer` (нет разбивки по кампаниям/странам).
   * Явно указываем Customer ID и при наличии название из Ads — чтобы в UI было видно источник.
   */
  private googleAdsDailySummaryCampaignTitle(
    customerIdDigits: string,
    descriptiveNameOrIntegrationName?: string | null,
  ): string {
    const cid = String(customerIdDigits || '').replace(/\D/g, '').trim();
    const hint = String(descriptiveNameOrIntegrationName || '')
      .trim()
      .replace(/\s+/g, ' ');
    const parts: string[] = [];
    if (/^\d{6,15}$/.test(cid)) parts.push(cid);
    if (hint) parts.push(hint.slice(0, 120));
    parts.push('сводка по дням');
    let s = parts.join(' · ');
    if (s.length > 256) s = `${s.slice(0, 253)}…`;
    return s || 'Google Ads · сводка по дням';
  }

  private buildGoogleAdsCampaignTrafficEntities(params: {
    tenantId: string;
    dataSourceTag: string;
    currencyNorm: string;
    results: any[];
    /** Строки GAQL `FROM customer` без campaign — одна подпись на все дни. */
    fallbackCampaignLabel?: string;
  }): MarketingTraffic[] {
    const rows: MarketingTraffic[] = [];
    const cur =
      String(params.currencyNorm || 'EUR').trim().toUpperCase().slice(0, 8) || 'EUR';
    const fallback = params.fallbackCampaignLabel?.trim();
    for (const r of params.results) {
      const picked = this.pickGoogleAdsSearchRowFields(r);
      if (!picked.date) continue;
      const name =
        fallback && fallback.length
          ? fallback
          : picked.campaignName?.trim() || '(campaign)';
      const cost = picked.costMicros / 1_000_000;

      rows.push(
        this.trafficRepo.create({
          tenantId: params.tenantId,
          date: picked.date,
          dataSource: params.dataSourceTag,
          source: 'google',
          medium: 'cpc',
          campaign: name,
          sessions: picked.clicks,
          clicks: picked.clicks,
          leads: 0,
          projects: 0,
          cost: String(cost),
          revenue: '0',
          currency: cur,
          impressions: picked.impressions,
          conversions: String(Math.round(picked.conversions * 100) / 100),
          conversionValue: String(Math.round((r?._valueSplit ? r._valueSplit.purchase : picked.conversionsValue) * 100) / 100),
          cartValue: String(Math.round((r?._valueSplit?.cart || 0) * 100) / 100),
          allConversions: String(Math.round(Math.max(picked.allConversions, picked.conversions) * 100) / 100),
        }),
      );
    }
    return rows;
  }

  private parseGoogleAdsMccWhitelist(flatSettings: Record<string, unknown>): Set<string> | undefined {
    const raw =
      flatSettings.googleAdsManagedCustomerIds ??
      flatSettings.google_ads_managed_customer_ids;
    let list: unknown[] | null = null;
    if (Array.isArray(raw)) list = raw;
    else if (typeof raw === 'string') {
      const t = raw.trim();
      if (t.startsWith('[')) {
        try {
          const p = JSON.parse(t) as unknown;
          list = Array.isArray(p) ? p : [];
        } catch {
          list = [];
        }
      } else if (t) {
        list = t.split(/[\s,;]+/).map((x) => x.trim());
      }
    }
    if (!list || !list.length) return undefined;
    const out = new Set<string>();
    for (const it of list) {
      const d = String(it ?? '').replace(/\D/g, '').trim();
      if (/^\d{6,15}$/.test(d)) out.add(d);
    }
    return out.size ? out : undefined;
  }

  /** Customer ID исключённые из синка MCC (белый список по-прежнему в googleAdsManagedCustomerIds). */
  private parseGoogleAdsMccExcludeList(
    flatSettings: Record<string, unknown>,
  ): Set<string> | undefined {
    const raw =
      flatSettings.googleAdsExcludedManagedCustomerIds ??
      flatSettings.google_ads_excluded_managed_customer_ids;
    let list: unknown[] | null = null;
    if (Array.isArray(raw)) list = raw;
    else if (typeof raw === 'string') {
      const t = raw.trim();
      if (t.startsWith('[')) {
        try {
          const p = JSON.parse(t) as unknown;
          list = Array.isArray(p) ? p : [];
        } catch {
          list = [];
        }
      } else if (t) {
        list = t.split(/[\s,;]+/).map((x) => x.trim());
      }
    }
    if (!list || !list.length) return undefined;
    const out = new Set<string>();
    for (const it of list) {
      const d = String(it ?? '').replace(/\D/g, '').trim();
      if (/^\d{6,15}$/.test(d)) out.add(d);
    }
    return out.size ? out : undefined;
  }

  /**
   * OAuth мастер сохраняет refresh token в JSON; developer token обычно один на платформу (env).
   * Собираем поля и отдельно список «чего не хватает» — для UI и логов синка.
   */
  private pickGoogleAdsCredentialParts(
    flat: Record<string, unknown>,
    rowPrimaryId: string | null,
  ): {
    refreshToken: string;
    customerIdRaw: string;
    developerToken: string;
    missingHints: string[];
  } {
    const refreshToken = String(flat.refreshToken || flat.refresh_token || '').trim();
    const customerIdRaw = String(
      flat.customerId || flat.customer_id || rowPrimaryId || '',
    ).trim();
    const developerToken = String(
      flat.developerToken ||
        flat.developer_token ||
        process.env.GOOGLE_ADS_DEVELOPER_TOKEN ||
        '',
    ).trim();
    const missingHints: string[] = [];
    if (!refreshToken) {
      missingHints.push(
        'refresh token — снова выполните вход через Google для этой интеграции или укажите refresh token в расширенных настройках.',
      );
    }
    if (!customerIdRaw) {
      missingHints.push(
        'Customer ID — в карточке интеграции должен быть заполнен основной ID (для режима MCC это ID менеджерского счёта).',
      );
    }
    if (!developerToken) {
      missingHints.push(
        'developer token — задайте переменную окружения GOOGLE_ADS_DEVELOPER_TOKEN для сервиса API (например в backend/.env для Docker) или поле developerToken в настройках интеграции.',
      );
    }
    return { refreshToken, customerIdRaw, developerToken, missingHints };
  }

  /** Публичный список клиентских счетов под MCC (режим mcc_managed или явный запрос). */
  async listGoogleAdsManagedCustomersForIntegration(
    tenantId: string,
    integrationId: string,
  ): Promise<{
    mode: string;
    managerId: string;
    loginCustomerId: string;
    customers: Array<{ customerId: string; descriptiveName: string | null }>;
  }> {
    const row = await this.integrationRepo.findOne({
      where: { id: integrationId, tenantId },
    });
    if (!row || row.provider !== 'google_ads') {
      throw new NotFoundException('Интеграция Google Ads не найдена');
    }
    const flat = this.flattenNestedIntegrationSettings(
      this.parseSettingsObject(row.settings),
    );
    const creds = this.pickGoogleAdsCredentialParts(flat, row.primaryId);
    if (creds.missingHints.length) {
      throw new BadRequestException(
        `Не хватает данных для Google Ads API. ${creds.missingHints.join(' ')}`,
      );
    }
    const { refreshToken, customerIdRaw: mccId, developerToken } = creds;
    let loginCustomerId = String(
      flat.loginCustomerId || flat.login_customer_id || '',
    ).trim();
    const mode = String(
      flat.googleAdsAccountMode || flat.google_ads_account_mode || 'customer',
    )
      .trim()
      .toLowerCase();
    const managerNorm = this.normalizeGoogleAdsCustomerId(mccId);
    if (mode === 'mcc_managed') {
      if (!loginCustomerId) loginCustomerId = managerNorm;
    } else if (!loginCustomerId) {
      loginCustomerId = managerNorm;
    }

    const intClientId = String(flat.clientId || flat.client_id || '').trim();
    const intClientSecret = String(flat.clientSecret || flat.client_secret || '').trim();
    const integrationOAuth =
      intClientId && intClientSecret
        ? { clientId: intClientId, clientSecret: intClientSecret }
        : undefined;
    const accessToken = await this.googleOAuthAccessToken(
      refreshToken,
      integrationOAuth,
    );
    const headers: Record<string, string> = {
      Authorization: `Bearer ${accessToken}`,
      'developer-token': developerToken,
      'Content-Type': 'application/json',
    };
    const login = this.normalizeGoogleAdsCustomerId(loginCustomerId);
    if (login) headers['login-customer-id'] = login;

    const maxRaw = Number(
      flat.googleAdsMccMaxAccounts ?? flat.google_ads_mcc_max_accounts ?? 200,
    );
    const maxAccounts = Math.min(
      500,
      Math.max(1, Number.isFinite(maxRaw) ? Math.floor(maxRaw) : 200),
    );

    const list = await this.googleAdsListManagedAdvertisingAccounts(
      managerNorm,
      headers,
      { maxAccounts, includeOnlyCids: undefined },
    );
    return {
      mode,
      managerId: managerNorm,
      loginCustomerId: login,
      customers: list.map((c) => ({
        customerId: c.cid,
        descriptiveName: c.descriptiveName ? c.descriptiveName : null,
      })),
    };
  }

  /**
   * Refresh после платформенного OAuth выдан платформенному client_id.
   * Старые clientId/clientSecret в JSON интеграции (ручной ввод) иначе перекрывают pl1 и дают unauthorized_client.
   */
  private stripPerIntegrationGoogleClientOverride(settings: Record<string, unknown>): void {
    delete settings.clientId;
    delete settings.client_id;
    delete settings.clientSecret;
    delete settings.client_secret;
  }

  /**
   * Обмен refresh_token на access_token.
   * Если в интеграции заданы оба поля clientId + clientSecret — используются они
   * (тот же OAuth-клиент, что выдал refresh token). Иначе — из настроек платформы CRM.
   */
  private async googleOAuthAccessToken(
    refreshToken: string,
    integrationOAuth?: { clientId: string; clientSecret: string },
  ): Promise<string> {
    let clientId = integrationOAuth?.clientId?.trim() || '';
    let clientSecret = integrationOAuth?.clientSecret?.trim() || '';
    if (!clientId || !clientSecret) {
      const platform = await this.platformSettings.getGoogleOAuthConfig();
      clientId = platform.clientId?.trim() || '';
      clientSecret = platform.clientSecret?.trim() || '';
    }
    if (!clientId || !clientSecret) {
      throw new BadRequestException(
        'Google OAuth: укажите client_id и client_secret в настройках платформы CRM или в JSON интеграции (поля clientId и clientSecret)',
      );
    }
    const params = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: clientId,
      client_secret: clientSecret,
    });
    try {
      const res = await axios.post(
        'https://oauth2.googleapis.com/token',
        params.toString(),
        { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } },
      );
      const access = res.data?.access_token as string | undefined;
      if (!access) {
        throw new BadRequestException('Google не вернул access_token');
      }
      return access;
    } catch (err: unknown) {
      if (axios.isAxiosError(err)) {
        const status = err.response?.status;
        const body = err.response?.data as
          | { error?: string; error_description?: string }
          | undefined;
        const code = body?.error;
        if (status === 401 && code === 'unauthorized_client') {
          throw new BadRequestException(
            'OAuth: refresh token выдан другим Client ID, чем сейчас в CRM. ' +
              'Либо в JSON интеграции Google Ads укажите clientId и clientSecret того же OAuth-клиента, ' +
              'что использовали при получении refresh token, либо получите новый refresh token через OAuth Playground / приложение с тем же client_id, что в настройках платформы.',
          );
        }
        if (status === 400 && code === 'invalid_grant') {
          throw new BadRequestException(
            'OAuth: refresh token недействителен или отозван. Получите новый refresh token.',
          );
        }
        const hint = [code, body?.error_description].filter(Boolean).join(' — ');
        throw new BadRequestException(
          hint
            ? `Запрос токена Google отклонён (${status ?? '?'})${hint ? `: ${hint}` : ''}`
            : `Запрос токена Google отклонён (${status ?? 'network'})`,
        );
      }
      throw err;
    }
  }

  /**
   * Креды Google Ads для действий автоматизаций: те же поля, что и у маркетинговой синхронизации
   * (refresh_token → access_token). Не возвращает refresh token.
   */
  async getGoogleAdsCredentialBundleForAutomation(
    tenantId: string,
    marketingIntegrationId: string,
  ): Promise<{
    developerToken: string;
    accessToken: string;
    customerId: string | null;
  } | null> {
    const row = await this.integrationRepo.findOne({
      where: { id: marketingIntegrationId, tenantId } as any,
    });
    if (!row || row.provider !== 'google_ads' || !row.isActive) return null;

    const s = this.flattenNestedIntegrationSettings(
      this.parseSettingsObject(row.settings),
    );
    const refreshToken = String(s.refreshToken || s.refresh_token || '').trim();
    const customerRaw = String(s.customerId || s.customer_id || row.primaryId || '').trim();
    const developerToken = String(
      s.developerToken ||
        s.developer_token ||
        process.env.GOOGLE_ADS_DEVELOPER_TOKEN ||
        '',
    ).trim();
    if (!refreshToken || !developerToken) return null;

    const intClientId = String(s.clientId || s.client_id || '').trim();
    const intClientSecret = String(s.clientSecret || s.client_secret || '').trim();
    const integrationOAuth =
      intClientId && intClientSecret
        ? { clientId: intClientId, clientSecret: intClientSecret }
        : undefined;

    const accessToken = await this.googleOAuthAccessToken(refreshToken, integrationOAuth);
    const cidDigits = customerRaw.replace(/\D/g, '');
    const customerId = cidDigits.length >= 6 ? cidDigits : null;
    return { developerToken, accessToken, customerId };
  }

  /**
   * Access token Meta из маркетинговой интеграции (как в syncMetaAdsIntegration).
   */
  async getMetaAdsCredentialBundleForAutomation(
    tenantId: string,
    marketingIntegrationId: string,
  ): Promise<{ accessToken: string } | null> {
    const row = await this.integrationRepo.findOne({
      where: { id: marketingIntegrationId, tenantId } as any,
    });
    if (!row || row.provider !== 'meta_ads' || !row.isActive) return null;

    const s = this.flattenNestedIntegrationSettings(
      this.parseSettingsObject(row.settings),
    );
    const token = this.pickFirstNonEmptyString([
      s.accessToken,
      s.access_token,
      s.longLivedToken,
      s.long_lived_token,
      s.metaAccessToken,
      s.meta_access_token,
      s.fbAccessToken,
      s.fb_access_token,
    ]);
    if (!token) return null;
    return { accessToken: token.trim() };
  }

  private normalizeGoogleAdsSearchAxiosError(err: unknown): never {
    if (axios.isAxiosError(err)) {
      const st = err.response?.status;
      const detail = extractGoogleAdsRestErrorPayload(err.response?.data);
      const hint = googleAdsSyncFailureHint(detail);
      if (detail.includes('DEVELOPER_TOKEN_NOT_APPROVED')) {
        throw new BadRequestException(
          'Developer token Google Ads только для тестовых аккаунтов. ' +
            'В Google Ads: Инструменты → API Center подайте заявку на Basic или Standard access для работы с боевым Customer ID. ' +
            'Интеграцию в CRM заново создавать не нужно — после одобрения токена синк заработает с теми же настройками.',
        );
      }
      if (st && st >= 400 && detail) {
        throw new BadRequestException(
          `Google Ads API: запрос отклонён (${st}) — ${detail}${hint}`,
        );
      }
      const net =
        err.code === 'ECONNABORTED' ? 'таймаут запроса к Google Ads' : err.message || 'сеть';
      throw new BadRequestException(
        `Google Ads API: нет ответа (${st ?? 'network'}) — ${net}${hint ? `. ${hint}` : ''}`,
      );
    }
    throw err;
  }

  // ───────────────────────── управление кампаниями (ИИ-отделы, после одобрения владельца) ─────────────────────────

  /**
   * Пауза / включение / дневной бюджет кампании в Google Ads или Meta по её названию (как в отчётах CRM).
   * Возвращает фактические значения «до» и «после». Общий (shared) бюджет Google не меняем — он задел бы
   * другие кампании. Ошибки прав отдаём человеческим текстом.
   */
  async adsCampaignControl(
    tenantId: string,
    input: { platform: string; account?: string | null; campaign: string; action: 'pause' | 'enable' | 'set_daily_budget'; dailyBudget?: number | null; noIncrease?: boolean },
  ): Promise<{ ok: true; platform: string; account: string; campaignId: string; campaign: string; before: { status: string; dailyBudget: number | null }; after: { status: string; dailyBudget: number | null } }> {
    const name = String(input.campaign || '').trim();
    if (!name) throw new BadRequestException('Не указано название кампании');
    if (input.action === 'set_daily_budget' && !(Number(input.dailyBudget) > 0)) throw new BadRequestException('Не указан новый дневной бюджет');
    // правило ИИ-отдела «не повышать бюджеты»: только пауза и снижение
    if (input.noIncrease && input.action === 'enable') throw new BadRequestException('Правило отдела: включать остановленные кампании нельзя — только пауза или снижение бюджета');
    const platform = String(input.platform || '').toLowerCase().startsWith('meta') ? 'meta_ads' : 'google_ads';
    const rows = await this.integrationRepo.find({ where: { tenantId, provider: platform, isActive: true } as any });
    if (!rows.length) throw new BadRequestException(platform === 'meta_ads' ? 'Meta Ads не подключён' : 'Google Ads не подключён');
    return platform === 'google_ads' ? this.googleCampaignControl(rows, name, input) : this.metaCampaignControl(rows, name, input);
  }

  private assertNoIncrease(input: { action: string; dailyBudget?: number | null; noIncrease?: boolean }, before: { dailyBudget: number | null }) {
    if (!input.noIncrease || input.action !== 'set_daily_budget') return;
    if (before.dailyBudget == null || Number(input.dailyBudget) > before.dailyBudget) {
      throw new BadRequestException(`Правило отдела: повышать бюджет нельзя (сейчас ${before.dailyBudget ?? '—'}, предложено ${input.dailyBudget})`);
    }
  }

  private async googleCampaignControl(rows: MarketingIntegration[], name: string, input: { account?: string | null; action: string; dailyBudget?: number | null; noIncrease?: boolean }) {
    const wantCid = String(input.account || '').replace(/\D/g, '');
    const esc = name.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    for (const row of rows) {
      const s = this.flattenNestedIntegrationSettings(this.parseSettingsObject(row.settings));
      const creds = this.pickGoogleAdsCredentialParts(s, row.primaryId);
      if (creds.missingHints.length) continue;
      const intClientId = String(s.clientId || s.client_id || '').trim();
      const intClientSecret = String(s.clientSecret || s.client_secret || '').trim();
      const accessToken = await this.googleOAuthAccessToken(creds.refreshToken, intClientId && intClientSecret ? { clientId: intClientId, clientSecret: intClientSecret } : undefined);
      const headers: Record<string, string> = { Authorization: `Bearer ${accessToken}`, 'developer-token': creds.developerToken, 'Content-Type': 'application/json' };
      const managerNorm = this.normalizeGoogleAdsCustomerId(creds.customerIdRaw);
      const mode = String(s.googleAdsAccountMode || s.google_ads_account_mode || 'customer').trim().toLowerCase();
      const login = this.normalizeGoogleAdsCustomerId(String(s.loginCustomerId || s.login_customer_id || (mode === 'mcc_managed' ? managerNorm : '') || ''));
      if (login) headers['login-customer-id'] = login;
      let cids: string[] = [];
      if (wantCid) cids = [wantCid];
      else if (mode === 'mcc_managed') cids = (await this.googleAdsListManagedAdvertisingAccounts(managerNorm, headers, { maxAccounts: 120 })).map((c) => c.cid);
      else cids = [managerNorm];
      for (const cid of cids) {
        const found = await this.googleAdsSearchAllPages(
          cid,
          headers,
          `SELECT campaign.resource_name, campaign.id, campaign.name, campaign.status, campaign_budget.resource_name, campaign_budget.amount_micros, campaign_budget.explicitly_shared FROM campaign WHERE campaign.name = '${esc}' AND campaign.status != 'REMOVED'`,
        ).catch(() => [] as any[]);
        if (!found.length) continue;
        const c = found[0];
        const before = { status: String(c.campaign?.status ?? ''), dailyBudget: c.campaignBudget?.amountMicros ? Number(c.campaignBudget.amountMicros) / 1e6 : null };
        this.assertNoIncrease(input, before);
        const base = `https://googleads.googleapis.com/${GOOGLE_ADS_API_VERSION}/customers/${cid}`;
        const post = async (path: string, body: unknown) => {
          const r = await axios.post(`${base}/${path}`, body, { headers, timeout: 60_000, validateStatus: (st) => st < 500 });
          if (r.status >= 400) throw new BadRequestException(`Google Ads: изменение отклонено (${r.status}) — ${extractGoogleAdsRestErrorPayload(r.data)}`);
        };
        const after = { ...before };
        if (input.action === 'pause' || input.action === 'enable') {
          const status = input.action === 'pause' ? 'PAUSED' : 'ENABLED';
          await post('campaigns:mutate', { operations: [{ update: { resourceName: c.campaign.resourceName, status }, updateMask: 'status' }] });
          after.status = status;
        } else {
          if (c.campaignBudget?.explicitlyShared) throw new BadRequestException('У кампании общий бюджет с другими кампаниями — менять его автоматически нельзя, измените в Google Ads вручную');
          const micros = Math.round(Number(input.dailyBudget) * 1e6);
          await post('campaignBudgets:mutate', { operations: [{ update: { resourceName: c.campaignBudget.resourceName, amountMicros: String(micros) }, updateMask: 'amount_micros' }] });
          after.dailyBudget = micros / 1e6;
        }
        return { ok: true as const, platform: 'google_ads', account: cid, campaignId: String(c.campaign.id), campaign: String(c.campaign.name), before, after };
      }
    }
    throw new BadRequestException(`Кампания «${name}» не найдена в Google Ads`);
  }

  private async metaCampaignControl(rows: MarketingIntegration[], name: string, input: { action: string; dailyBudget?: number | null; noIncrease?: boolean }) {
    const graph = 'https://graph.facebook.com/v19.0';
    for (const row of rows) {
      let creds: { accessToken: string; actPath: string };
      try {
        creds = await this.getMetaAdsGraphCredentialsForWorkspace(row.tenantId, row.id);
      } catch {
        continue;
      }
      const list = await axios
        .get(`${graph}/${creds.actPath}/campaigns`, {
          params: { fields: 'id,name,status,daily_budget,lifetime_budget', filtering: JSON.stringify([{ field: 'name', operator: 'EQUAL', value: name }]), limit: 5, access_token: creds.accessToken },
          timeout: 30_000,
          validateStatus: (st) => st < 500,
        })
        .catch(() => null);
      const c = list?.data?.data?.[0];
      if (!c) continue;
      const before = { status: String(c.status ?? ''), dailyBudget: c.daily_budget ? Number(c.daily_budget) / 100 : null };
      this.assertNoIncrease(input, before);
      const after = { ...before };
      const params: Record<string, string> = { access_token: creds.accessToken };
      if (input.action === 'pause' || input.action === 'enable') {
        params.status = input.action === 'pause' ? 'PAUSED' : 'ACTIVE';
        after.status = params.status;
      } else {
        if (!c.daily_budget) throw new BadRequestException('У этой кампании Meta бюджет задан на уровне групп объявлений (или общий) — измените его в Ads Manager');
        params.daily_budget = String(Math.round(Number(input.dailyBudget) * 100));
        after.dailyBudget = Number(params.daily_budget) / 100;
      }
      const r = await axios.post(`${graph}/${c.id}`, null, { params, timeout: 30_000, validateStatus: (st) => st < 500 });
      if (r.status >= 400) {
        const err = r.data?.error;
        const perm = err?.code === 200 || err?.code === 10 || /permission/i.test(String(err?.message ?? ''));
        throw new BadRequestException(
          perm
            ? 'Meta: токен даёт только чтение. Для изменений нужен доступ ads_management — выпустите токен с этим правом и обновите его в интеграции Meta Ads.'
            : `Meta: изменение отклонено — ${err?.message ?? r.status}`,
        );
      }
      return { ok: true as const, platform: 'meta_ads', account: creds.actPath, campaignId: String(c.id), campaign: String(c.name), before, after };
    }
    throw new BadRequestException(`Кампания «${name}» не найдена в Meta Ads`);
  }

  /**
   * Одна интеграция Google Ads:
   * - режим по умолчанию `customer` — один рекламный Customer ID (`primaryId`/settings.customerId).
   * - `mcc_managed` — значение Primary ID трактуется как MCC / менеджерский счёт;
   *   синк обходит активные клиентские **не‑менеджерские** аккаунты и пишет источники `google_ads_<CID>`.
   */
  /** @returns число сохранённых строк marketing_traffic (0 если пропуск или нет данных). */
  private async syncGoogleAdsIntegrationRaw(row: MarketingIntegration): Promise<number> {
    if (row.provider !== 'google_ads' || !row.isActive) return 0;

    const s = this.flattenNestedIntegrationSettings(
      this.parseSettingsObject(row.settings),
    );
    const creds = this.pickGoogleAdsCredentialParts(s, row.primaryId);
    if (creds.missingHints.length) {
      throw new BadRequestException(
        `Google Ads: не хватает данных подключения — ${creds.missingHints.join(' | ')}`,
      );
    }
    const { refreshToken, customerIdRaw: primaryDigits, developerToken } = creds;
    let loginCustomerRaw = String(
      s.loginCustomerId || s.login_customer_id || '',
    ).trim();

    const mode = String(
      s.googleAdsAccountMode || s.google_ads_account_mode || 'customer',
    )
      .trim()
      .toLowerCase();

    const intClientId = String(s.clientId || s.client_id || '').trim();
    const intClientSecret = String(s.clientSecret || s.client_secret || '').trim();
    const integrationOAuth =
      intClientId && intClientSecret
        ? { clientId: intClientId, clientSecret: intClientSecret }
        : undefined;

    const accessToken = await this.googleOAuthAccessToken(
      refreshToken,
      integrationOAuth,
    );

    const { from, to, lookbackDays } =
      this.resolveAdvertisingSyncInclusiveUtcRange(s);

    const currencyNorm =
      String(s.currency || 'EUR').trim().toUpperCase().slice(0, 8) || 'EUR';

    const baseHeaders: Record<string, string> = {
      Authorization: `Bearer ${accessToken}`,
      'developer-token': developerToken,
      'Content-Type': 'application/json',
    };

    const managerNorm = this.normalizeGoogleAdsCustomerId(primaryDigits);

    /** Подписи аккаунтов для подписей в отчётах — не затираем произвольные ключи пользователя целиком. */
    const readManagedLabels = (): Record<string, string> => {
      const raw = s.googleAdsManagedAccountLabels ?? s.google_ads_managed_account_labels;
      const out: Record<string, string> = {};
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
          const dk = String(k).replace(/\D/g, '').trim();
          const val = typeof v === 'string' ? v.trim() : String(v ?? '').trim();
          if (!dk || !val || val.length > 200) continue;
          out[dk] = val;
        }
      }
      return out;
    };

    if (mode === 'mcc_managed') {
      if (!loginCustomerRaw) loginCustomerRaw = managerNorm;
      const mccHeaders = { ...baseHeaders };
      const login = this.normalizeGoogleAdsCustomerId(loginCustomerRaw);
      if (login) mccHeaders['login-customer-id'] = login;

      this.log.log(
        `Google Ads MCC sync: integration ${row.id} manager ${managerNorm} UTC ${from}..${to} (${lookbackDays}d inclusive)`,
      );

      const maxRaw = Number(
        s.googleAdsMccMaxAccounts ?? s.google_ads_mcc_max_accounts ?? 120,
      );
      const maxAccounts = Math.min(
        250,
        Math.max(1, Number.isFinite(maxRaw) ? Math.floor(maxRaw) : 120),
      );
      const filter = this.parseGoogleAdsMccWhitelist(s);

      let clients: Array<{ cid: string; descriptiveName: string }>;
      try {
        clients = await this.googleAdsListManagedAdvertisingAccounts(
          managerNorm,
          mccHeaders,
          { maxAccounts, includeOnlyCids: filter },
        );
      } catch (e: unknown) {
        this.normalizeGoogleAdsSearchAxiosError(e);
      }

      const exclude = this.parseGoogleAdsMccExcludeList(s);
      if (exclude?.size) {
        const beforeEx = clients.length;
        clients = clients.filter((c) => !exclude.has(c.cid));
        if (beforeEx !== clients.length) {
          this.log.log(
            `Google Ads MCC sync (${row.id}): после исключений — ${clients.length}/${beforeEx} клиентских аккаунтов.`,
          );
        }
      }

      if (!clients.length) {
        throw new BadRequestException(
          'Google Ads: в менеджерском счёте (MCC) нет активных клиентских аккаунтов. Проверьте, что Primary ID — Customer ID именно менеджерского счёта.',
        );
      }

      let totalRows = 0;
      let failedAccounts = 0;
      const mergedLabels = readManagedLabels();
      let labelsDirty = false;

      for (const c of clients) {
        const tag = marketingTrafficGoogleAdsDataSource(c.cid);
        try {
          const accountCurrency = await this.googleAdsFetchCustomerCurrency(
            c.cid,
            mccHeaders,
          );
          const { results, level } =
            await this.googleAdsSearchCampaignOrCustomerDailyMetrics(
              c.cid,
              mccHeaders,
              from,
              to,
              `Google Ads MCC sync ${row.id}`,
            );
          const batch = this.buildGoogleAdsCampaignTrafficEntities({
            tenantId: row.tenantId,
            dataSourceTag: tag,
            currencyNorm: accountCurrency || currencyNorm,
            results,
            fallbackCampaignLabel:
              level === 'customer'
                ? this.googleAdsDailySummaryCampaignTitle(c.cid, c.descriptiveName || row.name)
                : undefined,
          });

          await this.trafficRepo
            .createQueryBuilder()
            .delete()
            .from(MarketingTraffic)
            .where('tenantId = :tenantId', { tenantId: row.tenantId })
            .andWhere('dataSource = :ds', { ds: tag })
            .andWhere('date BETWEEN :from AND :to', { from, to })
            .execute();

          if (batch.length) {
            await this.saveMarketingTrafficChunked(batch);
            totalRows += batch.length;
          }
          const nm = String(c.descriptiveName || '').trim();
          // Always track the CID (even without a name) so deletion cleanup can find it.
          // Update the stored label only when a non-empty name is available or the CID is new.
          if (!(c.cid in mergedLabels) || (nm && mergedLabels[c.cid] !== nm)) {
            mergedLabels[c.cid] = nm;
            labelsDirty = true;
          }
        } catch (e: unknown) {
          failedAccounts += 1;
          const msg =
            e instanceof BadRequestException
              ? e.message
              : e instanceof Error
                ? e.message
                : String(e);
          this.log.warn(
            `Google Ads MCC sync: ошибка аккаунта клиента ${c.cid} (${c.descriptiveName || '—'}): ${msg}`,
          );
        }
      }

      if (labelsDirty) {
        const baseSettings = this.parseSettingsObject(row.settings) as Record<
          string,
          unknown
        >;
        baseSettings.googleAdsManagedAccountLabels = mergedLabels;
        row.settings = Object.keys(baseSettings).length ? baseSettings : null;
        await this.integrationRepo.save(row);
      }

      if (failedAccounts >= clients.length && clients.length > 0) {
        throw new BadRequestException(
          'Google Ads MCC: не удалось выгрузить данные ни по одному клиентскому аккаунту. Проверьте доступ OAuth к дочерним аккаунтам и заголовок login-customer-id (обычно = Customer ID вашего менеджерского счёта).',
        );
      }

      this.log.log(
        `Google Ads MCC sync: integration ${row.id} — всего сохранено ${totalRows} строк по ${clients.length - failedAccounts}/${clients.length} аккаунтам`,
      );
      return totalRows;
    }

    /* --- режим один рекламный аккаунт --- */
    const cid = managerNorm;
    const hdrSingle = { ...baseHeaders };
    const loginSingle = this.normalizeGoogleAdsCustomerId(loginCustomerRaw);
    if (loginSingle) hdrSingle['login-customer-id'] = loginSingle;

    this.log.log(
      `Google Ads sync: integration ${row.id} customer ${cid} UTC ${from}..${to} (${lookbackDays}d inclusive)`,
    );

    const accountCurrency = await this.googleAdsFetchCustomerCurrency(
      cid,
      hdrSingle,
    );

    let results: any[];
    let summaryLevel: 'campaign' | 'customer' = 'campaign';
    try {
      const fetched = await this.googleAdsSearchCampaignOrCustomerDailyMetrics(
        cid,
        hdrSingle,
        from,
        to,
        `Google Ads sync ${row.id}`,
      );
      results = fetched.results;
      summaryLevel = fetched.level;
    } catch (e: unknown) {
      this.normalizeGoogleAdsSearchAxiosError(e);
    }

    const tag = marketingTrafficGoogleAdsDataSource(cid);
    const trafficRows = this.buildGoogleAdsCampaignTrafficEntities({
      tenantId: row.tenantId,
      dataSourceTag: tag,
      currencyNorm: accountCurrency || currencyNorm,
      results,
      fallbackCampaignLabel:
        summaryLevel === 'customer'
          ? this.googleAdsDailySummaryCampaignTitle(cid, row.name)
          : undefined,
    });

    await this.trafficRepo
      .createQueryBuilder()
      .delete()
      .from(MarketingTraffic)
      .where('tenantId = :tenantId', { tenantId: row.tenantId })
      .andWhere('dataSource = :ds', { ds: tag })
      .andWhere('date BETWEEN :from AND :to', { from, to })
      .execute();

    if (!trafficRows.length) return 0;

    await this.saveMarketingTrafficChunked(trafficRows);
    this.log.log(
      `Google Ads ${GOOGLE_ADS_API_VERSION}: saved ${trafficRows.length} rows (${tag}) tenant ${row.tenantId}`,
    );
    return trafficRows.length;
  }

  // --- Синхронизация с учётом состояния подключения ---
  // Все входы (cron, кнопка «Синхр.», ИИ-инструменты, Meta OAuth) идут через эти обёртки,
  // поэтому lastSyncAt / lastSyncStatus / lastError у интеграции всегда отражают последний запуск.

  async syncGoogleAdsIntegration(row: MarketingIntegration): Promise<number> {
    return this.trackSync(row, () => this.syncGoogleAdsIntegrationRaw(row));
  }

  async syncYandexMetrikaIntegration(row: MarketingIntegration): Promise<number> {
    return this.trackSync(row, () => this.syncYandexMetrikaIntegrationRaw(row));
  }

  async syncGa4Integration(row: MarketingIntegration): Promise<number> {
    return this.trackSync(row, () => this.syncGa4IntegrationRaw(row));
  }

  async syncMetaAdsIntegration(row: MarketingIntegration): Promise<number> {
    return this.trackSync(row, () => this.syncMetaAdsIntegrationRaw(row));
  }

  async syncYandexDirectIntegration(row: MarketingIntegration): Promise<number> {
    return this.trackSync(row, () => this.syncYandexDirectIntegrationRaw(row));
  }

  async syncVkAdsIntegration(row: MarketingIntegration): Promise<number> {
    return this.trackSync(row, () => this.syncVkAdsIntegrationRaw(row));
  }

  private async trackSync(row: MarketingIntegration, run: () => Promise<number>): Promise<number> {
    // выключенная интеграция не синхронизируется — состояние не трогаем
    if (!row.isActive) return 0;
    const startedAt = new Date();
    try {
      const n = await run();
      await this.integrationRepo.update(
        { id: row.id },
        {
          lastSyncAt: startedAt,
          lastSyncStatus: 'ok',
          lastError: null,
          lastSyncRows: n,
          failingSince: null,
          healthNotifiedAt: null,
        },
      );
      return n;
    } catch (e: unknown) {
      const msg = (e instanceof Error ? e.message : String(e)).slice(0, 1000);
      await this.integrationRepo
        .createQueryBuilder()
        .update(MarketingIntegration)
        .set({
          lastSyncAt: startedAt,
          lastSyncStatus: 'error',
          lastError: msg,
          lastSyncRows: null,
          failingSince: () => `COALESCE("failingSince", :startedAt)`,
        })
        .setParameter('startedAt', startedAt)
        .where('id = :id', { id: row.id })
        .execute()
        .catch((err: unknown) =>
          this.log.error(`trackSync: не удалось записать ошибку ${row.id}: ${err instanceof Error ? err.message : err}`),
        );
      throw e;
    }
  }

  async syncAllActiveGoogleAds(): Promise<void> {
    const list = await this.integrationRepo.find({
      where: { provider: 'google_ads', isActive: true },
    });
    for (const row of list) {
      try {
        await this.syncGoogleAdsIntegration(row);
      } catch (e: any) {
        this.log.error(
          `Google Ads sync failed for ${row.id}: ${e?.message || e}`,
        );
      }
    }
  }

  async syncGoogleAdsForTenant(tenantId: string): Promise<void> {
    const list = await this.integrationRepo.find({
      where: { tenantId, provider: 'google_ads', isActive: true },
    });
    for (const row of list) {
      await this.syncGoogleAdsIntegration(row);
    }
  }

  // --- Яндекс.Метрика + GA4 (отчётность в marketing_traffic) ---

  private async googleServiceAccountAccessToken(
    serviceAccountJson: string,
    scope: string,
  ): Promise<string> {
    let key: {
      client_email: string;
      private_key: string;
      token_uri?: string;
    };
    try {
      key = JSON.parse(serviceAccountJson);
    } catch {
      throw new BadRequestException('GA4: невалидный JSON сервисного аккаунта');
    }
    const pk = String(key.private_key || '').replace(/\\n/g, '\n');
    if (!key.client_email || !pk) {
      throw new BadRequestException(
        'GA4: в JSON сервисного аккаунта нужны client_email и private_key',
      );
    }
    const tokenUri = key.token_uri || 'https://oauth2.googleapis.com/token';
    const now = Math.floor(Date.now() / 1000);
    const assertion = jwt.sign(
      {
        iss: key.client_email,
        sub: key.client_email,
        scope,
        aud: tokenUri,
      iat: now,
      exp: now + 3600,
      },
      pk,
      { algorithm: 'RS256' },
    );
    try {
      const res = await axios.post(
        tokenUri,
        new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }).toString(),
        { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } },
      );
      const token = res.data?.access_token as string | undefined;
      if (!token) {
        throw new BadRequestException('GA4: Google не вернул access_token');
      }
      return token;
    } catch (err: unknown) {
      if (axios.isAxiosError(err)) {
        const d = err.response?.data as
          | { error_description?: string; error?: string }
          | undefined;
        throw new BadRequestException(
          `GA4 (service account): ${d?.error_description || d?.error || err.message}`,
        );
      }
      throw err;
    }
  }

  private ga4DimensionDateToIso(raw: string): string | null {
    const v = String(raw).replace(/-/g, '');
    if (/^\d{8}$/.test(v)) {
      return `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}`;
    }
    if (/^\d{4}-\d{2}-\d{2}/.test(raw)) {
      return raw.slice(0, 10);
    }
    return null;
  }

  /** Display name ресурса GA4 (Admin API) по уже выданному Bearer. */
  private async fetchGa4PropertyDisplayNameWithBearer(
    accessToken: string,
    numericPropertyId: string,
  ): Promise<string | null> {
    try {
      const url = `https://analyticsadmin.googleapis.com/v1beta/properties/${numericPropertyId}`;
      const res = await axios.get<{ displayName?: string }>(url, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const n = res.data?.displayName?.trim();
      return n || null;
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      this.log.warn(
        `GA4 Admin API: не удалось прочитать displayName для ${numericPropertyId}: ${msg}`,
      );
      return null;
    }
  }

  /** Display name через сервисный аккаунт (классический путь). */
  private async fetchGa4PropertyDisplayName(
    serviceAccountJson: string,
    numericPropertyId: string,
  ): Promise<string | null> {
    const access = await this.googleServiceAccountAccessToken(
      serviceAccountJson,
      'https://www.googleapis.com/auth/analytics.readonly',
    );
    return this.fetchGa4PropertyDisplayNameWithBearer(access, numericPropertyId);
  }

  private async persistGa4PropertyDisplayName(
    row: MarketingIntegration,
    displayName: string,
  ): Promise<void> {
    const base = this.parseSettingsObject(row.settings);
    if (String(base.ga4PropertyDisplayName || '').trim() === displayName) {
      return;
    }
    await this.integrationRepo.update(
      { id: row.id, tenantId: row.tenantId },
      {
        settings: { ...base, ga4PropertyDisplayName: displayName } as Record<
          string,
          unknown
        >,
      } as Record<string, unknown>,
    );
  }

  /**
   * GET stat/v1/data — визиты и просмотры по дням.
   * Настройки: counterId (или primaryId), oauthToken (OAuth-токен пользователя с доступом к счётчику).
   */
  private async syncYandexMetrikaIntegrationRaw(row: MarketingIntegration): Promise<number> {
    const s = this.flattenNestedIntegrationSettings(
      this.parseSettingsObject(row.settings),
    );
    const counterId = this.pickFirstNonEmptyString([
      row.primaryId,
      s.counterId,
      s.counter_id,
      s.counter,
      s.counterNumber,
      s.counter_number,
      s.metrikaCounterId,
      s.metrika_counter_id,
      s.tagId,
      s.tag_id,
      s.ids,
      s.siteCounterId,
      s.site_counter_id,
    ]);
    const oauthRaw = this.pickFirstNonEmptyString([
      s.oauthToken,
      s.oauth_token,
      s.oauth,
      s.token,
      s.accessToken,
      s.access_token,
      s.metrikaOAuth,
      s.metrika_oauth,
      s.metrikaToken,
      s.metrika_token,
      s.yandexToken,
      s.yandex_token,
      s.yandexOAuthToken,
      s.yandex_oauth_token,
      s.apiToken,
      s.api_token,
    ]);
    const oauth = oauthRaw ? this.normalizeMetrikaOAuthToken(oauthRaw) : '';
    if (!counterId || !oauth) {
      throw new BadRequestException(
        'Яндекс.Метрика: не найдены номер счётчика и OAuth-токен в сохранённых настройках. ' +
          'Укажите в primaryId или в JSON: counterId / counter_id / tagId и oauthToken / access_token / token ' +
          '(при необходимости внутри объекта metrika или yandex).',
      );
    }
    const end = new Date();
    const start = new Date();
    start.setUTCDate(end.getUTCDate() - 30);
    const date1 = start.toISOString().slice(0, 10);
    const date2 = end.toISOString().slice(0, 10);
    const url = 'https://api-metrika.yandex.net/stat/v1/data';
    try {
      const res = await axios.get(url, {
        headers: { Authorization: `OAuth ${oauth}` },
        params: {
          ids: counterId,
          metrics: 'ym:s:visits,ym:s:pageviews',
          dimensions: 'ym:s:date',
          date1,
          date2,
          accuracy: '1',
          limit: '100000',
        },
      });
      const data = res.data?.data as Array<{
        dimensions?: Array<{ id?: string; name?: string }>;
        metrics?: number[];
      }>;
      if (!Array.isArray(data) || !data.length) {
        this.log.warn(`Yandex Metrika: пустой ответ для счётчика ${counterId}`);
        return 0;
      }
      const trafficRows: MarketingTraffic[] = [];
      for (const item of data) {
        const dim = item.dimensions?.[0];
        const rawDate = dim?.id ?? dim?.name;
        if (rawDate == null || rawDate === '') continue;
        const dateStr = String(rawDate).slice(0, 10);
        const visits = Number(item.metrics?.[0] ?? 0);
        const pageviews = Number(item.metrics?.[1] ?? 0);
        trafficRows.push(
          this.trafficRepo.create({
            tenantId: row.tenantId,
            date: dateStr,
            dataSource: 'yandex_metrika',
            source: 'yandex',
            medium: 'organic',
            campaign: '(metrika)',
            sessions: visits,
            clicks: pageviews,
            leads: 0,
            projects: 0,
            cost: '0',
            revenue: '0',
            currency: String(s.currency || 'RUB').slice(0, 8) || 'RUB',
            impressions: 0,
          }),
        );
      }
      if (!trafficRows.length) return 0;
      await this.trafficRepo
        .createQueryBuilder()
        .delete()
        .from(MarketingTraffic)
        .where('tenantId = :tenantId', { tenantId: row.tenantId })
        .andWhere('dataSource = :ds', { ds: 'yandex_metrika' })
        .andWhere('date BETWEEN :from AND :to', { from: date1, to: date2 })
        .execute();
      await this.saveMarketingTrafficChunked(trafficRows);
      this.log.log(
        `Yandex Metrika: сохранено ${trafficRows.length} строк, счётчик ${counterId}`,
      );
      return trafficRows.length;
    } catch (err: unknown) {
      if (axios.isAxiosError(err)) {
        const st = err.response?.status;
        const raw = err.response?.data;
        const snippet =
          typeof raw === 'string'
            ? raw.slice(0, 400)
            : raw && typeof raw === 'object'
              ? JSON.stringify(raw).slice(0, 400)
              : '';
        throw new BadRequestException(
          `Яндекс.Метрика API (${st ?? '?'}): ${snippet || err.message}`,
        );
      }
      throw err;
    }
  }

  /**
   * OAuth / service account → access token и property для GA4 Data API.
   */
  private async resolveGa4ReportingAccess(row: MarketingIntegration): Promise<{
    access: string;
    propertyId: string;
    currency: string;
  }> {
    const s = this.flattenNestedIntegrationSettings(
      this.parseSettingsObject(row.settings),
    );
    const refreshRaw = this.pickFirstNonEmptyString([
      s.refreshToken,
      s.refresh_token,
      s.oauthRefreshToken,
      s.oauth_refresh_token,
    ]);
    const jsonRaw = this.pickFirstNonEmptyString([
      s.serviceAccountJson,
      s.service_account_json,
      s.ga4ServiceAccountJson,
      s.ga4_service_account_json,
      s.credentialsJson,
      s.credentials_json,
    ]);
    let propertyId = this.pickFirstNonEmptyString([
      row.primaryId,
      s.propertyId,
      s.ga4PropertyId,
      s.ga_property_id,
    ]);
    propertyId = propertyId.replace(/^properties\//i, '');
    if (!propertyId) {
      throw new BadRequestException(
        'GA4: укажите propertyId (или primaryId свойства GA4, только цифры).',
      );
    }
    const scopeReadonly = 'https://www.googleapis.com/auth/analytics.readonly';
    let access: string;
    if (refreshRaw) {
      const intClientId = String(s.clientId || s.client_id || '').trim();
      const intClientSecret = String(s.clientSecret || s.client_secret || '').trim();
      const integrationOAuth =
        intClientId && intClientSecret
          ? { clientId: intClientId, clientSecret: intClientSecret }
          : undefined;
      access = await this.googleOAuthAccessToken(refreshRaw, integrationOAuth);
    } else if (jsonRaw) {
      access = await this.googleServiceAccountAccessToken(jsonRaw, scopeReadonly);
    } else {
      throw new BadRequestException(
        'GA4: подключите через «Google» (OAuth) или укажите serviceAccountJson (ключ сервисного аккаунта) в настройках интеграции.',
      );
    }
    return {
      access,
      propertyId,
      currency: String(s.currency || 'EUR').slice(0, 8) || 'EUR',
    };
  }

  /**
   * Доступ к GA4 Data API для импорта в таблицу рабочей области.
   */
  async getGa4WorkspaceReportingAccess(
    tenantId: string,
    integrationId: string,
  ): Promise<{ accessToken: string; propertyId: string; currency: string }> {
    const row = await this.integrationRepo.findOne({
      where: { id: integrationId, tenantId },
    });
    if (!row) {
      throw new NotFoundException('Интеграция маркетинга не найдена');
    }
    if (!row.isActive) {
      throw new BadRequestException('Включите интеграцию в разделе «Маркетинг»');
    }
    const prov = this.normalizeMarketingIntegrationProvider(row.provider);
    if (!this.isGa4MarketingProvider(prov)) {
      throw new BadRequestException('Нужна интеграция Google Analytics 4');
    }
    const { access, propertyId, currency } = await this.resolveGa4ReportingAccess(row);
    return { accessToken: access, propertyId, currency };
  }

  /**
   * GA4 Data API runReport — сессии и просмотры по дням с разбивкой по источнику / medium / кампании сессии.
   * dataSource: ga4_{propertyId}, чтобы несколько ресурсов GA4 не перетирали друг друга при синке.
   */
  private async syncGa4IntegrationRaw(row: MarketingIntegration): Promise<number> {
    const { access, propertyId, currency } = await this.resolveGa4ReportingAccess(row);
    const dataSourceTag = `ga4_${propertyId}`.slice(0, 80);
    const end = new Date();
    const start = new Date();
    // Выручку GA4 начали забирать 2026-09-29: первая синхронизация после этого догружает год
    // (для ROI по месяцам), дальше — как раньше, скользящие 30 дней.
    const ga4Settings = this.parseSettingsObject(row.settings);
    const needsRevenueBackfill = !ga4Settings.ga4RevenueBackfilledAt;
    start.setUTCDate(end.getUTCDate() - (needsRevenueBackfill ? 365 : 30));
    const date1 = start.toISOString().slice(0, 10);
    const date2 = end.toISOString().slice(0, 10);

    const apiUrl = `https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`;

    const clip = (v: string | null | undefined, max: number): string | null => {
      const t = sanitizeTrafficText(v);
      if (!t) return null;
      return t.length > max ? t.slice(0, max) : t;
    };

    type GaRow = {
      dimensionValues?: Array<{ value?: string }>;
      metricValues?: Array<{ value?: string }>;
    };

    try {
      const pageLimit = 25_000;
      const allRows: GaRow[] = [];
      let offset = 0;
      /** Валюта ресурса GA4 из ответа (metadata.currencyCode) — точнее, чем настройка интеграции. */
      let reportCurrency = currency;
      for (let guard = 0; guard < 40; guard += 1) {
        const res = await axios.post(
          apiUrl,
          {
            dateRanges: [{ startDate: date1, endDate: date2 }],
            dimensions: [
              { name: 'date' },
              { name: 'countryId' },
              { name: 'sessionSource' },
              { name: 'sessionMedium' },
              { name: 'sessionCampaignName' },
            ],
            metrics: [
              { name: 'sessions' },
              { name: 'screenPageViews' },
              // Выручка покупок (бронирований) на сайте и ключевые события — для ROI.
              { name: 'purchaseRevenue' },
              { name: 'keyEvents' },
            ],
            limit: pageLimit,
            offset,
            orderBys: [
              { dimension: { dimensionName: 'date', orderType: 'ALPHANUMERIC' } },
              {
                dimension: {
                  dimensionName: 'countryId',
                  orderType: 'ALPHANUMERIC',
                },
              },
              {
                dimension: {
                  dimensionName: 'sessionSource',
                  orderType: 'ALPHANUMERIC',
                },
              },
              {
                dimension: {
                  dimensionName: 'sessionMedium',
                  orderType: 'ALPHANUMERIC',
                },
              },
              {
                dimension: {
                  dimensionName: 'sessionCampaignName',
                  orderType: 'ALPHANUMERIC',
                },
              },
            ],
          },
          {
            headers: {
              Authorization: `Bearer ${access}`,
              'Content-Type': 'application/json',
            },
          },
        );
        const metaCurrency = String(res.data?.metadata?.currencyCode || '').trim().toUpperCase();
        if (/^[A-Z]{3}$/.test(metaCurrency)) reportCurrency = metaCurrency;
        const batch = res.data?.rows as GaRow[] | undefined;
        if (!Array.isArray(batch) || batch.length === 0) break;
        allRows.push(...batch);
        if (batch.length < pageLimit) break;
        offset += pageLimit;
      }

      if (!allRows.length) {
        this.log.warn(`GA4: пустой отчёт для property ${propertyId}`);
        return 0;
      }

      const mergeMap = new Map<string, MarketingTraffic>();
      for (const r of allRows) {
        const rawD = r.dimensionValues?.[0]?.value;
        if (rawD == null) continue;
        const dateStr = this.ga4DimensionDateToIso(String(rawD));
        if (!dateStr) continue;
        const sessions = Number(r.metricValues?.[0]?.value ?? 0);
        const views = Number(r.metricValues?.[1]?.value ?? 0);
        const purchaseRevenue = Number(r.metricValues?.[2]?.value ?? 0) || 0;
        const keyEvents = Number(r.metricValues?.[3]?.value ?? 0) || 0;
        if (!sessions && !views && !purchaseRevenue && !keyEvents) continue;
        const rawCountry = String(r.dimensionValues?.[1]?.value ?? '')
          .trim()
          .toUpperCase();
        const countryIso =
          rawCountry &&
          rawCountry !== '(NOT SET)' &&
          rawCountry !== 'NOT SET' &&
          /^[A-Z]{2}$/.test(rawCountry)
            ? rawCountry
            : null;
        const src = clip(r.dimensionValues?.[2]?.value, 128) ?? '(not set)';
        const med = clip(r.dimensionValues?.[3]?.value, 128) ?? '(not set)';
        const camp =
          clip(r.dimensionValues?.[4]?.value, 256) ?? '(not set)';
        const cKey = countryIso ?? '';
        const key = `${dateStr}\t${src}\t${med}\t${camp}\t${cKey}`;
        const prev = mergeMap.get(key);
        if (prev) {
          prev.sessions += sessions;
          prev.clicks += views;
          prev.impressions += views;
          prev.revenue = String(Math.round((Number(prev.revenue) + purchaseRevenue) * 100) / 100);
          prev.conversions = String(Math.round((Number(prev.conversions) + keyEvents) * 100) / 100);
          continue;
        }
        mergeMap.set(
          key,
          this.trafficRepo.create({
            tenantId: row.tenantId,
            date: dateStr,
            dataSource: dataSourceTag,
            source: src,
            medium: med,
            campaign: camp,
            country: countryIso,
            sessions,
            clicks: views,
            leads: 0,
            projects: 0,
            cost: '0',
            /** GA4 purchaseRevenue — реальная выручка покупок на сайте (для ROI). */
            revenue: String(Math.round(purchaseRevenue * 100) / 100),
            conversions: String(Math.round(keyEvents * 100) / 100),
            currency: reportCurrency,
            /** GA4: screenPageViews — в CRM «Показы» (просмотры экранов/страниц), не рекламные impressions. */
            impressions: views,
          }),
        );
      }
      const trafficRows = [...mergeMap.values()];
      if (!trafficRows.length) return 0;
      await this.trafficRepo
        .createQueryBuilder()
        .delete()
        .from(MarketingTraffic)
        .where('tenantId = :tenantId', { tenantId: row.tenantId })
        .andWhere('dataSource = :ds', { ds: dataSourceTag })
        .andWhere('date BETWEEN :from AND :to', { from: date1, to: date2 })
        .execute();
      await this.saveMarketingTrafficChunked(trafficRows);
      if (needsRevenueBackfill) {
        const nextSettings = { ...ga4Settings, ga4RevenueBackfilledAt: new Date().toISOString() };
        await this.integrationRepo.update({ id: row.id }, { settings: nextSettings as any });
        // persistGa4PropertyDisplayName ниже пишет настройки из row.settings — без этого флаг потерялся бы.
        row.settings = nextSettings as any;
      }
      await this.syncGa4HostsSafe(row, access, apiUrl, dataSourceTag, reportCurrency, date2, needsRevenueBackfill ? date1 : null);
      const displayName = await this.fetchGa4PropertyDisplayNameWithBearer(
        access,
        propertyId,
      );
      if (displayName) {
        try {
          await this.persistGa4PropertyDisplayName(row, displayName);
        } catch (e: unknown) {
          this.log.warn(
            `GA4: не удалось сохранить displayName в интеграции: ${
              e instanceof Error ? e.message : e
            }`,
          );
        }
      }
      this.log.log(
        `GA4: сохранено ${trafficRows.length} строк (источник/кампания/страна), property ${propertyId}`,
      );
      return trafficRows.length;
    } catch (err: unknown) {
      if (axios.isAxiosError(err)) {
        const st = err.response?.status;
        const raw = err.response?.data;
        const snippet =
          typeof raw === 'string'
            ? raw.slice(0, 400)
            : raw && typeof raw === 'object'
              ? JSON.stringify(raw).slice(0, 400)
              : '';
        throw new BadRequestException(
          `GA4 Data API (${st ?? '?'}): ${snippet || err.message}`,
        );
      }
      throw err;
    }
  }

  /**
   * GA4 по доменам (hostName) за день → marketing_ga4_hosts. Отдельный лёгкий отчёт: модуль бронирования
   * обычно на своём домене, и по нему видно, чья выручка и когда она пропала. Первая синхронизация
   * догружает 120 дней (для сигнала об обрыве нужна история), дальше — то же окно, что и основной отчёт.
   * Ошибка здесь не роняет основную синхронизацию.
   */
  private async syncGa4HostsSafe(
    row: MarketingIntegration,
    access: string,
    apiUrl: string,
    dataSourceTag: string,
    currency: string,
    date2: string,
    mainFrom: string | null,
  ): Promise<void> {
    try {
      const settings = this.parseSettingsObject(row.settings);
      const firstRun = !settings.ga4HostsBackfilledAt;
      const start = new Date(`${date2}T00:00:00Z`);
      start.setUTCDate(start.getUTCDate() - (firstRun ? 120 : 30));
      let from = start.toISOString().slice(0, 10);
      if (mainFrom && mainFrom < from) from = mainFrom;

      type GaRow = { dimensionValues?: Array<{ value?: string }>; metricValues?: Array<{ value?: string }> };
      const rows: GaRow[] = [];
      const pageLimit = 25_000;
      for (let offset = 0, guard = 0; guard < 20; guard += 1, offset += pageLimit) {
        const res = await axios.post(
          apiUrl,
          {
            dateRanges: [{ startDate: from, endDate: date2 }],
            dimensions: [{ name: 'date' }, { name: 'hostName' }],
            metrics: [{ name: 'sessions' }, { name: 'ecommercePurchases' }, { name: 'purchaseRevenue' }],
            limit: pageLimit,
            offset,
          },
          { headers: { Authorization: `Bearer ${access}`, 'Content-Type': 'application/json' } },
        );
        const batch = res.data?.rows as GaRow[] | undefined;
        if (!Array.isArray(batch) || !batch.length) break;
        rows.push(...batch);
        if (batch.length < pageLimit) break;
      }

      const merged = new Map<string, MarketingGa4Host>();
      for (const r of rows) {
        const date = this.ga4DimensionDateToIso(String(r.dimensionValues?.[0]?.value ?? ''));
        if (!date) continue;
        const host = (String(r.dimensionValues?.[1]?.value ?? '').trim().toLowerCase() || '(not set)').slice(0, 255);
        const sessions = Number(r.metricValues?.[0]?.value ?? 0) || 0;
        const purchases = Number(r.metricValues?.[1]?.value ?? 0) || 0;
        const revenue = Number(r.metricValues?.[2]?.value ?? 0) || 0;
        if (!sessions && !purchases && !revenue) continue;
        const key = `${date}\t${host}`;
        const prev = merged.get(key);
        if (prev) {
          prev.sessions += sessions;
          prev.purchases = String(Number(prev.purchases) + purchases);
          prev.revenue = String(Math.round((Number(prev.revenue) + revenue) * 100) / 100);
          continue;
        }
        merged.set(
          key,
          this.ga4HostRepo.create({
            tenantId: row.tenantId,
            dataSource: dataSourceTag,
            date,
            host,
            sessions,
            purchases: String(purchases),
            revenue: String(Math.round(revenue * 100) / 100),
            currency,
          }),
        );
      }

      await this.ga4HostRepo.manager.transaction(async (em) => {
        await em
          .createQueryBuilder()
          .delete()
          .from(MarketingGa4Host)
          .where('tenantId = :tenantId', { tenantId: row.tenantId })
          .andWhere('dataSource = :ds', { ds: dataSourceTag })
          .andWhere('date BETWEEN :from AND :to', { from, to: date2 })
          .execute();
        const list = [...merged.values()];
        for (let i = 0; i < list.length; i += 1000) await em.save(MarketingGa4Host, list.slice(i, i + 1000));
      });

      if (firstRun) {
        const next = { ...this.parseSettingsObject(row.settings), ga4HostsBackfilledAt: new Date().toISOString() };
        await this.integrationRepo.update({ id: row.id }, { settings: next as any });
        row.settings = next as any;
      }
      this.log.log(`GA4: домены — ${merged.size} строк за ${from}..${date2}, ${dataSourceTag}`);
    } catch (e: unknown) {
      const msg = axios.isAxiosError(e) ? JSON.stringify(e.response?.data || e.message).slice(0, 300) : e instanceof Error ? e.message : String(e);
      this.log.warn(`GA4: отчёт по доменам для ${dataSourceTag} не получен: ${msg}`);
    }
  }

  /**
   * Токен и путь рекламного аккаунта для Graph API — импорт Meta в таблицу рабочей области.
   */
  async getMetaAdsGraphCredentialsForWorkspace(
    tenantId: string,
    integrationId: string,
  ): Promise<{ accessToken: string; actPath: string }> {
    const row = await this.integrationRepo.findOne({
      where: { id: integrationId, tenantId },
    });
    if (!row) {
      throw new NotFoundException('Интеграция маркетинга не найдена');
    }
    if (!row.isActive) {
      throw new BadRequestException('Включите интеграцию в разделе «Маркетинг»');
    }
    const prov = this.normalizeMarketingIntegrationProvider(row.provider);
    if (!this.isMetaAdsProvider(prov)) {
      throw new BadRequestException('Нужна интеграция Meta Ads в маркетинге');
    }
    const s = this.flattenNestedIntegrationSettings(
      this.parseSettingsObject(row.settings),
    );
    const token = this.pickFirstNonEmptyString([
      s.accessToken,
      s.access_token,
      s.longLivedToken,
      s.long_lived_token,
      s.metaAccessToken,
      s.meta_access_token,
      s.fbAccessToken,
      s.fb_access_token,
    ]);
    let accountRaw = this.pickFirstNonEmptyString([
      row.primaryId,
      s.adAccountId,
      s.ad_account_id,
      s.accountId,
      s.account_id,
    ]);
    if (!token || !accountRaw) {
      throw new BadRequestException(
        'Meta Ads: укажите access token и ID рекламного аккаунта (adAccountId в JSON или primaryId; цифры из Ads Manager, с префиксом act_ или без).',
      );
    }
    accountRaw = accountRaw.replace(/^act_/i, '').trim();
    if (!/^\d+$/.test(accountRaw)) {
      throw new BadRequestException(
        'Meta Ads: ID рекламного аккаунта — только цифры (как в Ads Manager, без букв).',
      );
    }
    return { accessToken: token, actPath: `act_${accountRaw}` };
  }

  /**
   * Meta / Facebook Marketing API — дневные insights по рекламному аккаунту.
   * Нужны: access token с правами ads_read и ID счёта (только цифры или act_…).
   */
  private async syncMetaAdsIntegrationRaw(row: MarketingIntegration): Promise<number> {
    const { accessToken: token, actPath } =
      await this.getMetaAdsGraphCredentialsForWorkspace(row.tenantId, row.id);
    const s = this.flattenNestedIntegrationSettings(
      this.parseSettingsObject(row.settings),
    );

    const { from: since, to: until, lookbackDays } =
      this.resolveAdvertisingSyncInclusiveUtcRange(s);

    this.log.log(
      `Meta Ads sync: integration ${row.id} window UTC ${since}..${until} (${lookbackDays}d inclusive)`,
    );

    const graphVer = 'v19.0';
    const baseUrl = `https://graph.facebook.com/${graphVer}/${actPath}/insights`;
    const agg = new Map<
      string,
      {
        impressions: number;
        clicks: number;
        spend: number;
        campaignLabel: string;
        country: string | null;
        conversions: number;
        conversionValue: number;
      }
    >();
    // Какие действия Meta считать конверсией и чья ценность — выручка площадки. Настраивается по
    // кабинету (settings.conversionAction / revenueAction, через запятую). По умолчанию только
    // сводные типы: Meta дублирует одно событие под разными именами (lead, onsite_web_lead,
    // onsite_conversion.lead…), и сумма по всем посчитала бы один лид трижды.
    const splitTypes = (v: unknown, def: string[]) => {
      const list = String(v ?? '')
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean);
      return new Set(list.length ? list : def);
    };
    const convTypes = splitTypes(s.conversionAction, ['lead', 'purchase']);
    const valueTypes = splitTypes(s.revenueAction, ['purchase']);
    /** Все встреченные типы действий с количеством — для выбора в интерфейсе. */
    const actionTotals = new Map<string, number>();

    try {
      let nextUrl: string | null = null;
      let useParams = true;
      // Обрыв связи без HTTP-ответа (ECONNRESET, тайм-аут) у Graph API случается — повторяем до 3 раз.
      const getWithRetry = async <T,>(url: string, cfg: Parameters<typeof axios.get>[1]) => {
        for (let attempt = 1; ; attempt++) {
          try {
            return await axios.get<T>(url, { timeout: 120_000, ...cfg });
          } catch (e: unknown) {
            const noResponse = axios.isAxiosError(e) && !e.response;
            if (!noResponse || attempt >= 3) throw e;
            await new Promise((r) => setTimeout(r, 2000 * attempt));
          }
        }
      };
      while (useParams || nextUrl) {
        const res = await getWithRetry<any>(useParams ? baseUrl : (nextUrl as string), {
          params: useParams
            ? {
                fields:
                  'impressions,clicks,spend,date_start,campaign_name,campaign_id,actions,action_values',
                level: 'campaign',
                // Реальная страна показа (ISO2) — иначе гео у Meta приходилось угадывать по названию кампании.
                breakdowns: 'country',
                time_increment: 1,
                time_range: JSON.stringify({ since, until }),
                access_token: token,
                limit: 500,
              }
            : undefined,
        });
        useParams = false;
        nextUrl = res.data?.paging?.next || null;

        const data = res.data?.data as
          | Array<{
              impressions?: string;
              clicks?: string;
              spend?: string;
              date_start?: string;
              campaign_name?: string;
              campaign_id?: string;
              country?: string;
              actions?: Array<{ action_type?: string; value?: string }>;
              action_values?: Array<{ action_type?: string; value?: string }>;
            }>
          | undefined;
        if (Array.isArray(data)) {
          for (const it of data) {
            const ds = it.date_start?.slice(0, 10);
            if (!ds) continue;
            const rawName = it.campaign_name?.trim();
            const id = it.campaign_id?.toString().trim();
            const campaignLabel =
              rawName || (id ? `Campaign ${id}` : 'Meta');
            const cc = String(it.country ?? '').trim().toUpperCase();
            const country = /^[A-Z]{2}$/.test(cc) ? cc : null;
            const key = `${ds}\0${campaignLabel}\0${country ?? ''}`;
            const impressions =
              parseInt(String(it.impressions ?? 0), 10) || 0;
            const clicks = parseInt(String(it.clicks ?? 0), 10) || 0;
            const spend = parseFloat(String(it.spend ?? 0)) || 0;
            let conversions = 0;
            for (const a of it.actions || []) {
              const type = String(a.action_type || '');
              const v = parseFloat(String(a.value ?? 0)) || 0;
              if (type) actionTotals.set(type, (actionTotals.get(type) || 0) + v);
              if (convTypes.has(type)) conversions += v;
            }
            let conversionValue = 0;
            for (const a of it.action_values || []) {
              if (valueTypes.has(String(a.action_type || ''))) conversionValue += parseFloat(String(a.value ?? 0)) || 0;
            }
            const prev = agg.get(key) || {
              impressions: 0,
              clicks: 0,
              spend: 0,
              campaignLabel,
              country,
              conversions: 0,
              conversionValue: 0,
            };
            agg.set(key, {
              impressions: prev.impressions + impressions,
              clicks: prev.clicks + clicks,
              spend: prev.spend + spend,
              campaignLabel,
              country,
              conversions: prev.conversions + conversions,
              conversionValue: prev.conversionValue + conversionValue,
            });
          }
        }
        if (!nextUrl) break;
      }

      if (!agg.size) {
        this.log.warn(`Meta Ads: пустой insights для ${actPath}`);
        return 0;
      }

      // spend в insights всегда в валюте самого кабинета — берём её из Meta, а не из ручной настройки
      // (иначе лиры с меткой EUR завышали расход в ~50 раз).
      let currency = String(s.currency || 'USD').slice(0, 8).toUpperCase() || 'USD';
      try {
        const acc = await getWithRetry<{ currency?: string }>(`https://graph.facebook.com/${graphVer}/${actPath}`, {
          params: { fields: 'currency', access_token: token },
        });
        const c = String(acc.data?.currency || '').trim().toUpperCase();
        if (/^[A-Z]{3}$/.test(c)) currency = c;
      } catch {
        /* нет ответа — остаётся валюта из настроек */
      }

      const trafficRows: MarketingTraffic[] = [];
      for (const [key, m] of agg) {
        const dateStr = key.split('\0')[0];
        const safeName =
          sanitizeTrafficText(m.campaignLabel) ??
          m.campaignLabel.slice(0, 256);
        trafficRows.push(
          this.trafficRepo.create({
            tenantId: row.tenantId,
            date: dateStr,
            dataSource: 'meta_ads',
            integrationId: row.id,
            source: 'meta',
            medium: 'paid',
            campaign: safeName,
            country: m.country,
            sessions: m.clicks,
            clicks: m.clicks,
            leads: 0,
            projects: 0,
            cost: String(m.spend),
            revenue: '0',
            currency,
            impressions: m.impressions,
            conversions: String(Math.round(m.conversions * 100) / 100),
            allConversions: String(Math.round(m.conversions * 100) / 100),
            conversionValue: String(Math.round(m.conversionValue * 100) / 100),
          }),
        );
      }

      // dataSource у всех Meta-кабинетов один ('meta_ads'), поэтому строки помечены integrationId.
      // При одном подключении — как раньше, заменяем весь период. При нескольких кабинетах каждый
      // удаляет только свои строки: помеченные своим id, плюс старые непомеченные (до integrationId)
      // со своими кампаниями (текущие + записанные в прошлый раз) — иначе синхронизация второго
      // кабинета стирала бы расходы первого.
      const metaIntegrations = (await this.integrationRepo.find({ where: { tenantId: row.tenantId } as any })).filter(
        (r) => r.isActive && this.isMetaAdsProvider(this.normalizeMarketingIntegrationProvider(r.provider)),
      );
      const ownCampaigns = [...new Set(trafficRows.map((r) => r.campaign).filter((c): c is string => !!c))];
      const del = this.trafficRepo
        .createQueryBuilder()
        .delete()
        .from(MarketingTraffic)
        .where('tenantId = :tenantId', { tenantId: row.tenantId })
        .andWhere('dataSource = :ds', { ds: 'meta_ads' })
        .andWhere('date BETWEEN :from AND :to', { from: since, to: until });
      if (metaIntegrations.length > 1) {
        const prevCampaigns = Array.isArray((s as any).syncedCampaigns) ? ((s as any).syncedCampaigns as unknown[]).map(String) : [];
        const scope = [...new Set([...ownCampaigns, ...prevCampaigns])];
        del.andWhere(
          new Brackets((w) => {
            w.where('integrationId = :integrationId', { integrationId: row.id });
            if (scope.length) {
              w.orWhere('(integrationId IS NULL AND campaign IN (:...scope))', { scope });
            }
          }),
        );
        await del.execute();
      } else {
        await del.execute();
      }
      await this.saveMarketingTrafficChunked(trafficRows);
      // Строки вне окна синхронизации остались со старой меткой валюты — выравниваем по кабинету.
      await this.relabelMetaTrafficCurrency(row, currency, metaIntegrations.length);
      const rawSettings = this.parseSettingsObject(row.settings);
      await this.integrationRepo.update(
        { id: row.id },
        {
          settings: {
            ...rawSettings,
            currency,
            syncedCampaigns: ownCampaigns.slice(0, 500),
            // Типы действий из кабинета (с количеством) — для выбора «что считать конверсией».
            metaAvailableActions: Object.fromEntries(
              [...actionTotals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([k, v]) => [k, Math.round(v)]),
            ),
          } as any,
        },
      );
      this.log.log(
        `Meta Ads: сохранено ${trafficRows.length} строк (по кампаниям), ${actPath}`,
      );
      return trafficRows.length;
    } catch (err: unknown) {
      if (axios.isAxiosError(err)) {
        const fb = err.response?.data as
          | { error?: { message?: string; code?: number; error_subcode?: number } }
          | undefined;
        const msg = fb?.error?.message;
        // Лимиты Marketing API (особенно у приложений в Development Access): коды 4/17/32/613/80000–80014.
        const code = Number(fb?.error?.code);
        if ([4, 17, 32, 613].includes(code) || (code >= 80000 && code <= 80014)) {
          let waitMin: number | null = null;
          try {
            const usage = JSON.parse(String(err.response?.headers?.['x-business-use-case-usage'] || '{}')) as Record<
              string,
              Array<{ estimated_time_to_regain_access?: number }>
            >;
            const mins = Object.values(usage).flat().map((u) => Number(u.estimated_time_to_regain_access) || 0);
            if (mins.length) waitMin = Math.max(...mins);
          } catch {
            /* заголовка нет — без оценки времени */
          }
          throw new BadRequestException(
            `Meta Ads: достигнут лимит запросов Marketing API${waitMin ? ` — доступ восстановится примерно через ${waitMin} мин` : ''}. ` +
              'Уменьшите глубину синхронизации кабинета (поле «Синк, дн.») или получите для приложения Meta уровень Standard Access.',
          );
        }
        const raw = err.response?.data;
        const snippet =
          typeof raw === 'object' && raw
            ? JSON.stringify(raw).slice(0, 400)
            : '';
        if (!err.response) {
          throw new BadRequestException(
            `Meta Ads: нет ответа от Meta (обрыв связи или тайм-аут${err.code ? `, ${err.code}` : ''}) — повторите синхронизацию через минуту.`,
          );
        }
        throw new BadRequestException(
          msg
            ? `Meta Ads API: ${msg}`
            : `Meta Ads API (${err.response?.status ?? '?'}): ${snippet || err.message}`,
        );
      }
      throw err;
    }
  }

  private async syncYandexDirectIntegrationRaw(row: MarketingIntegration): Promise<number> {
    const s = this.flattenNestedIntegrationSettings(
      this.parseSettingsObject(row.settings),
    );
    const rawToken = String(s.oauthToken || s.token || '').trim();
    if (!rawToken) {
      throw new BadRequestException('Яндекс Директ: нет OAuth-токена — переподключите аккаунт');
    }
    const token = this.normalizeMetrikaOAuthToken(rawToken);
    const clientLogin = String(s.clientLogin || s.client_login || '').trim() || undefined;

    const { from, to, lookbackDays } = this.resolveAdvertisingSyncInclusiveUtcRange(s);
    this.log.log(
      `Yandex Direct sync: integration ${row.id} window UTC ${from}..${to} (${lookbackDays}d inclusive)`,
    );

    const currencyNorm = String(s.currency || 'RUB').trim().toUpperCase().slice(0, 8) || 'RUB';

    let report: Awaited<ReturnType<YandexDirectApiService['fetchCampaignReport']>>;
    try {
      report = await this.yandexDirect.fetchCampaignReport({ token, clientLogin }, from, to);
    } catch (e: unknown) {
      throw new BadRequestException(e instanceof Error ? e.message : 'Яндекс.Директ: не удалось получить отчёт');
    }

    if (!report.length) {
      this.log.warn(`Yandex Direct: пустой отчёт для интеграции ${row.id}`);
      return 0;
    }

    const trafficRows: MarketingTraffic[] = report.map((r) => {
      const safeName = sanitizeTrafficText(r.campaignName) ?? r.campaignName.slice(0, 256);
      return this.trafficRepo.create({
        tenantId: row.tenantId,
        date: r.date,
        dataSource: 'yandex_direct',
        source: 'yandex',
        medium: 'cpc',
        campaign: safeName,
        sessions: r.clicks,
        clicks: r.clicks,
        leads: 0,
        projects: 0,
        cost: String(r.cost),
        revenue: '0',
        currency: currencyNorm,
        impressions: r.impressions,
      });
    });

    await this.trafficRepo
      .createQueryBuilder()
      .delete()
      .from(MarketingTraffic)
      .where('tenantId = :tenantId', { tenantId: row.tenantId })
      .andWhere('dataSource = :ds', { ds: 'yandex_direct' })
      .andWhere('date BETWEEN :from AND :to', { from, to })
      .execute();
    await this.saveMarketingTrafficChunked(trafficRows);
    this.log.log(`Yandex Direct: сохранено ${trafficRows.length} строк (по кампаниям), интеграция ${row.id}`);
    return trafficRows.length;
  }

  private async syncVkAdsIntegrationRaw(row: MarketingIntegration): Promise<number> {
    const s = this.flattenNestedIntegrationSettings(
      this.parseSettingsObject(row.settings),
    );
    const clientId = String(s.clientId || s.client_id || '').trim();
    const clientSecret = String(s.clientSecret || s.client_secret || '').trim();
    if (!clientId || !clientSecret) {
      throw new BadRequestException('VK Реклама: не указаны clientId и clientSecret');
    }

    const { from, to, lookbackDays } = this.resolveAdvertisingSyncInclusiveUtcRange(s);
    this.log.log(
      `VK Ads sync: integration ${row.id} window UTC ${from}..${to} (${lookbackDays}d inclusive)`,
    );

    const currencyNorm = String(s.currency || 'RUB').trim().toUpperCase().slice(0, 8) || 'RUB';

    let report: Awaited<ReturnType<VkAdsApiService['fetchCampaignReport']>>;
    try {
      report = await this.vkAds.fetchCampaignReport({ clientId, clientSecret }, from, to);
    } catch (e: unknown) {
      throw new BadRequestException(e instanceof Error ? e.message : 'VK Реклама: не удалось получить отчёт');
    }

    if (!report.length) {
      this.log.warn(`VK Ads: пустой отчёт для интеграции ${row.id}`);
      return 0;
    }

    const trafficRows: MarketingTraffic[] = report.map((r) => {
      const safeName = sanitizeTrafficText(r.campaignName) ?? r.campaignName.slice(0, 256);
      return this.trafficRepo.create({
        tenantId: row.tenantId,
        date: r.date,
        dataSource: 'vk_ads',
        source: 'vk',
        medium: 'cpc',
        campaign: safeName,
        sessions: r.clicks,
        clicks: r.clicks,
        leads: 0,
        projects: 0,
        cost: String(r.cost),
        revenue: '0',
        currency: currencyNorm,
        impressions: r.impressions,
      });
    });

    await this.trafficRepo
      .createQueryBuilder()
      .delete()
      .from(MarketingTraffic)
      .where('tenantId = :tenantId', { tenantId: row.tenantId })
      .andWhere('dataSource = :ds', { ds: 'vk_ads' })
      .andWhere('date BETWEEN :from AND :to', { from, to })
      .execute();
    await this.saveMarketingTrafficChunked(trafficRows);
    this.log.log(`VK Ads: сохранено ${trafficRows.length} строк (по кампаниям), интеграция ${row.id}`);
    return trafficRows.length;
  }

  /** Ночной прогон: Метрика, GA4, Meta Ads. */
  async syncAllActiveAnalyticsIntegrations(): Promise<void> {
    const list = await this.integrationRepo.find({ where: { isActive: true } });
    for (const row of list) {
      const p = this.normalizeMarketingIntegrationProvider(row.provider);
      const yandex =
        p === 'yandex_metrika' ||
        p === 'yandex_metrica' ||
        p === 'yandex_metrika_web';
      const ga =
        p === 'ga4' ||
        p === 'google_analytics' ||
        p === 'google_analytics_4' ||
        p === 'google_analytics_ga4';
      const meta = this.isMetaAdsProvider(p);
      const yandexDirect = this.isYandexDirectProvider(p);
      const vkAds = this.isVkAdsProvider(p);
      if (!yandex && !ga && !meta && !yandexDirect && !vkAds) continue;
      try {
        if (yandex) await this.syncYandexMetrikaIntegration(row);
        else if (ga) await this.syncGa4Integration(row);
        else if (meta) await this.syncMetaAdsIntegration(row);
        else if (yandexDirect) await this.syncYandexDirectIntegration(row);
        else await this.syncVkAdsIntegration(row);
      } catch (e: any) {
        const msg = `Analytics sync failed [${row.provider} ${row.id}]: ${e?.message || e}`;
        // лимит запросов рекламного API (Meta и т.п.) — штатная ситуация, доступ восстанавливается сам; не ошибка сервера
        if (/лимит запросов|rate limit|too many calls/i.test(String(e?.message || ''))) this.log.warn(msg);
        else this.log.error(msg);
      }
    }
  }

  // --- SEO (настройки, OAuth state, метрики) ---

  private seoOauthSecret(): string {
    return process.env.JWT_SECRET!;
  }

  encodeGscOauthState(tenantId: string, redirect: string): string {
    const payload = Buffer.from(
      JSON.stringify({ tenantId, redirect }),
      'utf8',
    ).toString('base64url');
    const sig = crypto
      .createHmac('sha256', this.seoOauthSecret())
      .update(payload)
      .digest('base64url');
    return `${payload}.${sig}`;
  }

  decodeGscOauthState(state: string): { tenantId: string; redirect: string } | null {
    try {
      const dot = state.indexOf('.');
      if (dot <= 0) return null;
      const payloadB64 = state.slice(0, dot);
      const sig = state.slice(dot + 1);
      const expected = crypto
        .createHmac('sha256', this.seoOauthSecret())
        .update(payloadB64)
        .digest('base64url');
      const a = Buffer.from(sig);
      const b = Buffer.from(expected);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
      const data = JSON.parse(
        Buffer.from(payloadB64, 'base64url').toString('utf8'),
      );
      if (!data?.tenantId || typeof data.redirect !== 'string') return null;
      return { tenantId: data.tenantId, redirect: data.redirect };
    } catch {
      return null;
    }
  }

  // --- Google Ads (маркетинг): OAuth authorization code → refresh в интеграции ---

  private googleAdsMarketingOAuthCallbackRedirectUri(): string {
    const apiBase = (process.env.PUBLIC_API_URL || '').replace(/\/$/, '');
    return `${apiBase}/v1/marketing/integrations/google-ads/oauth/callback`;
  }

  private sanitizeMarketingOAuthFrontendPath(raw: string | undefined): string {
    const fallback = '/integrations-hub?tab=marketing';
    const s = (raw ?? '').trim();
    if (!s) return fallback;
    if (!s.startsWith('/') || s.startsWith('//') || s.includes('://')) {
      throw new BadRequestException(
        'redirectPath должен быть относительным путём, начинающимся с /',
      );
    }
    if (s.length > 400) return fallback;
    return s;
  }

  private encodeGoogleAdsMarketingOauthState(
    inner: Omit<GoogleAdsMarketingOAuthStateDecoded, 'typ' | 'exp'>,
  ): string {
    const exp = Math.floor(Date.now() / 1000) + GOOGLE_ADS_MARKETING_OAUTH_TTL_SEC;
    const body: GoogleAdsMarketingOAuthStateDecoded = {
      typ: GOOGLE_ADS_MARKETING_OAUTH_STATE_TYP,
      exp,
      ...inner,
    };
    const payload = Buffer.from(JSON.stringify(body), 'utf8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', this.seoOauthSecret())
      .update(payload)
      .digest('base64url');
    return `${payload}.${sig}`;
  }

  private decodeGoogleAdsMarketingOauthState(
    state: string,
  ): GoogleAdsMarketingOAuthStateDecoded | null {
    try {
      const dot = state.indexOf('.');
      if (dot <= 0) return null;
      const payloadB64 = state.slice(0, dot);
      const sig = state.slice(dot + 1);
      const expected = crypto
        .createHmac('sha256', this.seoOauthSecret())
        .update(payloadB64)
        .digest('base64url');
      const a = Buffer.from(sig);
      const b = Buffer.from(expected);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
      const data = JSON.parse(
        Buffer.from(payloadB64, 'base64url').toString('utf8'),
      ) as GoogleAdsMarketingOAuthStateDecoded;
      if (data?.typ !== GOOGLE_ADS_MARKETING_OAUTH_STATE_TYP) return null;
      if (!data?.tenantId || typeof data.redirect !== 'string') return null;
      if (data.intent !== 'create' && data.intent !== 'reconnect') return null;
      if (typeof data.exp !== 'number' || !Number.isFinite(data.exp)) return null;
      return data;
    } catch {
      return null;
    }
  }

  private assertGoogleAdsCustomerIdShape(primaryId: string): void {
    const digits = String(primaryId || '').replace(/\D/g, '');
    if (digits.length < 6 || digits.length > 15) {
      throw new BadRequestException(
        'Некорректный Customer ID: укажите идентификатор рекламного аккаунта Google Ads (цифры).',
      );
    }
  }

  /**
   * URL авторизации Google (scope adwords) для мастера подключения Google Ads в CRM.
   */
  async buildGoogleAdsMarketingOAuthAuthorizeUrl(
    tenantId: string,
    userId: string,
    dto: GoogleAdsOAuthStartDto,
  ): Promise<string> {
    const { clientId, clientSecret } =
      await this.platformSettings.getGoogleOAuthConfig();
    if (!clientId || !clientSecret) {
      throw new BadRequestException(
        'Подключение Google в разработке',
      );
    }
    const apiBase = (process.env.PUBLIC_API_URL || '').replace(/\/$/, '');
    if (!apiBase) {
      throw new BadRequestException(
        'PUBLIC_API_URL не задан — без него нельзя зарегистрировать redirect_uri в Google Cloud.',
      );
    }
    const redirect = this.sanitizeMarketingOAuthFrontendPath(dto.redirectPath);

    if (dto.intent === 'reconnect') {
      const iid = dto.integrationId?.trim();
      if (!iid) {
        throw new BadRequestException('Для переподключения укажите integrationId');
      }
      const row = await this.integrationRepo.findOne({
        where: { id: iid, tenantId } as any,
      });
      if (!row || row.provider !== 'google_ads') {
        throw new NotFoundException('Интеграция Google Ads не найдена');
      }
      const state = this.encodeGoogleAdsMarketingOauthState({
        tenantId,
        userId,
        redirect,
        intent: 'reconnect',
        integrationId: iid,
      });
      return this.buildGoogleAdsMarketingOAuthAuthorizeUrlWithState(clientId, state);
    }

    const name = dto.name?.trim() || '';
    const primaryId = dto.primaryId?.trim() || '';
    if (!name) {
      throw new BadRequestException('Укажите название интеграции');
    }
    if (!primaryId) {
      throw new BadRequestException('Укажите Customer ID рекламного аккаунта');
    }
    this.assertGoogleAdsCustomerIdShape(primaryId);

    const currencyRaw = (dto.currency || 'EUR').trim().toUpperCase().slice(0, 8);
    const currency = ['EUR', 'USD', 'GBP', 'TRY'].includes(currencyRaw)
      ? currencyRaw
      : 'EUR';
    const login = dto.loginCustomerId?.trim();
    const source = dto.source?.trim();
    const medium = dto.medium?.trim();
    const accountMode =
      dto.googleAdsAccountMode === 'mcc_managed' ? 'mcc_managed' : undefined;

    const state = this.encodeGoogleAdsMarketingOauthState({
      tenantId,
      userId,
      redirect,
      intent: 'create',
      draft: {
        name,
        primaryId,
        currency,
        loginCustomerId: login || undefined,
        source: source || undefined,
        medium: medium || undefined,
        googleAdsAccountMode: accountMode,
      },
    });
    return this.buildGoogleAdsMarketingOAuthAuthorizeUrlWithState(clientId, state);
  }

  private buildGoogleAdsMarketingOAuthAuthorizeUrlWithState(
    clientId: string,
    state: string,
  ): string {
    const redirectUri = this.googleAdsMarketingOAuthCallbackRedirectUri();
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      access_type: 'offline',
      prompt: 'consent',
      scope: 'https://www.googleapis.com/auth/adwords',
      include_granted_scopes: 'true',
      state,
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }

  /**
   * Завершение OAuth: обмен code, создание или обновление интеграции.
   * @returns относительный путь на фронт (с query googleAdsOAuth=connected|error).
   */
  async completeGoogleAdsMarketingOAuthRedirect(
    code: string,
    state: string,
  ): Promise<string> {
    const withError = (path: string) => {
      const sep = path.includes('?') ? '&' : '?';
      return `${path}${sep}googleAdsOAuth=error`;
    };
    const withOk = (path: string) => {
      const sep = path.includes('?') ? '&' : '?';
      return `${path}${sep}googleAdsOAuth=connected`;
    };

    const decoded = this.decodeGoogleAdsMarketingOauthState(state);
    if (!decoded) {
      return withError('/integrations-hub?tab=marketing');
    }
    const now = Math.floor(Date.now() / 1000);
    if (decoded.exp < now - 60) {
      return withError(decoded.redirect);
    }

    const redirectUri = this.googleAdsMarketingOAuthCallbackRedirectUri();
    let refreshToken: string;
    try {
      refreshToken = await this.exchangeGooglePlatformAuthorizationCode(
        code,
        redirectUri,
      );
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      this.log.warn(`Google Ads OAuth code exchange failed: ${msg}`);
      return withError(decoded.redirect);
    }

    try {
      if (decoded.intent === 'reconnect' && decoded.integrationId) {
        const row = await this.integrationRepo.findOne({
          where: { id: decoded.integrationId, tenantId: decoded.tenantId } as any,
        });
        if (!row || row.provider !== 'google_ads') {
          return withError(decoded.redirect);
        }
        const base = this.parseSettingsObject(row.settings) as Record<string, unknown>;
        this.stripPerIntegrationGoogleClientOverride(base);
        base.refreshToken = refreshToken;
        base.refresh_token = refreshToken;
        row.settings = Object.keys(base).length ? base : null;
        await this.integrationRepo.save(row);
        return withOk(decoded.redirect);
      }

      if (decoded.intent === 'create' && decoded.draft) {
        const d = decoded.draft;
        const settings: Record<string, unknown> = {
          currency: d.currency,
          refreshToken,
          refresh_token: refreshToken,
          customerId: d.primaryId.replace(/\D/g, ''),
        };
        const login = d.loginCustomerId?.replace(/\D/g, '').trim();
        if (login) settings.loginCustomerId = login;
        if (d.source) settings.source = d.source;
        if (d.medium) settings.medium = d.medium;
        if (d.googleAdsAccountMode === 'mcc_managed') {
          settings.googleAdsAccountMode = 'mcc_managed';
        }
        const dev = String(process.env.GOOGLE_ADS_DEVELOPER_TOKEN || '').trim();
        if (dev) settings.developerToken = dev;

        await this.createMarketingIntegration(decoded.tenantId, {
          provider: 'google_ads',
          kind: 'ads',
          name: d.name,
          isActive: true,
          primaryId: d.primaryId,
          settings,
        });
        return withOk(decoded.redirect);
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      this.log.error(`Google Ads OAuth finalize failed: ${msg}`);
      return withError(decoded.redirect);
    }

    return withError(decoded.redirect);
  }

  // --- GA4 (маркетинг): OAuth authorization code → refresh в интеграции ---

  private googleGa4MarketingOAuthCallbackRedirectUri(): string {
    const apiBase = (process.env.PUBLIC_API_URL || '').replace(/\/$/, '');
    return `${apiBase}/v1/marketing/integrations/ga4/oauth/callback`;
  }

  private encodeGa4MarketingOauthState(
    inner: Omit<Ga4MarketingOAuthStateDecoded, 'typ' | 'exp'>,
  ): string {
    const exp = Math.floor(Date.now() / 1000) + GA4_MARKETING_OAUTH_TTL_SEC;
    const body: Ga4MarketingOAuthStateDecoded = {
      typ: GA4_MARKETING_OAUTH_STATE_TYP,
      exp,
      ...inner,
    };
    const payload = Buffer.from(JSON.stringify(body), 'utf8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', this.seoOauthSecret())
      .update(payload)
      .digest('base64url');
    return `${payload}.${sig}`;
  }

  private decodeGa4MarketingOauthState(state: string): Ga4MarketingOAuthStateDecoded | null {
    try {
      const dot = state.indexOf('.');
      if (dot <= 0) return null;
      const payloadB64 = state.slice(0, dot);
      const sig = state.slice(dot + 1);
      const expected = crypto
        .createHmac('sha256', this.seoOauthSecret())
        .update(payloadB64)
        .digest('base64url');
      const a = Buffer.from(sig);
      const b = Buffer.from(expected);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
      const data = JSON.parse(
        Buffer.from(payloadB64, 'base64url').toString('utf8'),
      ) as Ga4MarketingOAuthStateDecoded;
      if (data?.typ !== GA4_MARKETING_OAUTH_STATE_TYP) return null;
      if (!data?.tenantId || typeof data.redirect !== 'string') return null;
      if (data.intent !== 'create' && data.intent !== 'reconnect') return null;
      if (typeof data.exp !== 'number' || !Number.isFinite(data.exp)) return null;
      return data;
    } catch {
      return null;
    }
  }

  private assertGa4PropertyIdShape(primaryId: string): void {
    const digits = String(primaryId || '').replace(/\D/g, '');
    if (digits.length < 4 || digits.length > 15) {
      throw new BadRequestException(
        'Некорректный GA4 Property ID: укажите числовой идентификатор ресурса (например из URL Admin или настроек потока).',
      );
    }
  }

  async buildGa4MarketingOAuthAuthorizeUrl(
    tenantId: string,
    userId: string,
    dto: Ga4OAuthStartDto,
  ): Promise<string> {
    const { clientId, clientSecret } =
      await this.platformSettings.getGoogleOAuthConfig();
    if (!clientId || !clientSecret) {
      throw new BadRequestException(
        'Подключение Google в разработке',
      );
    }
    const apiBase = (process.env.PUBLIC_API_URL || '').replace(/\/$/, '');
    if (!apiBase) {
      throw new BadRequestException(
        'PUBLIC_API_URL не задан — без него нельзя зарегистрировать redirect_uri в Google Cloud.',
      );
    }
    const redirect = this.sanitizeMarketingOAuthFrontendPath(dto.redirectPath);

    if (dto.intent === 'reconnect') {
      const iid = dto.integrationId?.trim();
      if (!iid) {
        throw new BadRequestException('Для переподключения укажите integrationId');
      }
      const row = await this.integrationRepo.findOne({
        where: { id: iid, tenantId } as any,
      });
      const prov = row ? this.normalizeMarketingIntegrationProvider(row.provider) : '';
      if (!row || !this.isGa4MarketingProvider(prov)) {
        throw new NotFoundException('Интеграция Google Analytics 4 не найдена');
      }
      const state = this.encodeGa4MarketingOauthState({
        tenantId,
        userId,
        redirect,
        intent: 'reconnect',
        integrationId: iid,
      });
      return this.buildGa4MarketingOAuthAuthorizeUrlWithState(clientId, state);
    }

    const name = dto.name?.trim() || '';
    const primaryId = dto.primaryId?.trim() || '';
    if (!name) {
      throw new BadRequestException('Укажите название интеграции');
    }
    if (!primaryId) {
      throw new BadRequestException('Укажите GA4 Property ID');
    }
    this.assertGa4PropertyIdShape(primaryId);

    const currencyRaw = (dto.currency || 'EUR').trim().toUpperCase().slice(0, 8);
    const currency = ['EUR', 'USD', 'GBP', 'TRY'].includes(currencyRaw)
      ? currencyRaw
      : 'EUR';

    const state = this.encodeGa4MarketingOauthState({
      tenantId,
      userId,
      redirect,
      intent: 'create',
      draft: {
        name,
        primaryId: primaryId.replace(/\D/g, ''),
        currency,
      },
    });
    return this.buildGa4MarketingOAuthAuthorizeUrlWithState(clientId, state);
  }

  private buildGa4MarketingOAuthAuthorizeUrlWithState(
    clientId: string,
    state: string,
  ): string {
    const redirectUri = this.googleGa4MarketingOAuthCallbackRedirectUri();
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      access_type: 'offline',
      prompt: 'consent',
      scope: 'https://www.googleapis.com/auth/analytics.readonly',
      include_granted_scopes: 'true',
      state,
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }

  /**
   * @returns относительный путь на фронт (query ga4OAuth=connected|error).
   */
  async completeGa4MarketingOAuthRedirect(code: string, state: string): Promise<string> {
    const withError = (path: string) => {
      const sep = path.includes('?') ? '&' : '?';
      return `${path}${sep}ga4OAuth=error`;
    };
    const withOk = (path: string) => {
      const sep = path.includes('?') ? '&' : '?';
      return `${path}${sep}ga4OAuth=connected`;
    };

    const decoded = this.decodeGa4MarketingOauthState(state);
    if (!decoded) {
      return withError('/integrations-hub?tab=marketing');
    }
    const now = Math.floor(Date.now() / 1000);
    if (decoded.exp < now - 60) {
      return withError(decoded.redirect);
    }

    const redirectUri = this.googleGa4MarketingOAuthCallbackRedirectUri();
    let refreshToken: string;
    try {
      refreshToken = await this.exchangeGooglePlatformAuthorizationCode(
        code,
        redirectUri,
      );
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      this.log.warn(`GA4 OAuth code exchange failed: ${msg}`);
      return withError(decoded.redirect);
    }

    try {
      if (decoded.intent === 'reconnect' && decoded.integrationId) {
        const row = await this.integrationRepo.findOne({
          where: { id: decoded.integrationId, tenantId: decoded.tenantId } as any,
        });
        const prov = row ? this.normalizeMarketingIntegrationProvider(row.provider) : '';
        if (!row || !this.isGa4MarketingProvider(prov)) {
          return withError(decoded.redirect);
        }
        const base = this.parseSettingsObject(row.settings) as Record<string, unknown>;
        this.stripPerIntegrationGoogleClientOverride(base);
        base.refreshToken = refreshToken;
        base.refresh_token = refreshToken;
        base.ga4AuthMode = 'oauth';
        row.settings = Object.keys(base).length ? base : null;
        await this.integrationRepo.save(row);
        return withOk(decoded.redirect);
      }

      if (decoded.intent === 'create' && decoded.draft) {
        const d = decoded.draft;
        const pid = String(d.primaryId).replace(/\D/g, '');
        const settings: Record<string, unknown> = {
          currency: d.currency,
          refreshToken,
          refresh_token: refreshToken,
          ga4AuthMode: 'oauth',
          propertyId: pid,
          ga4PropertyId: pid,
        };

        await this.createMarketingIntegration(decoded.tenantId, {
          provider: 'google_analytics',
          kind: 'analytics',
          name: d.name,
          isActive: true,
          primaryId: pid,
          settings,
        });
        return withOk(decoded.redirect);
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      this.log.error(`GA4 OAuth finalize failed: ${msg}`);
      return withError(decoded.redirect);
    }

    return withError(decoded.redirect);
  }

  async getOrCreateSeoSettings(tenantId: string): Promise<SeoSettings> {
    const row = await this.seoRepo.findOne({ where: { tenantId } });
    if (row) return row;
    try {
      return await this.seoRepo.save(this.seoRepo.create({ tenantId }));
    } catch (e: any) {
      // страница SEO шлёт параллельные запросы: оба не находят строку, второй INSERT ловит уникальный
      // индекс по tenantId (23505) — берём строку, которую успел создать первый, вместо 500
      if (e?.code !== '23505') throw e;
      const existing = await this.seoRepo.findOne({ where: { tenantId } });
      if (!existing) throw e;
      return existing;
    }
  }

  async getSeoSettingsPublic(tenantId: string) {
    const row = await this.getOrCreateSeoSettings(tenantId);
    return {
      gscPropertyUrl: row.gscPropertyUrl,
      gscConnected: Boolean(row.gscRefreshToken),
      // ключ наружу не отдаём — только маска и признак «задан»
      pageSpeedApiKey: this.maskSeoSecret(row.pageSpeedApiKey),
      pageSpeedApiKeySet: Boolean(row.pageSpeedApiKey?.trim()),
      // ключ платформы (PAGESPEED_API_KEY): клиенту свой ключ не обязателен
      pageSpeedPlatformKey: Boolean(this.platformPageSpeedKey()),
      pageSpeedUrl: row.pageSpeedUrl,
      pageSpeedStrategy: row.pageSpeedStrategy || 'mobile',
      updatedAt: row.updatedAt?.toISOString() ?? null,
    };
  }

  /** Общий ключ PageSpeed для всех клиентов: бесплатный, лимит Google — 25 000 запросов в сутки. */
  private platformPageSpeedKey(): string | null {
    return process.env.PAGESPEED_API_KEY?.trim() || null;
  }

  /** Свой ключ клиента приоритетнее общего ключа платформы. */
  private resolvePageSpeedKey(row: { pageSpeedApiKey?: string | null }): string | null {
    return row.pageSpeedApiKey?.trim() || this.platformPageSpeedKey();
  }

  private maskSeoSecret(value: string | null | undefined): string | null {
    const v = (value || '').trim();
    if (!v) return null;
    return `${v.slice(0, 6)}${'•'.repeat(Math.max(8, Math.min(18, v.length - 6)))}`;
  }

  async patchSeoSettings(
    tenantId: string,
    patch: Partial<{
      gscPropertyUrl: string | null;
      pageSpeedApiKey: string | null;
      pageSpeedUrl: string | null;
      pageSpeedStrategy: string;
    }>,
  ) {
    const row = await this.getOrCreateSeoSettings(tenantId);
    if (patch.gscPropertyUrl !== undefined)
      row.gscPropertyUrl = patch.gscPropertyUrl;
    // маска («AIzaSy••••») приходит обратно вместе с остальными настройками — это не новый ключ
    if (
      patch.pageSpeedApiKey !== undefined &&
      !(patch.pageSpeedApiKey ?? '').includes('•')
    ) {
      row.pageSpeedApiKey = patch.pageSpeedApiKey?.trim() || null;
    }
    if (patch.pageSpeedUrl !== undefined) row.pageSpeedUrl = patch.pageSpeedUrl;
    if (patch.pageSpeedStrategy !== undefined)
      row.pageSpeedStrategy = patch.pageSpeedStrategy;
    await this.seoRepo.save(row);
    return this.getSeoSettingsPublic(tenantId);
  }

  async buildGscAuthUrlAsync(
    tenantId: string,
    redirectPath: string,
  ): Promise<string> {
    const { clientId } = await this.platformSettings.getGoogleOAuthConfig();
    if (!clientId) {
      throw new BadRequestException('Google OAuth client id is not configured');
    }
    const apiBase = (process.env.PUBLIC_API_URL || '').replace(/\/$/, '');
    if (!apiBase) {
      throw new BadRequestException('PUBLIC_API_URL is not set (needed for GSC redirect_uri)');
    }
    const redirectUri = `${apiBase}/v1/marketing/seo/google/callback`;
    const state = this.encodeGscOauthState(tenantId, redirectPath || '/app/marketing/seo');
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      access_type: 'offline',
      prompt: 'consent',
      // openid — чтобы этим же подключением можно было вызывать PageSpeed Insights без отдельного API-ключа
      scope: 'https://www.googleapis.com/auth/webmasters.readonly openid',
      state,
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }

  /**
   * Обмен authorization_code на refresh_token (платформенный OAuth-клиент Google).
   * Используется GSC и мастером Google Ads в маркетинге — redirect_uri должен совпасть с тем, что в Google Cloud.
   */
  async exchangeGooglePlatformAuthorizationCode(
    code: string,
    redirectUri: string,
  ): Promise<string> {
    const { clientId, clientSecret } =
      await this.platformSettings.getGoogleOAuthConfig();
    if (!clientId || !clientSecret) {
      throw new BadRequestException('Google OAuth is not configured');
    }
    const params = new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    });
    const res = await axios.post(
      'https://oauth2.googleapis.com/token',
      params.toString(),
      { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } },
    );
    const rt = res.data?.refresh_token as string | undefined;
    if (!rt) {
      throw new BadRequestException('No refresh_token from Google (try prompt=consent)');
    }
    return rt;
  }

  async exchangeGscCode(code: string, redirectUri: string): Promise<string> {
    return this.exchangeGooglePlatformAuthorizationCode(code, redirectUri);
  }

  async saveGscRefreshToken(tenantId: string, refreshToken: string) {
    const row = await this.getOrCreateSeoSettings(tenantId);
    row.gscRefreshToken = refreshToken;
    await this.seoRepo.save(row);
  }

  async getSeoMetrics(
    tenantId: string,
    dateFrom?: string,
    dateTo?: string,
    compare?: boolean,
  ) {
    const settings = await this.getOrCreateSeoSettings(tenantId);
    const propertyUrl = settings.gscPropertyUrl || '';

    const gsc = propertyUrl
      ? await this.gscMetricRepo.findOne({
          where: { tenantId, propertyUrl },
        })
      : null;

    // без явного периода отдаём дневной ряд за тот же диапазон, что и сводка (иначе график пуст до первого «Применить»)
    const rangeFrom = dateFrom || (gsc ? String(gsc.dateFrom).slice(0, 10) : '');
    const rangeTo = dateTo || (gsc ? String(gsc.dateTo).slice(0, 10) : '');

    let gscDaily: SeoGscDaily[] = [];
    if (propertyUrl && rangeFrom && rangeTo) {
      gscDaily = await this.gscDailyRepo.find({
        where: {
          tenantId,
          propertyUrl,
          date: Between(rangeFrom, rangeTo) as any,
        },
        order: { date: 'ASC' },
      });
    }

    const psiUrl = settings.pageSpeedUrl || '';
    const psiStrategy = settings.pageSpeedStrategy || 'mobile';
    const psiRows = psiUrl
      ? await this.psiRepo.find({ where: { tenantId, pageUrl: psiUrl } })
      : [];
    const psi = psiRows.find((r) => r.strategy === psiStrategy) || null;

    const mapGsc = (m: SeoGscMetric | null) =>
      m
        ? {
            propertyUrl: m.propertyUrl,
            dateFrom: String(m.dateFrom).slice(0, 10),
            dateTo: String(m.dateTo).slice(0, 10),
            clicks: m.clicks,
            impressions: m.impressions,
            ctr: Number(m.ctr),
            position: Number(m.position),
            updatedAt: m.updatedAt.toISOString(),
          }
        : null;

    const mapDaily = (rows: SeoGscDaily[]) =>
      rows.map((d) => ({
        date: String(d.date).slice(0, 10),
        clicks: d.clicks,
        impressions: d.impressions,
        ctr: Number(d.ctr),
        position: Number(d.position),
      }));

    const mapPsi = (p: SeoPageSpeedMetric | null) =>
      p
        ? {
            pageUrl: p.pageUrl,
            strategy: p.strategy,
            performance: p.performance,
            accessibility: p.accessibility,
            bestPractices: p.bestPractices,
            seo: p.seo,
            // Lighthouse отдаёт LCP/FCP/TBT/Speed Index в миллисекундах — переводим время в секунды (TBT остаётся в мс)
            lcp: Number(p.lcp) / 1000,
            cls: Number(p.cls),
            fcp: Number(p.fcp) / 1000,
            tbt: Number(p.tbt),
            speedIndex: Number(p.speedIndex) / 1000,
            updatedAt: p.updatedAt.toISOString(),
          }
        : null;

    const result: any = {
      gsc: mapGsc(gsc),
      gscDaily: mapDaily(gscDaily),
      psi: mapPsi(psi),
      psiByStrategy: {
        mobile: mapPsi(psiRows.find((r) => r.strategy === 'mobile') || null),
        desktop: mapPsi(psiRows.find((r) => r.strategy === 'desktop') || null),
      },
    };

    if (compare) {
      result.gscCompare = null;
      result.gscCompareDaily = [];
      if (propertyUrl && rangeFrom && rangeTo) {
        // предыдущий период — столько же дней, сразу перед выбранным
        const prev = this.previousPeriod(rangeFrom, rangeTo);
        const prevRows = await this.gscDailyRepo.find({
          where: {
            tenantId,
            propertyUrl,
            date: Between(prev.from, prev.to) as any,
          },
          order: { date: 'ASC' },
        });
        if (prevRows.length) {
          const t = this.aggregateGscDaily(prevRows);
          result.gscCompare = {
            propertyUrl,
            dateFrom: prev.from,
            dateTo: prev.to,
            ...t,
          };
          result.gscCompareDaily = mapDaily(prevRows);
        }
      }
    }

    return result;
  }

  /** Предыдущий период той же длины: [from..to] → [from-N .. from-1]. */
  private previousPeriod(from: string, to: string): { from: string; to: string } {
    const f = new Date(`${from}T00:00:00Z`).getTime();
    const t = new Date(`${to}T00:00:00Z`).getTime();
    const days = Math.max(1, Math.round((t - f) / 864e5) + 1);
    const prevTo = new Date(f - 864e5);
    const prevFrom = new Date(f - days * 864e5);
    return {
      from: prevFrom.toISOString().slice(0, 10),
      to: prevTo.toISOString().slice(0, 10),
    };
  }

  /** Итоги по дневным строкам; позиция — среднее, взвешенное по показам (как в GSC). */
  private aggregateGscDaily(rows: SeoGscDaily[]) {
    let clicks = 0;
    let impressions = 0;
    let posWt = 0;
    for (const r of rows) {
      clicks += r.clicks;
      impressions += r.impressions;
      posWt += Number(r.position) * r.impressions;
    }
    return {
      clicks,
      impressions,
      ctr: impressions > 0 ? clicks / impressions : 0,
      position: impressions > 0 ? posWt / impressions : 0,
    };
  }

  /**
   * Сайты для переключателя «Ресурс»: те, по которым уже есть сохранённые метрики, плюс доступные
   * подключённому Google-аккаунту (best-effort). Сливаются по домену — sc-domain:x и https://x/ это один сайт.
   */
  async getSeoSites(tenantId: string) {
    const settings = await this.getOrCreateSeoSettings(tenantId);
    const hostOf = (v: string) =>
      v.replace(/^sc-domain:/, '').replace(/^https?:\/\//, '').replace(/\/+$/, '').toLowerCase();
    const byHost = new Map<string, { property: string; host: string; updatedAt: Date | null; synced: boolean }>();

    const rows = await this.gscMetricRepo.find({ where: { tenantId }, order: { updatedAt: 'DESC' } });
    for (const r of rows) {
      const host = hostOf(r.propertyUrl);
      if (host && !byHost.has(host)) byHost.set(host, { property: r.propertyUrl, host, updatedAt: r.updatedAt, synced: true });
    }
    if (settings.gscPropertyUrl) {
      const host = hostOf(settings.gscPropertyUrl);
      if (host && !byHost.has(host)) byHost.set(host, { property: settings.gscPropertyUrl, host, updatedAt: null, synced: false });
    }
    if (settings.gscRefreshToken) {
      try {
        const access = await this.googleOAuthAccessToken(settings.gscRefreshToken);
        for (const site of await this.listGscSites(access)) {
          const host = hostOf(site);
          const existing = byHost.get(host);
          if (existing) {
            // предпочитаем настоящий ресурс из аккаунта Google
            existing.property = site;
          } else if (host) {
            byHost.set(host, { property: site, host, updatedAt: null, synced: false });
          }
        }
      } catch {
        /* аккаунт недоступен/токен отозван — показываем только уже известные сайты */
      }
    }
    const currentHost = settings.gscPropertyUrl ? hostOf(settings.gscPropertyUrl) : '';
    const sites = [...byHost.values()]
      .sort((x, y) => Number(y.synced) - Number(x.synced) || x.host.localeCompare(y.host))
      .map((x) => ({ ...x, current: x.host === currentHost }));
    return { current: settings.gscPropertyUrl, sites };
  }

  /** Ресурсы Search Console, доступные аккаунту (без «неподтверждённых»). */
  private async listGscSites(access: string): Promise<string[]> {
    const res = await axios.get('https://www.googleapis.com/webmasters/v3/sites', {
      headers: { Authorization: `Bearer ${access}` },
    });
    return ((res.data?.siteEntry || []) as Array<{ siteUrl?: string; permissionLevel?: string }>)
      .filter((e) => e.siteUrl && e.permissionLevel !== 'siteUnverifiedUser')
      .map((e) => e.siteUrl as string);
  }

  /**
   * Подбирает ресурс из списка аккаунта под введённый адрес. В GSC «домен» (sc-domain:example.com)
   * и «префикс URL» (https://example.com/) — разные ресурсы: пользователь вводит просто адрес сайта,
   * а в аккаунте часто заведён именно доменный ресурс.
   */
  private matchGscSite(wanted: string, sites: string[]): string | null {
    const host = wanted
      .replace(/^sc-domain:/, '')
      .replace(/^https?:\/\//, '')
      .replace(/\/.*$/, '')
      .toLowerCase();
    if (!host) return null;
    const bare = host.replace(/^www\./, '');
    const candidates = [
      wanted,
      `sc-domain:${host}`,
      `sc-domain:${bare}`,
      `https://${host}/`,
      `https://${bare}/`,
      `https://www.${bare}/`,
      `http://${host}/`,
      `http://${bare}/`,
    ];
    for (const c of candidates) if (sites.includes(c)) return c;
    // поддомен без своего ресурса → родительский доменный ресурс (sc-domain:example.com покрывает blog.example.com)
    const parts = bare.split('.');
    for (let i = 1; i < parts.length - 1; i++) {
      const parent = `sc-domain:${parts.slice(i).join('.')}`;
      if (sites.includes(parent)) return parent;
    }
    return null;
  }

  /**
   * Запрашивает у GSC дневные данные за период и сохраняет их построчно (перезаписывая период).
   * Возвращает итоги периода. Ошибки 401/403 пробрасываются наверх — их обрабатывает вызывающий.
   */
  private async syncGscRange(
    tenantId: string,
    propertyUrl: string,
    access: string,
    start: string,
    end: string,
  ) {
    const siteUrl = encodeURIComponent(propertyUrl);
    const res = await axios.post(
      `https://www.googleapis.com/webmasters/v3/sites/${siteUrl}/searchAnalytics/query`,
      { startDate: start, endDate: end, dimensions: ['date'], rowLimit: 25000 },
      { headers: { Authorization: `Bearer ${access}` } },
    );
    const rows = (res.data?.rows || []) as any[];

    await this.gscDailyRepo
      .createQueryBuilder()
      .delete()
      .from(SeoGscDaily)
      .where('tenantId = :tenantId', { tenantId })
      .andWhere('propertyUrl = :pu', { pu: propertyUrl })
      .andWhere('date BETWEEN :a AND :b', { a: start, b: end })
      .execute();

    const totals = { clicks: 0, impressions: 0, ctr: 0, position: 0 };
    let posWt = 0;
    for (const gscRow of rows) {
      const d = (gscRow.keys || [])[0] as string;
      if (!d) continue;
      const clicks = Number(gscRow.clicks || 0);
      const impressions = Number(gscRow.impressions || 0);
      const ctr = Number(gscRow.ctr || 0);
      const position = Number(gscRow.position || 0);
      totals.clicks += clicks;
      totals.impressions += impressions;
      posWt += position * impressions;
      await this.gscDailyRepo.insert({
        tenantId,
        propertyUrl,
        date: d,
        clicks,
        impressions,
        ctr: String(ctr),
        position: String(position),
      });
    }
    totals.position = totals.impressions > 0 ? posWt / totals.impressions : 0;
    totals.ctr = totals.impressions > 0 ? totals.clicks / totals.impressions : 0;
    return totals;
  }

  /**
   * Один замер PageSpeed Insights для стратегии (mobile/desktop) → upsert в seo_pagespeed_metrics.
   * Авторизация: API-ключ (клиента или платформы), а если ключа нет — OAuth-токен подключённого
   * Google-аккаунта (нужно разрешение openid). Возвращает 'ok' | 'reconnect' (у токена нет нужного
   * разрешения — аккаунт надо переподключить) | 'fail'.
   */
  private async syncPageSpeedStrategy(
    tenantId: string,
    pageUrl: string,
    auth: { key: string } | { bearer: string },
    strategy: 'mobile' | 'desktop',
  ): Promise<{ status: 'ok' | 'reconnect' | 'disabled' | 'fail'; activationUrl?: string }> {
    try {
      const psiRes = await axios.get(
        'https://www.googleapis.com/pagespeedonline/v5/runPagespeed',
        {
          params: {
            url: pageUrl,
            ...('key' in auth ? { key: auth.key } : {}),
            strategy,
            // без category Google отдаёт только performance — просим все четыре
            category: ['performance', 'accessibility', 'best-practices', 'seo'],
          },
          paramsSerializer: { indexes: null },
          headers: 'bearer' in auth ? { Authorization: `Bearer ${auth.bearer}` } : undefined,
          timeout: 120_000,
        },
      );
      const lh = psiRes.data?.lighthouseResult;
      const cat = lh?.categories || {};
      const audits = lh?.audits || {};
      const num = (id: string) =>
        Number(
          audits[id]?.numericValue != null
            ? audits[id].numericValue
            : audits[id]?.score ?? 0,
        );
      const pct = (id: string) => Math.round((cat[id]?.score || 0) * 100);

      const payload = {
        tenantId,
        pageUrl,
        strategy,
        performance: pct('performance'),
        accessibility: pct('accessibility'),
        bestPractices: pct('best-practices'),
        seo: pct('seo'),
        lcp: String(num('largest-contentful-paint') || 0),
        cls: String(num('cumulative-layout-shift') || 0),
        fcp: String(num('first-contentful-paint') || 0),
        tbt: String(num('total-blocking-time') || 0),
        speedIndex: String(num('speed-index') || 0),
      };
      let row = await this.psiRepo.findOne({
        where: { tenantId, pageUrl, strategy },
      });
      if (!row) row = this.psiRepo.create(payload);
      else Object.assign(row, payload);
      await this.psiRepo.save(row);
      return { status: 'ok' };
    } catch (e: any) {
      const g = e?.response?.data?.error;
      this.log.warn(
        `PageSpeed sync error (${strategy}): ${e?.response?.status || ''} ${g?.message || e?.message || e}`,
      );
      const details: any[] = g?.details || [];
      const scopeIssue = details.some(
        (d) => d?.reason === 'ACCESS_TOKEN_SCOPE_INSUFFICIENT',
      );
      // PageSpeed Insights API не включён в Google Cloud проекте, к которому относится ключ / OAuth-клиент
      const disabled = details.find(
        (d) => d?.reason === 'SERVICE_DISABLED' || d?.metadata?.activationUrl,
      );
      if (disabled) {
        return { status: 'disabled', activationUrl: disabled.metadata?.activationUrl };
      }
      return { status: 'bearer' in auth && scopeIssue ? 'reconnect' : 'fail' };
    }
  }

  /**
   * Ресурс Search Console для произвольного сайта (не обязательно выбранного на странице SEO):
   * выбранный ресурс, если домен совпадает, иначе подходящий из списка аккаунта. null — нет доступа.
   */
  async resolveGscProperty(tenantId: string, siteUrl: string): Promise<string | null> {
    const settings = await this.getOrCreateSeoSettings(tenantId);
    if (!settings.gscRefreshToken) return null;
    const host = (v: string) =>
      v.replace(/^sc-domain:/, '').replace(/^https?:\/\//, '').replace(/[/?#].*$/, '').replace(/^www\./, '').toLowerCase();
    if (settings.gscPropertyUrl && host(settings.gscPropertyUrl) === host(siteUrl)) return settings.gscPropertyUrl;
    try {
      const access = await this.googleOAuthAccessToken(settings.gscRefreshToken);
      return this.matchGscSite(siteUrl, await this.listGscSites(access));
    } catch (e: any) {
      this.log.warn(`GSC property lookup failed (tenant ${tenantId}): ${e?.message || e}`);
      return null;
    }
  }

  /**
   * Запрос к Search Console по любому ресурсу аккаунта — без записи в базу (для ИИ-SEO-ассистента).
   * dimension 'date' — дневной ряд, 'query' / 'page' — разбивка. null — нет доступа или ошибка Google.
   */
  async fetchGscBreakdown(
    tenantId: string,
    start: string,
    end: string,
    dimension: 'query' | 'page' | 'date',
    rowLimit = 100,
    property?: string | null,
  ): Promise<Array<{ key: string; clicks: number; impressions: number; ctr: number; position: number }> | null> {
    const settings = await this.getOrCreateSeoSettings(tenantId);
    const prop = property || settings.gscPropertyUrl;
    if (!settings.gscRefreshToken || !prop) return null;
    try {
      const access = await this.googleOAuthAccessToken(settings.gscRefreshToken);
      const res = await axios.post(
        `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(prop)}/searchAnalytics/query`,
        { startDate: start, endDate: end, dimensions: [dimension], rowLimit },
        { headers: { Authorization: `Bearer ${access}` }, timeout: 60_000 },
      );
      return ((res.data?.rows || []) as any[])
        .filter((r) => r?.keys?.[0])
        .map((r) => ({
          key: String(r.keys[0]),
          clicks: Number(r.clicks || 0),
          impressions: Number(r.impressions || 0),
          ctr: Number(r.ctr || 0),
          position: Number(r.position || 0),
        }));
    } catch (e: any) {
      this.log.warn(
        `GSC ${dimension} breakdown error (tenant ${tenantId}): ${e?.response?.status || ''} ${e?.response?.data?.error?.message || e?.message || e}`,
      );
      return null;
    }
  }

  /**
   * Полный замер PageSpeed для любой страницы без записи в базу: оценки, Core Web Vitals
   * (LCP/FCP/Speed Index в секундах, TBT в мс — как в getSeoMetrics) и непройденные проверки Lighthouse.
   * Авторизация та же, что у замера скорости: ключ клиента/платформы или Google-аккаунт.
   */
  async runPageSpeedFull(
    tenantId: string,
    pageUrl: string,
    strategy: 'mobile' | 'desktop' = 'mobile',
    locale?: string,
  ): Promise<{
    psi: {
      pageUrl: string;
      strategy: string;
      performance: number;
      accessibility: number;
      bestPractices: number;
      seo: number;
      lcp: number;
      cls: number;
      fcp: number;
      tbt: number;
      speedIndex: number;
      updatedAt: string;
    };
    audits: Array<{ id: string; category: string; title: string; displayValue: string | null; score: number; savingsMs: number | null }>;
  } | null> {
    const settings = await this.getOrCreateSeoSettings(tenantId);
    const key = this.resolvePageSpeedKey(settings);
    let auth: { key: string } | { bearer: string } | null = key ? { key } : null;
    if (!auth && settings.gscRefreshToken) {
      try {
        auth = { bearer: await this.googleOAuthAccessToken(settings.gscRefreshToken) };
      } catch {
        auth = null;
      }
    }
    if (!auth) return null;
    try {
      const res = await axios.get('https://www.googleapis.com/pagespeedonline/v5/runPagespeed', {
        params: {
          url: pageUrl,
          ...('key' in auth ? { key: auth.key } : {}),
          strategy,
          ...(locale ? { locale } : {}),
          category: ['performance', 'accessibility', 'best-practices', 'seo'],
        },
        paramsSerializer: { indexes: null },
        headers: 'bearer' in auth ? { Authorization: `Bearer ${auth.bearer}` } : undefined,
        timeout: 120_000,
      });
      const lh = res.data?.lighthouseResult;
      const cats = lh?.categories || {};
      const audits = lh?.audits || {};
      const pct = (id: string) => Math.round((cats[id]?.score || 0) * 100);
      const num = (id: string) => Number(audits[id]?.numericValue ?? 0) || 0;
      const out: Array<{ id: string; category: string; title: string; displayValue: string | null; score: number; savingsMs: number | null }> = [];
      const seen = new Set<string>();
      for (const [catId, cat] of Object.entries<any>(cats)) {
        // доступность в «что чинить» не берём — это не SEO; её оценка остаётся в кольцах
        if (catId === 'accessibility') continue;
        for (const ref of cat?.auditRefs || []) {
          // сами метрики (LCP, TBT…) уже есть в замере — здесь только конкретные проверки
          if (ref.group === 'metrics' || seen.has(ref.id)) continue;
          const a = audits[ref.id];
          if (!a || a.score == null || a.score >= 0.9) continue;
          if (!['binary', 'numeric', 'metricSavings'].includes(a.scoreDisplayMode)) continue;
          seen.add(ref.id);
          out.push({
            id: ref.id,
            category: catId,
            title: String(a.title || ref.id),
            displayValue: a.displayValue ? String(a.displayValue) : null,
            score: Number(a.score),
            savingsMs: a.details?.overallSavingsMs != null ? Math.round(Number(a.details.overallSavingsMs)) : null,
          });
        }
      }
      return {
        psi: {
          pageUrl,
          strategy,
          performance: pct('performance'),
          accessibility: pct('accessibility'),
          bestPractices: pct('best-practices'),
          seo: pct('seo'),
          lcp: num('largest-contentful-paint') / 1000,
          cls: num('cumulative-layout-shift'),
          fcp: num('first-contentful-paint') / 1000,
          tbt: num('total-blocking-time'),
          speedIndex: num('speed-index') / 1000,
          updatedAt: new Date().toISOString(),
        },
        audits: out.sort((x, y) => x.score - y.score || (y.savingsMs || 0) - (x.savingsMs || 0)).slice(0, 25),
      };
    } catch (e: any) {
      this.log.warn(`PageSpeed (${strategy}) error: ${e?.response?.status || ''} ${e?.response?.data?.error?.message || e?.message || e}`);
      return null;
    }
  }

  async syncSeo(
    tenantId: string,
    dateFrom?: string,
    dateTo?: string,
    compare?: boolean,
  ): Promise<{
    ok: boolean;
    gsc: boolean;
    psi: boolean;
    gscReauthRequired: boolean;
    /** Токен рабочий, но у аккаунта нет прав на выбранный ресурс (403) и подходящего в списке нет. */
    gscForbidden?: boolean;
    gscSites?: string[];
    /** Ресурс, который реально использован (мог быть подобран автоматически). */
    gscProperty?: string | null;
    /** Замер скорости шёл через Google-аккаунт, но у токена нет разрешения openid — нужно переподключить аккаунт. */
    psiNeedsReconnect?: boolean;
    /** PageSpeed Insights API выключен в Google Cloud проекте — его должен включить владелец проекта. */
    psiApiDisabled?: boolean;
    psiActivationUrl?: string;
  }> {
    const settings = await this.getOrCreateSeoSettings(tenantId);
    let gscOk = false;
    let psiOk = false;
    let gscForbidden = false;
    let gscSites: string[] | undefined;

    const end = dateTo || new Date().toISOString().slice(0, 10);
    const start =
      dateFrom ||
      new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);

    if (settings.gscRefreshToken && settings.gscPropertyUrl) {
      try {
        const access = await this.googleOAuthAccessToken(
          settings.gscRefreshToken,
        );

        // 403 «forbidden» ≠ «нужна повторная авторизация»: токен рабочий, просто у аккаунта нет
        // такого ресурса (типично: введён https://site/, а в GSC заведён sc-domain:site).
        // Подбираем подходящий ресурс из списка аккаунта и повторяем; если такого нет — отдаём список.
        let totals: Awaited<ReturnType<typeof this.syncGscRange>>;
        try {
          totals = await this.syncGscRange(
            tenantId,
            settings.gscPropertyUrl,
            access,
            start,
            end,
          );
        } catch (e: any) {
          if (e?.response?.status !== 403) throw e;
          const sites = await this.listGscSites(access);
          const match = this.matchGscSite(settings.gscPropertyUrl, sites);
          if (!match || match === settings.gscPropertyUrl) {
            gscForbidden = true;
            gscSites = sites;
            throw Object.assign(new Error('gsc-forbidden'), { handled: true });
          }
          this.log.log(
            `GSC property ${settings.gscPropertyUrl} → ${match} (tenant ${tenantId})`,
          );
          settings.gscPropertyUrl = match;
          await this.seoRepo.save(settings);
          totals = await this.syncGscRange(tenantId, match, access, start, end);
        }

        let metric = await this.gscMetricRepo.findOne({
          where: { tenantId, propertyUrl: settings.gscPropertyUrl },
        });
        if (!metric) {
          metric = this.gscMetricRepo.create({
            tenantId,
            propertyUrl: settings.gscPropertyUrl,
            dateFrom: start,
            dateTo: end,
            clicks: totals.clicks,
            impressions: totals.impressions,
            ctr: String(totals.ctr),
            position: String(totals.position),
          });
        } else {
          metric.dateFrom = start;
          metric.dateTo = end;
          metric.clicks = totals.clicks;
          metric.impressions = totals.impressions;
          metric.ctr = String(totals.ctr);
          metric.position = String(totals.position);
        }
        await this.gscMetricRepo.save(metric);
        gscOk = true;

        // предыдущий период нужен только для сравнения — его сбой не должен ронять основной синк
        if (compare) {
          try {
            const prev = this.previousPeriod(start, end);
            await this.syncGscRange(
              tenantId,
              settings.gscPropertyUrl,
              access,
              prev.from,
              prev.to,
            );
          } catch (e: any) {
            this.log.warn(`GSC compare-period sync error: ${e?.message || e}`);
          }
        }
      } catch (e: any) {
        if (!e?.handled) {
          const status = e?.response?.status;
          const grant = e?.response?.data?.error;
          // повторная авторизация нужна только когда сам токен недействителен
          if (status === 401 || grant === 'invalid_grant' || /invalid_grant/.test(e?.message || '')) {
            return {
              ok: false,
              gsc: false,
              psi: false,
              gscReauthRequired: true,
            };
          }
          this.log.warn(
            `GSC sync error: ${e?.response?.status || ''} ${
              e?.response?.data?.error?.message || e?.message || e
            }`,
          );
        }
      }
    }

    const psiKey = this.resolvePageSpeedKey(settings);
    let psiNeedsReconnect = false;
    let psiApiDisabled = false;
    let psiActivationUrl: string | undefined;
    if (settings.pageSpeedUrl?.trim()) {
      let auth: { key: string } | { bearer: string } | null = psiKey ? { key: psiKey } : null;
      // ключа нет — пробуем через подключённый Google-аккаунт (тот же OAuth, что для Search Console)
      if (!auth && settings.gscRefreshToken) {
        try {
          auth = { bearer: await this.googleOAuthAccessToken(settings.gscRefreshToken) };
        } catch {
          auth = null;
        }
      }
      if (auth) {
        // оба режима сразу — на странице переключатель «Мобильный / Десктоп» работает без повторного замера
        const [mobile, desktop] = await Promise.all([
          this.syncPageSpeedStrategy(tenantId, settings.pageSpeedUrl, auth, 'mobile'),
          this.syncPageSpeedStrategy(tenantId, settings.pageSpeedUrl, auth, 'desktop'),
        ]);
        psiOk = mobile.status === 'ok' || desktop.status === 'ok';
        psiNeedsReconnect =
          !psiOk && (mobile.status === 'reconnect' || desktop.status === 'reconnect');
        const off = [mobile, desktop].find((r) => r.status === 'disabled');
        if (!psiOk && off) {
          psiApiDisabled = true;
          psiActivationUrl = off.activationUrl;
        }
      }
    }

    return {
      ok: gscOk || psiOk,
      gsc: gscOk,
      psi: psiOk,
      gscReauthRequired: false,
      ...(gscForbidden ? { gscForbidden: true, gscSites } : {}),
      ...(psiNeedsReconnect ? { psiNeedsReconnect: true } : {}),
      ...(psiApiDisabled ? { psiApiDisabled: true, psiActivationUrl } : {}),
      gscProperty: settings.gscPropertyUrl,
    };
  }
}
