// src/marketing/marketing.controller.ts
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Put,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ApiTokenGuard } from '../api-tokens/api-token.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { CurrentUserPayload } from '../common/decorators/current-user.interface';

import { MarketingService } from './marketing.service';
import { IntegrationHealthService } from './integration-health.service';
import { MetaAdsOauthService } from './meta-ads-oauth.service';
import { MarketingRoiService, type RoiRevenueSource } from './marketing-roi.service';
import { MetaAdsConnectDto, MetaAdsOAuthStartDto } from './dto/meta-ads-oauth.dto';
import { CreateUtmLinkDto, CreateUtmTemplateDto, UpdateUtmTemplateDto } from './dto/utm-template.dto';
import { CreateAutomationDto } from './dto/create-automation.dto';
import { UpdateAutomationDto } from './dto/update-automation.dto';
import { CreateSegmentBodyDto } from './dto/create-segment-body.dto';
import { CreateMarketingIntegrationDto } from './dto/create-marketing-integration.dto';
import { UpdateMarketingIntegrationDto } from './dto/update-marketing-integration.dto';
import { GoogleAdsOAuthStartDto } from './dto/google-ads-oauth-start.dto';
import { Ga4OAuthStartDto } from './dto/ga4-oauth-start.dto';

@Controller('marketing')
export class MarketingController {
  constructor(
    private readonly marketing: MarketingService,
    private readonly metaAdsOauth: MetaAdsOauthService,
    private readonly roi: MarketingRoiService,
    private readonly health: IntegrationHealthService,
  ) {}

  /** Кабинеты, синхронизация которых идёт прямо сейчас (защита от параллельного запуска). */
  private static readonly syncRunning = new Set<string>();

  private requireTenant(user: CurrentUserPayload): string {
    if (!user?.tenantId) {
      throw new BadRequestException('No tenant in auth payload');
    }
    return user.tenantId;
  }

  // --- ROI по клиентам (кабинет → компания CRM, выручка по месяцам) ---

  @Get('roi')
  @UseGuards(JwtAuthGuard)
  getRoi(
    @CurrentUser() user: CurrentUserPayload,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('currency') currency?: string,
    @Query('sources') sources?: string,
  ) {
    const list = (sources || '')
      .split(',')
      .map((s) => s.trim())
      .filter((s): s is RoiRevenueSource => ['manual', 'ads', 'ga4', 'crm'].includes(s));
    return this.roi.getRoi(this.requireTenant(user), {
      fromMonth: from?.trim(),
      toMonth: to?.trim(),
      displayCurrency: currency?.trim(),
      sources: list,
    });
  }

  @Get('roi/accounts')
  @UseGuards(JwtAuthGuard)
  getRoiAccounts(@CurrentUser() user: CurrentUserPayload) {
    return this.roi.listAccounts(this.requireTenant(user));
  }

  @Put('roi/accounts')
  @UseGuards(JwtAuthGuard)
  setRoiAccountClient(
    @CurrentUser() user: CurrentUserPayload,
    @Body() body: { accountKey?: string; companyId?: string | null },
  ) {
    return this.roi.setAccountClient(this.requireTenant(user), String(body?.accountKey || ''), body?.companyId || null);
  }

  @Put('roi/accounts/meta-actions')
  @UseGuards(JwtAuthGuard)
  setRoiMetaActions(
    @CurrentUser() user: CurrentUserPayload,
    @Body() body: { accountKey?: string; conversionAction?: string[]; revenueAction?: string[] },
  ) {
    return this.roi.setMetaActions(
      this.requireTenant(user),
      String(body?.accountKey || ''),
      body?.conversionAction || [],
      body?.revenueAction || [],
    );
  }

  @Get('roi/revenue')
  @UseGuards(JwtAuthGuard)
  getRoiRevenue(
    @CurrentUser() user: CurrentUserPayload,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.roi.listRevenue(this.requireTenant(user), from?.trim(), to?.trim());
  }

  @Put('roi/revenue')
  @UseGuards(JwtAuthGuard)
  upsertRoiRevenue(
    @CurrentUser() user: CurrentUserPayload,
    @Body()
    body: { companyId: string; month: string; amount: number | string | null; currency?: string; note?: string | null },
  ) {
    return this.roi.upsertRevenue(this.requireTenant(user), body);
  }

  @Post('roi/revenue/import')
  @UseGuards(JwtAuthGuard)
  importRoiRevenue(
    @CurrentUser() user: CurrentUserPayload,
    @Body() body: { rows?: Array<{ company?: string; companyId?: string; month?: string; amount?: number | string; currency?: string }> },
  ) {
    return this.roi.importRevenue(this.requireTenant(user), body?.rows || []);
  }

  // --- Traffic ---

  @Get('traffic')
  @UseGuards(JwtAuthGuard)
  async getTraffic(
    @CurrentUser() user: CurrentUserPayload,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('dataSource') dataSource?: string,
    @Query('itemsLimit') itemsLimitRaw?: string,
  ) {
    const tenantId = this.requireTenant(user);
    const parsed = parseInt(String(itemsLimitRaw ?? '').trim(), 10);
    const itemsLimit = Number.isFinite(parsed)
      ? Math.min(80_000, Math.max(2_000, parsed))
      : 14_000;
    return this.marketing.getTrafficChannelsStats(
      tenantId,
      from?.trim() || undefined,
      to?.trim() || undefined,
      dataSource?.trim() || undefined,
      itemsLimit,
    );
  }

  /** Таблица кампаний: фильтры, сортировка, постранично (страница «Кампании»). */
  @Get('campaigns-table')
  @UseGuards(JwtAuthGuard)
  getCampaignsTable(
    @CurrentUser() user: CurrentUserPayload,
    @Query() qs: Record<string, string | undefined>,
  ) {
    const tenantId = this.requireTenant(user);
    const str = (v?: string) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 200) : undefined);
    const date = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v.trim()) ? v.trim() : undefined);
    return this.marketing.getCampaignsTable(tenantId, {
      from: date(qs.from),
      to: date(qs.to),
      dataSource: str(qs.dataSource),
      q: str(qs.q),
      source: str(qs.source),
      medium: str(qs.medium),
      onlySpend: qs.onlySpend === '1' || qs.onlySpend === 'true',
      group: qs.group === 'full' ? 'full' : 'campaign',
      sort: str(qs.sort),
      dir: qs.dir === 'asc' ? 'asc' : 'desc',
      page: Number(qs.page) || 1,
      pageSize: Number(qs.pageSize) || 50,
    });
  }

  @Get('traffic/daily')
  @UseGuards(JwtAuthGuard)
  async getTrafficDaily(
    @CurrentUser() user: CurrentUserPayload,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('dataSource') dataSource?: string,
    @Query('onlyUnattributed') onlyUnattributedRaw?: string,
    @Query('integrationId') integrationId?: string,
    @Query('q') q?: string,
    @Query('country') country?: string,
  ) {
    const onlyUnattributed =
      onlyUnattributedRaw === '1' ||
      onlyUnattributedRaw === 'true' ||
      onlyUnattributedRaw === 'yes';
    return this.marketing.getTrafficDailySeries(
      this.requireTenant(user),
      from?.trim() || undefined,
      to?.trim() || undefined,
      dataSource?.trim() || undefined,
      onlyUnattributed,
      undefined,
      integrationId?.trim() || undefined,
      { q, country },
    );
  }

  /** GA4 по доменам (модули бронирования) за период + сигналы «выручка пропала / покупки без суммы». */
  @Get('traffic/ga4-hosts')
  @UseGuards(JwtAuthGuard)
  async getGa4Hosts(
    @CurrentUser() user: CurrentUserPayload,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.marketing.getGa4HostBreakdown(this.requireTenant(user), from?.trim() || undefined, to?.trim() || undefined);
  }

  @Get('traffic/by-country')
  @UseGuards(JwtAuthGuard)
  async getTrafficByCountry(
    @CurrentUser() user: CurrentUserPayload,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('dataSource') dataSource?: string,
    @Query('onlyUnattributed') onlyUnattributedRaw?: string,
    @Query('integrationId') integrationId?: string,
    @Query('q') q?: string,
    @Query('country') country?: string,
  ) {
    const onlyUnattributed =
      onlyUnattributedRaw === '1' ||
      onlyUnattributedRaw === 'true' ||
      onlyUnattributedRaw === 'yes';
    return this.marketing.getTrafficByCountry(
      this.requireTenant(user),
      from?.trim() || undefined,
      to?.trim() || undefined,
      dataSource?.trim() || undefined,
      onlyUnattributed,
      integrationId?.trim() || undefined,
      { q, country },
    );
  }

  @Post('traffic/import')
  @UseGuards(ApiTokenGuard)
  async importTraffic(@Req() req: Request, @Body() body: { items: any[] }) {
    const tenantId = (req as any).tenantId as string;
    return this.marketing.importTraffic(tenantId, body);
  }

  /**
   * Lumiva Wizard / CRM Connector (WordPress): заголовок X-Api-Token + тело { items: [...] }.
   * Документировано в плагине как /v1/marketing/leads/cf7.
   */
  @Post('leads/cf7')
  @UseGuards(ApiTokenGuard)
  async importCf7Wordpress(@Req() req: Request, @Body() body: { items?: unknown[] }) {
    const tenantId = (req as any).tenantId as string;
    return this.marketing.importCf7WordpressLeads(tenantId, body);
  }

  // --- UTM ---
  // Канон: utm-templates. Алиасы: utms/templates, utms — для мобильных клиентов и старых сборок фронта.

  @Get(['utm-templates', 'utms/templates', 'utms'])
  @UseGuards(JwtAuthGuard)
  listUtms(@CurrentUser() user: CurrentUserPayload) {
    return this.marketing.listUtmTemplates(this.requireTenant(user));
  }

  @Post(['utm-templates', 'utms/templates'])
  @UseGuards(JwtAuthGuard)
  createUtm(
    @CurrentUser() user: CurrentUserPayload,
    @Body() dto: CreateUtmTemplateDto,
  ) {
    return this.marketing.createUtmTemplate(this.requireTenant(user), dto);
  }

  @Patch(['utm-templates/:id', 'utms/templates/:id'])
  @UseGuards(JwtAuthGuard)
  updateUtm(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateUtmTemplateDto,
  ) {
    return this.marketing.updateUtmTemplate(this.requireTenant(user), id, dto);
  }

  // --- Ссылки с метками (хранилище + статистика) ---

  @Get('utm-links')
  @UseGuards(JwtAuthGuard)
  listUtmLinks(@CurrentUser() user: CurrentUserPayload) {
    return this.marketing.listUtmLinks(this.requireTenant(user));
  }

  @Post('utm-links')
  @UseGuards(JwtAuthGuard)
  createUtmLink(
    @CurrentUser() user: CurrentUserPayload,
    @Body() dto: CreateUtmLinkDto,
  ) {
    return this.marketing.createUtmLink(this.requireTenant(user), user, dto);
  }

  @Delete('utm-links/:id')
  @UseGuards(JwtAuthGuard)
  deleteUtmLink(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.marketing.deleteUtmLink(this.requireTenant(user), id);
  }

  @Delete(['utm-templates/:id', 'utms/templates/:id'])
  @UseGuards(JwtAuthGuard)
  deleteUtm(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') id: string,
  ) {
    return this.marketing.deleteUtmTemplate(this.requireTenant(user), id);
  }

  /**
   * Раньше часть клиентов дергала /marketing/campaigns — маршрута не было (404).
   * Пустой список, чтобы не валить экраны; кампании в CRM пока ведутся иначе.
   */
  @Get('campaigns')
  @UseGuards(JwtAuthGuard)
  listCampaignsLegacy(@CurrentUser() user: CurrentUserPayload) {
    this.requireTenant(user);
    return [];
  }

  // --- Automations ---

  @Get('automations')
  @UseGuards(JwtAuthGuard)
  listAutomations(@CurrentUser() user: CurrentUserPayload) {
    return this.marketing.listAutomations(this.requireTenant(user));
  }

  @Post('automations')
  @UseGuards(JwtAuthGuard)
  createAutomation(
    @CurrentUser() user: CurrentUserPayload,
    @Body() dto: CreateAutomationDto,
  ) {
    return this.marketing.createAutomation(this.requireTenant(user), dto);
  }

  @Patch('automations/:id')
  @UseGuards(JwtAuthGuard)
  updateAutomation(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') id: string,
    @Body() dto: UpdateAutomationDto,
  ) {
    return this.marketing.updateAutomation(this.requireTenant(user), id, dto);
  }

  @Delete('automations/:id')
  @UseGuards(JwtAuthGuard)
  deleteAutomation(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') id: string,
  ) {
    return this.marketing.deleteAutomation(this.requireTenant(user), id);
  }

  // --- Segments ---

  @Get('segments/ads-presets')
  @UseGuards(JwtAuthGuard)
  listAdsTrafficPresets(@CurrentUser() user: CurrentUserPayload) {
    return this.marketing.listAdsTrafficPresets(this.requireTenant(user));
  }

  @Get('segments')
  @UseGuards(JwtAuthGuard)
  listSegments(@CurrentUser() user: CurrentUserPayload) {
    return this.marketing.listSegments(this.requireTenant(user));
  }

  @Get('segments/:id')
  @UseGuards(JwtAuthGuard)
  getSegment(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') id: string,
  ) {
    return this.marketing.getSegment(this.requireTenant(user), id);
  }

  @Post('segments')
  @UseGuards(JwtAuthGuard)
  createSegment(
    @CurrentUser() user: CurrentUserPayload,
    @Body() body: CreateSegmentBodyDto,
  ) {
    return this.marketing.createSegment(this.requireTenant(user), body);
  }

  @Post('segments/:id/run')
  @UseGuards(JwtAuthGuard)
  runSegment(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') id: string,
  ) {
    return this.marketing.runSegment(this.requireTenant(user), id);
  }

  // --- Интеграции маркетинга ---

  @Get('integrations/setup-hints')
  @UseGuards(JwtAuthGuard)
  marketingIntegrationSetupHints(@CurrentUser() user: CurrentUserPayload) {
    this.requireTenant(user);
    return this.marketing.getMarketingIntegrationSetupHints();
  }

  @Post('integrations/google-ads/oauth/start')
  @UseGuards(JwtAuthGuard)
  async googleAdsMarketingOauthStart(
    @CurrentUser() user: CurrentUserPayload,
    @Body() body: GoogleAdsOAuthStartDto,
  ) {
    const tenantId = this.requireTenant(user);
    const url = await this.marketing.buildGoogleAdsMarketingOAuthAuthorizeUrl(
      tenantId,
      user.userId,
      body,
    );
    return { url };
  }

  /**
   * Публичный callback Google (без JWT): целостность сессии через подписанный state.
   * Зарегистрируйте redirect URI в Google Cloud:
   * `{PUBLIC_API_URL}/v1/marketing/integrations/google-ads/oauth/callback`
   */
  @Get('integrations/google-ads/oauth/callback')
  async googleAdsMarketingOauthCallback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') oauthError: string | undefined,
    @Res() res: Response,
  ) {
    const frontend = (
      process.env.FRONTEND_URL || 'https://crm.lumiva.agency'
    ).replace(/\/$/, '');
    const fail = () =>
      res.redirect(
        `${frontend}/integrations-hub?tab=marketing&googleAdsOAuth=error`,
      );
    if (oauthError || !code?.trim() || !state?.trim()) {
      return fail();
    }
    try {
      const path = await this.marketing.completeGoogleAdsMarketingOAuthRedirect(
        code.trim(),
        state.trim(),
      );
      const rel = path.startsWith('/') ? path : `/${path}`;
      return res.redirect(`${frontend}${rel}`);
    } catch {
      return fail();
    }
  }

  // --- Meta Ads: подключение «одной кнопкой» (OAuth → выбор рекламных аккаунтов) ---

  @Post('integrations/meta-ads/oauth/start')
  @UseGuards(JwtAuthGuard)
  async metaAdsOauthStart(
    @CurrentUser() user: CurrentUserPayload,
    @Body() body: MetaAdsOAuthStartDto,
  ) {
    const url = await this.metaAdsOauth.buildAuthUrl(
      this.requireTenant(user),
      body?.redirectPath,
    );
    return { url };
  }

  /**
   * Публичный callback Meta (без JWT): целостность сессии — через подписанный state.
   * Redirect URI надо добавить в приложении Meta («Valid OAuth Redirect URIs»):
   * `{PUBLIC_API_URL}/v1/marketing/integrations/meta-ads/oauth/callback`
   */
  @Get('integrations/meta-ads/oauth/callback')
  async metaAdsOauthCallback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') oauthError: string | undefined,
    @Res() res: Response,
  ) {
    const frontend = (
      process.env.FRONTEND_URL || 'https://crm.lumiva.agency'
    ).replace(/\/$/, '');
    if (oauthError || !code?.trim() || !state?.trim()) {
      return res.redirect(
        `${frontend}/integrations-hub?tab=marketing&metaAdsOAuth=error`,
      );
    }
    const path = await this.metaAdsOauth.handleCallback(code.trim(), state.trim());
    return res.redirect(`${frontend}${path.startsWith('/') ? path : `/${path}`}`);
  }

  @Get('integrations/meta-ads/oauth/status')
  @UseGuards(JwtAuthGuard)
  metaAdsOauthStatus(@CurrentUser() user: CurrentUserPayload) {
    return this.metaAdsOauth.status(this.requireTenant(user));
  }

  @Get('integrations/meta-ads/accounts')
  @UseGuards(JwtAuthGuard)
  metaAdsAccounts(@CurrentUser() user: CurrentUserPayload) {
    return this.metaAdsOauth.listAccounts(this.requireTenant(user));
  }

  @Post('integrations/meta-ads/connect')
  @UseGuards(JwtAuthGuard)
  metaAdsConnect(
    @CurrentUser() user: CurrentUserPayload,
    @Body() body: MetaAdsConnectDto,
  ) {
    return this.metaAdsOauth.connectAccounts(this.requireTenant(user), body.accounts);
  }

  @Post('integrations/ga4/oauth/start')
  @UseGuards(JwtAuthGuard)
  async ga4MarketingOauthStart(
    @CurrentUser() user: CurrentUserPayload,
    @Body() body: Ga4OAuthStartDto,
  ) {
    const tenantId = this.requireTenant(user);
    const url = await this.marketing.buildGa4MarketingOAuthAuthorizeUrl(
      tenantId,
      user.userId,
      body,
    );
    return { url };
  }

  /**
   * Callback GA4 OAuth (scope analytics.readonly). Зарегистрируйте в Google Cloud:
   * `{PUBLIC_API_URL}/v1/marketing/integrations/ga4/oauth/callback`
   */
  @Get('integrations/ga4/oauth/callback')
  async ga4MarketingOauthCallback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') oauthError: string | undefined,
    @Res() res: Response,
  ) {
    const frontend = (
      process.env.FRONTEND_URL || 'https://crm.lumiva.agency'
    ).replace(/\/$/, '');
    const fail = () =>
      res.redirect(`${frontend}/integrations-hub?tab=marketing&ga4OAuth=error`);
    if (oauthError || !code?.trim() || !state?.trim()) {
      return fail();
    }
    try {
      const path = await this.marketing.completeGa4MarketingOAuthRedirect(
        code.trim(),
        state.trim(),
      );
      const rel = path.startsWith('/') ? path : `/${path}`;
      return res.redirect(`${frontend}${rel}`);
    } catch {
      return fail();
    }
  }

  /** Состояние всех подключений тенанта (маркетинг + подключения хаба + Telegram-боты). */
  @Get('integration-health')
  @UseGuards(JwtAuthGuard)
  integrationHealth(@CurrentUser() user: CurrentUserPayload) {
    return this.health.getTenantHealth(this.requireTenant(user));
  }

  @Get('integrations')
  @UseGuards(JwtAuthGuard)
  listIntegrations(@CurrentUser() user: CurrentUserPayload) {
    return this.marketing.listMarketingIntegrations(this.requireTenant(user));
  }

  @Post('integrations')
  @UseGuards(JwtAuthGuard)
  createIntegration(
    @CurrentUser() user: CurrentUserPayload,
    @Body() dto: CreateMarketingIntegrationDto,
  ) {
    return this.marketing.createMarketingIntegration(this.requireTenant(user), dto);
  }

  @Patch('integrations/:id')
  @UseGuards(JwtAuthGuard)
  updateIntegration(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateMarketingIntegrationDto,
  ) {
    return this.marketing.updateMarketingIntegration(
      this.requireTenant(user),
      id,
      dto,
    );
  }

  @Delete('integrations/:id')
  @UseGuards(JwtAuthGuard)
  deleteIntegration(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.marketing.deleteMarketingIntegration(this.requireTenant(user), id);
  }

  /** Те же курсы ЕЦБ без авторизации — для публичных ссылок на аналитику (данных клиента тут нет).
   * Без force: только кэш/плановое обновление, чтобы анонимный запрос не дёргал внешний API. */
  @Get('public-fx-rates')
  publicMarketingFxRates(@Query('display') display?: string) {
    return this.marketing.getMarketingFxRates(display?.trim() || 'EUR', { force: false });
  }

  /** Курсы Frankfurter (ECB): полный набор валют для пересчёта в выбранную валюту отчёта. */
  @Get('fx-rates')
  @UseGuards(JwtAuthGuard)
  marketingFxRates(
    @Query('display') display?: string,
    @Query('force') forceRaw?: string,
  ) {
    const force = forceRaw === '1' || forceRaw === 'true' || forceRaw === 'yes';
    return this.marketing.getMarketingFxRates(display?.trim() || 'EUR', { force });
  }

  @Post('integrations/:id/sync')
  @UseGuards(JwtAuthGuard)
  async syncIntegration(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const tenantId = this.requireTenant(user);
    // Большой кабинет (Meta за 2 года × кампании × страны) синхронизируется дольше таймаута nginx
    // (60 с) — раньше браузер получал 504, хотя синк на сервере успешно завершался. Ждём до 45 с,
    // дальше отвечаем «продолжается в фоне». Повторный запуск того же кабинета, пока идёт первый,
    // не стартуем: два параллельных синка удаляли/вставляли бы одни и те же строки.
    if (MarketingController.syncRunning.has(id)) {
      return { ok: true as const, background: true, rowsSaved: 0, message: 'Синхронизация этого кабинета уже идёт — данные появятся после её завершения.' };
    }
    MarketingController.syncRunning.add(id);
    const job = this.marketing
      .syncMarketingIntegrationById(tenantId, id)
      .finally(() => MarketingController.syncRunning.delete(id));
    const outcome = await Promise.race([
      job.then((n) => ({ done: true as const, n })),
      new Promise<{ done: false }>((resolve) => setTimeout(() => resolve({ done: false }), 45_000)),
    ]);
    if (!outcome.done) {
      job.catch((e: unknown) =>
        console.warn(`Marketing sync ${id} (фон) не удался: ${e instanceof Error ? e.message : e}`),
      );
      return {
        ok: true as const,
        background: true,
        rowsSaved: 0,
        message: 'Синхронизация большого кабинета продолжается в фоне — данные появятся через 1–2 минуты.',
      };
    }
    const rowsSaved = outcome.n;
    res.setHeader('X-Marketing-Sync-Rows', String(rowsSaved));
    const message = `Синхронизировано строк: ${rowsSaved}`;
    // Дублируем поля + готовая строка: внешние оболочки (pl1, виджеты) часто показывают только t('…{{count}}') без count.
    return {
      ok: true as const,
      rowsSaved,
      rows_saved: rowsSaved,
      syncedRows: rowsSaved,
      message,
      syncSummary: message,
    };
  }

  /**
   * Дети MCC: какие клиентские рекламные аккаунты увидит синк в режиме mcc_managed.
   */
  @Get('integrations/:id/google-ads/managed-customers')
  @UseGuards(JwtAuthGuard)
  googleAdsManagedCustomers(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.marketing.listGoogleAdsManagedCustomersForIntegration(
      this.requireTenant(user),
      id,
    );
  }

  // --- Google Ads (ручной запуск из UI) ---

  @Post('sync/google-ads')
  @UseGuards(JwtAuthGuard)
  async syncGoogleAds(@CurrentUser() user: CurrentUserPayload) {
    const tenantId = this.requireTenant(user);
    await this.marketing.syncGoogleAdsForTenant(tenantId);
    return { ok: true };
  }

  // --- SEO ---

  @Get('seo/settings')
  @UseGuards(JwtAuthGuard)
  seoSettings(@CurrentUser() user: CurrentUserPayload) {
    return this.marketing.getSeoSettingsPublic(this.requireTenant(user));
  }

  @Patch('seo/settings')
  @UseGuards(JwtAuthGuard)
  patchSeoSettings(
    @CurrentUser() user: CurrentUserPayload,
    @Body()
    body: Partial<{
      gscPropertyUrl: string | null;
      pageSpeedApiKey: string | null;
      pageSpeedUrl: string | null;
      pageSpeedStrategy: string;
    }>,
  ) {
    return this.marketing.patchSeoSettings(this.requireTenant(user), body);
  }

  @Get('seo/google/auth-url')
  @UseGuards(JwtAuthGuard)
  async gscAuthUrl(
    @CurrentUser() user: CurrentUserPayload,
    @Query('redirect') redirect?: string,
  ) {
    const tenantId = this.requireTenant(user);
    const url = await this.marketing.buildGscAuthUrlAsync(
      tenantId,
      redirect?.trim() || '/app/marketing/seo',
    );
    return { url };
  }

  @Get('seo/google/callback')
  async gscCallback(
    @Query('code') code: string,
    @Query('state') state: string,
    @Query('error') oauthError: string | undefined,
    @Res() res: Response,
  ) {
    const frontend = (
      process.env.FRONTEND_URL || 'https://crm.lumiva.agency'
    ).replace(/\/$/, '');
    const fail = (path = '/app/marketing/seo') =>
      res.redirect(`${frontend}${path}?seo=error`);

    if (oauthError || !code || !state) {
      return fail();
    }

    const decoded = this.marketing.decodeGscOauthState(state);
    if (!decoded) {
      return fail();
    }

    const apiBase = (process.env.PUBLIC_API_URL || '').replace(/\/$/, '');
    if (!apiBase) {
      return fail();
    }
    const redirectUri = `${apiBase}/v1/marketing/seo/google/callback`;

    try {
      const refreshToken = await this.marketing.exchangeGscCode(
        code,
        redirectUri,
      );
      await this.marketing.saveGscRefreshToken(decoded.tenantId, refreshToken);
      const path = decoded.redirect?.startsWith('/')
        ? decoded.redirect
        : `/${decoded.redirect || 'app/marketing/seo'}`;
      return res.redirect(`${frontend}${path}?seo=connected`);
    } catch {
      return fail();
    }
  }

  @Get('seo/sites')
  @UseGuards(JwtAuthGuard)
  seoSites(@CurrentUser() user: CurrentUserPayload) {
    return this.marketing.getSeoSites(this.requireTenant(user));
  }

  @Get('seo/metrics')
  @UseGuards(JwtAuthGuard)
  seoMetrics(
    @CurrentUser() user: CurrentUserPayload,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('compare') compare?: string,
  ) {
    return this.marketing.getSeoMetrics(
      this.requireTenant(user),
      dateFrom,
      dateTo,
      compare === '1' || compare === 'true',
    );
  }

  @Post('seo/sync')
  @UseGuards(JwtAuthGuard)
  seoSync(
    @CurrentUser() user: CurrentUserPayload,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('compare') compare?: string,
  ) {
    return this.marketing.syncSeo(
      this.requireTenant(user),
      dateFrom,
      dateTo,
      compare === '1' || compare === 'true',
    );
  }
}
