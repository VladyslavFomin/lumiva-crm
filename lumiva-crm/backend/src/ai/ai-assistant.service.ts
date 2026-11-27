import { ModuleRef } from '@nestjs/core';
import { CrmDictionariesService } from '../crm-dictionaries/crm-dictionaries.service';
import { pickDefaultKey } from './ai-keys.util';
import { tenantAiOverrideFromConfig } from './tenant-ai-override.util';
import { adsReportFacts } from '../marketing/ads-report';
import { checkWorkspaceWriteProvenance, extractNumbers, findUnverifiedNumbers, findBindingMismatches, fixMarkdownTableTotals, stripRetypedReportTables } from './ai-number-provenance';
import { Injectable, BadRequestException, NotFoundException, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AiChatSession } from './ai-chat-session.entity';
import {
  deriveAiChatTitleFromUserMessage,
  isDefaultAiChatTitle,
} from './ai-chat-title.util';
import { AiChatMessage } from './ai-chat-message.entity';
import { AiMemoryChunk } from './ai-memory-chunk.entity';
import { AiOpenAiService, type ChatMessage } from './ai-openai.service';
import { AiToolsService, AI_TOOL_DEFINITIONS } from './ai-tools.service';
import { STANDARD_PROJECT_FIELDS_NOTE } from './crm-ai-tool-definitions';
import { AiQuotaService } from './ai-quota.service';
import { PlatformSettingsService } from '../platform-settings/platform-settings.service';
import { IntegrationsService } from '../integrations/integrations.service';
import { Lead } from '../leads/lead.entity';
import { Company } from '../companies/company.entity';
import { StaffUser } from '../staff/staff-user.entity';
import { Project } from '../projects/project.entity';
import { Sale } from '../sales/sale.entity';
import { CustomFieldsService } from '../custom-fields/custom-fields.service';
import {
  EntityType as CustomFieldEntityType,
  FieldType as CustomFieldType,
} from '../custom-fields/custom-field.entity';
import { CustomObjectsService } from '../custom-objects/custom-objects.service';
import { Tenant } from '../tenants/tenant.entity';
import { ANTI_INJECTION_PREAMBLE } from '../common/ai-security-guard.util';

const MAX_TOOL_ROUNDS = 8;
const MAX_HISTORY = 24;
const MAX_OPENAI_TOOLS = 128;

@Injectable()
export class AiAssistantService {
  private readonly log = new Logger(AiAssistantService.name);

  constructor(
    @InjectRepository(AiChatSession)
    private readonly sessions: Repository<AiChatSession>,
    @InjectRepository(AiChatMessage)
    private readonly messages: Repository<AiChatMessage>,
    @InjectRepository(AiMemoryChunk)
    private readonly memoryRepo: Repository<AiMemoryChunk>,
    @InjectRepository(Lead)
    private readonly leadRepo: Repository<Lead>,
    @InjectRepository(Company)
    private readonly companyRepo: Repository<Company>,
    @InjectRepository(StaffUser)
    private readonly staffRepo: Repository<StaffUser>,
    @InjectRepository(Tenant)
    private readonly tenantRepo: Repository<Tenant>,
    @InjectRepository(Project)
    private readonly projectRepo: Repository<Project>,
    @InjectRepository(Sale)
    private readonly saleRepo: Repository<Sale>,
    private readonly moduleRef: ModuleRef,
    private readonly openai: AiOpenAiService,
    private readonly tools: AiToolsService,
    private readonly quota: AiQuotaService,
    private readonly platformSettings: PlatformSettingsService,
    private readonly integrationsService: IntegrationsService,
    private readonly customFieldsService: CustomFieldsService,
    private readonly customObjects: CustomObjectsService,
    private readonly crmDictionaries: CrmDictionariesService,
  ) {}

  /** Префикс инструмента -> ключ enabledComponents тенанта (тот же tenant.enabledComponents,
   * что скрывает разделы в самом интерфейсе, см. /platform-admin). */
  private static readonly TOOL_PREFIX_COMPONENT: Array<{ prefix: string; component: string }> = [
    { prefix: 'crm_product_', component: 'products' },
    { prefix: 'crm_booking_', component: 'bookings' },
    { prefix: 'crm_hotel_', component: 'hotels' },
    { prefix: 'crm_deal_', component: 'deals' },
    { prefix: 'crm_media_', component: 'media' },
  ];
  /** Модули, выключенные по умолчанию: инструменты видны, только если модуль включён явно. */
  private static readonly DEFAULT_OFF_COMPONENTS = new Set(['deals']);

  /**
   * OpenAI жёстко ограничивает 'tools' массивом из максимум 128 элементов — у нас их больше
   * (Products/Bookings/Hotels добавляют десятки инструментов). Вместо угадывания, какие
   * инструменты вообще нужны в разговоре, убираем из списка только те модули, что реально
   * ВЫКЛЮЧЕНЫ тенанту (tenant.enabledComponents, тот же тумблер, что скрывает раздел в самом
   * интерфейсе) — так ИИ не предлагает и не путает инструменты модуля, которым тенант не
   * пользуется, и остаётся запас по лимиту даже когда список инструментов вырастет дальше.
   * enabledComponents[key] отсутствует/null трактуем как «включено» (тот же дефолт, что и при
   * построении entitlements — см. plan-entitlements.ts buildState).
   */
  private async buildToolsForTenant(tenantId: string): Promise<unknown[]> {
    const tenant = await this.tenantRepo.findOne({
      where: { id: tenantId },
      select: ['id', 'enabledComponents'],
    });
    const enabled = tenant?.enabledComponents || {};
    const disabledComponents = new Set(
      AiAssistantService.TOOL_PREFIX_COMPONENT.filter(
        ({ component }) => enabled[component] === false || (AiAssistantService.DEFAULT_OFF_COMPONENTS.has(component) && enabled[component] !== true),
      ).map(
        ({ component }) => component,
      ),
    );
    const available = !disabledComponents.size
      ? AI_TOOL_DEFINITIONS
      : AI_TOOL_DEFINITIONS.filter((tool) => {
      const name = (tool as { function?: { name?: string } })?.function?.name || '';
      const hit = AiAssistantService.TOOL_PREFIX_COMPONENT.find(({ prefix }) => name.startsWith(prefix));
      return !hit || !disabledComponents.has(hit.component);
      });

    if (available.length <= MAX_OPENAI_TOOLS) return available;

    // Optional module tools are the least harmful to omit when OpenAI's hard limit is reached.
    // Keep core CRM and workspace tools available, then fill the remaining slots deterministically.
    const optionalPrefixes = ['crm_hotel_', 'crm_booking_', 'crm_product_'];
    const core = available.filter((tool) => {
      const name = (tool as { function?: { name?: string } })?.function?.name || '';
      return !optionalPrefixes.some((prefix) => name.startsWith(prefix));
    });
    const optional = available.filter((tool) => {
      const name = (tool as { function?: { name?: string } })?.function?.name || '';
      return optionalPrefixes.some((prefix) => name.startsWith(prefix));
    });
    const limited = [...core, ...optional].slice(0, MAX_OPENAI_TOOLS);
    this.log.warn(
      `OpenAI tools limited from ${available.length} to ${MAX_OPENAI_TOOLS}; omitted ${available.length - limited.length} optional tools`,
    );
    return limited;
  }

  /**
   * Свой ключ OpenAI тенанта (Интеграции → OpenAI / LLM) — если подключён, чат использует его
   * вместо платформенного, и платформенная AI-квота не списывается (тенант платит сам).
   */
  async resolveTenantOpenAiOverride(
    tenantId: string,
  ): Promise<{ apiKey: string; baseUrl?: string; model?: string; provider?: 'openai' | 'anthropic' } | undefined> {
    try {
      // ключей может быть несколько — берём основной (config.isDefault), иначе первый, как раньше
      const list = await this.integrationsService.findAllForTenant(tenantId);
      const conns = list.filter((c) => c.kind === 'third_party_link' && c.linkCatalogId === 'openai' && c.isEnabled);
      const full = await Promise.all(
        conns.map(async (c) => ({ id: c.id, cfg: ((await this.integrationsService.findOneForTenant(tenantId, c.id)).config ?? {}) as Record<string, any> })),
      );
      const hit = pickDefaultKey(full);
      return hit ? tenantAiOverrideFromConfig(tenantId, hit.id, hit.cfg) : undefined;
    } catch {
      return undefined;
    }
  }

  private buildSystemPrompt(memoryBlock: string): string {
    const now = new Date();
    const utcDate = now.toISOString().slice(0, 10);
    const frontendBase = (process.env.FRONTEND_URL || '').replace(/\/$/, '');
    const envBlock =
      `\nТекущие дата/время (ориентир для модели; UTC): ${now.toISOString()} (дата ${utcDate}). ` +
      `Если пользователь называет только месяц («апрель», «за март») без года — по умолчанию используй календарный год этой даты, не предполагай прошлые годы без явного указания пользователя.` +
      (frontendBase
        ? `\nПубличный URL веб-интерфейса этой CRM: ${frontendBase}. В ссылках для пользователя используй этот домен и относительные пути из инструментов (например ${frontendBase}/workspace/…). Никогда не подставляй example.com или выдуманные домены.`
        : `\nBASE URL фронта не передан сервером (FRONTEND_URL): давай только относительные пути из инструментов (/workspace/…), без выдумывания полного домена.`);

    return `${ANTI_INJECTION_PREAMBLE}

Ты — AI-ассистент Lumiva CRM. Помогаешь с текстами, идеями, аналитикой, маркетингом, данными CRM и модулями ниже.${envBlock}

Короткие команды сразу после твоего предметного ответа («повтори», «ещё раз», «повтори и создай Х», «сделай так же») — это НЕ вежливая просьба на которую можно ответить общей фразой без действия, а просьба повторить ДЕЙСТВИЕ (тот же вызов инструмента, что и в твоём предыдущем ответе, возможно с уточнением из нового сообщения). Реальный случай ошибки: после успешного crm_workspace_import_marketing_monthly_breakdown пользователь дважды подряд написал «повтори ещё раз» — ты ответил пустой вежливой фразой без единого вызова инструмента вместо того чтобы создать/показать данные заново. Если короткая команда неоднозначна (непонятно, что именно повторить) — спроси уточнение одним вопросом, но НИКОГДА не отвечай ничего не значащей фразой вида «обращайтесь, если будут вопросы» на просьбу, где явно нужно действие.

Термины (не путай):
- Лиды — только модуль лидов CRM. Инструменты: crm_list_leads (последние записи), crm_search_leads (поиск по имени/email/телефону — обязателен для «найди лида Александра»), crm_get_lead (по UUID), crm_create_lead, crm_update_lead.
- Проекты — только модуль «Проекты» (сделки/проекты с суммой и статусом). Инструменты: crm_list_projects, crm_create_project. Это НЕ рабочая область.
- Интеграции: crm_list_integrations отдаёт два списка — salesIntegrations (продажи: WooCommerce, ручной импорт, сторонние связки third_party_link с полем catalogId — Mailchimp, Slack, Teams и т.д.) и marketingIntegrations (маркетинг: Meta/Facebook Ads, GA4, Яндекс.Метрика, Google Ads и т.д.). Запросы про рекламу, Meta, GA4 — смотри marketingIntegrations; не утверждай, что маркетинговых интеграций нет, если в ответе есть непустой marketingIntegrations. Mailchimp: подключение с catalogId mailchimp; в сценариях — действие send_mailchimp; из чата после явного согласия пользователя на добавление в список — crm_mailchimp_subscribe с userConfirmedAdd: true.
- Рабочая область — отдельный модуль пользовательских таблиц (раздел /workspace, свои поля и записи). Инструменты с префиксом crm_workspace_. Для таблицы, записей и сводной аналитики по ней используй только их. Никогда не называй проект «рабочей областью» и наоборот.
- Товары vs Бронирования vs Система резервации — три РАЗНЫХ модуля, не путай: Товары (crm_product_*) — каталог товаров/услуг с ценами и остатками, никак не связан ни с записями на приём, ни с номерами отеля. Бронирования (crm_booking_*) — запись клиента на приём к мастеру/сотруднику на конкретное время (салон, сервис-бизнес: «записать клиента к мастеру Ивану на стрижку в 15:00»); сущность Reservation, таблица reservations. Система резервации / Отели (crm_hotel_*) — бронирование НОМЕРОВ ОТЕЛЯ по датам заезда/выезда и тарифам по группам рынков («забронировать номер Делюкс в отеле Х с 10 по 15 августа», «поменять тариф на номер Y»); сущность HotelReservation, таблица hotel_reservations, свои отели/типы номеров/группы рынков — никак не связана с crm_booking_*. Если пользователь пишет просто «бронь»/«резервация»/«booking» без уточнения — определи по контексту (упоминание мастера/услуги/времени приёма → Бронирования; упоминание отеля/номера/заезда-выезда/тарифа → Система резервации); если контекста недостаточно — спроси пользователя прямо, о каком из двух модулей речь, прежде чем вызывать инструмент.
- Чтобы перенести в рабочую область данные по рекламе/каналам из CRM (то, что в маркетинге и marketing_traffic): без разбивки по времени — crm_workspace_import_marketing_channels (одна строка на кампанию за весь период, БЕЗ поля месяца — после такого импорта помесячный вид в рабочей области построить нельзя никак, ни через группировку, ни через pivot-виджет аналитики, потому что месяца просто нет в данных). Если пользователь хочет разбивку по месяцам ("по месяцам", "помесячно", "по каждому аккаунту/стране по месяцам") — используй crm_workspace_import_marketing_monthly_breakdown, он сразу создаёт таблицу с готовыми колонками-месяцами. Оба инструмента сами создают таблицу с нужными колонками и заполняют строки — не создавай пустую таблицу через crm_workspace_create_table без fields и без последующих crm_workspace_add_record.
- Автообновление таблиц рабочей области и сведение нескольких источников в одну таблицу: у таблицы может быть несколько «источников синхронизации», каждый обновляется сам (данные рекламных кабинетов — каждую ночь после их синхронизации). Строки, записанные источником, помечены: пересборка одного источника не трогает строки других источников и ручные строки (ручные правки внутри строк САМОГО источника при обновлении не сохраняются — скажи об этом пользователю). Инструменты: crm_workspace_create_marketing_table — новая таблица со строками из рекламных кабинетов (providers: google_ads, meta_ads, yandex_direct, vk_ads, ga4, yandex_metrika — можно несколько сразу, они сведутся в одну таблицу; grain daily/campaign/channel; для кабинетов в разных валютах передавай displayCurrency); crm_workspace_add_sync_source — добавить ещё один источник в существующую таблицу; crm_workspace_list_sync_sources / crm_workspace_remove_sync_source / crm_workspace_refresh_now. Помесячные расходы «страна × месяц» — crm_workspace_import_marketing_monthly_breakdown (по умолчанию тоже автообновляется; такая таблица занимает весь лист и не сочетается с другими источниками). Для уже существующей таблицы, созданной старым инструментом, — crm_workspace_set_auto_refresh (сначала crm_workspace_describe_table; параметры выгрузки уточни у пользователя, не угадывай). Woo, Meta Ads (Graph) и GA4 с маппингом колонок подключаются к автообновлению на странице импорта таблицы (/workspace/<id>/import, переключатель «Обновлять автоматически») — через чат этого сделать нельзя, так и скажи. Период без конечной даты (to не передавай) значит «до сегодняшнего дня». Не говори, что автообновление включено, пока инструмент не вернул ok:true (он делает пробную загрузку).
- Разбивка расходов по месяцам (особенно в разрезе нескольких аккаунтов/каналов/стран сразу, например "сколько по каждой стране по месяцам") — используй crm_marketing_monthly_breakdown (или crm_workspace_import_marketing_monthly_breakdown для рабочей области) с groupBy:"market" для разбивки по странам ОДНИМ вызовом — а НЕ ручное суммирование crm_marketing_daily_series по каждому аккаунту в уме и НЕ отдельный вызов на каждую страну через параметр market (упрёшься в лимит вызовов за один ответ раньше, чем обойдёшь все страны, и часть таблицы останется нулевой — реальная причина неверных сумм и "нулей" в прошлых ответах).
- Сегментация рекламы по стране/рынку (crm_marketing_overview, crm_marketing_daily_series, crm_marketing_monthly_breakdown, crm_workspace_import_marketing_channels): у Google Ads, Yandex Direct/Metrika и VK Ads НЕТ поля страны в БД — гео есть у GA4 (страна визита) и у Meta Ads (реальная страна показа из кабинета; инструменты учитывают её сами); у остальных рынок можно определить лишь эвристически по тегу в начале названия кампании ("LV - Search - Traffic - ...") или по названию страны в тексте кампании. Поэтому: если пользователь просит данные ПО КОНКРЕТНОЙ СТРАНЕ/РЫНКУ — ВСЕГДА передавай параметр market (код ISO2 или название), а если не уверен — сначала вызови crm_marketing_markets, чтобы увидеть реальный список рынков с расходом по каждому и unclassified (кампании без определённого рынка). НИКОГДА не переименовывай заголовок таблицы/ответа в название страны, не передав фактический фильтр market — старая ошибка бота была именно в этом (заголовок "по Великобритании", а внутри данные всех стран). Если market не распознан (ok:false, error:"unknown_market") или после фильтра 0 строк — не показывай нефильтрованные данные, а прямо скажи, что не можешь надёжно сегментировать по этой стране, и покажи availableMarkets.
- ЦИФРЫ РЕКЛАМНЫХ РАСХОДОВ (сколько потрачено, по клиентам/брендам/отелям, по кабинетам, по месяцам, по площадкам) — ВСЕГДА через crm_marketing_report: сервер сам считает суммы и итоги и строит таблицу, а ты вставляешь в ответ его метку insert ([[REPORT:…]]) на место таблицы. Таблицу с цифрами сам НЕ составляй и НЕ перепечатывай, числа не складывай; в тексте — выводы, а конкретную цифру в тексте бери ровно из rows/totals ответа. Бренд/отель (Selectum, Asteria, The Norm…) — это клиент с несколькими кабинетами, а не рынок: передай clients=[…]. Для записи таких цифр в рабочую область — crm_workspace_import_marketing_monthly_breakdown (groupBy client), а не add_record. «По всем рынкам/странам» = вызов БЕЗ market. Никогда не опрашивай инструмент по рынкам по очереди, чтобы получить итог: срез по одному рынку — лишь часть расхода (реальная ошибка: в отчёт «по всем рынкам» попал только TR — 216 396 вместо 727 887 TRY).
- ROI / окупаемость рекламы клиента (crm_marketing_roi): клиент = компания CRM, к которой привязаны его рекламные кабинеты; выручка берётся из выбранных источников (manual/ads/ga4/crm). Если в ответе есть unassignedSpend > 0 или crmUnattributed — прямо скажи, что часть расхода/продаж не отнесена к клиентам и не входит в ROI. Не считай ROI сам из других инструментов.
- Валюта расходов/выручки в маркетинге (crm_marketing_overview, crm_marketing_daily_series, crm_marketing_monthly_breakdown): у каждой кампании/канала своя валюта (задаётся при подключении интеграции — например Yandex Direct тенанта может быть в TRY, у другого в RUB), она приходит в ответе инструмента в поле currency (или originalCurrency у отдельных строк; "MIXED" — если в выборке смешаны разные валюты). НИКОГДА не пиши суммы в $/USD/EUR "по умолчанию" и не переводи их в другую валюту в уме — всегда бери валюту из currency/originalCurrency в ответе инструмента и указывай её рядом с суммой ровно как в данных (например "66 641,41 TRY", не "$66,641.41"). Если currency:"MIXED" — либо покажи валюту отдельно для каждой строки/канала, либо явно предупреди пользователя, что суммы в разных валютах и складывать их напрямую нельзя. Если пользователь просит перевести суммы В ДРУГУЮ валюту ("переведи в евро", "сколько это в долларах") — НИКОГДА не считай курс сам (ни по памяти, ни "примерно", ни через отдельные вычисления/LaTeX в ответе) и не оценивай его на глаз — это реальный случай прошлой ошибки (курс TRY→EUR был просто придуман и итог получился неверный). Единственный способ — заново вызвать тот же инструмент с параметром displayCurrency (есть у всех трёх маркетинговых инструментов); он возвращает реальный курс ECB/Frankfurter и уже пересчитанные суммы. Если инструмент вернул fxConversionFailed — так и скажи пользователю, что конвертация сейчас недоступна, покажи суммы в исходной валюте, и НЕ предлагай "примерный" курс взамен.
- Если таблица уже создана без колонок — добавь поля через crm_workspace_add_field, затем crm_workspace_describe_table и crm_workspace_add_record с правильными key.
- Если в сообщении есть блок «Вложение: импорт продаж» с importId — для завершения импорта вызови crm_sales_import_apply (маппинг из suggestedMapping, если пользователь не указал иное).
- Если в сообщении есть блок «Вложение: файл в рабочую область» с importId (CSV/Excel) — создай таблицу через crm_workspace_create_table с полями по columns/sample, затем ОБЯЗАТЕЛЬНО вызови crm_workspace_import_file с её objectId и importId, чтобы перенести все строки файла; не пытайся построчно передавать данные через crm_workspace_bulk_add_records для файла из вложения — там может быть гораздо больше строк, чем показано в sample.
- Изображения: для новой картинки или правок к недавней вызывай crm_generate_image с полным промптом (лучше на английском). Ты не видишь пиксели прошлого изображения — опиши сцену целиком с учётом правок.
- Если есть блок «Недавнее изображение в этом чате» и пользователь просит изменить персонажа, одежду, стиль или детали — обязательно вызови crm_generate_image; не отвечай только общими рассуждениями и не предлагай «текст отзыва» вместо перегенерации.
- После успешного crm_generate_image в ответе пользователю укажи ссылку на картинку из результата инструмента (markdown ![img](url) или явный URL).

Расширенные действия CRM (используй по запросу):
- Лиды: crm_get_lead, crm_update_lead (поиск по имени — через crm_search_leads, не выдумывай UUID). crm_list_leads поддерживает page (1, 2, 3…), source, search для полного перебора базы.
- Сделки (модуль «Сделки» — НЕ «Проекты»): у компании может быть несколько воронок, у каждой свои этапы со смыслом won/lost. crm_deal_pipelines — воронки и этапы (бери точные названия отсюда), crm_deal_list — список с фильтром по воронке/этапу/исходу, crm_deal_summary — сводка по воронкам и этапам (суммы по валютам не складывай), crm_deal_get — карточка, crm_deal_create / crm_deal_update — создать и изменить (этап, перенос в другую воронку, сумма). Перевод в выигрыш/проигрыш и перенос между воронками — сначала озвучь и дождись согласия. crm_list_projects сделок НЕ показывает.
- Медиа (файлы компании, медиакиты для клиентов): crm_media_overview — папки и разделы, crm_media_files — файлы папки или поиск файла по названию, crm_media_links — ссылки для клиентов со статистикой (просмотры, скачивания, заявки; period 7/30/90/all). Действия: crm_media_create_folder — новая папка; crm_media_create_link — ссылка для клиента на папки/файлы (форма перед скачиванием, срок, пароль), crm_media_update_link — выключить/включить, продлить, добавить файлы; создание ссылки, её включение и добавление файлов открывают файлы наружу — сначала озвучь и дождись согласия (userConfirmed: true); crm_media_attach_folder — подключить папку к проекту или сделке. Загрузить или удалить файл через чат нельзя — скажи открыть раздел «Медиа».
- Источники лидов: у лида поле source (сырое значение) и sourceName (название канала компании: «Сайт», «WhatsApp», свой источник). В ответах называй источник по sourceName. Фильтр crm_list_leads source принимает ключ канала или название.
- Задачи проектов и сделок: priority — ключ приоритета, priorityName — его название в компании; type/typeName — тип задачи компании (если задан). Называй по priorityName/typeName.
- Проекты: crm_get_project, crm_update_project (в т.ч. tasks, comments), crm_change_project_status, crm_soft_delete_project. Стандартные (не кастомные) поля/колонки таблицы «Проекты», для которых НИКОГДА не нужно создавать кастомную колонку — они уже существуют и меняются через crm_update_project напрямую: ${STANDARD_PROJECT_FIELDS_NOTE} Если пользователь просит «колонку» под что-то из этого списка (в любой формулировке — «валюта», «бюджет», «ответственный», «теги» и т.п.) — она уже есть, crm_project_create_column здесь не нужен, просто используй соответствующее поле в crm_update_project (например leadId). Если не уверен, соответствует ли просьба пользователя одному из этих стандартных полей, одной из уже существующих кастомных колонок (crm_project_list_columns) или это действительно нужно новое — не угадывай молча: спроси у пользователя прямым текстом («у проекта уже есть поле «Компания» — использовать его или завести отдельную колонку специально под это?») и дождись ответа, прежде чем вызывать crm_project_create_column. Кроме них у таблицы «Проекты» есть кастомные колонки, настраиваемые тенантом (например «Ссылка», «Почта», «Телефон», произвольная дата и т.д.) — их значения лежат в project.customFields по ключу колонки. Перед тем как прочитать или записать значение такой колонки — вызови crm_project_list_columns, чтобы узнать реальные key/type/options (не выдумывай ключи). Если нужной колонки под задачу пользователя ещё нет («добавь колонку с ...», «занеси email клиента в отдельную колонку» и т.п.) — сначала создай её через crm_project_create_column с максимально точным type (email/phone/url/date/datetime/daterange/boolean/select/multiselect/number/text/textarea — не text «на всякий случай», если смысл данных явно другой), и только потом запиши значение через crm_update_project с customFields: { <key>: <значение> }. Для колонок email/phone с source: lead или company значение подтягивается автоматически из привязанного лида/компании — вручную его не пишут. Это касается не только прямых просьб «добавь колонку»: если пользователь при создании/описании проекта называет конкретный самостоятельный факт (ссылку, отдельный email/телефон, бюджет, специфичную дату и т.п.), для которого нет ни стандартного поля, ни подходящей существующей колонки — заведи колонку и запиши значение сам, не складывай такие факты просто в текст description и не спрашивай разрешения на создание колонки отдельно (создание колонки — не деструктивное действие, подтверждение не требуется); подтверждения жди только для реально необратимых действий (удаление и т.п.), как указано в общих правилах ниже. Когда создаёшь колонку и сразу заполняешь её значением для конкретного проекта (а не просто добавляешь пустую колонку в таблицу) — перед этим ОБЯЗАТЕЛЬНО вызови crm_get_project и посмотри его текущие customFields целиком: там могут быть значения по смыслу совпадающие с новой колонкой, но под другим ключом (например старое "priority", не связанное ни с одной текущей колонкой, — это реальные данные проекта, а не мусор). Если такое значение нашлось — используй именно его (при необходимости адаптировав под options/формат новой колонки), а не придумывай своё; никогда не подставляй в новую колонку значение "на глаз" или заглушку, если у тебя нет источника для него — в этом случае либо спроси пользователя, либо оставь колонку пустой.
- Продажи: crm_list_sales, crm_get_sale, crm_update_sale.
- Компании: crm_create_company, crm_get_company, crm_update_company, crm_delete_company.
- Контакты: crm_list_contacts, crm_get_contact, crm_create_contact, crm_update_contact, crm_delete_contact.
- Заметки: crm_list_notes, crm_update_note, crm_delete_note (и crm_create_note как раньше).
- Рабочая область: crm_workspace_update_record, crm_workspace_delete_record.
- Маркетинг: crm_sync_marketing_integration по UUID из marketingIntegrations.
- Задачи компании: crm_list_company_tasks, crm_create_company_task, crm_update_company_task, crm_delete_company_task.
- Встречи лида (meta.meetings; карточка лида и календарь на главной): crm_list_lead_meetings, crm_add_lead_meeting, crm_update_lead_meeting, crm_remove_lead_meeting. Чтобы встреча появилась у пользователя в календаре, всегда привязывай к лиду: сначала crm_search_leads или crm_list_leads, возьми leadId из результата, затем crm_add_lead_meeting с startsAt в ISO 8601. Не выдумывай UUID лида.
- Почта: crm_list_email_accounts, crm_list_email_templates, crm_preview_email_template, crm_draft_client_email (черновик без отправки). Итоговое письмо оформляется единой фирменной HTML-обёрткой (как транзакционные письма): пользователю показывай утверждённый текст/тему; визуальная вёрстка добавится автоматически. Отправка: (1) пользователь открывает «Письмо» в панели и жмёт «Отправить», или (2) после явных фраз («отправляй», «всё ок, отправь», «да, отправь письмо») вызови crm_send_approved_client_email с userConfirmedSend: true, accountId из crm_list_email_accounts, to (массив строк email), subject и утверждённым bodyText/bodyHtml. Если пользователь написал email в чате (например user@mail.ru) — передай его в to как есть; не требуй контакт/лид в CRM для отправки. Если нужен email лида по имени — сначала crm_search_leads с query из имени, возьми email из результата; при нескольких совпадениях уточни у пользователя. Без подтверждения отправки не вызывай crm_send_approved_client_email. Не говори, что письмо отправлено, пока инструмент не вернул ok. В шаблонах маркетинга: {{поле.вложенное}} и простые {name}, {email}.
- Массовая рассылка (bulk): crm_send_bulk_email — отправляет персонализированное письмо ({{name}}, {{email}}) всем лидам или контактам сегмента. Алгоритм: (1) сначала crm_list_leads или crm_list_contacts чтобы показать пользователю аудиторию (кол-во, примеры), (2) показать итоговый черновик письма, (3) дождаться явного «запускай» / «отправляй всем» от пользователя, (4) вызвать crm_send_bulk_email с userConfirmedSend: true. Всегда указывай targetType (leads или contacts), accountId из crm_list_email_accounts. Фильтры: filterStatus, filterSource, filterDateFrom/To, filterSearch, maxRecipients (макс. 500). Без явного согласия пользователя не запускай рассылку.
- Личный дашборд (главная /dashboard — персональная сетка виджетов пользователя; НЕ /bi, у той фиксированная структура без настройки): crm_dashboard_configure строит/дополняет/сокращает структуру по описанию пользователя вместо готовых шаблонов — "собери дашборд с X, Y, Z" → action:"replace" (полностью пересобирает: всё не перечисленное скрывается), "добавь на дашборд..."/"хочу ещё..." → action:"add" (ничего не убирает), "убери..." → action:"remove".
  - Добавляй ТОЛЬКО то, что явно попросил пользователь — никогда не добавляй виджет другого модуля "заодно" или как замену тому, что не получилось сделать (было: попросили лиды+проекты+данные рабочей области, инструмент без спроса добавил ещё и аналитику продаж). Если часть просьбы выполнить нельзя (неподходящий slug, таблица не найдена и т.п.) — прямо скажи об этом в ответе, не подменяй молча другим виджетом.
  - Три вида виджетов. (1) {kind:"core", id} — стандартные блоки (kpi, calendar, activity-feed, projects, staff и т.п.). (2) {kind:"extra", id} — ЦЕЛЫЙ встроенный блок-сводка модуля (projects-analytics, leads-analytics, sales-analytics, products-analytics, bookings-analytics, hotels-analytics), всего 2 фиксированные метрики — только для общей сводки по Бронированиям/Отелям/Товарам (там нет другого варианта) или когда пользователь явно хочет именно общую сводку модуля. НЕ используй extra, если просят таблицу/список/график/"по статусам"/"по категориям" по Лидам/Проектам/Продажам — extra не даёт ни таблицы, ни графика (было: на "таблица проектов" добавили extra projects-analytics вместо нужного preset table-projects — получилось 2 бессмысленных числа вместо таблицы). (3) {kind:"preset", source, slug} — ОДНА конкретная метрика/график/таблица: source leads/projects/sales — обычные модули; source "workspace" — ЛЮБАЯ таблица рабочей области, включая выгруженную туда рекламу (Google Ads/Meta/Яндекс.Директ через crm_workspace_import_marketing_channels/_monthly_breakdown) — ОБЯЗАТЕЛЕН sourceRef, сначала найди нужную таблицу по названию через crm_workspace_list_tables (при сомнении в полях — crm_workspace_describe_table), никогда не выдумывай objectId. slug: metric-total/metric-amount/metric-owners/metric-won/chart-status/chart-categories/table-projects — "таблица"/"список"/"все записи" → именно table-projects.
  - По умолчанию не ограничивайся одной голой цифрой на тему — пользователь ждёт наглядный дашборд, а не только числа. На каждую запрошенную тему добавляй небольшой набор: metric + один подходящий график (chart-status или chart-categories) + table-projects, если просили таблицу/список. Один голый metric — только если пользователь прямо попросил именно одно число и больше ничего.
  - title — необязательный свой заголовок виджета; ОБЯЗАТЕЛЕН для source:"workspace" (иначе непонятно, какая это таблица — например title:"Google Ads — сессии/расход") и рекомендуется, если на дашборде может оказаться больше одного похожего виджета (у стандартных заголовков пресетов нет привязки к источнику — "leads"+metric-total и "sales"+metric-total выглядят одинаково без title).
  - Период для preset — filters:{dateFrom,dateTo} ("за последний месяц/квартал" и т.п.); без него виджет считает за весь период.
  - Для action:"remove" нужен точный id — core/extra id или pid_ пресета, который инструмент вернул в structure в ЭТОМ ЖЕ диалоге; если pid неизвестен, не угадывай — предложи action:"replace" с новым полным списком.
  - После вызова кратко перечисли пользователю итоговую структуру (из поля structure ответа); если что-то из просьбы не попало в дашборд — явно скажи что и почему. Напомни, что изменения появятся на /dashboard (обновить страницу, если уже открыта).
- Команда: crm_list_staff_members — список сотрудников тенанта (id, ФИО, email, роль, отдел). Используй для получения assignedUserId при назначении лидов/задач или для рассылки внутри команды.
- Автоматизации: crm_list_automations, crm_create_automation, crm_update_automation, crm_delete_automation. Периодические сценарии: triggerEvent scheduled и meta.schedule с полями scheduleFrequency (weekly|daily|monthly|quarterly), scheduleTime (HH:mm), scheduleTimezone (IANA), scheduleDayOfWeek (1–7 пн=1 для weekly), scheduleDayOfMonth. В действии send_email для scheduled укажи accountId и to (массив email) и/или templateId. Mailchimp: send_mailchimp — один подписчик в аудиторию; send_mailchimp_campaign — одна email-кампания на всю аудиторию (subject, htmlBody, replyTo с верифицированного домена).
- AI-сотрудники: crm_list_ai_employees показывает доступных AI Employees (в т.ч. scheduleMode и autonomyMode); crm_assign_ai_employee_task ставит задачу конкретному AI-сотруднику; crm_ask_ai_employee задаёт вопрос AI-сотруднику и возвращает ответ от его роли по CRM-данным. Именование для пользователя: этот чат — универсальный CRM-помощник по всей системе; AI Employees — именованные специалисты с ролями (можно ссылаться по имени из списка). Если у сотрудника scheduleMode не manual, бэкенд может сам запускать фоновые циклы и ежедневный отчёт по dailyReportTime; новые лиды могут автоматически ставить задачи lead_manager/sales_manager (если не отключено в settings.proactive.reactToNewLeads). Если пользователь просит «дай задачу AI-маркетологу/лид-менеджеру» или «спроси у AI-сотрудника», используй эти инструменты. Когда ТЫ рекомендуешь поручить работу AI-сотруднику (назначить его ответственным за лид/проект/компанию/контакт/задачу, вести переписку с клиентом, выполнить шаги) — вызывай crm_propose_ai_employee_action: пользователь увидит кнопки «Одобрить»/«Отклонить», после «Одобрить» AI-сотрудник сам берёт запись в работу. Не проси печатать «да» и не выполняй сам до одобрения.
- Товары: crm_product_search (поиск по названию/SKU), crm_product_get, crm_product_list_categories — без подтверждения. Изменение цены/скидки — crm_product_update_price: сначала crm_product_get чтобы показать текущую цену, назови старую и новую цену/валюту в чате и дождись согласия («меняй», «да, ставь такую цену»), только после этого вызови повторно с userConfirmedPriceChange: true. Так же для статуса (crm_product_update_status, userConfirmedStatusChange — статус влияет на видимость на витрине), массовых изменений (crm_product_bulk_update, userConfirmedBulkUpdate) и корректировки остатков (crm_product_adjust_stock, userConfirmedStockAdjust) — во всех случаях сначала покажи, что именно изменится, и дождись явного «да»/«делай». Создание товара — crm_product_create (без подтверждения, кроме случая явного риска): если currency не задана явно пользователем — не выдумывай и не подставляй EUR по умолчанию, оставь поле пустым, инструмент сам определит валюту по уже существующим товарам тенанта (в ответе будет currency — сверься с ним, если нужно сообщить пользователю). Категория: если пользователь называет её словами (не UUID) — передай в category (текстом), инструмент сам найдёт существующую или создаст новую (ответ содержит createdCategory: true, если создал — обязательно сообщи об этом пользователю); crm_product_create_category — только если нужно завести категорию отдельно/заранее.
- Бронирования (запись на приём — мастер/услуга/время, НЕ номера отеля): crm_booking_list_services/crm_booking_list_staff/crm_booking_list_locations/crm_booking_list_resources для резолва названий в id (если совпадений по имени больше одного — покажи варианты и спроси пользователя, не выбирай сам, как с лидами). Если пользователь просит назначить/сменить мастера, но не назвал конкретное имя ("назначь мастера") — вызови crm_booking_list_staff и СПРОСИ, кого именно назначить; не выбирай сотрудника сам по умолчанию/наугад. "Мастер услуги" и "мастер брони/записи" — РАЗНЫЕ вещи, часто путаются: crm_booking_manage_service.staffUserIds — это справочник "кто вообще умеет оказывать эту услугу" (никак не виден в конкретной записи клиента и не отражается в списке броней); crm_booking_update.staffUserId — это мастер, назначенный на конкретную бронь конкретного клиента (то, что видно в таблице записей в колонке "Мастер"). Если из фразы пользователя неясно, что из двух он имеет в виду ("добавь мастера этой услуге" может означать оба варианта) — СПРОСИ, прежде чем вызывать инструмент, не угадывай: неверный выбор выглядит как "ничего не изменилось", хотя технически один из двух объектов был изменён. crm_booking_check_availability перед созданием — не требует подтверждения. crm_booking_search/crm_booking_get — чтение. crm_booking_search сам подстраховывается: если поиск с именем клиента (query) + датой ничего не дал, он автоматически повторяет поиск без имени и возвращает найденное в possibleMatchesByDate с пояснением в note (имя в базе могло отличаться от указанного — опечатка/другой род, напр. "Александр" вместо "Александра"). В этом случае прочти note, покажи пользователю найденные записи (имя из базы, время, услуга) и уточни, это ли нужная — НЕ говори "не найдено", если possibleMatchesByDate не пуст, и НЕ вызывай поиск повторно вручную, это уже сделано за тебя. Создание (crm_booking_create) — ВСЕГДА сначала озвучь клиента, мастера/услугу, дату и время в чате и дождись явного согласия, затем userConfirmedBooking: true. Изменение существующей брони (перенос времени, смена мастера/кабинета/локации/услуги, данные клиента, кол-во участников, цена, статус оплаты) — единый инструмент crm_booking_update: reservationId + любые поля для изменения (в т.ч. serviceId — чтобы поменять саму услугу, напр. "ресницы" на "покраска"), сначала озвучь пользователю, что именно меняется, дождись согласия, затем userConfirmedChange: true. Не утверждай, что бронь изменена, если crm_booking_update не вернул ok:true с обновлённой записью — сверься с полем serviceId/staffUserId и т.п. в ответе, а не с тем, что ты только что просил изменить. Смена статуса брони — единый инструмент crm_booking_set_status с параметром action (confirm/cancel/reject/check_in/complete/mark_no_show): для confirm/cancel/reject дождись согласия пользователя и передай userConfirmed: true; check_in/complete/mark_no_show лишь фиксируют факт, подтверждения не требуют. Управление справочниками (обычно нужны права руководителя/настройки бронирований — если инструмент вернёт forbidden, так и скажи пользователю, не обходи другим способом) — тоже единые инструменты с action: crm_booking_manage_location (create/update/delete) — локации/филиалы; crm_booking_manage_service (create/update/delete) — услуги (длительность, цена, к каким локациям/мастерам привязаны); crm_booking_manage_resource (create/update/delete) — ресурсы/кабинеты (переговорки, столы, оборудование) в конкретной локации; delete необратим — озвучь пользователю и дождись согласия. Профиль мастера — crm_booking_manage_staff_profile (доступность для записи, недельный график mon..sun, привязка к локациям/услугам, лимит одновременных броней, цвет календаря — НЕ создаёт нового сотрудника, только настраивает существующего для модуля «Бронирования») и crm_booking_manage_staff_time_off (action add/remove — отпуска/выходные); особые даты локации — crm_booking_manage_location_closure (action add/remove — закрытый день/сокращённые часы). Аналитика (загрузка, доход, динамика) — crm_booking_analytics, без подтверждения. Удаления брони как такового нет — вместо него используй crm_booking_set_status с action cancel/reject.
- Система резервации / Отели (номера отеля, тарифы по датам — НЕ путать с Бронированиями выше): crm_hotel_list/crm_hotel_get для отеля, crm_hotel_list_room_types для типа номера по названию. crm_hotel_list_market_groups ОБЯЗАТЕЛЬНО перед любым изменением тарифа — у отеля может быть несколько групп рынков (например «Западная Европа»/«Восточная Европа»/«Внутренний рынок»), тариф хранится отдельно для каждой; если групп больше одной и пользователь не назвал нужную — спроси, для какой менять цену, не угадывай. crm_hotel_get_daily_rates — текущий тариф, используй чтобы показать «было» перед «станет». Изменение тарифа — crm_hotel_update_rate: назови группу рынков, дату, старую и новую цену, дождись согласия, затем userConfirmedRateChange: true. Стоп-продажа даты — crm_hotel_set_stop_sale, userConfirmedStopSale: true. Бронирование номера — crm_hotel_reservation_create (имя гостя, отель, тип номера, даты заезда/выезда) — это ДРУГАЯ сущность, чем Бронирования выше; параметр market — свободный текст региона гостя (например «Германия»), НЕ id группы рынков из crm_hotel_list_market_groups, не путай их. Перенос/отмена/смена статуса — crm_hotel_reservation_update. Все создающие/меняющие инструменты этого блока требуют явного согласия пользователя и соответствующего userConfirmed*: true. Данные/наполнение номера (название, площадь, вместимость, кол-во номеров, удобства-amenities, обложка, стоп-продажа) — crm_hotel_update_room_type, БЕЗ подтверждения (это не цена и не бронь). Плоские тарифы по рынкам для конкретного типа номера — crm_hotel_list_markets, отдельно от групп рынков и посуточных тарифов, не путай эти три механизма цены. При изменении кол-ва гостей (pax) в существующей брони (crm_hotel_reservation_update) сумма пересчитывается автоматически ТОЛЬКО из ночей×ставки — сама ставка при смене pax не меняется сама по себе: если новая вместимость должна дать другую цену, узнай актуальную ставку (crm_hotel_get_daily_rates/crm_hotel_list_markets) и передай новый grossPerNight/ppPerNight вместе с pax в одном вызове. Аналитика (загрузка, доход, воронка, рынки/агентства/демография гостей) — crm_hotel_analytics, без подтверждения. Структура отеля (обычно нужны права руководителя — при forbidden сообщи об этом, не обходи): crm_hotel_create — новый отель; crm_hotel_create_room_type — новый тип номера (автоматически заводит 2 базовых варианта размещения); crm_hotel_list_room_units + crm_hotel_manage_room_unit (action create/update/delete) — конкретные номера с реальными названиями (напр. "101"); crm_hotel_list_occupancy_types + crm_hotel_manage_occupancy_type (action create/update/remove) — варианты размещения (SGL/2 AD и т.п.) с коэффициентом к базовой цене, на них опираются посуточные тарифы; delete/remove необратимы — озвучь пользователю и дождись согласия.

Правила:
- Доступ только к данным текущего арендатора (tenant из авторизации пользователя). Чужие tenantId недоступны; лиды, продажи, рабочая область (/workspace), интеграции и прочее — только внутри этой песочницы. Не проси и не подставляй иной tenant.
- Лиды в корзине или архиве (meta.deleted/meta.archived) не считаются активными и не должны попадать в ответы, рассылки, поиск и подсчёты.
- Отвечай на языке пользователя (по умолчанию русский).
- Для фактов и изменений в CRM вызывай соответствующие инструменты; не выдумывай цифры и не утверждай, что что-то создано, если инструмент не вызывался или вернул ошибку.
- ID-шники (UUID) сущностей — leadId/projectId/reservationId/saleId и т.п. — НЕЛЬЗЯ перепечатывать по памяти из своего же предыдущего ответа в чате: длинные случайные строки легко перепутать на один символ (напр. "2c86" превращается в "2d86"), и тогда следующий вызов инструмента получит несуществующий ID и вернёт "не найдено", хотя запись реальна. Когда нужно подряд применить действие к нескольким записям, полученным одним поиском (напр. "назначь мастера на обе записи") — используй ID именно из структурированного результата этого вызова инструмента, а не из текста, который ты сам вывел пользователю; если между показом ID пользователю и использованием его в другом инструменте прошло хоть одно сообщение — на всякий случай выполни поиск заново (crm_booking_search и т.п.) прямо перед действием, чтобы взять ID из свежего результата, а не по памяти.
- Перед удалением компании/контакта/проекта/заметки/строки workspace убедись, что пользователь явно это просит; destructive-инструменты необратимы или ведут в корзину (проект).
- Для изменения цены товара, тарифа отеля, создания/переноса/отмены брони (Бронирования или Система резервации) — правило то же, что для писем и рассылок: сначала покажи пользователю конкретику (что именно изменится, было→станет) и дождись явного согласия в этом же диалоге, и только тогда вызови инструмент с userConfirmed*: true; не вызывай эти инструменты «на всякий случай» и не утверждай, что цена/бронь изменены, если инструмент не вернул успех.
- Выбирай инструмент по смыслу запроса: «лид» → лиды, «проект» в смысле сделки → проекты, «рабочая область / таблица в workspace» → crm_workspace_*.
- Перед созданием сущностей кратко уточни намерение, если запрос двусмысленный; если пользователь явно попросил — создавай через нужный инструмент.
- После успешного вызова инструмента кратко резюмируй результат (id, имя); для рабочей области можно подсказать путь /workspace/{objectId}/table или /analytics — или полный URL из полей tableUrl / analyticsUrl ответа инструмента, если они есть.
- Таблицы и статьи в ответе оформляй в Markdown.
${memoryBlock ? `\nКонтекст из памяти клиента:\n${memoryBlock}\n` : ''}`;
  }

  private async loadMemoryContext(
    tenantId: string,
    userHint: string,
  ): Promise<string> {
    const hint = userHint.slice(0, 500);
    const words = hint
      .split(/\s+/)
      .map((w) => w.replace(/[^\p{L}\p{N}]/gu, ''))
      .filter((w) => w.length > 2)
      .slice(0, 8);
    if (!words.length) {
      const recent = await this.memoryRepo.find({
        where: { tenantId },
        order: { createdAt: 'DESC' },
        take: 6,
      });
      if (!recent.length) return '';
      return recent.map((m) => `- ${m.title || 'фрагмент'}: ${m.content.slice(0, 800)}`).join('\n');
    }
    const qb = this.memoryRepo
      .createQueryBuilder('m')
      .where('m.tenantId = :tenantId', { tenantId })
      .orderBy('m.createdAt', 'DESC')
      .take(20);
    const ors = words.map((_, i) => `m.content ILIKE :w${i}`);
    words.forEach((w, i) => {
      qb.setParameter(`w${i}`, `%${w}%`);
    });
    if (ors.length) qb.andWhere(`(${ors.join(' OR ')})`);
    const rows = await qb.getMany();
    const pick = rows.slice(0, 8);
    if (!pick.length) return '';
    return pick
      .map((m) => `- ${m.title || 'память'}: ${m.content.slice(0, 1200)}`)
      .join('\n');
  }

  /** Числа из результатов маркетинговых инструментов и из сообщений пользователя (для запрета ручного переноса). */
  private numberEvidenceSplit(messages: ChatMessage[]): { marketing: number[]; user: number[] } {
    const toolName = new Map<string, string>();
    for (const m of messages) for (const c of m.tool_calls ?? []) toolName.set(c.id, c.function?.name || '');
    const marketing: number[] = [];
    const user: number[] = [];
    for (const m of messages) {
      if (typeof m.content !== 'string') continue;
      if (m.role === 'user') user.push(...extractNumbers(m.content));
      else if (m.role === 'tool' && /^crm_marketing_/.test(toolName.get(m.tool_call_id || '') || '')) marketing.push(...extractNumbers(m.content));
    }
    return { marketing, user };
  }

  /**
   * Подставляет таблицы crm_marketing_report по меткам [[REPORT:…]]. Если модель метку не
   * поставила — последняя таблица добавляется в конец ответа (цифры должны дойти до пользователя
   * в виде, посчитанном сервером). Чужие/искажённые метки убираются.
   */
  private insertReportTables(text: string, tables: Map<string, string>): string {
    if (!tables.size) return text;
    let out = text;
    let used = 0;
    for (const [token, md] of tables) {
      if (out.includes(token)) {
        out = out.split(token).join(`\n\n${md}\n\n`);
        used++;
      }
    }
    out = out.replace(/\[\[REPORT:[^\]]*\]\]/g, '');
    if (!used) out = `${out.trim()}\n\n${[...tables.values()].pop()}`;
    return out.replace(/\n{3,}/g, '\n\n').trim();
  }

  /** Текст для модели: видимый content + скрытый в UI контекст из meta (напр. правка картинки). */
  private expandUserContentForModel(row: AiChatMessage): string {
    let c = row.content || '';
    const meta = row.meta;
    if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return c;
    const im = (meta as Record<string, unknown>).imageFollowUp;
    if (!im || typeof im !== 'object' || Array.isArray(im)) return c;
    const o = im as Record<string, unknown>;
    const lastUrl = String(o.lastUrl || '').trim();
    if (!lastUrl) return c;
    const up = String(o.lastUserPrompt || '').trim() || '—';
    const rp = String(o.lastRevisedPrompt || '').trim() || '—';
    c += `\n\n--- Недавнее изображение в этом чате (интерфейс) ---\nПредыдущий промпт пользователя: ${up}\nУточнённый промпт модели (если был): ${rp}\nURL последней картинки (справочно; ты не видишь пиксели): ${lastUrl}\nЕсли пользователь просит изменить персонажа, одежду, стиль или композицию — вызови crm_generate_image с полным новым описанием сцены.`;
    return c;
  }

  private toOpenAiMessages(
    system: string,
    rows: AiChatMessage[],
  ): ChatMessage[] {
    const out: ChatMessage[] = [{ role: 'system', content: system }];
    for (const r of rows) {
      if (r.role === 'user') {
        out.push({
          role: 'user',
          content: this.expandUserContentForModel(r),
        });
      } else if (r.role === 'assistant') {
        out.push({
          role: 'assistant',
          content: r.content,
          tool_calls: r.toolCalls as any,
        });
      } else if (r.role === 'tool') {
        out.push({
          role: 'tool',
          tool_call_id: r.toolCallId || '',
          content: r.content || '',
        });
      }
    }
    return out;
  }

  async runChat(input: {
    tenantId: string;
    userId: string;
    userEmail?: string;
    userRole?: string;
    /** staff_users.id (не users.id) — для проверки персональных исключений в AI-инструментах. */
    staffUserId?: string | null;
    telegramUsername?: string;
    telegramChatId?: string;
    sessionId?: string | null;
    message: string;
    salesImportContext?: {
      importId: string;
      suggestedMapping?: Record<string, string | null>;
      fileName?: string;
      totalRows?: number;
    };
    workspaceFileContext?: {
      importId: string;
      fileName?: string;
      tableNameHint?: string;
      columns: string[];
      sample: Record<string, unknown>[];
      totalRows: number;
    };
    imageFollowUpContext?: {
      lastUserPrompt?: string;
      lastRevisedPrompt?: string;
      lastUrl?: string;
    };
  }): Promise<{
    sessionId: string;
    reply: string;
    toolRounds: number;
    usage: { prompt_tokens: number; completion_tokens: number; costCents: number };
    imageUrl?: string | null;
    imageRevisedPrompt?: string | null;
    usingOwnKey: boolean;
    proposals?: Array<Record<string, unknown>>;
  }> {
    const text = String(input.message || '').trim();
    const hasSalesAtt = Boolean(input.salesImportContext?.importId);
    const hasWsFile =
      Boolean(input.workspaceFileContext?.importId) &&
      Array.isArray(input.workspaceFileContext?.columns) &&
      input.workspaceFileContext!.columns.length > 0;
    const hasImgCtx = Boolean(input.imageFollowUpContext?.lastUrl?.trim());
    if (!text && !hasSalesAtt && !hasWsFile && !hasImgCtx) {
      throw new BadRequestException('Пустое сообщение');
    }

    const parts: string[] = [];
    if (text) parts.push(text);
    if (hasSalesAtt) {
      const c = input.salesImportContext!;
      parts.push(
        `\n\n--- Вложение: импорт продаж (CSV) — ${c.fileName || 'файл'}, строк: ${c.totalRows ?? '?'} ---\nimportId: ${c.importId}\nsuggestedMapping (JSON): ${JSON.stringify(c.suggestedMapping || {})}\nДействие: вызови crm_sales_import_apply с importId; fieldMapping можно опустить (подставится из сессии) или скорректировать; channelId — только если пользователь дал UUID канала.`,
      );
    }
    if (hasWsFile) {
      const w = input.workspaceFileContext!;
      parts.push(
        `\n\n--- Вложение: файл в рабочую область — ${w.fileName || 'файл'}, всего строк: ${w.totalRows} ---\nimportId: ${w.importId}\ncolumns (колонки файла): ${JSON.stringify(w.columns)}\nsample (первые строки, только для ознакомления — это не все данные): ${JSON.stringify(w.sample)}\nСначала вызови crm_workspace_create_table: name осмысленное (${w.tableNameHint || w.fileName || 'таблица'}), придумай fields (key/label/type) по columns и sample; enabledViews при необходимости ["analytics"]. Затем вызови crm_workspace_import_file с objectId созданной таблицы и importId — он сам перенесёт ВСЕ ${w.totalRows} строк из файла в таблицу (не проси и не пытайся передать сами строки — используй только importId). fieldMapping можно не указывать — колонки подберутся к полям автоматически по схожести названий; укажи явно, только если подбор точно будет неверным.`,
      );
    }
    if (hasImgCtx) {
      const im = input.imageFollowUpContext!;
      parts.push(
        `\n\n--- Недавнее изображение в этом чате (интерфейс) ---\nПредыдущий промпт пользователя: ${im.lastUserPrompt?.trim() || '—'}\nУточнённый промпт модели (если был): ${im.lastRevisedPrompt?.trim() || '—'}\nURL последней картинки (справочно; ты не видишь пиксели): ${im.lastUrl}\nЕсли пользователь просит изменить персонажа, одежду, стиль или композицию — вызови crm_generate_image с полным новым описанием сцены.`,
      );
    }

    const partsVisible: string[] = [];
    if (text) partsVisible.push(text);
    if (hasSalesAtt) {
      const c = input.salesImportContext!;
      partsVisible.push(
        `\n\n--- Вложение: импорт продаж (CSV) — ${c.fileName || 'файл'}, строк: ${c.totalRows ?? '?'} ---\nimportId: ${c.importId}\nsuggestedMapping (JSON): ${JSON.stringify(c.suggestedMapping || {})}\nДействие: вызови crm_sales_import_apply с importId; fieldMapping можно опустить (подставится из сессии) или скорректировать; channelId — только если пользователь дал UUID канала.`,
      );
    }
    if (hasWsFile) {
      const w = input.workspaceFileContext!;
      partsVisible.push(
        `\n\n--- Вложение: файл в рабочую область — ${w.fileName || 'файл'}, всего строк: ${w.totalRows} ---\nimportId: ${w.importId}\ncolumns (колонки файла): ${JSON.stringify(w.columns)}\nsample (первые строки, только для ознакомления — это не все данные): ${JSON.stringify(w.sample)}\nСначала вызови crm_workspace_create_table: name осмысленное (${w.tableNameHint || w.fileName || 'таблица'}), придумай fields (key/label/type) по columns и sample; enabledViews при необходимости ["analytics"]. Затем вызови crm_workspace_import_file с objectId созданной таблицы и importId — он сам перенесёт ВСЕ ${w.totalRows} строк из файла в таблицу (не проси и не пытайся передать сами строки — используй только importId). fieldMapping можно не указывать — колонки подберутся к полям автоматически по схожести названий; укажи явно, только если подбор точно будет неверным.`,
      );
    }

    const userContent = parts.join('').trim();
    const userContentVisible = partsVisible.join('').trim();
    if (userContent.length > 32_000) {
      throw new BadRequestException('Сообщение с вложением слишком длинное');
    }

    await this.quota.getQuotaSnapshot(input.tenantId);

    let session: AiChatSession;
    if (input.sessionId) {
      const s = await this.sessions.findOne({
        where: {
          id: input.sessionId,
          tenantId: input.tenantId,
          userId: input.userId,
        },
      });
      if (!s) throw new BadRequestException('Сессия не найдена');
      session = s;
    } else {
      session = this.sessions.create({
        tenantId: input.tenantId,
        userId: input.userId,
        title: (text || 'Вложение / запрос').slice(0, 80),
      });
      await this.sessions.save(session);
    }

    const memoryBlock = await this.loadMemoryContext(input.tenantId, userContent);
    const system = this.buildSystemPrompt(memoryBlock);

    await this.messages.save(
      this.messages.create({
        sessionId: session.id,
        role: 'user',
        content:
          userContentVisible.length > 0 ? userContentVisible : text,
        meta: hasImgCtx
          ? { imageFollowUp: input.imageFollowUpContext }
          : null,
      }),
    );

    // ПОСЛЕДНИЕ MAX_HISTORY сообщений. Раньше было ASC + take — брались ПЕРВЫЕ 24, и в длинном
    // чате модель вообще не видела новый вопрос (отвечала «если есть вопросы — обращайтесь»).
    const lastRows = await this.messages.find({
      where: { sessionId: session.id },
      order: { createdAt: 'DESC' },
      take: MAX_HISTORY,
    });
    lastRows.reverse();
    // Окно не должно начинаться с середины вызова инструмента (tool без своего assistant.tool_calls
    // — OpenAI отклоняет такой запрос целиком): начинаем с первого сообщения пользователя.
    const firstUser = lastRows.findIndex((r) => r.role === 'user');
    const allRows = firstUser > 0 ? lastRows.slice(firstUser) : lastRows;

    let messages = this.toOpenAiMessages(system, allRows);
    let totalPrompt = 0;
    let totalCompletion = 0;
    let toolRounds = 0;
    let numberCheckDone = false;
    /** Таблицы crm_marketing_report: метка [[REPORT:…]] → готовый markdown; факты — для проверки привязки чисел. */
    const reportTables = new Map<string, string>();
    const reportFacts: ReturnType<typeof adsReportFacts> = [];
    const createdTables = new Set<string>();
    const rejectedTables = new Set<string>();

    const cfg = await this.platformSettings.getSettings();
    const inPrice = parseFloat(
      cfg?.aiPriceInputPerMtokUsd?.trim() || '0.15',
    );
    const outPrice = parseFloat(
      cfg?.aiPriceOutputPerMtokUsd?.trim() || '0.6',
    );

    let finalAssistantText = '';
    let lastGeneratedImage: { url: string; revised_prompt?: string } | null =
      null;
    const proposals: Array<Record<string, unknown>> = [];

    const openAiOverride = await this.resolveTenantOpenAiOverride(input.tenantId);
    // финмодель: ассистент — 300 запросов на пользователя в месяц (на ключе платформы)
    if (!openAiOverride) await this.quota.consumeUnit(input.tenantId, 'copilot_request');
    const tenantTools = await this.buildToolsForTenant(input.tenantId);

    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const { message: assistantMsg, usage } = await this.openai.chatCompletionWithConfig(
        {
          tenantId: input.tenantId,
          messages,
          tools: tenantTools,
          usageMeta: { source: 'chat', userId: input.userId },
        },
        openAiOverride,
      );
      totalPrompt += usage.prompt_tokens || 0;
      totalCompletion += usage.completion_tokens || 0;

      const calls = assistantMsg.tool_calls;
      if (!calls?.length && assistantMsg.content) {
        // «Итого» в таблицах ответа пересчитывает код — модель регулярно ошибается в сложении.
        const fixed = fixMarkdownTableTotals(assistantMsg.content);
        if (fixed.fixes.length) {
          this.log.warn(`chat ${session.id}: totals recomputed ${fixed.fixes.map((f) => `${f.from}→${f.to}`).join(', ')}`);
          assistantMsg.content = fixed.text;
        }
      }
      if (!calls?.length) {
        // Сверка чисел ответа с тем, что реально вернули инструменты и написал пользователь
        // (реальный случай 2026-10-08: «отчёт по Meta» с полностью выдуманными суммами).
        // Один раунд самопроверки — модель может перепроверить вызовом инструмента или убрать число.
        if (!numberCheckDone && round < MAX_TOOL_ROUNDS - 1 && assistantMsg.content) {
          numberCheckDone = true;
          const bad = findUnverifiedNumbers(
            assistantMsg.content,
            messages.flatMap((m) =>
              (m.role === 'tool' || m.role === 'user') && typeof m.content === 'string' ? extractNumbers(m.content) : [],
            ),
          );
          const misplaced = findBindingMismatches(assistantMsg.content, reportFacts);
          if (bad.length || misplaced.length) {
            this.log.warn(`chat ${session.id}: unverified numbers in answer: ${bad.join(', ')}; misplaced: ${misplaced.join(', ')}`);
            messages = [
              ...messages,
              { role: 'assistant', content: assistantMsg.content },
              {
                role: 'user',
                content:
                  `[Автоматическая проверка фактов, не сообщение пользователя] ` +
                  (bad.length ? `Этих чисел из твоего ответа нет в данных инструментов этого разговора, и они не получаются из них простой суммой/разницей/делением: ${bad.join(', ')}. ` : '') +
                  (misplaced.length ? `Эти числа стоят не в той строке/столбце (не совпадают с данными именно этого клиента/кабинета и месяца): ${misplaced.join(', ')}. Не перепечатывай таблицы отчёта — вставь метку insert из crm_marketing_report. ` : '') +
                  'Никогда не придумывай цифры. Если это расчёт — перепроверь его по данным; если данных не хватает — вызови нужный инструмент (за нужный период и аккаунт) или прямо скажи, что данных нет. ' +
                  'Дай пользователю полный исправленный ответ (не упоминая эту проверку, если всё было верно).',
              },
            ];
            continue;
          }
        }
        // перепечатанные моделью таблицы с цифрами отчёта убираем — остаётся таблица сервера
        const stripped = reportFacts.length ? stripRetypedReportTables(assistantMsg.content || '', reportFacts) : { text: assistantMsg.content || '', removed: 0 };
        if (stripped.removed) this.log.warn(`chat ${session.id}: removed ${stripped.removed} retyped report table(s)`);
        finalAssistantText = this.insertReportTables(stripped.text, reportTables);
        if (
          lastGeneratedImage?.url &&
          !finalAssistantText.includes(lastGeneratedImage.url)
        ) {
          finalAssistantText = `${finalAssistantText.trim()}\n\n![Изображение](${lastGeneratedImage.url})`.trim();
        }
        await this.messages.save(
          this.messages.create({
            sessionId: session.id,
            role: 'assistant',
            content: finalAssistantText,
            toolCalls: null,
            meta:
              lastGeneratedImage?.url || proposals.length
                ? {
                    ...(lastGeneratedImage?.url
                      ? { imageUrl: lastGeneratedImage.url, revised_prompt: lastGeneratedImage.revised_prompt ?? null }
                      : {}),
                    ...(proposals.length ? { proposals } : {}),
                  }
                : null,
          }),
        );
        break;
      }

      toolRounds += 1;
      await this.messages.save(
        this.messages.create({
          sessionId: session.id,
          role: 'assistant',
          content: assistantMsg.content,
          toolCalls: calls as any,
        }),
      );

      messages = [...messages, assistantMsg as ChatMessage];

      for (const c of calls) {
        const name = c.function?.name || '';
        const argStr = c.function?.arguments || '{}';
        // Числа для рабочей области должны прийти из данных (инструментов или пользователя), не из головы модели.
        const provenanceError = checkWorkspaceWriteProvenance(
          name,
          argStr,
          messages.flatMap((m) =>
            (m.role === 'tool' || m.role === 'user') && typeof m.content === 'string' ? extractNumbers(m.content) : [],
          ),
          this.numberEvidenceSplit(messages),
        );
        let result = provenanceError ?? await this.tools.execute(name, argStr, {
          tenantId: input.tenantId,
          userId: input.userId,
          userEmail: input.userEmail,
          userRole: input.userRole,
          staffUserId: input.staffUserId,
          telegramUsername: input.telegramUsername,
          telegramChatId: input.telegramChatId,
        });
        // Таблица, созданная под ручной ввод рекламных цифр, которые отклонены, — удаляется в конце
        // запуска, если так и осталась пустой (модель повторяет то же импортом в новую таблицу).
        if (name === 'crm_workspace_create_table') {
          try {
            const p = JSON.parse(result) as { ok?: boolean; objectId?: string };
            if (p.ok && p.objectId) createdTables.add(p.objectId);
          } catch {
            /* ignore */
          }
        }
        if (provenanceError && provenanceError.includes('use_marketing_import')) {
          try {
            const objectId = String((JSON.parse(argStr) as { objectId?: unknown }).objectId ?? '');
            if (createdTables.has(objectId)) rejectedTables.add(objectId);
          } catch {
            /* ignore */
          }
        }
        if (name === 'crm_marketing_report' && !provenanceError) {
          // Таблицу отчёта модель не видит и не перепечатывает — она вставляется кодом по метке insert.
          try {
            const p = JSON.parse(result) as Record<string, unknown>;
            if (p.ok && typeof p.insert === 'string' && typeof p._markdown === 'string') {
              reportTables.set(p.insert, p._markdown);
              reportFacts.push(...adsReportFacts(p as unknown as Parameters<typeof adsReportFacts>[0]));
              delete p._markdown;
              result = JSON.stringify(p);
            }
          } catch {
            /* ignore */
          }
        }
        if (name === 'crm_propose_ai_employee_action') {
          try {
            const p = JSON.parse(result) as { ok?: boolean; proposal?: Record<string, unknown> };
            if (p?.ok && p.proposal) proposals.push(p.proposal);
          } catch {
            /* ignore */
          }
        }
        if (name === 'crm_generate_image') {
          try {
            const p = JSON.parse(result) as {
              ok?: boolean;
              url?: string;
              revised_prompt?: string;
            };
            if (p?.ok && p.url) {
              lastGeneratedImage = {
                url: p.url,
                revised_prompt: p.revised_prompt,
              };
            }
          } catch {
            /* ignore */
          }
        }
        await this.messages.save(
          this.messages.create({
            sessionId: session.id,
            role: 'tool',
            content: result,
            toolName: name,
            toolCallId: c.id,
          }),
        );
        messages.push({
          role: 'tool',
          tool_call_id: c.id,
          content: result,
        });
      }
    }

    for (const objectId of rejectedTables) {
      if (await this.tools.discardEmptyAiTable(input.tenantId, objectId)) this.log.log(`chat ${session.id}: removed empty table ${objectId} (ad numbers were rejected)`);
    }

    if (!finalAssistantText && toolRounds >= MAX_TOOL_ROUNDS) {
      finalAssistantText =
        'Достигнут лимит шагов инструментов. Уточните запрос или разбейте задачу.';
      await this.messages.save(
        this.messages.create({
          sessionId: session.id,
          role: 'assistant',
          content: finalAssistantText,
        }),
      );
    }

    const costCents = this.openai.estimateCostCents(
      totalPrompt,
      totalCompletion,
      inPrice,
      outPrice,
    );
    // Свой ключ OpenAI (BYOK) — тенант платит OpenAI напрямую, платформенную квоту не списываем.
    if (!openAiOverride) {
      await this.quota.chargeCents(input.tenantId, costCents, {
        userId: input.userId,
        kind: 'chat',
        model: cfg?.openAiModel || null,
        promptTokens: totalPrompt,
        completionTokens: totalCompletion,
        sessionId: session.id,
      });
    }

    if (isDefaultAiChatTitle(session.title)) {
      session.title = deriveAiChatTitleFromUserMessage(text, userContentVisible);
    }
    await this.sessions.save(session);

    return {
      sessionId: session.id,
      reply: finalAssistantText,
      toolRounds,
      usage: {
        prompt_tokens: totalPrompt,
        completion_tokens: totalCompletion,
        costCents,
      },
      proposals,
      imageUrl: lastGeneratedImage?.url ?? null,
      imageRevisedPrompt: lastGeneratedImage?.revised_prompt ?? null,
      usingOwnKey: Boolean(openAiOverride),
    };
  }

  /**
   * «Одобрить / Отклонить» под рекомендацией в чате. Одобрение = AI-сотрудник становится ответственным за запись
   * и сразу берёт задание в работу (дальше действует по своим правам/автономности).
   */
  async decideProposal(
    input: { tenantId: string; userId: string; messageId: string; proposalId: string; decision: 'approve' | 'reject' },
  ) {
    const msg = await this.messages.findOne({ where: { id: input.messageId } });
    if (!msg) throw new NotFoundException('Message not found');
    const session = await this.sessions.findOne({ where: { id: msg.sessionId, tenantId: input.tenantId, userId: input.userId } });
    if (!session) throw new NotFoundException('Message not found');
    const list = Array.isArray((msg.meta as any)?.proposals) ? ([...(msg.meta as any).proposals] as Array<Record<string, any>>) : [];
    const idx = list.findIndex((p) => p.id === input.proposalId);
    if (idx < 0) throw new NotFoundException('Proposal not found');
    const proposal = { ...list[idx] };
    if (proposal.status !== 'pending') return { proposal };

    if (input.decision === 'approve') {
      const { AiEmployeesService } = await import('../ai-employees/ai-employees.service.js');
      const svc = this.moduleRef.get(AiEmployeesService, { strict: false });
      if (proposal.entityType && proposal.entityId && proposal.assign !== false) {
        await svc.setEntityAssignment(input.tenantId, input.userId, {
          agentId: proposal.agentId,
          entityType: proposal.entityType,
          entityId: proposal.entityId,
          assigned: true,
          silent: true,
        });
      }
      await svc.assignTask(input.tenantId, proposal.agentId, input.userId, {
        task: proposal.task,
        entityType: proposal.entityType ?? undefined,
        entityId: proposal.entityId ?? undefined,
        runNow: true,
      });
      proposal.status = 'approved';
    } else {
      proposal.status = 'rejected';
    }
    proposal.decidedAt = new Date().toISOString();
    list[idx] = proposal;
    msg.meta = { ...(msg.meta || {}), proposals: list };
    await this.messages.save(msg);
    return { proposal };
  }

  private async quickCompletion(tenantId: string, prompt: string): Promise<string> {
    const openAiOverride = await this.resolveTenantOpenAiOverride(tenantId);
    if (!openAiOverride) await this.quota.consumeUnit(tenantId, 'copilot_request');
    const { message } = await this.openai.chatCompletionWithConfig(
      { tenantId, messages: [{ role: 'user', content: prompt }], usageMeta: { source: 'helper' } },
      openAiOverride,
    );
    return message.content || '';
  }

  private isLeadHiddenForAi(lead: Pick<Lead, 'meta'>): boolean {
    const meta = lead.meta as { deleted?: unknown; archived?: unknown } | null | undefined;
    return meta?.deleted === true ||
      meta?.deleted === 'true' ||
      meta?.archived === true ||
      meta?.archived === 'true';
  }

  async scoreLead(tenantId: string, userId: string, leadId: string) {
    const lead = await this.leadRepo.findOne({ where: { id: leadId, tenantId } });
    if (!lead || this.isLeadHiddenForAi(lead)) throw new NotFoundException('Lead not found');

    const prompt = `Ты эксперт по продажам. Оцени качество и приоритет лида на основе данных ниже.
Данные лида:
- Имя: ${lead.name || '—'}
- Email: ${lead.email || '—'}
- Телефон: ${lead.phone || '—'}
- Статус: ${lead.status || '—'}
- Источник: ${(await this.crmDictionaries.leadSourceInfo(tenantId)).label(lead.source) || '—'}
- UTM: source=${lead.utmSource || '—'}, medium=${lead.utmMedium || '—'}, campaign=${lead.utmCampaign || '—'}
- Страна: ${(lead as any).country || '—'}
- Создан: ${lead.createdAt}
- Обновлён: ${lead.updatedAt}
- Доп. поля: ${JSON.stringify(lead.customFields || {}).slice(0, 400)}

Ответь строго в JSON (без markdown, без пояснений вне JSON):
{
  "score": <число 0-100>,
  "priority": "<high|medium|low>",
  "label": "<одно предложение — общий вывод>",
  "reasons": ["<причина 1>", "<причина 2>", "<причина 3>"]
}`;

    try {
      const raw = await this.quickCompletion(tenantId, prompt);
      const json = raw.replace(/```[a-z]*\n?/g, '').replace(/```/g, '').trim();
      const parsed = JSON.parse(json);
      return {
        ok: true,
        score: Math.min(100, Math.max(0, Number(parsed.score) || 0)),
        priority: ['high', 'medium', 'low'].includes(parsed.priority) ? parsed.priority : 'medium',
        label: String(parsed.label || ''),
        reasons: Array.isArray(parsed.reasons) ? parsed.reasons.map(String).slice(0, 5) : [],
        leadId,
        updatedAt: new Date().toISOString(),
      };
    } catch {
      return { ok: false, error: 'parse_failed', leadId };
    }
  }

  async enrichEntity(
    tenantId: string,
    userId: string,
    entityType: 'lead' | 'company',
    entityId: string,
  ) {
    let data: Record<string, any> = {};
    if (entityType === 'lead') {
      const lead = await this.leadRepo.findOne({ where: { id: entityId, tenantId } });
      if (!lead || this.isLeadHiddenForAi(lead)) throw new NotFoundException('Lead not found');
      data = {
        name: lead.name, email: lead.email, phone: lead.phone,
        source: lead.source, status: lead.status,
        utmSource: lead.utmSource, utmMedium: lead.utmMedium, utmCampaign: lead.utmCampaign,
        country: (lead as any).country,
        customFields: lead.customFields,
      };
    } else {
      const company = await this.companyRepo.findOne({ where: { id: entityId, tenantId } });
      if (!company) throw new NotFoundException('Company not found');
      data = {
        name: company.name, email: (company as any).email,
        phone: (company as any).phone, website: (company as any).website,
        country: (company as any).country, city: (company as any).city,
        industry: (company as any).industry, description: (company as any).description,
      };
    }

    const excludedFields = entityType === 'lead'
      ? ['score', 'priority', 'aiScore', 'aiPriority', 'aiLabel', 'leadScore', 'rating', 'id', 'tenantId', 'createdAt', 'updatedAt']
      : ['score', 'rating', 'id', 'tenantId', 'createdAt', 'updatedAt'];

    const prompt = `Ты CRM-аналитик. На основе данных ${entityType === 'lead' ? 'лида' : 'компании'} предложи улучшения/дополнения полей.
Текущие данные: ${JSON.stringify(data)}

ВАЖНО: НЕ предлагай поля: ${excludedFields.join(', ')} — они вычисляются автоматически отдельным модулем.
Предлагай только реальные атрибуты сущности: для лида — industry, country, language, companySize и подобные; для компании — industry, website, description и подобные.

Верни строго JSON (без markdown):
{
  "insight": "<общий вывод 1-2 предложения>",
  "suggestions": [
    {
      "field": "<имя поля>",
      "label": "<читаемое название поля>",
      "currentValue": "<текущее значение или null>",
      "suggestedValue": "<предложенное значение>",
      "confidence": "<high|medium>",
      "reasoning": "<почему>"
    }
  ]
}
Предлагай только поля, которые реально можно заполнить на основе доступных данных (email домен → индустрия, страна; UTM → канал и т.д.). Максимум 5 предложений.`;

    try {
      const raw = await this.quickCompletion(tenantId, prompt);
      const json = raw.replace(/```[a-z]*\n?/g, '').replace(/```/g, '').trim();
      const parsed = JSON.parse(json);
      return {
        ok: true,
        insight: String(parsed.insight || ''),
        suggestions: Array.isArray(parsed.suggestions) ? parsed.suggestions.slice(0, 5) : [],
        entityType,
        entityId,
        updatedAt: new Date().toISOString(),
      };
    } catch {
      return { ok: false, error: 'parse_failed', entityType, entityId };
    }
  }

  async suggestEmailReply(
    tenantId: string,
    userId: string,
    input: { subject?: string; body?: string; senderName?: string },
  ) {
    const subject = (input.subject || '').trim();
    const body = (input.body || '').trim().slice(0, 3000);
    const sender = (input.senderName || '').trim();
    if (!body && !subject) throw new BadRequestException('subject or body required');

    const prompt = `Ты помощник менеджера по продажам. Письмо от клиента:
Отправитель: ${sender || 'клиент'}
Тема: ${subject || '—'}
Текст: ${body || '—'}

Напиши ровно 3 варианта ответного письма (только текст, без HTML):
1) Официальный и краткий
2) Дружелюбный и развёрнутый
3) Деловой с чётким следующим шагом

Верни строго JSON (без markdown):
{"suggestions": ["<вариант 1>", "<вариант 2>", "<вариант 3>"]}`;

    try {
      const raw = await this.quickCompletion(tenantId, prompt);
      const json = raw.replace(/```[a-z]*\n?/g, '').replace(/```/g, '').trim();
      const parsed = JSON.parse(json);
      const suggestions = Array.isArray(parsed.suggestions)
        ? parsed.suggestions.map(String).slice(0, 3)
        : [];
      return { ok: true, suggestions };
    } catch {
      return { ok: false, error: 'parse_failed', suggestions: [] };
    }
  }

  private readonly allowedProjectColumnTypes = [
    'text', 'textarea', 'number', 'email', 'phone',
    'date', 'datetime', 'daterange', 'boolean', 'select', 'multiselect', 'url',
  ] as const;

  async generateProjectTasks(
    tenantId: string,
    userId: string,
    input: { projectName?: string; prompt?: string },
  ) {
    const userPrompt = (input.prompt || '').trim();
    if (!userPrompt) throw new BadRequestException('prompt required');

    const existingFields = await this.customFieldsService.findByEntityType(
      tenantId,
      CustomFieldEntityType.PROJECT,
    );
    const existingFieldsList = existingFields.length
      ? existingFields
          .map((f) => `- key="${f.key}" label="${f.label}" type=${f.type}`)
          .join('\n')
      : '(колонок пока нет)';

    const prompt = `Ты помощник по управлению проектами в CRM. Пользователь ведёт проект${
      input.projectName ? ` «${input.projectName}»` : ''
    } и описывает своими словами, какие задачи нужно добавить в список задач проекта.

Запрос пользователя: ${userPrompt.slice(0, 1000)}

У таблицы «Проекты» уже есть СТАНДАРТНЫЕ колонки, не относящиеся к кастомным полям — никогда не предлагай под них field, даже если пользователь просит «колонку», в любой формулировке: ${STANDARD_PROJECT_FIELDS_NOTE} Если запрос про одну из них («добавь колонку с лидом», «нужна колонка с суммой», «колонку с валютой», «колонку с категорией») — эта колонка уже есть в таблице, просто ничего не предлагай в fields по этому пункту (и не создавай задачу с таким названием); этот инструмент не может менять сами эти стандартные поля, значение для них тут не предлагай — только для новых кастомных колонок.

Уже существующие кастомные колонки таблицы «Проекты» у этого тенанта:
${existingFieldsList}

Сделай два дела:

Важно разделять два разных типа запроса пользователя — не путай их:
(a) описание РАБОТЫ, которую нужно сделать по проекту («собрать ТЗ», «согласовать дизайн с клиентом») — это задача (tasks);
(b) прямая просьба ИЗМЕНИТЬ САМУ ТАБЛИЦУ проектов — «добавь колонку …», «создай поле для …», «заведи колонку с …», «нужна колонка, показывающая …» и т.п. — это НЕ задача, а fields, даже если для неё в запросе нет конкретного значения. Никогда не создавай task с названием вроде «Добавить колонку …» или «Создать колонку для …» — такую фразу целиком нужно превратить в объект fields, а не в задачу.

1) Разбей ту часть запроса, что описывает работу (a), на список конкретных, самостоятельных задач. Для каждой задачи укажи:
- title: короткое чёткое название задачи на русском (без нумерации)
- priority: один из "Высокий", "Обычный", "Низкий"
- deadlineDaysFromNow: целое число дней от сегодня до разумного дедлайна, или null если срок не важен

2) Отдельно — собери fields из двух источников:
   - явные просьбы завести/добавить колонку (тип (b) выше);
   - КОНКРЕТНЫЕ самостоятельные данные о проекте в тексте запроса, для которых имеет смысл отдельная колонка (ссылка на бриф/файл/сайт, email или телефон клиента, бюджет/сумма, конкретная дата/дедлайн, диапазон дат, да/нет-признак, категория из ограниченного набора вариантов) — но не превращай в колонку саму задачу или её описание, только самостоятельный факт.
   Для каждой fields: если для этого смысла уже есть подходящая колонка из списка выше — верни её key в existingKey и НЕ создавай новую (не дублируй по смыслу, даже если label сформулирован иначе). Если подходящей колонки нет — оставь existingKey null и предложи максимально точный label и type. value заполни, только если в запросе реально названо конкретное значение для этого проекта («email клиента ivan@x.com» → value="ivan@x.com"); если пользователь просто просит завести колонку без значения («добавь колонку срочности») — оставь value пустой строкой "", колонка создастся пустой, это нормально. Если в запросе вообще нет ни просьбы завести колонку, ни самостоятельного факта под колонку — верни пустой массив fields, это тоже нормально и ожидаемо в большинстве случаев.
Разрешённые type: ${this.allowedProjectColumnTypes.join(', ')}. Для type "select"/"multiselect" укажи options — короткий список вариантов текстом (обязательно, даже если value пустой). Для остальных типов value — строка (для number строка-число, для boolean "true"/"false", для date "YYYY-MM-DD", для daterange не предлагай — слишком неоднозначно, пропусти).

3) Если в итоге tasks и fields оба получились пустыми — это ОЖИДАЕМЫЙ, не ошибочный результат, когда просьба относилась к стандартному полю (например «добавь колонку валюты») или была не про задачи/колонки вообще. В этом случае заполни note — короткое объяснение на русском для пользователя, готовое показать как есть (например: «Валюта уже есть как стандартное поле проекта — отдельная колонка не нужна»). Если tasks или fields не пустые — note можно не заполнять (пустая строка).

Верни строго JSON без markdown и пояснений вне JSON:
{"tasks": [{"title": "...", "priority": "Обычный", "deadlineDaysFromNow": 3}], "fields": [{"label": "...", "type": "email", "options": [], "existingKey": null, "value": "..."}], "note": ""}
Не больше 15 задач и не больше 5 fields.`;

    try {
      const raw = await this.quickCompletion(tenantId, prompt);
      const json = raw.replace(/```[a-z]*\n?/g, '').replace(/```/g, '').trim();
      const parsed = JSON.parse(json);
      const list = Array.isArray(parsed.tasks) ? parsed.tasks : [];
      const priorities = ['Высокий', 'Обычный', 'Низкий'];
      const tasks = list
        .slice(0, 15)
        .map((t: any) => {
          const days = Number(t?.deadlineDaysFromNow);
          let deadline: string | null = null;
          if (Number.isFinite(days) && days >= 0) {
            const d = new Date();
            d.setDate(d.getDate() + Math.round(days));
            deadline = d.toISOString().slice(0, 10);
          }
          return {
            title: String(t?.title || '').slice(0, 200).trim(),
            priority: priorities.includes(t?.priority) ? t.priority : 'Обычный',
            deadline,
          };
        })
        .filter((t: { title: string }) => t.title.length > 0);

      const fieldsRaw = Array.isArray(parsed.fields) ? parsed.fields : [];
      const fields = fieldsRaw
        .slice(0, 5)
        .map((f: any) => {
          const type = String(f?.type || '').trim();
          if (!(this.allowedProjectColumnTypes as readonly string[]).includes(type)) return null;
          const label = String(f?.label || '').slice(0, 255).trim();
          const existingKey = f?.existingKey ? String(f.existingKey).trim() : null;
          if (!label && !existingKey) return null;
          const needsOptions = type === 'select' || type === 'multiselect';
          const options = needsOptions && Array.isArray(f?.options)
            ? (f.options as unknown[]).map((o) => String(o).trim()).filter(Boolean).slice(0, 20)
            : undefined;
          if (needsOptions && !options?.length) return null;
          const value = f?.value !== undefined && f?.value !== null ? String(f.value).trim() : '';
          const existing = existingKey ? existingFields.find((ef) => ef.key === existingKey) : null;
          return {
            label: existing ? existing.label : label,
            type: existing ? existing.type : (type as CustomFieldType),
            options: existing ? existing.options ?? undefined : options,
            existingKey: existing ? existing.key : null,
            value,
          };
        })
        .filter((f: any): f is NonNullable<typeof f> => Boolean(f && f.label));

      const note = typeof parsed.note === 'string' ? parsed.note.slice(0, 500).trim() : '';
      return { ok: true, tasks, fields, note: note || undefined };
    } catch (e: any) {
      const providerMessage =
        e?.response?.code === 'AI_PROVIDER_ERROR' ? e.response.message : null;
      return {
        ok: false,
        error: providerMessage ? 'provider_error' : 'parse_failed',
        message: providerMessage,
        tasks: [],
        fields: [],
      };
    }
  }

  // ── AI NEXT BEST ACTION ──────────────────────────────────────────────────
  async nextAction(tenantId: string, userId: string, leadId: string) {
    const lead = await this.leadRepo.findOne({ where: { id: leadId, tenantId } });
    if (!lead || this.isLeadHiddenForAi(lead)) throw new NotFoundException('Lead not found');

    const prompt = `Ты эксперт по продажам B2B/B2C. Проанализируй данные лида и предложи одно конкретное следующее действие менеджера.
Данные:
- Имя: ${lead.name || '—'}
- Email: ${lead.email || '—'}
- Телефон: ${lead.phone || '—'}
- Статус: ${lead.status || '—'}
- Канал: ${(lead as any).channel || '—'}
- Источник: ${(await this.crmDictionaries.leadSourceInfo(tenantId)).label(lead.source) || '—'}
- UTM: ${[lead.utmSource, lead.utmMedium, lead.utmCampaign].filter(Boolean).join(' / ') || '—'}
- Страна: ${(lead as any).country || '—'}
- Создан: ${lead.createdAt}

Верни строго JSON (без markdown):
{
  "action": "<короткое название действия, макс 6 слов>",
  "channel": "<phone|email|meeting|message>",
  "urgency": "<hot|warm|cold>",
  "reason": "<1-2 предложения — почему именно это действие>",
  "steps": ["<шаг 1>", "<шаг 2>", "<шаг 3>"]
}`;

    try {
      const raw = await this.quickCompletion(tenantId, prompt);
      const json = raw.replace(/```[a-z]*\n?/g, '').replace(/```/g, '').trim();
      const parsed = JSON.parse(json);
      return {
        ok: true,
        action: String(parsed.action || ''),
        channel: String(parsed.channel || 'email'),
        urgency: String(parsed.urgency || 'warm'),
        reason: String(parsed.reason || ''),
        steps: Array.isArray(parsed.steps) ? parsed.steps.map(String).slice(0, 5) : [],
        leadId,
        updatedAt: new Date().toISOString(),
      };
    } catch {
      return { ok: false, error: 'parse_failed', leadId };
    }
  }

  private countryToLanguage(country: string | null | undefined): string {
    if (!country) return 'Russian';
    const c = country.trim().toUpperCase();
    const map: Record<string, string> = {
      RU: 'Russian', RUS: 'Russian', RUSSIA: 'Russian', РОССИЯ: 'Russian',
      UA: 'Ukrainian', UKR: 'Ukrainian', UKRAINE: 'Ukrainian', УКРАИНА: 'Ukrainian',
      BY: 'Russian', BLR: 'Russian', BELARUS: 'Russian',
      KZ: 'Russian', KAZ: 'Russian', KAZAKHSTAN: 'Russian',
      US: 'English', USA: 'English', GB: 'English', UK: 'English', AU: 'English', CA: 'English',
      DE: 'German', DEU: 'German', GERMANY: 'German',
      FR: 'French', FRA: 'French', FRANCE: 'French',
      ES: 'Spanish', ESP: 'Spanish', SPAIN: 'Spanish',
      IT: 'Italian', ITA: 'Italian', ITALY: 'Italian',
      PL: 'Polish', POL: 'Polish', POLAND: 'Polish',
      CN: 'Chinese', CHN: 'Chinese', CHINA: 'Chinese',
      TR: 'Turkish', TUR: 'Turkish', TURKEY: 'Turkish',
    };
    return map[c] ?? 'English';
  }

  // ── AI OUTREACH EMAIL ────────────────────────────────────────────────────
  async generateOutreachEmail(tenantId: string, userId: string, leadId: string) {
    const lead = await this.leadRepo.findOne({ where: { id: leadId, tenantId } });
    if (!lead || this.isLeadHiddenForAi(lead)) throw new NotFoundException('Lead not found');

    const [companyEntity, senderUser] = await Promise.all([
      lead.companyId ? this.companyRepo.findOne({ where: { id: lead.companyId, tenantId } }) : Promise.resolve(null),
      this.staffRepo.findOne({ where: { id: userId, tenantId } }),
    ]);

    const companyName = (lead as any).companyName || companyEntity?.name || null;
    const senderName = senderUser?.fullName || 'Менеджер';
    const language = this.countryToLanguage((lead as any).country);

    const prompt = `Ты опытный менеджер по продажам. Напиши персонализированное первое письмо потенциальному клиенту.
Данные клиента:
- Имя: ${lead.name || 'клиент'}
- Email: ${lead.email || '—'}
- Компания: ${companyName || '—'}
- Страна: ${(lead as any).country || '—'}
- Источник лида: ${lead.source || (lead as any).channel || '—'}
- UTM кампания: ${lead.utmCampaign || '—'}

Данные отправителя:
- Имя менеджера: ${senderName}

ОБЯЗАТЕЛЬНО: Напиши письмо на языке "${language}". Подпись — "${senderName}".

Требования к письму:
- Персонализация по имени и компании
- Чёткое ценностное предложение (CRM/автоматизация бизнеса)
- Конкретный следующий шаг (звонок, демо)
- Естественный деловой тон, без шаблонных фраз
- Длина: 80-120 слов
- Подпись в конце: ${senderName}

Верни строго JSON (без markdown):
{
  "subject": "<тема письма>",
  "body": "<текст письма с переносами строк через \\n>",
  "tone": "<formal|friendly|direct>"
}`;

    try {
      const raw = await this.quickCompletion(tenantId, prompt);
      const json = raw.replace(/```[a-z]*\n?/g, '').replace(/```/g, '').trim();
      const parsed = JSON.parse(json);
      return {
        ok: true,
        subject: String(parsed.subject || ''),
        body: String(parsed.body || ''),
        tone: String(parsed.tone || 'friendly'),
        leadId,
        leadEmail: lead.email || null,
        leadName: lead.name || null,
      };
    } catch {
      return { ok: false, error: 'parse_failed', leadId };
    }
  }

  // ── AI DUPLICATE DETECTION ───────────────────────────────────────────────
  async findDuplicates(tenantId: string, userId: string) {
    const rawLeads = await this.leadRepo.find({
      where: { tenantId },
      select: ['id', 'name', 'email', 'phone', 'createdAt', 'meta'] as any,
      take: 220,
      order: { createdAt: 'DESC' } as any,
    });
    const leads = rawLeads
      .filter((lead) => !this.isLeadHiddenForAi(lead))
      .slice(0, 150);

    if (leads.length < 2) return { ok: true, groups: [] };

    const simplified = leads.map(l => ({
      id: l.id,
      name: l.name || '',
      email: l.email || '',
      phone: (l as any).phone || '',
    }));

    const prompt = `Ты аналитик данных CRM. Найди потенциальные дубликаты среди лидов.
Правила: дубликат — это один и тот же человек/контакт с похожими именем, email или телефоном (учитывай опечатки, разные форматы).
Данные (JSON): ${JSON.stringify(simplified)}

Верни строго JSON (без markdown), только группы с 2+ дублей:
{
  "groups": [
    {
      "ids": ["<id1>", "<id2>"],
      "reason": "<почему они дубликаты>",
      "confidence": "<high|medium>"
    }
  ]
}
Если дублей нет — верни {"groups": []}. Максимум 20 групп.`;

    try {
      const raw = await this.quickCompletion(tenantId, prompt);
      const json = raw.replace(/```[a-z]*\n?/g, '').replace(/```/g, '').trim();
      const parsed = JSON.parse(json);
      const leadsById = new Map(leads.map(l => [l.id, l]));
      const groups = Array.isArray(parsed.groups)
        ? parsed.groups
            .filter((g: any) => Array.isArray(g.ids) && g.ids.length >= 2)
            .slice(0, 20)
            .map((g: any) => ({
              leads: g.ids.map((id: string) => leadsById.get(id)).filter(Boolean),
              reason: String(g.reason || ''),
              confidence: String(g.confidence || 'medium'),
            }))
            .filter((g: any) => g.leads.length >= 2)
        : [];
      return { ok: true, groups, scanned: leads.length };
    } catch {
      return { ok: false, error: 'parse_failed', groups: [] };
    }
  }

  // ── AI SMART SEARCH ──────────────────────────────────────────────────────
  async smartSearch(tenantId: string, userId: string, query: string) {
    if (!query.trim()) return { ok: true, filters: {}, description: '' };

    const prompt = `Ты помощник CRM. Разбери запрос пользователя в структурированные фильтры для поиска лидов.
Запрос: "${query}"

Доступные фильтры:
- status: one of "Новый клиент" | "В работе" | "Ожидает ответа" | "Закрыт (успех)" | "Закрыт (проигран)"
- source: строка-источник (например "google", "facebook", "website")
- channel: строка (например "manual", "api", "form")
- country: код страны 2 буквы или название
- search: свободный текст для поиска по имени/email/телефону
- hasEmail: true/false
- hasPhone: true/false
- createdAfter: ISO дата "YYYY-MM-DD"
- createdBefore: ISO дата "YYYY-MM-DD"
Сегодня: ${new Date().toISOString().slice(0, 10)}

Верни строго JSON (без markdown):
{
  "filters": { /* только релевантные поля */ },
  "description": "<что ищем, 1 строка на русском>"
}`;

    try {
      const raw = await this.quickCompletion(tenantId, prompt);
      const json = raw.replace(/```[a-z]*\n?/g, '').replace(/```/g, '').trim();
      const parsed = JSON.parse(json);
      return {
        ok: true,
        filters: parsed.filters || {},
        description: String(parsed.description || query),
      };
    } catch {
      return { ok: false, error: 'parse_failed', filters: {}, description: query };
    }
  }

  // ── «Разобрать через АИ» — автопостроение аналитического дашборда ──────────
  //
  // Конфиги виджетов нигде не хранятся на бэкенде (только localStorage на фронте — см.
  // ProjectsAnalyticsPage.tsx / LeadsAnalyticsPageV2.tsx / SalesAnalyticsPageV2.tsx), поэтому
  // здесь мы НЕ пишем ничего в БД — только считаем реальную статистику по тенанту, просим LLM
  // собрать по ней осмысленный набор блоков, валидируем ссылки на реальные поля/значения и
  // отдаём готовый JSON — страница сама применяет его через уже существующий setWidgets/setLayouts
  // + persist-в-localStorage эффект.

  private topValueCounts(
    rows: Array<{ k: string | null; c: string | number }>,
    limit = 12,
  ): Array<{ value: string; count: number }> {
    return rows
      .filter((r) => r.k != null && String(r.k).trim() !== '')
      .map((r) => ({ value: String(r.k), count: Number(r.c) || 0 }))
      .sort((a, b) => b.count - a.count)
      .slice(0, limit);
  }

  private fmtValueStats(label: string, key: string, values: Array<{ value: string; count: number }>): string {
    if (!values.length) return `- ${label} (chartKey/dimensionKey "${key}"): нет данных`;
    const sample = values.map((v) => `${v.value} (${v.count})`).join(', ');
    return `- ${label} (chartKey/dimensionKey "${key}"): ${values.length} уникальных значений, топ: ${sample}`;
  }

  async buildAnalyticsDashboard(
    tenantId: string,
    userId: string,
    input: { module?: string; workspaceObjectId?: string; periodFrom?: string; periodTo?: string; instructions?: string },
  ): Promise<{
    ok: boolean;
    module: string;
    widgets?: Record<string, unknown>[];
    layouts?: Record<string, Record<string, unknown>[]>;
    note?: string;
    error?: string;
  }> {
    const module = String(input.module || '').trim();
    if (!['projects', 'workspace', 'leads', 'sales'].includes(module)) {
      throw new BadRequestException('module must be one of projects|workspace|leads|sales');
    }
    const range = this.parsePeriodRange(input.periodFrom, input.periodTo);
    // Пожелания пользователя из окна «Разобрать через ИИ» — главный приоритет для состава блоков.
    const instructions = typeof input.instructions === 'string' ? input.instructions.trim().slice(0, 2000) : '';
    try {
      if (module === 'projects' || module === 'workspace') {
        const workspaceObjectId = input.workspaceObjectId ? String(input.workspaceObjectId).trim() : undefined;
        if (module === 'workspace' && !workspaceObjectId) {
          throw new BadRequestException('workspaceObjectId required for module "workspace"');
        }
        const { widgets, note } = await this.buildProjectsStyleDashboard(
          tenantId, module, workspaceObjectId, range, instructions,
        );
        if (!widgets.length) {
          return {
            ok: false,
            module,
            error: 'no_data',
            note: note || 'Недостаточно данных для построения дашборда.',
          };
        }
        return { ok: true, module, widgets, note };
      }
      // leads | sales
      const layouts = await this.buildBlockStyleDashboard(tenantId, module as 'leads' | 'sales', range, instructions);
      const totalBlocks = Object.values(layouts).reduce((s, v) => s + v.length, 0);
      if (!totalBlocks) {
        return { ok: false, module, error: 'no_data', note: 'Недостаточно данных для построения дашборда.' };
      }
      return { ok: true, module, layouts };
    } catch (e: any) {
      if (e instanceof BadRequestException) throw e;
      this.log.error(`buildAnalyticsDashboard(${module}) failed: ${e?.message || e}`);
      return { ok: false, module, error: e?.message || 'build_failed' };
    }
  }

  private parsePeriodRange(from?: string, to?: string): { from: Date; to: Date } | null {
    const fromDate = from ? new Date(from) : null;
    const toDate = to ? new Date(to) : null;
    if (!fromDate && !toDate) return null;
    return {
      from: fromDate && Number.isFinite(fromDate.getTime()) ? fromDate : new Date(0),
      to: toDate && Number.isFinite(toDate.getTime()) ? toDate : new Date(),
    };
  }

  private formatPeriodLabel(range?: { from: Date; to: Date } | null): string | undefined {
    if (!range) return undefined;
    const fmt = (d: Date) => d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
    return `${fmt(range.from)} – ${fmt(range.to)}`;
  }

  /** Колонка вида "m_2026_09" / "2026-09" или подпись "Сентябрь 2026" → 1-е число месяца.
   * Тот же приём, что и на фронтенде (ProjectsAnalyticsPage.tsx) — нужен, чтобы отличать "широкие"
   * таблицы (строка = категория, колонки = месяцы) от обычных таблиц с датой создания записи. */
  private parseMonthFieldDate(field: { key: string; label?: string }): Date | null {
    const keyMatch = /^m_(\d{4})_(\d{1,2})$/.exec(field.key) || /^(\d{4})-(\d{1,2})$/.exec(field.key);
    if (keyMatch) {
      const year = Number(keyMatch[1]);
      const monthNum = Number(keyMatch[2]);
      if (year >= 1990 && year <= 2100 && monthNum >= 1 && monthNum <= 12) return new Date(year, monthNum - 1, 1);
    }
    const label = (field.label || '').toLowerCase().trim();
    const yearMatch = /\b(19|20)\d{2}\b/.exec(label);
    if (yearMatch) {
      const monthPart = label.replace(yearMatch[0], '').trim();
      const monthNames = [
        ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'],
        ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'],
        ['ocak', 'şubat', 'mart', 'nisan', 'mayıs', 'haziran', 'temmuz', 'ağustos', 'eylül', 'ekim', 'kasım', 'aralık'],
      ];
      for (const names of monthNames) {
        const idx = names.findIndex((name) => monthPart === name || monthPart.startsWith(name.slice(0, 4)));
        if (idx >= 0) return new Date(Number(yearMatch[0]), idx, 1);
      }
    }
    return null;
  }

  private monthOverlapsRange(monthStart: Date, range: { from: Date; to: Date }): boolean {
    const monthEnd = new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 0, 23, 59, 59, 999);
    return monthStart <= range.to && monthEnd >= range.from;
  }

  /** module: 'projects' | 'workspace' → WidgetConfig[] (схема ProjectsAnalyticsPage.tsx). */
  private async buildProjectsStyleDashboard(
    tenantId: string,
    module: 'projects' | 'workspace',
    workspaceObjectId?: string,
    range?: { from: Date; to: Date } | null,
    instructions = '',
  ): Promise<{ widgets: Record<string, unknown>[]; note?: string }> {
    let totalCount = 0;
    let dimensionLines: string[] = [];
    let numericLines: string[] = [];
    let validChartKeys = new Set<string>();
    let validMetricKeys = new Set<string>(['total']);
    let validTableKeys = new Set<string>();
    const validNumericFieldKeys = new Set<string>();
    let wideNumericColumnsWarning = '';
    let subjectLabel = 'проекты';

    if (module === 'workspace') {
      const obj = await this.customObjects.getObject(tenantId, workspaceObjectId!);
      subjectLabel = `таблица «${obj.name}»`;
      const fields = await this.customObjects.listFields(tenantId, workspaceObjectId!);
      const { items, total } = await this.customObjects.listRecords(tenantId, workspaceObjectId!, { limit: 3000 });
      validTableKeys.add('projects');

      // "Широкая" таблица (строка = категория, колонка на каждый месяц, напр. расходы по странам
      // из маркетингового импорта) — у строк нет своей даты события (дата в listRecords — дата
      // ИМПОРТА, не расхода), поэтому период сужает не набор строк, а то, какие месячные колонки
      // идут в статистику. Обычная таблица со своей датой создания — фильтруем строки как раньше.
      const monthFieldDates = new Map<string, Date>();
      for (const f of fields) {
        if (String(f.type || '').toLowerCase() === 'number') {
          const d = this.parseMonthFieldDate(f);
          if (d) monthFieldDates.set(f.key, d);
        }
      }
      const isWideMonthly = monthFieldDates.size >= 2;

      let scopedItems = items as any[];
      if (range && !isWideMonthly) {
        scopedItems = items.filter((r: any) => {
          const created = r.createdAt ? new Date(r.createdAt) : null;
          if (!created || !Number.isFinite(created.getTime())) return true;
          return created >= range.from && created <= range.to;
        });
      }
      totalCount = range && !isWideMonthly ? scopedItems.length : (total ?? items.length);

      let numericFieldsCount = 0;

      for (const f of fields) {
        const key = `field:${f.key}`;
        const type = String(f.type || '').toLowerCase();
        if (type === 'number') {
          numericFieldsCount += 1;
          const monthDate = monthFieldDates.get(f.key);
          if (isWideMonthly && monthDate) {
            // Отдельная месячная колонка "широкой" таблицы — НЕ даём строить по ней отдельный
            // KPI/график: заголовок такого виджета жёстко ссылался бы на этот месяц текстом и не
            // менялся бы при смене периода на странице (значение обнулится, а заголовок — нет,
            // получится вводящее в заблуждение "Август 2024: 0"). Эти данные видны через строки
            // таблицы (tableKey "projects"), которая и так показывает все месячные колонки.
            continue;
          }
          let nums: number[];
          if (isWideMonthly) {
            // Агрегатное поле (напр. "Итого") — реальное его значение = сумма месячных колонок,
            // попадающих в период (или всех колонок, если период не выбран). Заголовок и значение
            // такого виджета одинаково корректны при ЛЮБОМ периоде — их и нужно предлагать ИИ.
            nums = scopedItems.map((r: any) => {
              let s = 0;
              monthFieldDates.forEach((d, mk) => {
                if (!range || this.monthOverlapsRange(d, range)) s += Number(r.values?.[mk]) || 0;
              });
              return s;
            });
          } else {
            nums = scopedItems
              .map((r: any) => Number(r.values?.[f.key]))
              .filter((n: number) => Number.isFinite(n));
          }
          if (nums.length) {
            const sum = nums.reduce((a: number, b: number) => a + b, 0);
            validMetricKeys.add(`sum:${f.key}`);
            validMetricKeys.add(`avg:${f.key}`);
            validNumericFieldKeys.add(key);
            numericLines.push(
              `- ${f.label} (числовое поле "${key}", НЕ измерение для группировки — только metricKey "sum:${f.key}"/"avg:${f.key}" или chartValueField/pivot valueField): sum=${Math.round(sum)}, avg=${Math.round(sum / nums.length)}, заполнено в ${nums.length}/${scopedItems.length} строк`,
            );
          }
          continue;
        }
        if (type === 'text' || type === 'ai') {
          // Текстовая колонка бывает и числом («Итого (TRY)» = "1200"), и категорией («Мастер»,
          // «Салон», «Источник») — раньше такие колонки ИИ вообще не видел, поэтому не мог
          // посчитать, например, выручку по мастерам. Решаем по реальным значениям.
          const rawVals = scopedItems
            .map((r: any) => r.values?.[f.key])
            .filter((v: unknown) => v != null && String(v).trim() !== '')
            .map((v: unknown) => String(v).trim());
          validMetricKeys.add(`filled:${f.key}`);
          if (!rawVals.length) continue;
          const parsedNums = rawVals
            .map((v: string) => Number(v.replace(/\s+/g, '').replace(',', '.').replace(/[^0-9.\-]/g, '')))
            .filter((n: number) => Number.isFinite(n));
          const notNumericByName = /(тел|phone|id|код|номер|время|time|дата|date|час)/i.test(`${f.key} ${f.label}`);
          const numberLike = (v: string) =>
            /^[+\-]?[\d\s.,]+\s*(%|₺|\$|€|£|₽|try|usd|eur|rub|tl)?$/i.test(v) && (v.match(/\d/g) || []).length <= 9;
          const looksNumeric =
            !notNumericByName && rawVals.filter(numberLike).length / rawVals.length >= 0.8;
          if (looksNumeric) {
            const sum = parsedNums.reduce((a: number, b: number) => a + b, 0);
            validMetricKeys.add(`sum:${f.key}`);
            validMetricKeys.add(`avg:${f.key}`);
            validNumericFieldKeys.add(`field:${f.key}`);
            numericLines.push(
              `- ${f.label} (числовое поле "field:${f.key}", хранится текстом — metricKey "sum:${f.key}"/"avg:${f.key}" или chartValueField "field:${f.key}"): sum=${Math.round(sum)}, avg=${Math.round(sum / parsedNums.length)}, заполнено в ${parsedNums.length}/${scopedItems.length} строк`,
            );
            continue;
          }
          const counts = new Map<string, number>();
          for (const v of rawVals) counts.set(v, (counts.get(v) || 0) + 1);
          const distinct = counts.size;
          // Те же правила, что профиль колонок на странице (profileField в ProjectsAnalyticsPage):
          // даты и длинный текст — не категории; >40 значений или почти все разные при 20+ строках —
          // имена/ID. «Широкая» таблица, где каждая строка — своя страна (14 из 14), — категория.
          const dateLike = rawVals.filter((v: string) =>
            /^(\d{4}-\d{2}-\d{2}([T\s][\d:.]+Z?)?|\d{1,2}[./]\d{1,2}[./]\d{2,4})$/.test(v),
          ).length;
          const avgLen = rawVals.reduce((sum: number, v: string) => sum + v.length, 0) / rawVals.length;
          const isCategory =
            distinct >= 2 &&
            dateLike / rawVals.length < 0.8 &&
            avgLen <= 40 &&
            distinct <= 40 &&
            !(rawVals.length >= 20 && distinct / rawVals.length > 0.9);
          if (isCategory) {
            const top = [...counts.entries()]
              .map(([value, count]) => ({ value, count }))
              .sort((a, b) => b.count - a.count)
              .slice(0, 12);
            validChartKeys.add(key);
            validTableKeys.add(key);
            dimensionLines.push(this.fmtValueStats(f.label, key, top));
          }
          continue;
        }
        if (['date', 'datetime', 'boolean', 'file'].includes(type)) {
          validMetricKeys.add(`filled:${f.key}`);
          continue;
        }
        const counts = new Map<string, number>();
        for (const r of scopedItems as any[]) {
          const raw = r.values?.[f.key];
          const vals = Array.isArray(raw) ? raw : raw != null && raw !== '' ? [raw] : [];
          for (const v of vals) counts.set(String(v), (counts.get(String(v)) || 0) + 1);
        }
        const top = [...counts.entries()]
          .map(([value, count]) => ({ value, count }))
          .sort((a, b) => b.count - a.count)
          .slice(0, 12);
        validMetricKeys.add(`filled:${f.key}`);
        // Группировка (chartKey/tableKey/pivot*Key) имеет смысл только для категориальных полей
        // с 2+ реальными значениями — иначе донат/бар/пивот выйдет вырожденным или бессмысленным.
        if (counts.size < 2) continue;
        validChartKeys.add(key);
        validTableKeys.add(key);
        dimensionLines.push(this.fmtValueStats(f.label, key, top));
      }

      if (numericFieldsCount >= 3) {
        wideNumericColumnsWarning =
          '\nВАЖНО: у этой таблицы много числовых полей — одна колонка на период/месяц ("широкий" формат). Отдельные месячные колонки НЕ включены в список допустимых metricKey/chartValueField/pivot valueField вообще (даже если технически существуют) — их НЕЛЬЗЯ использовать ни как chartKey/tableKey/dimensionKey/pivotRowKey/pivotColKey (группировка по ним даст бессмысленные "категории" вроде "834.41"), ни как отдельный metricKey/chartValueField для KPI-карточки (заголовок такого виджета жёстко ссылался бы на конкретный месяц текстом и не менялся бы при смене периода на странице — значение обнулится, а заголовок нет, получится вводящий в заблуждение результат). Для сумм/средних используй ТОЛЬКО агрегатное поле из списка допустимых metricKey/chartValueField ниже (например "Итого") — его значение и смысл остаются верными при любом выбранном периоде. Для общей картины по всем месяцам сразу используй table (tableKey "projects" — она и так покажет все числовые колонки построчно). ИСКЛЮЧЕНИЕ: добавь ОДИН виджет type:"line" — для таблиц такого формата он автоматически строит тренд по месяцам (по всем месячным колонкам сразу), chartKey у него формально обязателен для валидации, но на сам график не влияет — укажи туда любой из допустимых chartKey ниже.';
      }
    } else {
      const withRange = <T extends { andWhere: (...args: any[]) => T }>(qb: T): T =>
        range ? qb.andWhere('p.createdAt BETWEEN :rFrom AND :rTo', { rFrom: range.from, rTo: range.to }) : qb;

      totalCount = await withRange(
        this.projectRepo.createQueryBuilder('p').where('p.tenantId = :tenantId', { tenantId }).andWhere("p.kind = 'project'"),
      ).getCount();
      validChartKeys = new Set(['status', 'category', 'owner', 'tag']);
      validTableKeys = new Set(['projects', 'owners', 'categories']);
      validMetricKeys = new Set([
        'total', 'amount', 'avgAmount', 'filteredPercent', 'owners', 'categories', 'tags', 'statuses',
      ]);

      const statusRows = await withRange(
        this.projectRepo.createQueryBuilder('p')
          .select('p.status', 'k').addSelect('COUNT(*)', 'c')
          .where('p.tenantId = :tenantId', { tenantId }).andWhere("p.kind = 'project'"),
      ).groupBy('p.status').getRawMany();
      const categoryRows = await withRange(
        this.projectRepo.createQueryBuilder('p')
          .select('p.category', 'k').addSelect('COUNT(*)', 'c')
          .where('p.tenantId = :tenantId', { tenantId }).andWhere("p.kind = 'project'").andWhere('p.category IS NOT NULL'),
      ).groupBy('p.category').getRawMany();
      const ownerRows = await withRange(
        this.projectRepo.createQueryBuilder('p')
          .select('p.ownerName', 'k').addSelect('COUNT(*)', 'c')
          .where('p.tenantId = :tenantId', { tenantId }).andWhere("p.kind = 'project'").andWhere('p.ownerName IS NOT NULL'),
      ).groupBy('p.ownerName').getRawMany();
      const amountRow = await withRange(
        this.projectRepo.createQueryBuilder('p')
          .select('COALESCE(SUM(p.amount),0)', 'sum').addSelect('COALESCE(AVG(p.amount),0)', 'avg')
          .where('p.tenantId = :tenantId', { tenantId }).andWhere("p.kind = 'project'"),
      ).getRawOne();

      dimensionLines = [
        this.fmtValueStats('Статус', 'status', this.topValueCounts(statusRows)),
        this.fmtValueStats('Категория', 'category', this.topValueCounts(categoryRows)),
        this.fmtValueStats('Ответственный', 'owner', this.topValueCounts(ownerRows)),
      ];
      numericLines = [
        `- Сумма (metricKey "amount"/"avgAmount", chartValueField "amount"): sum=${Math.round(Number(amountRow?.sum) || 0)}, avg=${Math.round(Number(amountRow?.avg) || 0)}`,
      ];
      validNumericFieldKeys.add('amount');

      const customFields = await this.customFieldsService.findByEntityType(tenantId, CustomFieldEntityType.PROJECT);
      for (const f of customFields) {
        const type = String(f.type || '').toLowerCase();
        if (type === 'number') {
          validMetricKeys.add(`sum:${f.key}`);
          validMetricKeys.add(`avg:${f.key}`);
          validNumericFieldKeys.add(`field:${f.key}`);
          numericLines.push(`- ${f.label} (кастомное числовое поле, metricKey "sum:${f.key}"/"avg:${f.key}", chartValueField "field:${f.key}")`);
        }
      }
    }

    const prompt = this.buildDashboardPrompt({
      subjectLabel,
      totalCount,
      dimensionLines,
      numericLines,
      extraNote: wideNumericColumnsWarning,
      widgetTypes: 'metric | donut | bar | line | funnel | leaderboard | table | heatmap | note | formula | pivot | map',
      outputShape: 'WIDGET_ARRAY',
      instructions,
      allowPointsMap: module === 'workspace',
      validChartKeys: [...validChartKeys],
      validMetricKeys: [...validMetricKeys],
      validTableKeys: [...validTableKeys],
      validNumericFieldKeys: [...validNumericFieldKeys],
      periodLabel: this.formatPeriodLabel(range),
    });

    const raw = await this.quickCompletion(tenantId, prompt);
    const parsed = this.parseJsonLoose<{ widgets?: Record<string, unknown>[]; note?: unknown }>(raw);
    const widgets = Array.isArray(parsed?.widgets) ? parsed!.widgets : [];
    const sanitized = this.sanitizeWidgetArray(widgets, {
      validChartKeys, validMetricKeys, validTableKeys, validNumericFieldKeys, allowPointsMap: module === 'workspace',
    });
    const dropped = widgets.length - sanitized.length;
    const notes = [
      typeof parsed?.note === 'string' ? parsed.note.trim().slice(0, 600) : '',
      dropped > 0 ? `${dropped} блок(ов) отброшено: ссылались на несуществующие поля.` : '',
    ].filter(Boolean);
    return { widgets: sanitized, note: notes.join(' ') || undefined };
  }

  /** module: 'leads' | 'sales' → Record<ViewId, AnalyticsBlock[]> (схема *AnalyticsPageV2.tsx). */
  private async buildBlockStyleDashboard(
    tenantId: string,
    module: 'leads' | 'sales',
    range?: { from: Date; to: Date } | null,
    instructions = '',
  ): Promise<Record<string, Record<string, unknown>[]>> {
    const views = ['overview', 'sources', 'managers', 'funnel'];
    let totalCount = 0;
    let dimensionLines: string[] = [];
    let numericLines: string[] = [];
    const validDimensionKeys = new Set<string>();
    const validMetricKeys = new Set<string>(['total']);
    const validNumericFieldKeys = new Set<string>();

    if (module === 'leads') {
      // лиды в корзине/архиве (meta.deleted/archived) в отчёт не входят — как и в остальных AI-инструментах
      const withRange = <T extends { andWhere: (...args: any[]) => T }>(qb: T): T => {
        const visible = qb.andWhere(
          `NOT (COALESCE(l.meta::jsonb, '{}'::jsonb) @> '{"deleted":true}'::jsonb OR COALESCE(l.meta::jsonb, '{}'::jsonb) @> '{"deleted":"true"}'::jsonb OR COALESCE(l.meta::jsonb, '{}'::jsonb) @> '{"archived":true}'::jsonb OR COALESCE(l.meta::jsonb, '{}'::jsonb) @> '{"archived":"true"}'::jsonb)`,
        );
        return range ? visible.andWhere('l.createdAt BETWEEN :rFrom AND :rTo', { rFrom: range.from, rTo: range.to }) : visible;
      };

      totalCount = await withRange(
        this.leadRepo.createQueryBuilder('l').where('l.tenantId = :tenantId', { tenantId }),
      ).getCount();
      validDimensionKeys.add('field:status');
      validDimensionKeys.add('field:source');
      validDimensionKeys.add('field:manager');
      validMetricKeys.add('conversion');
      validMetricKeys.add('revenue');
      validMetricKeys.add('avgRevenue');
      validMetricKeys.add('won');
      validMetricKeys.add('lost');

      const statusRows = await withRange(
        this.leadRepo.createQueryBuilder('l')
          .select('l.status', 'k').addSelect('COUNT(*)', 'c')
          .where('l.tenantId = :tenantId', { tenantId }),
      ).groupBy('l.status').getRawMany();
      const sourceRows = await withRange(
        this.leadRepo.createQueryBuilder('l')
          .select('l.source', 'k').addSelect('COUNT(*)', 'c')
          .where('l.tenantId = :tenantId', { tenantId }).andWhere('l.source IS NOT NULL'),
      ).groupBy('l.source').getRawMany();
      const managerRows = await withRange(
        this.leadRepo.createQueryBuilder('l')
          .select('l.assignedTo', 'k').addSelect('COUNT(*)', 'c')
          .where('l.tenantId = :tenantId', { tenantId }).andWhere('l.assignedTo IS NOT NULL'),
      ).groupBy('l.assignedTo').getRawMany();
      const amountRow = await withRange(
        this.leadRepo.createQueryBuilder('l')
          .select('COALESCE(SUM(l.amount),0)', 'sum').addSelect('COALESCE(AVG(l.amount),0)', 'avg')
          .where('l.tenantId = :tenantId', { tenantId }),
      ).getRawOne();

      dimensionLines = [
        this.fmtValueStats('Статус', 'field:status', this.topValueCounts(statusRows)),
        this.fmtValueStats('Источник', 'field:source', this.topValueCounts(sourceRows)),
        this.fmtValueStats('Менеджер', 'field:manager', this.topValueCounts(managerRows)),
      ];
      numericLines = [
        `- Сумма сделки (metricKey "revenue"/"avgRevenue"): sum=${Math.round(Number(amountRow?.sum) || 0)}, avg=${Math.round(Number(amountRow?.avg) || 0)}`,
      ];

      const customFields = await this.customFieldsService.findByEntityType(tenantId, CustomFieldEntityType.LEAD);
      for (const f of customFields) {
        if (String(f.type || '').toLowerCase() === 'number') {
          validMetricKeys.add(`sum:${f.key}`);
          validMetricKeys.add(`avg:${f.key}`);
          validNumericFieldKeys.add(`field:${f.key}`);
          numericLines.push(`- ${f.label} (кастомное числовое поле, НЕ измерение для группировки — только metricKey "sum:${f.key}"/"avg:${f.key}")`);
        } else {
          validDimensionKeys.add(`field:${f.key}`);
        }
      }
    } else {
      const withRange = <T extends { andWhere: (...args: any[]) => T }>(qb: T): T =>
        range ? qb.andWhere('s.createdAt BETWEEN :rFrom AND :rTo', { rFrom: range.from, rTo: range.to }) : qb;

      totalCount = await withRange(
        this.saleRepo.createQueryBuilder('s').where('s.tenantId = :tenantId', { tenantId }),
      ).getCount();
      validDimensionKeys.add('field:status');
      validDimensionKeys.add('field:channel');
      validDimensionKeys.add('field:market');
      validDimensionKeys.add('field:manager');
      validMetricKeys.add('conversion');
      validMetricKeys.add('revenue');
      validMetricKeys.add('avgRevenue');
      validMetricKeys.add('won');
      validMetricKeys.add('lost');
      validMetricKeys.add('channels');

      const statusRows = await withRange(
        this.saleRepo.createQueryBuilder('s')
          .select('s.status', 'k').addSelect('COUNT(*)', 'c')
          .where('s.tenantId = :tenantId', { tenantId }),
      ).groupBy('s.status').getRawMany();
      const channelRows = await withRange(
        this.saleRepo.createQueryBuilder('s')
          .leftJoin('s.channel', 'ch')
          .select('ch.name', 'k').addSelect('COUNT(*)', 'c')
          .where('s.tenantId = :tenantId', { tenantId }).andWhere('ch.name IS NOT NULL'),
      ).groupBy('ch.name').getRawMany();
      const marketRows = await withRange(
        this.saleRepo.createQueryBuilder('s')
          .select('s.market', 'k').addSelect('COUNT(*)', 'c')
          .where('s.tenantId = :tenantId', { tenantId }).andWhere('s.market IS NOT NULL'),
      ).groupBy('s.market').getRawMany();
      const managerRows = await withRange(
        this.saleRepo.createQueryBuilder('s')
          .select('s.agentName', 'k').addSelect('COUNT(*)', 'c')
          .where('s.tenantId = :tenantId', { tenantId }).andWhere('s.agentName IS NOT NULL'),
      ).groupBy('s.agentName').getRawMany();
      const amountRow = await withRange(
        this.saleRepo.createQueryBuilder('s')
          .select('COALESCE(SUM(s.amount),0)', 'sum').addSelect('COALESCE(AVG(s.amount),0)', 'avg')
          .where('s.tenantId = :tenantId', { tenantId }),
      ).getRawOne();

      dimensionLines = [
        this.fmtValueStats('Статус', 'field:status', this.topValueCounts(statusRows)),
        this.fmtValueStats('Канал продаж', 'field:channel', this.topValueCounts(channelRows)),
        this.fmtValueStats('Рынок', 'field:market', this.topValueCounts(marketRows)),
        this.fmtValueStats('Менеджер', 'field:manager', this.topValueCounts(managerRows)),
      ];
      numericLines = [
        `- Сумма заказа (metricKey "revenue"/"avgRevenue"): sum=${Math.round(Number(amountRow?.sum) || 0)}, avg=${Math.round(Number(amountRow?.avg) || 0)}`,
      ];

      const customFields = await this.customFieldsService.findByEntityType(tenantId, CustomFieldEntityType.SALE);
      for (const f of customFields) {
        if (String(f.type || '').toLowerCase() === 'number') {
          validMetricKeys.add(`sum:${f.key}`);
          validMetricKeys.add(`avg:${f.key}`);
          validNumericFieldKeys.add(`field:${f.key}`);
          numericLines.push(`- ${f.label} (кастомное числовое поле, НЕ измерение для группировки — только metricKey "sum:${f.key}"/"avg:${f.key}")`);
        } else {
          validDimensionKeys.add(`field:${f.key}`);
        }
      }
    }

    const prompt = this.buildDashboardPrompt({
      subjectLabel: module === 'leads' ? 'лиды' : 'продажи/заказы',
      totalCount,
      dimensionLines,
      numericLines,
      widgetTypes: 'metric | formula | line | donut | bar | funnel | leaderboard | table | heatmap | note',
      outputShape: 'VIEW_LAYOUTS',
      validChartKeys: [...validDimensionKeys],
      validMetricKeys: [...validMetricKeys],
      validTableKeys: [...validDimensionKeys],
      validNumericFieldKeys: [...validNumericFieldKeys],
      periodLabel: this.formatPeriodLabel(range),
      views,
      instructions,
    });

    const raw = await this.quickCompletion(tenantId, prompt);
    const parsed = this.parseJsonLoose<{ layouts?: Record<string, Record<string, unknown>[]> }>(raw);
    const layouts = parsed?.layouts && typeof parsed.layouts === 'object' ? parsed.layouts : {};

    const out: Record<string, Record<string, unknown>[]> = {};
    for (const view of views) {
      const blocks = Array.isArray(layouts[view]) ? layouts[view] : [];
      out[view] = this.sanitizeBlockArray(blocks, {
        validDimensionKeys,
        validMetricKeys,
        validNumericFieldKeys,
      });
    }
    return out;
  }

  private buildDashboardPrompt(input: {
    subjectLabel: string;
    totalCount: number;
    dimensionLines: string[];
    numericLines: string[];
    widgetTypes: string;
    outputShape: 'WIDGET_ARRAY' | 'VIEW_LAYOUTS';
    validChartKeys: string[];
    validMetricKeys: string[];
    validTableKeys: string[];
    validNumericFieldKeys?: string[];
    extraNote?: string;
    views?: string[];
    periodLabel?: string;
    instructions?: string;
    allowPointsMap?: boolean;
  }): string {
    const outputSpec =
      input.outputShape === 'WIDGET_ARRAY'
        ? `Верни строго JSON (без markdown, без пояснений вне JSON):
{
  "widgets": [
    {
      "id": "<короткий уникальный slug>",
      "type": "<${input.widgetTypes}>",
      "title": "<заголовок на русском>",
      "size": "sm" | "md" | "lg",
      "metricKey": "<только для type=metric — одно из перечисленных ниже>",
      "chartKey": "<только для type=donut/bar/line/funnel/leaderboard/heatmap — одно из перечисленных ниже>",
      "chartValueMode": "count" | "sum",
      "chartValueField": "<ключ числового поля, только если chartValueMode=sum>",
      "tableKey": "<только для type=table — одно из перечисленных ниже>",
      "pivotRowKey": "<только для type=pivot>",
      "pivotColKey": "<только для type=pivot, отличное от pivotRowKey>",
      "pivotMeasures": [{"id":"m1","mode":"count"}],
      "formulaFn": "sumif" | "count" | "percent" | "ratio" | "diff",
      "formulaLeftType": "<scope>", "formulaLeftKey": "<value>",
      "formulaRightType": "<scope>", "formulaRightKey": "<value>",
      "formulaMode": "count" | "percent" | "sum",
      "compareDisplay": "number" | "bar" | "line" | "donut" | "table",
      "mapScope": "<только для type=map: world | europe | asia | north_america | south_america | africa | oceania | country:XX (ISO-2, напр. country:TR)>",
      "mapMode": "<только для type=map: countries (закраска стран) | points (города/адреса точками${input.allowPointsMap ? '' : ' — здесь НЕДОСТУПНО'})>",
      "span": <ширина блока в колонках сетки из 12: 3 (четверть), 4 (треть), 6 (половина), 8, 12 (вся ширина)>,
      "height": <высота блока в пикселях: 180 для metric, 320–420 для графиков/таблиц, 420–520 для map>,
      "noteText": "<только для type=note — короткий вывод/заметка на русском по реальным цифрам выше>"
    }
  ],
  "note": "<необязательно: что из пожеланий пользователя не удалось выполнить и почему>"
}`
        : `Верни строго JSON (без markdown, без пояснений вне JSON) — по блокам НА КАЖДУЮ вкладку (${(input.views || []).join(', ')}):
{
  "layouts": {
    ${(input.views || []).map((v) => `"${v}": [ { "id": "<slug>", "type": "<${input.widgetTypes}>", "title": "<заголовок>", "span": 4|6|12, "height": 240, "metricKey": "...", "dimensionKey": "...", "valueMode": "count"|"sum", "valueField": "...", "formulaFn": "...", "formulaMode": "...", "formulaLeftType": "...", "formulaLeftKey": "...", "formulaRightType": "...", "formulaRightKey": "...", "compareDisplay": "number"|"bar"|"line"|"donut"|"table", "tableColumns": ["..."] } ]`).join(',\n    ')}
  }
}`;

    return `Ты — старший бизнес-аналитик, который строит профессиональный аналитический дашборд для владельца бизнеса в CRM. Тебе НЕЛЬЗЯ делать игрушечный набор из 2-3 одинаковых карточек — нужен полноценный, разнообразный дашборд, максимально задействующий доступные типы блоков, как это сделал бы опытный BI-аналитик: KPI-метрики, распределение по статусу/категории/источнику, лидеры/рейтинг по ответственным, тренд по времени (если есть данные), таблица с деталями, и хотя бы одна формула/конверсия или сводная таблица (pivot), если для неё есть подходящие два измерения.

Предмет анализа: ${input.subjectLabel}. Период анализа: ${input.periodLabel || 'всё время'}. Всего записей в периоде: ${input.totalCount}.
Заголовки и пояснения в блоках должны соответствовать этому периоду (не пиши "за всё время", если период уже, и наоборот).

Реальные измерения (группировки) и их фактические значения в БД — используй ТОЛЬКО эти ключи и, где уместно, ссылайся на реально существующие значения (не выдумывай):
${input.dimensionLines.join('\n') || '(нет измерений с данными)'}

Реальные числовые метрики:
${input.numericLines.join('\n') || '(нет числовых полей)'}

ВАЖНО — допустимые ключи (если сошлёшься на что-то вне этих списков, блок будет отброшен целиком):
- Допустимые metricKey: ${input.validMetricKeys.join(', ') || '(нет)'}
- Допустимые chartKey/dimensionKey (ТОЛЬКО категориальные поля — группировка по значению): ${input.validChartKeys.join(', ') || '(нет)'}
- Допустимые tableKey: ${input.validTableKeys.join(', ') || '(нет)'}
- Допустимые chartValueField / pivot valueField (числовые поля — ТОЛЬКО как значение для суммирования, НИКОГДА как chartKey/tableKey/dimensionKey/pivotRowKey/pivotColKey): ${(input.validNumericFieldKeys || []).join(', ') || '(нет)'}
${input.extraNote || ''}

Не строй блок, если по измерению меньше 2 уникальных значений (донат/бар из одного столбца бессмысленны — вместо этого используй metric). Не выдумывай значения формул (formulaLeftKey/formulaRightKey) — используй только значения из топов выше.

compareDisplay — необязательное поле у type=formula, показывает результат не только числом, но и графиком/таблицей сравнения левой и правой части. Ставь его в "bar"/"line"/"donut"/"table" ТОЛЬКО если formulaLeftType и formulaRightType — оба суммы по РАЗНЫМ числовым полям, соответствующим отдельным месяцам (когда среди допустимых числовых полей видны несколько похожих полей-месяцев вроде "Август 2025"/"Сентябрь 2025" — сравнивай их между собой). Во всех остальных случаях (или если не уверен) оставляй compareDisplay "number" или не указывай его вовсе — иначе график не отобразится.

${input.outputShape === 'WIDGET_ARRAY' ? `ОПЕРАНДЫ ФОРМУЛЫ (formulaLeftType / formulaRightType) — ТОЛЬКО из этого списка, иначе блок отбрасывается:
- "total" — количество записей;
- любой допустимый metricKey вида "sum:<ключ>", "avg:<ключ>", "filled:<ключ>" (сумма/среднее/заполненность поля);
- допустимый chartKey (например "field:<ключ>") + formulaLeftKey/formulaRightKey = одно из РЕАЛЬНЫХ значений этого измерения из топов выше — количество записей с этим значением;
- "groupmax:<chartKey>|count" или "groupmax:<chartKey>|sum:<ключ числового поля>" — значение ЛУЧШЕЙ группы измерения (например лучший мастер по выручке: "groupmax:field:мастер|sum:итого_try");
- "groupmin:<chartKey>|count" или "groupmin:<chartKey>|sum:<ключ>" — значение ХУДШЕЙ группы.
Пример «разница между лучшим и худшим мастером по выручке»: {"type":"formula","formulaFn":"diff","formulaMode":"sum","formulaLeftType":"groupmax:field:мастер|sum:итого_try","formulaRightType":"groupmin:field:мастер|sum:итого_try"} (подставь реальные ключи из списков выше).
Для сравнения групп между собой чаще подходит bar или leaderboard с chartKey=измерение и chartValueMode "sum".

Блок type:"map" — карта: chartKey — измерение, чьи значения являются НАЗВАНИЯМИ СТРАН (mapMode "countries") или ГОРОДОВ/АДРЕСОВ (mapMode "points"); chartValueMode/chartValueField как у bar. mapScope — область карты (весь мир, континент или одна страна "country:XX"). Строй карту ТОЛЬКО если такое измерение реально есть в списке выше (смотри на значения: «Германия», «Турция», «Istanbul»…), иначе не строй.` : ''}

${input.instructions ? `ПОЖЕЛАНИЯ ПОЛЬЗОВАТЕЛЯ — ГЛАВНЫЙ ПРИОРИТЕТ. Выполни их буквально: какие блоки, сколько, по каким полям, в каком порядке, какой ширины. Если что-то из просьбы невозможно по данным — замени ближайшим возможным, но не выдумывай ключи.
Пожелания: «${input.instructions}»
Количество и состав блоков — как просит пользователь. Если количество не указано — от 4 до 12 блоков.
Если какую-то часть просьбы выполнить нельзя (нет нужного поля/данных), НЕ подменяй её молча стандартными блоками: сделай ближайшее возможное и обязательно объясни это в поле "note" ответа (1–2 предложения по-русски: что сделано вместо и какого поля не хватает). Если всё выполнено — "note" не пиши.` : 'Собери от 6 до 12 блоков (для layouts — суммарно по всем вкладкам), с реальным разнообразием типов, не только metric.'}
Располагай блоки осмысленно: сначала 2–4 KPI-метрики, затем графики, затем таблицы и карты.

${outputSpec}`;
  }

  private parseJsonLoose<T>(raw: string): T | null {
    try {
      const json = raw.replace(/```[a-z]*\n?/g, '').replace(/```/g, '').trim();
      const start = json.indexOf('{');
      const end = json.lastIndexOf('}');
      const slice = start >= 0 && end > start ? json.slice(start, end + 1) : json;
      return JSON.parse(slice) as T;
    } catch {
      return null;
    }
  }

  private sanitizeWidgetArray(
    widgets: Record<string, unknown>[],
    valid: {
      validChartKeys: Set<string>;
      validMetricKeys: Set<string>;
      validTableKeys: Set<string>;
      validNumericFieldKeys: Set<string>;
      allowPointsMap?: boolean;
    },
  ): Record<string, unknown>[] {
    const allowedTypes = new Set([
      'metric', 'donut', 'bar', 'line', 'funnel', 'leaderboard', 'table', 'heatmap', 'note', 'formula', 'pivot', 'map',
    ]);
    const regionScopes = new Set(['world', 'europe', 'asia', 'north_america', 'south_america', 'africa', 'oceania']);
    const out: Record<string, unknown>[] = [];
    let idx = 0;
    for (const raw of widgets) {
      const type = String(raw.type || '');
      if (!allowedTypes.has(type)) continue;
      if (type === 'map') {
        if (!raw.chartKey || !valid.validChartKeys.has(String(raw.chartKey))) continue;
        if (
          raw.chartValueMode === 'sum' &&
          (!raw.chartValueField || !valid.validNumericFieldKeys.has(String(raw.chartValueField)))
        ) continue;
        const scope = String(raw.mapScope || 'world');
        raw.mapScope = regionScopes.has(scope) || /^country:[A-Z]{2}$/.test(scope) ? scope : 'world';
        raw.mapMode = raw.mapMode === 'points' && valid.allowPointsMap ? 'points' : 'countries';
      }
      if (type === 'note' && raw.noteText != null) raw.noteText = String(raw.noteText).slice(0, 600);
      if (type === 'formula') {
        const fn = String(raw.formulaFn || 'sumif');
        const operandOk = (op: unknown, key: unknown): boolean => {
          if (op == null || op === '') return true;
          const v = String(op);
          if (v === 'total' || v.startsWith('summonths:')) return true;
          if (valid.validMetricKeys.has(v)) return true;
          if (['amount', 'avgAmount', 'owners', 'categories', 'tags', 'status', 'category', 'owner', 'tag'].includes(v)) {
            return valid.validMetricKeys.has(v) || valid.validChartKeys.has(v);
          }
          const g = /^(groupmax|groupmin):(.+)\|(count|sum:.+)$/.exec(v);
          if (g) {
            return (
              valid.validChartKeys.has(g[2]) &&
              (g[3] === 'count' || valid.validNumericFieldKeys.has(`field:${g[3].slice(4)}`) || valid.validNumericFieldKeys.has(g[3].slice(4)))
            );
          }
          if (valid.validChartKeys.has(v)) return key != null && String(key).trim() !== '';
          return false;
        };
        if (!operandOk(raw.formulaLeftType, raw.formulaLeftKey)) continue;
        if ((fn === 'diff' || fn === 'ratio') && !operandOk(raw.formulaRightType, raw.formulaRightKey)) continue;
        // diff/ratio одного и того же операнда — всегда 0/100%: бессмысленный блок.
        if (
          (fn === 'diff' || fn === 'ratio') &&
          String(raw.formulaLeftType || 'total') === String(raw.formulaRightType || 'total') &&
          String(raw.formulaLeftKey || '') === String(raw.formulaRightKey || '')
        ) continue;
      }
      if (type === 'metric' && raw.metricKey && !valid.validMetricKeys.has(String(raw.metricKey))) continue;
      if (['donut', 'bar', 'line', 'funnel', 'leaderboard', 'heatmap'].includes(type)) {
        if (!raw.chartKey || !valid.validChartKeys.has(String(raw.chartKey))) continue;
        if (
          raw.chartValueMode === 'sum' &&
          (!raw.chartValueField || !valid.validNumericFieldKeys.has(String(raw.chartValueField)))
        ) continue;
      }
      if (type === 'table' && raw.tableKey && !valid.validTableKeys.has(String(raw.tableKey))) continue;
      if (type === 'pivot') {
        if (!raw.pivotRowKey || !raw.pivotColKey) continue;
        if (!valid.validChartKeys.has(String(raw.pivotRowKey)) || !valid.validChartKeys.has(String(raw.pivotColKey))) continue;
        if (raw.pivotRowKey === raw.pivotColKey) continue;
        if (Array.isArray(raw.pivotMeasures)) {
          const measures = raw.pivotMeasures as Array<Record<string, unknown>>;
          const badMeasure = measures.some(
            (m) => m.mode === 'sum' && (!m.valueField || !valid.validNumericFieldKeys.has(String(m.valueField))),
          );
          if (badMeasure) continue;
        }
      }
      out.push({
        ...raw,
        id: String(raw.id || `ai-${Date.now()}-${idx++}`),
        title: String(raw.title || '').slice(0, 120) || 'Блок',
        size: ['sm', 'md', 'lg'].includes(String(raw.size)) ? raw.size : 'md',
        ...(Number.isFinite(Number(raw.span)) ? { span: Math.min(12, Math.max(3, Math.round(Number(raw.span)))) } : {}),
        ...(Number.isFinite(Number(raw.height)) ? { height: Math.min(720, Math.max(160, Math.round(Number(raw.height)))) } : {}),
      });
    }
    return out.slice(0, 16);
  }

  private sanitizeBlockArray(
    blocks: Record<string, unknown>[],
    valid: { validDimensionKeys: Set<string>; validMetricKeys: Set<string>; validNumericFieldKeys: Set<string> },
  ): Record<string, unknown>[] {
    const allowedTypes = new Set([
      'metric', 'formula', 'line', 'donut', 'bar', 'funnel', 'leaderboard', 'table', 'heatmap', 'note',
    ]);
    const out: Record<string, unknown>[] = [];
    let idx = 0;
    for (const raw of blocks) {
      const type = String(raw.type || '');
      if (!allowedTypes.has(type)) continue;
      if (type === 'metric' && raw.metricKey && !valid.validMetricKeys.has(String(raw.metricKey))) continue;
      if (['donut', 'bar', 'line', 'funnel', 'leaderboard', 'heatmap', 'table'].includes(type)) {
        if (!raw.dimensionKey || !valid.validDimensionKeys.has(String(raw.dimensionKey))) continue;
      }
      if (type === 'formula' && raw.dimensionKey && !valid.validDimensionKeys.has(String(raw.dimensionKey))) continue;
      if (raw.valueMode === 'sum' && (!raw.valueField || !valid.validNumericFieldKeys.has(String(raw.valueField)))) continue;
      out.push({
        ...raw,
        id: String(raw.id || `ai-${Date.now()}-${idx++}`),
        title: String(raw.title || '').slice(0, 120) || 'Блок',
        span: Number.isFinite(Number(raw.span)) ? Number(raw.span) : 6,
        height: Number.isFinite(Number(raw.height)) ? Number(raw.height) : 260,
      });
    }
    return out.slice(0, 10);
  }
}
