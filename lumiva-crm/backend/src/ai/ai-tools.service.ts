import { CrmDictionariesService } from '../crm-dictionaries/crm-dictionaries.service';
import { DealPipelinesService } from '../projects/deal-pipelines.service';
import { MediaService } from '../media/media.service';
import { ProjectMediaService } from '../media/project-media.service';
import { hiddenValueKeys, stripValues } from '../custom-objects/workspace-column-access';
import { pickDefaultKey } from './ai-keys.util';
import { tenantAiOverrideFromConfig } from './tenant-ai-override.util';
import { MarketingRoiService } from '../marketing/marketing-roi.service';
import { derivedMetrics, type AdsMetrics } from '../marketing/ads-report';
import { Inject, Injectable, Logger, forwardRef, NotFoundException } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { randomUUID } from 'crypto';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, ILike } from 'typeorm';
import { Lead } from '../leads/lead.entity';
import { StaffUser } from '../staff/staff-user.entity';
import { Company } from '../companies/company.entity';
import { Sale } from '../sales/sale.entity';
import { Project } from '../projects/project.entity';
import { IntegrationConnection } from '../integrations/integration-connection.entity';
import { MarketingService } from '../marketing/marketing.service';
import { marketLabel, resolveMarketQuery, resolveRowMarket } from '../marketing/marketing-market-catalog';
import { LeadsService } from '../leads/leads.service';
import { NotesService } from '../notes/notes.service';
import { ProjectsService } from '../projects/projects.service';
import type { ProjectStatus } from '../projects/project.entity';
import { EntityType } from '../notes/dto/create-note.dto';
import { AiMemoryChunk } from './ai-memory-chunk.entity';
import { AiQuotaService } from './ai-quota.service';
import { CustomObjectsService } from '../custom-objects/custom-objects.service';
import type { CreateCustomObjectDto } from '../custom-objects/dto/create-custom-object.dto';
import type { CustomObjectFieldType } from '../custom-objects/custom-object-field.entity';
import { CustomFieldsService } from '../custom-fields/custom-fields.service';
import {
  EntityType as CustomFieldEntityType,
  FieldType as CustomFieldType,
} from '../custom-fields/custom-field.entity';
import { SalesImportService } from '../sales/sales-import.service';
import { PlatformSettingsService } from '../platform-settings/platform-settings.service';
import { AiOpenAiService, resolveOpenAiImageModel } from './ai-openai.service';
import {
  CRM_EXTENDED_AI_TOOL_DEFINITIONS,
  CRM_PRODUCTS_AI_TOOL_DEFINITIONS,
  CRM_BOOKINGS_AI_TOOL_DEFINITIONS,
  CRM_HOTELS_AI_TOOL_DEFINITIONS,
  CRM_DASHBOARD_AI_TOOL_DEFINITIONS,
  CRM_DEALS_MEDIA_AI_TOOL_DEFINITIONS,
} from './crm-ai-tool-definitions';
import { User } from '../users/user.entity';
import { Tenant } from '../tenants/tenant.entity';
import { TenantLogsService } from '../tenants/tenant-logs.service';
import { safeExcerpt } from '../common/ai-security-guard.util';
import { CurrencyRatesService } from '../currency/currency-rates.service';
import { WorkspaceSyncService, type SyncSource, type SyncSourceKind } from '../workspace-sync/workspace-sync.service';
import { CompaniesService } from '../companies/companies.service';
import { ContactsService } from '../contacts/contacts.service';
import { SalesService } from '../sales/sales.service';
import type { CreateCompanyDto } from '../companies/dto/create-company.dto';
import type { UpdateCompanyDto } from '../companies/dto/update-company.dto';
import type { CreateContactDto } from '../contacts/dto/create-contact.dto';
import type { UpdateContactDto } from '../contacts/dto/update-contact.dto';
import type { UpdateNoteDto } from '../notes/dto/update-note.dto';
import type { ListSalesQueryDto } from '../sales/dto/list-sales-query.dto';
import { EmailService } from '../email/email.service';
import { AutomationsService } from '../automations/automations.service';
import { ReportsService } from '../automations/reports.service';
import { IntegrationsService } from '../integrations/integrations.service';
import {
  TriggerEvent,
  ActionType,
} from '../automations/automation.entity';
import type { CreateAutomationDto } from '../automations/dto/create-automation.dto';
import type { UpdateAutomationDto } from '../automations/dto/update-automation.dto';
import type { CreateCompanyTaskDto } from '../companies/dto/create-company-task.dto';
import type { UpdateCompanyTaskDto } from '../companies/dto/update-company-task.dto';
import type { UpdateLeadDto } from '../leads/dto/update-lead.dto';
import { AiAgent } from '../ai-employees/ai-agent.entity';
import { AiAgentAction } from '../ai-employees/ai-agent-action.entity';
import { AiAgentLog } from '../ai-employees/ai-agent-log.entity';
import { AiAgentPermission } from '../ai-employees/ai-agent-permission.entity';
import { getAiEmployeeRole } from '../ai-employees/ai-employee-role-catalog';
import { WorkspaceAreasService } from '../workspace-areas/workspace-areas.service';
import { ProductsService } from '../products/products.service';
import { BookingsCatalogService } from '../bookings/bookings-catalog.service';
import { BookingsStaffService } from '../bookings/bookings-staff.service';
import { BookingsAvailabilityService } from '../bookings/bookings-availability.service';
import { BookingsAnalyticsService } from '../bookings/bookings-analytics.service';
import { ReservationsService } from '../bookings/reservations.service';
import { HotelsService } from '../hotels/hotels.service';
import { HotelRoomTypesService } from '../hotels/hotel-room-types.service';
import { HotelsPricingService } from '../hotels/hotels-pricing.service';
import { HotelAnalyticsService } from '../hotels/hotel-analytics.service';
import { HotelRoomUnitsService } from '../hotels/hotel-room-units.service';
import { HotelReservationsService } from '../hotels/hotel-reservations.service';
import type { HotelReservationInput } from '../hotels/hotel-reservations.service';
import { RbacService } from '../rbac/rbac.service';
import type { PermissionKey } from '../rbac/permission.types';
import { DataVisibilityService } from '../data-visibility/data-visibility.service';
import { ProjectStatusesService } from '../projects/project-statuses.service';
import { ProjectTableMembersService } from '../project-tables/project-table-members.service';
import { ProjectTablesService } from '../project-tables/project-tables.service';
import type { ProjectTableRole } from '../project-tables/project-table-role';

const WORKSPACE_EXTRA_VIEWS = ['kanban', 'calendar', 'analytics'] as const;

const WORKSPACE_FIELD_TYPES: CustomObjectFieldType[] = [
  'text',
  'number',
  'date',
  'datetime',
  'boolean',
  'status',
  'select',
  'multiselect',
];

export const AI_TOOL_DEFINITIONS: unknown[] = [
  {
    type: 'function',
    function: {
      name: 'crm_list_leads',
      description:
        'Список лидов (модуль лидов CRM): имя, статус, источник, email, телефон. Поддерживает постраничный просмотр (page) и фильтры. Не проекты и не рабочая область.',
      parameters: {
        type: 'object',
        properties: {
          limit: { type: 'integer', description: 'Макс. записей на страницу (1–50)', default: 15 },
          page: { type: 'integer', description: 'Номер страницы, начиная с 1 (для листания большого списка)', default: 1 },
          status: { type: 'string', description: 'Фильтр по ключу статуса (встроенные new, in_progress, waiting, won, lost; у компании могут быть свои — их ключ и название видны в statusName у лидов)' },
          source: { type: 'string', description: 'Фильтр по источнику: ключ канала (website, online_chat, whatsapp, telegram, instagram, email, sms, phone, ads, booking, media, referral, manual, import, api, ai, other), его название («Сайт») или свой источник компании. Все старые варианты написания (web, form, online-chat…) учитываются.' },
          search: { type: 'string', description: 'Поиск по имени/email/телефону (ILIKE)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_search_leads',
      description:
        'Поиск лидов по подстроке в имени, email или телефоне (ILIKE). Возвращает только лиды, видимые пользователю в CRM (как список лидов). Используй для leadId перед встречей/письмом.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Подстрока имени, email или телефона' },
          limit: { type: 'integer', description: 'Макс. результатов (1–30)', default: 15 },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_search_companies',
      description: 'Поиск компаний по названию, юр.названию, email или сайту.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Подстрока названия / юр.названия / email / сайта' },
          limit: { type: 'integer', default: 10 },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_sales_summary',
      description:
        'Сводка продаж за период (по дате продажи): количество, сумма всех продаж, чистая сумма без отмен/возвратов, разбивка по статусам и валютам, всё приведено к основной валюте. Параметры from/to в YYYY-MM-DD (to включительно); если указан только месяц — возьми границы месяца в году из системной даты в системном промпте.',
      parameters: {
        type: 'object',
        properties: {
          from: { type: 'string', description: 'YYYY-MM-DD' },
          to: { type: 'string', description: 'YYYY-MM-DD' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_marketing_report',
      description:
        'ГЛАВНЫЙ инструмент для любых цифр по рекламным РАСХОДАМ (Google Ads, Meta, Яндекс Директ, VK) за период: по клиентам/брендам/отелям, по кабинетам или по площадкам, с разбивкой по месяцам. ' +
        'Сервер сам считает все суммы и итоги и строит готовую таблицу. В ответе — insert: метка вида [[REPORT:…]]: ОБЯЗАТЕЛЬНО вставь эту метку в свой ответ на место таблицы — система подставит туда таблицу. ' +
        'НИКОГДА не перепечатывай таблицу и не складывай числа сам; в тексте — только выводы. Если в тексте нужна конкретная цифра — бери её ровно из rows/totals этого ответа. ' +
        'Клиент → его кабинеты берётся из привязок «ROI по клиентам» (у клиента может быть много кабинетов); rows[].accounts — какие кабинеты вошли.',
      parameters: {
        type: 'object',
        properties: {
          from: { type: 'string', description: 'YYYY-MM-DD начало периода (например первый день месяца)' },
          to: { type: 'string', description: 'YYYY-MM-DD конец периода (последний день месяца)' },
          platform: { type: 'string', enum: ['all', 'google_ads', 'meta_ads', 'yandex_direct', 'vk_ads'], description: 'Площадка; all — все рекламные площадки' },
          groupBy: { type: 'string', enum: ['client', 'account', 'platform'], description: 'client (по умолчанию) — строка на клиента/бренд; account — на кабинет; platform — на площадку' },
          clients: { type: 'array', items: { type: 'string' }, description: 'Опционально: только эти клиенты/бренды (например ["Selectum","Asteria","The Norm"]). Без него — все клиенты + строка «без привязки».' },
          displayCurrency: { type: 'string', description: 'Опционально: пересчитать в валюту (EUR, USD, TRY…) по реальному курсу' },
          lang: { type: 'string', enum: ['ru', 'en', 'tr'], description: 'Язык подписей таблицы — язык пользователя' },
        },
        required: ['from', 'to'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_marketing_overview',
      description:
        'Агрегированная аналитика маркетинга (трафик/каналы): сессии, лиды, расход, выручка. ' +
        'Для ответа пользователю с цифрами РАСХОДОВ по клиентам/кабинетам/месяцам (и цены конверсии/клика) используй crm_marketing_report — он вставляет таблицу, посчитанную сервером; этот инструмент — для трафика, кампаний и рынков. ' +
        'Передавай from/to (YYYY-MM-DD) для нужного интервала. ' +
        'Опционально dataSource — ключ конкретного источника (например google_ads_5094620264) для разбивки по одному каналу/аккаунту; список источников с именами возвращается в dataSources+dataSourceLabels. ' +
        'Опционально market — ISO2 код рынка/страны (GB, TR, RU, DE…) или название на RU/EN/TR — для сегментации именно по этой стране; см. описание параметра. ' +
        'displayCurrency (ISO 4217): revenue/cost пересчитываются в эту валюту. ' +
        'Чтобы узнать доступные источники и имена аккаунтов — используй crm_marketing_integrations. ' +
        'Чтобы записать каналы в таблицу рабочей области — crm_workspace_import_marketing_channels.',
      parameters: {
        type: 'object',
        properties: {
          from: { type: 'string', description: 'YYYY-MM-DD' },
          to: { type: 'string', description: 'YYYY-MM-DD' },
          dataSource: {
            type: 'string',
            description:
              'Опционально: ключ источника данных. Либо конкретный аккаунт (google_ads_<cid>, кабинет Meta meta_ads_<id кабинета>, ga4_<id> и т.д.) — данные только по нему; либо родовое имя провайдера (google_ads, yandex_direct, meta_ads, vk_ads) БЕЗ суффикса — тогда суммируются ВСЕ аккаунты этого провайдера у тенанта (у Google Ads/MCC их может быть несколько, каждый под своим CID). Для вопроса «сколько потрачено в Google Ads» (без уточнения конкретного аккаунта) — передавай именно "google_ads", не выдумывай один CID из списка. Если не задан вовсе — агрегат по всем источникам сразу.',
          },
          brands: {
            type: 'array',
            items: { type: 'string' },
            description:
              'Опционально: бренды/отели/компании, по которым нужны итоги (например ["Selectum","Asteria","The Norm"]). ПЕРЕДАВАЙ ВСЕГДА, когда пользователь спрашивает «по брендам/отелям»: у бренда бывает несколько кабинетов (например "The Norm Hotels" и "HA - The Norm Hotels"), сервер сам найдёт все кабинеты с этим словом в названии и вернёт brandTotals с готовыми суммами и списком кабинетов. Бери суммы из brandTotals, сам не складывай.',
          },
          market: {
            type: 'string',
            description:
              'Опционально: страна/рынок для фильтрации (например "GB", "Великобритания", "UK"). Если пользователь просит «по всем рынкам/странам/кампаниям» или итог по бренду/аккаунту — НЕ передавай market вообще (и не вызывай по рынку по очереди: срез по одному рынку — лишь часть расхода аккаунта, а часть кампаний ни к какому рынку не относится). Бренд/отель/компания (например "Asteria", "Selectum") — это НЕ рынок, а рекламный аккаунт: бери строку из providerBreakdown (поле label) или передавай dataSource. ВАЖНО: у Meta Ads страна — реальная страна показа из рекламного кабинета (точные данные); у остальных рекламных источников (кроме GA4) отдельного поля страны нет — рынок определяется по тегу в начале названия кампании или по названию страны в тексте. Если инструмент вернул ok:false/unknownMarket или matchedRows:0, НЕ показывай пользователю общие данные под видом отчёта по этой стране — сначала вызови crm_marketing_markets, чтобы увидеть реальный список рынков, и сверься с пользователем.',
          },
          displayCurrency: {
            type: 'string',
            description:
              'Опционально: код валюты отчёта (EUR, USD, CHF, PLN, … из набора ECB/Frankfurter). Revenue и cost пересчитываются для ответа.',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_marketing_markets',
      description:
        'Реальный список рынков/стран, присутствующих в рекламных данных за период (не догадка, а факт из БД): для каждого рынка — расход, сессии, клики, кол-во кампаний. ' +
        'ВСЕГДА вызывай этот инструмент ПЕРЕД тем, как отвечать на вопрос про рекламу/расход по конкретной стране или сравнивать страны между собой — иначе есть риск незаметно показать данные по всем странам под видом одной. ' +
        'В ответе есть unclassified — кампании, для которых рынок определить не удалось (их бюджет НЕ входит ни в один market); если он большой относительно totalCost — предупреди пользователя, что часть расходов не сегментирована, а не умалчивай об этом.',
      parameters: {
        type: 'object',
        properties: {
          from: { type: 'string', description: 'YYYY-MM-DD' },
          to: { type: 'string', description: 'YYYY-MM-DD' },
          dataSource: {
            type: 'string',
            description:
              'Опционально: ключ источника — конкретный аккаунт (google_ads_<cid> или кабинет Meta meta_ads_<id кабинета>) или родовое имя провайдера без суффикса (google_ads, yandex_direct, meta_ads, vk_ads), которое суммирует все аккаунты этого провайдера у тенанта.',
          },
          displayCurrency: {
            type: 'string',
            description:
              'Опционально: код валюты (EUR, USD, TRY, …) — cost/revenue по рынкам будут пересчитаны в неё по реальному курсу (ECB). Передавай ВСЕГДА, когда пользователь просит сумму в конкретной валюте; сам курс не придумывай.',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_marketing_daily_series',
      description:
        'Дневной ряд метрик маркетинга для построения тренда: за каждый день возвращает sessions, clicks, impressions, cost, leads. ' +
        'Используй, когда пользователь спрашивает о динамике / тренде по времени или хочет сравнить периоды день-к-дню. ' +
        'Для разбивки РАСХОДОВ ПО МЕСЯЦАМ (и тем более по месяцам В РАЗРЕЗЕ нескольких аккаунтов/каналов, например "сколько по каждой стране/аккаунту по месяцам") — НЕ суммируй дневные точки сам, это частый источник ошибок (неверные суммы, додуманные нули); вместо этого используй crm_marketing_monthly_breakdown — он отдаёт уже готовую посчитанную в БД таблицу. ' +
        'Опционально dataSource — фильтр по конкретному каналу (google_ads_<cid>, meta_ads_<id кабинета>, ga4_<id>) или по всему провайдеру сразу (google_ads, yandex_direct и т.д. без суффикса — см. описание параметра). ' +
        'Опционально market — см. описание в crm_marketing_overview; так же требует проверки через crm_marketing_markets при неуверенности.',
      parameters: {
        type: 'object',
        properties: {
          from: { type: 'string', description: 'YYYY-MM-DD' },
          to: { type: 'string', description: 'YYYY-MM-DD' },
          dataSource: {
            type: 'string',
            description:
              'Опционально: ключ источника — конкретный аккаунт (google_ads_<cid> или кабинет Meta meta_ads_<id кабинета>) или родовое имя провайдера без суффикса (google_ads, yandex_direct, meta_ads, vk_ads), которое суммирует все аккаунты этого провайдера у тенанта.',
          },
          market: {
            type: 'string',
            description: 'Опционально: ISO2 код рынка/страны или название на RU/EN/TR.',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_marketing_monthly_breakdown',
      description:
        'Готовая сводная таблица расходов по месяцам (rows × months), посчитанная целиком в БД — используй ЛЮБОЙ раз, когда пользователь просит "разбей по месяцам", "сколько по каждому аккаунту/стране по месяцам" и т.п., вместо того чтобы вручную суммировать crm_marketing_daily_series по нескольким аккаунтам/странам (это частый источник ошибок в суммах). ' +
        'groupBy определяет, что такое rows: "dataSource" (по умолчанию) — по одной строке на аккаунт/канал; "market" — по одной строке на страну/рынок (та же эвристика по campaign/GA4 country, что в crm_marketing_markets), с отдельной строкой "UNCLASSIFIED" для кампаний без определённого рынка. Если нужна разбивка ПО СТРАНАМ — используй groupBy:"market" ОДНИМ вызовом, а не по одной стране за раз через параметр market (так упрёшься в лимит вызовов инструментов за ответ и часть строк останется недосчитанной — реальный случай прошлой ошибки). ' +
        'Возвращает months (отсортированный список "YYYY-MM", только те, где реально есть данные) и rows, с полем monthly ({ "YYYY-MM": cost }, месяцы без данных просто отсутствуют в объекте — не значит 0, если их не было в months) и totalCost. Не пересчитывай значения из monthly вручную — если нужен total, используй totalCost или grandTotal из ответа. ' +
        'Если нужна конвертация в другую валюту — ВСЕГДА передавай displayCurrency, а не оценивай курс сам: реальный случай ошибки — модель придумала курс TRY→EUR "на глаз" вместо вызова инструмента.',
      parameters: {
        type: 'object',
        properties: {
          from: { type: 'string', description: 'YYYY-MM-DD' },
          to: { type: 'string', description: 'YYYY-MM-DD' },
          groupBy: {
            type: 'string',
            enum: ['dataSource', 'market'],
            description:
              '"dataSource" (по умолчанию) — rows по аккаунтам/каналам; "market" — rows по странам/рынкам одним вызовом (не дёргай по одной стране через параметр market).',
          },
          dataSource: {
            type: 'string',
            description:
              'Опционально: ключ источника — конкретный аккаунт (google_ads_<cid> или кабинет Meta meta_ads_<id кабинета>) или родовое имя провайдера без суффикса (google_ads, yandex_direct, meta_ads, vk_ads) — сужает выборку независимо от groupBy (например groupBy:"market" + dataSource:"google_ads" = разбивка по странам только для Google Ads). Если не задан — все источники тенанта.',
          },
          market: {
            type: 'string',
            description:
              'Опционально: ISO2 код рынка/страны или название — фильтр на ОДНУ страну при groupBy:"dataSource". Бессмысленно вместе с groupBy:"market" (там уже все страны свои строки) — не передавай оба сразу.',
          },
          displayCurrency: {
            type: 'string',
            description:
              'Опционально: код валюты (EUR, USD, TRY, … из набора ECB/Frankfurter) — monthly и totalCost в каждой row пересчитываются в неё по реальному курсу; исходная валюта строки остаётся в originalCurrency.',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_marketing_integrations',
      description:
        'Детальный список маркетинговых интеграций: провайдер, имя, активность, primaryId, режим аккаунта. ' +
        'Для Google Ads в режиме MCC включает список sub-аккаунтов (managedAccounts) с именами и ключами dataSource. ' +
        'У Meta Ads каждый рекламный кабинет — отдельное подключение со своим ключом dataSourceKey вида meta_ads_<id кабинета> (родовой meta_ads суммирует все кабинеты) — используй его для вопросов «по каждому кабинету» / «только по кабинету X». ' +
        'Также возвращает dataSources — все ключи, под которыми есть данные в трафике, с человекочитаемыми именами (dataSourceLabels). ' +
        'Используй, чтобы понять, какие рекламные аккаунты подключены и под каким ключом искать их данные.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_marketing_roi',
      description:
        'ROI по клиентам (компаниям CRM): расход привязанных рекламных кабинетов (Google Ads, Meta, Директ, VK) против выручки клиента по месяцам — ROI %, ROAS, конверсии, CPA, CPC; всё в одной валюте по курсу ECB. ' +
        'Клиент = компания CRM, к которой на странице «ROI по клиентам» привязаны его кабинеты (у одного клиента может быть несколько кабинетов разных площадок). ' +
        'Источники выручки (sources): manual — введённая/импортированная выручка клиента по месяцам; ads — ценность конверсий по данным площадок (Google Ads conversions_value, Meta purchase value); ga4 — выручка покупок сайта клиента (GA4); crm — подтверждённые продажи CRM (по UTM-кампании лида или полю «Отель»). По умолчанию все. ' +
        'Используй для вопросов «какой ROI/ROAS у клиента X», «сколько стоит конверсия», «окупается ли реклама». Если unassigned содержит расход — часть кабинетов не привязана к клиентам, скажи об этом.',
      parameters: {
        type: 'object',
        properties: {
          from: { type: 'string', description: 'Месяц начала YYYY-MM (по умолчанию 12 месяцев назад)' },
          to: { type: 'string', description: 'Месяц конца YYYY-MM (по умолчанию текущий)' },
          displayCurrency: { type: 'string', description: 'Валюта отчёта (EUR, TRY, USD…)' },
          sources: {
            type: 'array',
            items: { type: 'string', enum: ['manual', 'ads', 'ga4', 'crm'] },
            description: 'Какую выручку учитывать; по умолчанию все.',
          },
          client: { type: 'string', description: 'Опционально: название компании-клиента — вернуть только её (с разбивкой по месяцам).' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_workspace_create_roi_table',
      description:
        'Создать в рабочей области автообновляемую таблицу «ROI по клиентам»: строка = клиент × месяц; колонки расход, выручка (итого и по источникам), ROI %, ROAS, конверсии, CPA, CPC. Обновляется каждую ночь (скользящие последние monthsBack месяцев). Подходит для дашбордов и формул в аналитике рабочей области.',
      parameters: {
        type: 'object',
        properties: {
          tableName: { type: 'string' },
          displayCurrency: { type: 'string', description: 'Валюта (EUR, TRY…)' },
          monthsBack: { type: 'integer', description: 'Сколько последних месяцев держать в таблице (1–36, по умолчанию 12)' },
          sources: { type: 'array', items: { type: 'string', enum: ['manual', 'ads', 'ga4', 'crm'] } },
        },
        required: ['tableName'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_list_integrations',
      description:
        'Все подключения: salesIntegrations — интеграции продаж/импорта и сторонние связки (WooCommerce, manual-import, Mailchimp/Slack/Teams как third_party_link с полем catalogId, раздел «Интеграции» / автоматизации); marketingIntegrations — маркетинг и аналитика (Meta/Facebook Ads, GA4, Яндекс.Метрика, Google Ads и т.п.). Для Mailchimp: catalogId mailchimp; шаги send_mailchimp (подписчик) и send_mailchimp_campaign (рассылка всей аудитории); crm_mailchimp_subscribe из чата после согласия.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_list_projects',
      description:
        'Проекты в модуле «Проекты» (сделки с суммой/статусом) с фильтрами. Это не рабочая область (/workspace).',
      parameters: {
        type: 'object',
        properties: {
          status: { type: 'string', description: 'Фильтр по статусу проекта (точное значение — узнай реальные статусы через crm_change_project_status при неуверенности)' },
          leadId: { type: 'string', description: 'Фильтр по связанному лиду (UUID)' },
          companyId: { type: 'string', description: 'Фильтр по связанной компании (UUID)' },
          contactId: { type: 'string', description: 'Фильтр по связанному контакту (UUID)' },
          q: { type: 'string', description: 'Поиск по названию проекта (ILIKE)' },
          page: { type: 'integer', default: 1 },
          limit: { type: 'integer', default: 15 },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_create_lead',
      description: 'Создать лид в модуле лидов CRM (не проект и не таблица рабочей области).',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          email: { type: 'string' },
          phone: { type: 'string' },
          source: { type: 'string' },
          status: { type: 'string' },
          country: { type: 'string' },
        },
        required: ['name'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_create_note',
      description: 'Добавить заметку к контакту, компании, лиду, сделке или проекту.',
      parameters: {
        type: 'object',
        properties: {
          entityType: {
            type: 'string',
            enum: ['contact', 'company', 'lead', 'sale', 'project'],
          },
          entityId: { type: 'string', description: 'UUID сущности' },
          content: { type: 'string' },
          title: { type: 'string' },
        },
        required: ['entityType', 'entityId', 'content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_create_project',
      description:
        'Создать проект в модуле «Проекты». Не создаёт таблицу в рабочей области (/workspace) — для того есть crm_workspace_create_table. ' +
        'Чтобы сразу заполнить кастомные колонки (Ссылка/Почта/Телефон и т.д.) — передай customFields: { <key>: <значение> }; ключи и типы узнай через crm_project_list_columns заранее (при необходимости создай недостающие через crm_project_create_column до вызова этого инструмента).',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          description: { type: 'string' },
          amount: { type: 'number' },
          currency: { type: 'string' },
          status: { type: 'string' },
          leadId: { type: 'string' },
          companyId: { type: 'string' },
          customFields: {
            type: 'object',
            description: 'Значения кастомных колонок проекта — { <key>: <значение> }.',
          },
        },
        required: ['name'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_workspace_list_tables',
      description:
        'Список таблиц рабочей области (раздел /workspace в CRM): пользовательские объекты. Не путать с проектами и лидами.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_workspace_describe_table',
      description:
        'Описание таблицы рабочей области: id, имя, slug, поля (key, label, type). Вызови перед добавлением записей.',
      parameters: {
        type: 'object',
        properties: {
          objectId: { type: 'string', description: 'UUID таблицы' },
        },
        required: ['objectId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_workspace_create_table',
      description:
        'Создать новую таблицу в рабочей области (/workspace): она будет привязана к первой доступной области тенанта (как при создании из UI). Если нужно вносить данные — ОБЯЗАТЕЛЬНО передай fields (колонки), иначе таблица будет пустой и crm_workspace_add_record некуда писать. Для выгрузки рекламы/каналов из CRM удобнее crm_workspace_import_marketing_channels.',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          description: { type: 'string' },
          enabledViews: {
            type: 'array',
            items: { type: 'string' },
            description:
              'Дополнительно: kanban, calendar, analytics (экран аналитики/отчёта по таблице). Таблица включена всегда.',
          },
          fields: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                key: { type: 'string' },
                label: { type: 'string' },
                type: {
                  type: 'string',
                  enum: [
                    'text', 'number', 'date', 'datetime', 'boolean',
                    'status', 'select', 'multiselect', 'file',
                  ],
                  description:
                    'Только это множество значений — у рабочей области НЕТ типа "textarea" (это тип из другой системы — кастомных полей проектов, не путай): длинный текст тоже type "text".',
                },
                required: { type: 'boolean' },
              },
            },
            description:
              'Колонки таблицы (рекомендуется всегда при ручном сценарии).',
          },
        },
        required: ['name'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_workspace_add_field',
      description:
        'Добавить колонку в существующую таблицу рабочей области (если таблицу создали без полей).',
      parameters: {
        type: 'object',
        properties: {
          objectId: { type: 'string' },
          key: { type: 'string', description: 'Латиница/ключ, например campaign_name' },
          label: { type: 'string', description: 'Подпись в UI' },
          type: {
            type: 'string',
            enum: [
              'text', 'number', 'date', 'datetime', 'boolean',
              'status', 'select', 'multiselect', 'file',
            ],
            description:
              'Только это множество значений — у рабочей области НЕТ типа "textarea" (это тип из другой системы — кастомных полей проектов, не путай): длинный текст тоже type "text".',
          },
          required: { type: 'boolean' },
        },
        required: ['objectId', 'key', 'label', 'type'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_workspace_enable_views',
      description:
        'Включить для таблицы рабочей области экраны канбан, календарь или аналитику (отчёт).',
      parameters: {
        type: 'object',
        properties: {
          objectId: { type: 'string' },
          enabledViews: {
            type: 'array',
            items: { type: 'string' },
            description: 'Одно или несколько: kanban, calendar, analytics',
          },
        },
        required: ['objectId', 'enabledViews'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_workspace_add_record',
      description:
        'Добавить строку в таблицу рабочей области. В values — только ключи полей (key) из crm_workspace_describe_table, типы должны совпадать (числа числом). Сначала у таблицы должны быть колонки (fields при создании или crm_workspace_add_field).',
      parameters: {
        type: 'object',
        properties: {
          objectId: { type: 'string' },
          values: {
            type: 'object',
            description: 'Значения полей по ключам',
          },
        },
        required: ['objectId', 'values'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_workspace_list_records',
      description:
        'Записи таблицы рабочей области с поиском/страницами. Лимит 50 за раз — если total больше, используй search чтобы сузить, или увеличивай page; в ответе moreRecordsAvailable покажет, что это не все записи.',
      parameters: {
        type: 'object',
        properties: {
          objectId: { type: 'string' },
          search: { type: 'string', description: 'Полнотекстовый поиск по значениям полей записи' },
          sortBy: { type: 'string', description: 'Ключ поля для сортировки (опционально)' },
          sortOrder: { type: 'string', enum: ['ASC', 'DESC'] },
          page: { type: 'integer', default: 1 },
          limit: { type: 'integer', description: '1–50', default: 20 },
        },
        required: ['objectId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_workspace_analytics',
      description:
        'Сводка по данным таблицы рабочей области: сколько записей, распределение по статусу, по дням. Для запросов вроде «отчёт по таблице».',
      parameters: {
        type: 'object',
        properties: {
          objectId: { type: 'string' },
        },
        required: ['objectId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_workspace_import_marketing_channels',
      description:
        'Выгрузить в рабочую область строки по рекламе/маркетингу из CRM (агрегаты по каналам: source, medium, campaign, сессии, клики, лиды, выручка, расход и т.д.) — БЕЗ разбивки по времени, одна строка на кампанию за весь период. Используй для запросов вида "перенеси рекламу/каналы в рабочую область" без упоминания месяцев/динамики. ' +
        'Если пользователь хочет таблицу С РАЗБИВКОЙ ПО МЕСЯЦАМ (по аккаунтам/странам/каналам) — этот инструмент НЕ подходит: он схлопывает дату при агрегации, в таблице физически не будет поля месяца, и построить помесячный вид после импорта станет невозможно ни через один UI рабочей области. Для этого используй crm_workspace_import_marketing_monthly_breakdown. ' +
        'Если пользователь просит таблицу ПО КОНКРЕТНОЙ СТРАНЕ/РЫНКУ — ОБЯЗАТЕЛЬНО передай market (иначе таблица будет содержать данные по ВСЕМ странам, но с названием одной — это вводит в заблуждение); при неуверенности сперва проверь crm_marketing_markets.',
      parameters: {
        type: 'object',
        properties: {
          tableName: { type: 'string', description: 'Название новой таблицы' },
          description: { type: 'string', description: 'Описание таблицы (опционально)' },
          from: { type: 'string', description: 'YYYY-MM-DD начало периода' },
          to: { type: 'string', description: 'YYYY-MM-DD конец периода' },
          dataSource: {
            type: 'string',
            description:
              'Опционально: ключ источника — конкретный аккаунт (google_ads_<cid> или кабинет Meta meta_ads_<id кабинета>) или родовое имя провайдера без суффикса (google_ads, yandex_direct, meta_ads, vk_ads), которое суммирует все аккаунты этого провайдера у тенанта.',
          },
          market: {
            type: 'string',
            description:
              'Опционально: ISO2 код рынка/страны или название на RU/EN/TR — например "GB"/"Великобритания". Если рынок не распознан или после фильтра 0 строк, инструмент вернёт ошибку вместо пустой/неверной таблицы.',
          },
          maxRows: {
            type: 'integer',
            description: 'Макс. строк каналов (1–300), по умолчанию 120',
          },
        },
        required: ['tableName'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_workspace_import_marketing_monthly_breakdown',
      description:
        'Выгрузить в рабочую область ГОТОВУЮ таблицу расходов по месяцам: одна строка на аккаунт/канал (или на страну/рынок при groupBy:"market"), одна числовая колонка на каждый месяц периода (плюс "Итого"). Используй ИМЕННО этот инструмент, когда пользователь просит перенести рекламу в рабочую область С разбивкой по месяцам/времени ("по месяцам", "помесячно", "по каждой стране по месяцам" и т.п.) — вместо crm_workspace_import_marketing_channels, который данные по месяцам не хранит вообще. ' +
        'Для разбивки ПО СТРАНАМ по месяцам передай groupBy:"market" — так создастся ОДНА таблица со всеми странами сразу; не пытайся вызывать этот инструмент отдельно на каждую страну через параметр market (упрёшься в лимит вызовов за один ответ, и часть строк в итоге останется нулевой — так уже было). ' +
        'Опционально displayCurrency — суммы в таблице сразу будут в этой валюте (реальный курс ECB/Frankfurter), не нужно ничего пересчитывать вручную.',
      parameters: {
        type: 'object',
        properties: {
          tableName: { type: 'string', description: 'Название новой таблицы' },
          description: { type: 'string', description: 'Описание таблицы (опционально)' },
          from: { type: 'string', description: 'YYYY-MM-DD начало периода' },
          to: { type: 'string', description: 'YYYY-MM-DD конец периода' },
          groupBy: {
            type: 'string',
            enum: ['dataSource', 'market', 'client'],
            description:
              '"dataSource" (по умолчанию) — строка на аккаунт/канал; "market" — строка на страну/рынок, одним вызовом на ВСЕ страны сразу; "client" — строка на клиента/бренд (все его кабинеты из «ROI по клиентам» вместе).',
          },
          clients: {
            type: 'array',
            items: { type: 'string' },
            description: 'Только при groupBy:"client": оставить лишь этих клиентов/бренды (например ["Selectum","Asteria","The Norm"]).',
          },
          dataSource: {
            type: 'string',
            description:
              'Опционально: ключ источника — конкретный аккаунт (google_ads_<cid> или кабинет Meta meta_ads_<id кабинета>) или родовое имя провайдера без суффикса (google_ads, yandex_direct, meta_ads, vk_ads) — сужает выборку независимо от groupBy. Если не задан — все источники тенанта.',
          },
          market: {
            type: 'string',
            description:
              'Опционально: ISO2 код рынка/страны — фильтр на ОДНУ страну при groupBy:"dataSource". НЕ передавай вместе с groupBy:"market" (там уже все страны свои строки).',
          },
          displayCurrency: {
            type: 'string',
            description: 'Опционально: код валюты (EUR, USD, TRY, …) — все суммы пересчитываются в неё.',
          },
          autoRefresh: {
            type: 'boolean',
            description:
              'По умолчанию true: таблица сама пересобирается каждую ночь из свежих данных рекламных кабинетов (ручные правки в ней не сохраняются). Передай false, только если пользователь просит разовый снимок.',
          },
        },
        required: ['tableName'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_workspace_set_auto_refresh',
      description:
        'Включить/выключить автообновление для таблицы рабочей области, выгруженной из маркетинга (расходы по месяцам: crm_workspace_import_marketing_monthly_breakdown). ' +
        'Таблица будет каждую ночь пересобираться из свежих данных рекламных кабинетов (новые месяцы добавляются колонками, виджеты дашборда на неё продолжают работать); ручные правки в такой таблице не сохраняются. ' +
        'Для таблицы, созданной этим инструментом выгрузки, параметры уже сохранены — достаточно objectId и enabled:true. Для старой таблицы (созданной до появления автообновления) обязательно передай параметры выгрузки (groupBy, from/to, dataSource, market, displayCurrency) — ровно те, с какими её строили; сначала crm_workspace_describe_table, чтобы понять, что в ней (колонки account, m_YYYY_MM, total_cost, currency), и уточни у пользователя параметры, если непонятно. ' +
        'Инструмент сразу делает пробное обновление и возвращает результат — если оно не удалось, автообновление остаётся выключенным.',
      parameters: {
        type: 'object',
        properties: {
          objectId: { type: 'string' },
          enabled: { type: 'boolean' },
          groupBy: { type: 'string', enum: ['dataSource', 'market'] },
          from: { type: 'string', description: 'YYYY-MM-DD' },
          to: { type: 'string', description: 'YYYY-MM-DD; не передавай, чтобы период всегда доходил до сегодняшнего дня' },
          dataSource: { type: 'string' },
          market: { type: 'string' },
          displayCurrency: { type: 'string' },
        },
        required: ['objectId', 'enabled'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_workspace_create_marketing_table',
      description:
        'Создать НОВУЮ таблицу рабочей области со строками из рекламных кабинетов и обновлять её автоматически каждую ночь. Несколько провайдеров сводятся в одну таблицу (колонка «Провайдер»). Провайдеры (providers): google_ads, meta_ads, yandex_direct, vk_ads, ga4, yandex_metrika — один или несколько; данные берутся из уже синхронизированного marketing_traffic (подключённые кабинеты синхронизируются сами каждую ночь). ' +
        'Используй, когда пользователь хочет таблицу по рекламе/каналам/кампаниям, которая не устаревает; для помесячных расходов «страна × месяц» — crm_workspace_import_marketing_monthly_breakdown. Ручные правки в строках этого источника при обновлении не сохраняются.',
      parameters: {
        type: 'object',
        properties: {
          tableName: { type: 'string' },
          description: { type: 'string' },
          providers: { type: 'array', items: { type: 'string', enum: ['google_ads', 'meta_ads', 'yandex_direct', 'vk_ads', 'ga4', 'yandex_metrika'] }, description: 'Один или несколько провайдеров — их строки сведутся в одну таблицу.' },
          grain: { type: 'string', enum: ['daily', 'campaign', 'channel'], description: 'campaign — итог по кампании за период (ПО УМОЛЧАНИЮ), channel — по каналу, daily — дата × кампания × страна: только если пользователь ЯВНО просит по дням, и лучше с коротким периодом — за весь период по нескольким кабинетам это десятки тысяч строк (лимит 20000 на источник, остальное обрезается, таблица и аналитика становятся тяжёлыми).' },
          from: { type: 'string', description: 'YYYY-MM-DD' },
          to: { type: 'string', description: 'YYYY-MM-DD; не передавай, чтобы период всегда доходил до сегодняшнего дня (новые данные подхватываются сами)' },
          market: { type: 'string', description: 'Страна/рынок (ISO2 или название) — эвристический фильтр' },
          displayCurrency: { type: 'string', description: 'Код валюты (EUR, TRY…): все суммы пересчитываются по курсу — нужно, когда сводятся кабинеты в разных валютах.' },
          maxRows: { type: 'integer', description: 'Лимит строк на источник (по умолчанию 20000)' },
          label: { type: 'string', description: 'Подпись источника в колонке «Источник данных»' },
          autoRefresh: { type: 'boolean', description: 'По умолчанию true — обновлять автоматически каждую ночь.' },
        },
        required: ['tableName', 'providers'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_workspace_add_sync_source',
      description:
        'Добавить в СУЩЕСТВУЮЩУЮ таблицу рабочей области ещё один автообновляемый источник (сведение нескольких интеграций в одну таблицу). kind: marketing_rows (строки рекламных кабинетов, по умолчанию) или marketing_monthly (расходы по месяцам — занимает всю таблицу и не сочетается с другими источниками; для него укажи groupBy). Провайдеры (providers): google_ads, meta_ads, yandex_direct, vk_ads, ga4, yandex_metrika — один или несколько; данные берутся из уже синхронизированного marketing_traffic (подключённые кабинеты синхронизируются сами каждую ночь). ' +
        'Строки каждого источника помечены — обновление одного источника не трогает строки других и ручные строки. При втором источнике в таблице появляется колонка «Источник данных». Инструмент сразу делает первую загрузку; если она не удалась, автообновление остаётся выключенным. Импорт Woo/Meta/GA4 с маппингом колонок сохраняется на странице импорта таблицы, не через чат.',
      parameters: {
        type: 'object',
        properties: {
          objectId: { type: 'string' },
          kind: { type: 'string', enum: ['marketing_rows', 'marketing_monthly'] },
          groupBy: { type: 'string', enum: ['dataSource', 'market'], description: 'Только для marketing_monthly.' },
          dataSource: { type: 'string', description: 'Только для marketing_monthly: провайдер/аккаунт.' },
          providers: { type: 'array', items: { type: 'string', enum: ['google_ads', 'meta_ads', 'yandex_direct', 'vk_ads', 'ga4', 'yandex_metrika'] }, description: 'Один или несколько провайдеров — их строки сведутся в одну таблицу.' },
          grain: { type: 'string', enum: ['daily', 'campaign', 'channel'], description: 'campaign — итог по кампании за период (ПО УМОЛЧАНИЮ), channel — по каналу, daily — дата × кампания × страна: только если пользователь ЯВНО просит по дням, и лучше с коротким периодом — за весь период по нескольким кабинетам это десятки тысяч строк (лимит 20000 на источник, остальное обрезается, таблица и аналитика становятся тяжёлыми).' },
          from: { type: 'string', description: 'YYYY-MM-DD' },
          to: { type: 'string', description: 'YYYY-MM-DD; не передавай, чтобы период всегда доходил до сегодняшнего дня (новые данные подхватываются сами)' },
          market: { type: 'string', description: 'Страна/рынок (ISO2 или название) — эвристический фильтр' },
          displayCurrency: { type: 'string', description: 'Код валюты (EUR, TRY…): все суммы пересчитываются по курсу — нужно, когда сводятся кабинеты в разных валютах.' },
          maxRows: { type: 'integer', description: 'Лимит строк на источник (по умолчанию 20000)' },
          label: { type: 'string', description: 'Подпись источника в колонке «Источник данных»' },
          autoRefresh: { type: 'boolean', description: 'По умолчанию true — обновлять автоматически каждую ночь.' },
        },
        required: ['objectId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_workspace_remove_sync_source',
      description:
        'Убрать источник синхронизации из таблицы (sourceId — из crm_workspace_list_sync_sources). По умолчанию уже загруженные строки остаются; deleteRows:true удаляет и строки этого источника (необратимо — только после явного согласия пользователя).',
      parameters: {
        type: 'object',
        properties: { objectId: { type: 'string' }, sourceId: { type: 'string' }, deleteRows: { type: 'boolean' } },
        required: ['objectId', 'sourceId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_workspace_list_sync_sources',
      description: 'Источники синхронизации таблицы рабочей области: тип, параметры, автообновление, когда обновлялся и с каким результатом.',
      parameters: { type: 'object', properties: { objectId: { type: 'string' } }, required: ['objectId'] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_workspace_refresh_now',
      description: 'Обновить таблицу рабочей области прямо сейчас: все её источники или один (sourceId).',
      parameters: {
        type: 'object',
        properties: { objectId: { type: 'string' }, sourceId: { type: 'string' } },
        required: ['objectId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_sales_import_apply',
      description:
        'Завершить импорт продаж из CSV после предпросмотра (сессия POST /sales/import/preview). importId — из вложения в чате. Если fieldMapping не указан, подставится suggestedMapping из сессии.',
      parameters: {
        type: 'object',
        properties: {
          importId: { type: 'string' },
          channelId: {
            type: 'string',
            description: 'UUID канала продаж (опционально; иначе из колонки channel или имя файла)',
          },
          fieldMapping: {
            type: 'object',
            description:
              'Соответствие полей CRM → колонка CSV; пустой объект — взять из сессии предпросмотра',
          },
        },
        required: ['importId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_workspace_bulk_add_records',
      description:
        'Добавить до 80 строк в таблицу рабочей области за один вызов (после crm_workspace_create_table). Ключи в каждой записи = key полей.',
      parameters: {
        type: 'object',
        properties: {
          objectId: { type: 'string' },
          records: { type: 'array', items: { type: 'object' } },
        },
        required: ['objectId', 'records'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_workspace_import_file',
      description:
        'Импортировать ВСЕ строки из файла (Excel/CSV), прикреплённого пользователем в этом чате, прямо в таблицу рабочей области — без передачи строк через контекст модели. Используй вместо crm_workspace_bulk_add_records, когда в сообщении есть вложение с importId. Сначала создай таблицу через crm_workspace_create_table (или используй уже существующую), затем вызови этот инструмент с её objectId и importId из вложения. В ответе будет unmatchedColumns — колонки файла, для которых не нашлось поле; если он не пуст, можно вызвать инструмент ещё раз (тем же objectId и importId) с явным fieldMapping — это безопасно и не создаст дублей полей, но ДОБАВИТ повторные строки, поэтому обязательно исправляй маппинг с первой попытки, а не действием наугад.',
      parameters: {
        type: 'object',
        properties: {
          objectId: { type: 'string', description: 'UUID таблицы рабочей области (из crm_workspace_create_table)' },
          importId: { type: 'string', description: 'importId вложения из сообщения пользователя' },
          fieldMapping: {
            type: 'object',
            description:
              'Соответствие: key поля таблицы → название колонки файла (из columns вложения). Если не задано — подберётся автоматически по схожести названий field.key/label и названия колонки.',
          },
        },
        required: ['objectId', 'importId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_generate_image',
      description:
        'Сгенерировать или перегенерировать изображение по текстовому описанию (DALL·E). Вызывай, когда пользователь просит нарисовать картинку ИЛИ изменить/переделать недавнюю (другой человек, одежда, стиль, фон). Модель не видит пиксели прошлой картинки — передай полное новое описание сцены с учётом всех правок; для качества промпт лучше на английском.',
      parameters: {
        type: 'object',
        properties: {
          prompt: {
            type: 'string',
            description:
              'Полное описание сцены для генерации (учти правки пользователя целиком)',
          },
          size: {
            type: 'string',
            enum: ['1024x1024', '1792x1024', '1024x1792'],
            description: 'Размер (по умолчанию 1024x1024)',
          },
        },
        required: ['prompt'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_save_memory',
      description:
        'Сохранить фрагмент в долговременную память ассистента для этого клиента (контекст будущих диалогов).',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          content: { type: 'string' },
        },
        required: ['content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_list_staff_members',
      description:
        'Список сотрудников (команды) тенанта: id, ФИО, email, роль, отдел, активность. Используй для получения assignedUserId при назначении задач/лидов или для отправки писем коллегам.',
      parameters: {
        type: 'object',
        properties: {
          activeOnly: {
            type: 'boolean',
            description: 'Только активные сотрудники (по умолчанию true)',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_list_ai_employees',
      description:
        'Список активных AI-сотрудников клиента: id, имя, роль, отдел, статус, режим автономности. Это не замена основному CRM-ассистенту в чате: здесь именованные специалисты с ролями, расписанием и согласованиями. Используй перед постановкой задачи или вопросом конкретному AI-сотруднику.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_assign_ai_employee_task',
      description:
        'Поставить задачу именованному AI-сотруднику (специалисту). Универсальный чат CRM всё так же доступен пользователю отдельно. Можно передать agentId или role/name для подбора сотрудника. Создаёт задачу в AI Employees, чтобы сотрудник увидел её в своём списке действий.',
      parameters: {
        type: 'object',
        properties: {
          agentId: { type: 'string', description: 'UUID AI-сотрудника из crm_list_ai_employees' },
          role: { type: 'string', description: 'Роль, например marketing_analyst, lead_manager, sales_manager' },
          name: { type: 'string', description: 'Имя AI-сотрудника, если пользователь назвал его по имени' },
          title: { type: 'string', description: 'Короткое название задачи' },
          task: { type: 'string', description: 'Что нужно сделать AI-сотруднику' },
          priority: { type: 'string', enum: ['low', 'normal', 'high', 'urgent'] },
          dueAt: { type: 'string', description: 'ISO date/time или текстовый срок, если пользователь указал' },
        },
        required: ['title', 'task'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_propose_ai_employee_action',
      description:
        'ПРЕДЛОЖИТЬ пользователю поручить работу AI-сотруднику (в т.ч. назначить его ответственным за лид/проект/компанию/контакт/задачу и вести с клиентом переписку). Ничего не выполняет: в чате под ответом появятся кнопки «Одобрить»/«Отклонить». После «Одобрить» AI-сотрудник сам берёт запись в работу. Используй ВМЕСТО вопроса «сделать?» / «напишите да». agentId бери из crm_list_ai_employees, id записи — из поиска (crm_search_leads и т.п.).',
      parameters: {
        type: 'object',
        properties: {
          agentId: { type: 'string', description: 'UUID AI-сотрудника' },
          name: { type: 'string', description: 'Имя AI-сотрудника, если agentId неизвестен' },
          entityType: { type: 'string', enum: ['lead', 'project', 'company', 'contact', 'company_task'], description: 'Тип записи (если предложение относится к конкретной записи)' },
          entityId: { type: 'string', description: 'UUID записи' },
          title: { type: 'string', description: 'Короткий заголовок предложения (до 80 символов)' },
          task: { type: 'string', description: 'Что именно AI-сотрудник должен сделать — подробно, с данными' },
          assign: { type: 'boolean', description: 'Сделать AI-сотрудника ответственным за запись (по умолчанию true, если указана запись)' },
        },
        required: ['title', 'task'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_ask_ai_employee',
      description:
        'Задать вопрос конкретному AI-сотруднику (специалисту по роли) и получить ответ на основе CRM-данных — делегирование от универсального чата. Можно передать agentId или role/name.',
      parameters: {
        type: 'object',
        properties: {
          agentId: { type: 'string', description: 'UUID AI-сотрудника из crm_list_ai_employees' },
          role: { type: 'string', description: 'Роль, например marketing_analyst, lead_manager, sales_manager' },
          name: { type: 'string', description: 'Имя AI-сотрудника' },
          question: { type: 'string', description: 'Вопрос пользователя к AI-сотруднику' },
        },
        required: ['question'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crm_send_bulk_email',
      description:
        'Массовая рассылка письма сегменту лидов или контактов. Только после ЯВНОГО согласия пользователя («рассылай», «да, отправь всем», «запускай»). Персонализирует {{name}} и {{email}} для каждого получателя. Сначала можно сделать crm_list_leads/crm_list_contacts для проверки аудитории, затем показать пользователю сводку (кол-во получателей, тему) и только после подтверждения — вызвать этот инструмент.',
      parameters: {
        type: 'object',
        properties: {
          userConfirmedSend: {
            type: 'boolean',
            description: 'Обязательно true только если пользователь прямо сейчас подтвердил рассылку',
          },
          accountId: { type: 'string', description: 'UUID почтового аккаунта из crm_list_email_accounts' },
          fromEmail: { type: 'string', description: 'Опционально: адрес-алиас «Отправлять как» этого Gmail-ящика; пусто — адрес по умолчанию' },
          subject: { type: 'string', description: 'Тема письма (поддерживает {{name}}, {{email}})' },
          bodyText: { type: 'string', description: 'Текст письма (поддерживает {{name}}, {{email}})' },
          bodyHtml: { type: 'string', description: 'HTML-тело письма (опционально)' },
          headline: { type: 'string', description: 'Заголовок в шапке фирменного письма' },
          templateId: { type: 'string', description: 'ID шаблона письма (вместо bodyText/bodyHtml)' },
          targetType: {
            type: 'string',
            enum: ['leads', 'contacts'],
            description: 'Кому рассылать: лиды или контакты',
          },
          filterStatus: { type: 'string', description: 'Фильтр по статусу (only for targetType leads: new/in_progress/won/lost; contacts: active/inactive)' },
          filterSource: { type: 'string', description: 'Фильтр по источнику лида (только для leads)' },
          filterDateFrom: { type: 'string', description: 'YYYY-MM-DD — созданы начиная с даты' },
          filterDateTo: { type: 'string', description: 'YYYY-MM-DD — созданы до даты' },
          filterSearch: { type: 'string', description: 'Поиск по имени/email (ILIKE) для сужения аудитории' },
          maxRecipients: {
            type: 'integer',
            description: 'Лимит получателей (1–500, по умолчанию 200)',
          },
        },
        required: ['userConfirmedSend', 'accountId', 'subject', 'targetType'],
      },
    },
  },
  ...CRM_EXTENDED_AI_TOOL_DEFINITIONS,
  ...CRM_PRODUCTS_AI_TOOL_DEFINITIONS,
  ...CRM_BOOKINGS_AI_TOOL_DEFINITIONS,
  ...CRM_HOTELS_AI_TOOL_DEFINITIONS,
  ...CRM_DASHBOARD_AI_TOOL_DEFINITIONS,
  ...CRM_DEALS_MEDIA_AI_TOOL_DEFINITIONS,
];

/** Воронка сделок для инструментов ИИ: id null — основная. */
type AiDealPipeline = { id: string | null; name: string; statusKind: string; dealsCount: number; stages: Array<{ value: string; outcome: 'won' | 'lost' | null }> };

type ToolCtx = {
  tenantId: string;
  userId: string;
  userEmail?: string;
  /**
   * Видимость лидов в инструментах ИИ:
   * — owner / admin / superadmin: все лиды тенанта;
   * — иначе как GET /leads: только «свои» по staff-профилю;
   * — если задано LUMIVA_AI_LEADS_TENANT_WIDE=true|1 — все лиды тенанта для любой роли (осторожно на shared-аккаунтах).
   */
  userRole?: string;
  /**
   * id строки staff_users (не users.id) для звонящего сотрудника — нужен, чтобы AI-инструменты
   * уважали персональные исключения (staff_user_permissions), а не только роль. См.
   * checkPermission() и CurrentUserPayload.staffUserId. Отсутствует для запросов не от живого
   * залогиненного сотрудника (напр. автономные AI-агенты) — в этом случае персональные
   * исключения просто не проверяются, остаётся только роль.
   */
  staffUserId?: string | null;
  /** Telegram-контекст: заполняется когда запрос пришёл через Telegram-бот */
  telegramUsername?: string;
  telegramChatId?: string;
};

/**
 * Зеркало frontend/src/dashboard/dashboardLayout.ts (DASHBOARD_CORE_WIDGET_IDS/DASHBOARD_EXTRA_WIDGET_IDS
 * + defaultLayout()) и presetCatalog.ts (PROJECTS_STYLE_PRESETS) — держать в синхроне при изменении
 * набора виджетов дашборда там. Нужно, чтобы crm_dashboard_configure мог валидировать id/slug и
 * восстановить дефолтную раскладку, если у пользователя ещё нет сохранённого на сервере layout.
 */
const DASHBOARD_CORE_WIDGET_IDS = [
  'kpi', 'profile-completion', 'quick-actions', 'calendar', 'activity-feed', 'learn-inspire',
  'leads-timeline', 'projects', 'channels-funnel', 'recent-leads', 'recent-tasks', 'staff',
  'funnel_today', 'lead_sources_week', 'recent_deals', 'birthdays',
] as const;
const DASHBOARD_EXTRA_WIDGET_IDS = [
  'projects-analytics', 'leads-analytics', 'sales-analytics',
  'products-analytics', 'bookings-analytics', 'hotels-analytics',
] as const;
const DASHBOARD_PRESET_SOURCES = ['leads', 'projects', 'sales', 'workspace'] as const;
const DASHBOARD_PRESET_SLUGS = [
  'metric-total', 'metric-amount', 'metric-owners', 'metric-won',
  'chart-status', 'chart-categories', 'table-projects',
] as const;

type DashboardWidgetSpec = {
  kind?: string;
  id?: string;
  source?: string;
  sourceRef?: string;
  slug?: string;
  title?: string;
  size?: string;
  filters?: { dateFrom?: string; dateTo?: string };
};

/** Тот же формат, что frontend/src/dashboard/dashboardLayout.ts::serializeLayout() отдаёт в JSON. */
type DashboardLayoutJson = {
  order: string[];
  hidden: string[];
  sizes: Record<string, string>;
  heights: Record<string, number>;
  presetInstances: Record<string, any>;
  titleOverrides: Record<string, string>;
  /** Раскладка уже под главную v3 (стандартные блоки, которые заменила новая главная, скрыты один раз). */
  homeV3?: boolean;
  /** Выбор цифр главной v3 — ИИ его не трогает, только переносит. */
  home?: unknown;
};

@Injectable()
export class AiToolsService {
  private readonly log = new Logger(AiToolsService.name);

  constructor(
    private readonly crmDictionaries: CrmDictionariesService,
    // Лениво достаём AiEmployeesService (тот сам инжектит AiToolsService — прямая DI-зависимость
    // была бы циклом). Нужен, чтобы «спросить ИИ-сотрудника» видел тот же снапшот, что и его
    // собственные запуски, а не урезанную копию с другими правилами прав.
    private readonly moduleRef: ModuleRef,
    @InjectRepository(Lead)
    private readonly leadsRepo: Repository<Lead>,
    @InjectRepository(Company)
    private readonly companiesRepo: Repository<Company>,
    @InjectRepository(Sale)
    private readonly salesRepo: Repository<Sale>,
    @InjectRepository(Project)
    private readonly projectsRepo: Repository<Project>,
    @InjectRepository(IntegrationConnection)
    private readonly intRepo: Repository<IntegrationConnection>,
    @InjectRepository(AiMemoryChunk)
    private readonly memoryRepo: Repository<AiMemoryChunk>,
    private readonly marketing: MarketingService,
    private readonly roi: MarketingRoiService,
    @Inject(forwardRef(() => LeadsService))
    private readonly leadsService: LeadsService,
    private readonly notesService: NotesService,
    private readonly projectsService: ProjectsService,
    private readonly quota: AiQuotaService,
    private readonly customObjects: CustomObjectsService,
    private readonly salesImport: SalesImportService,
    private readonly platformSettings: PlatformSettingsService,
    private readonly openai: AiOpenAiService,
    private readonly companies: CompaniesService,
    private readonly contacts: ContactsService,
    private readonly sales: SalesService,
    private readonly emailService: EmailService,
    private readonly automationsService: AutomationsService,
    private readonly reportsService: ReportsService,
    private readonly integrationsService: IntegrationsService,
    @InjectRepository(StaffUser)
    private readonly staffRepo: Repository<StaffUser>,
    @InjectRepository(User)
    private readonly usersRepo: Repository<User>,
    @InjectRepository(Tenant)
    private readonly tenantRepo: Repository<Tenant>,
    private readonly currencyRates: CurrencyRatesService,
    private readonly sync: WorkspaceSyncService,
    @InjectRepository(AiAgent)
    private readonly aiAgentsRepo: Repository<AiAgent>,
    @InjectRepository(AiAgentAction)
    private readonly aiAgentActionsRepo: Repository<AiAgentAction>,
    @InjectRepository(AiAgentLog)
    private readonly aiAgentLogsRepo: Repository<AiAgentLog>,
    @InjectRepository(AiAgentPermission)
    private readonly aiAgentPermissionsRepo: Repository<AiAgentPermission>,
    private readonly workspaceAreas: WorkspaceAreasService,
    private readonly productsService: ProductsService,
    private readonly bookingsCatalog: BookingsCatalogService,
    private readonly bookingsStaff: BookingsStaffService,
    private readonly bookingsAvailability: BookingsAvailabilityService,
    private readonly bookingsAnalytics: BookingsAnalyticsService,
    private readonly reservationsService: ReservationsService,
    private readonly hotelsService: HotelsService,
    private readonly hotelRoomTypesService: HotelRoomTypesService,
    private readonly hotelsPricingService: HotelsPricingService,
    private readonly hotelAnalyticsService: HotelAnalyticsService,
    private readonly hotelRoomUnitsService: HotelRoomUnitsService,
    private readonly hotelReservationsService: HotelReservationsService,
    private readonly customFieldsService: CustomFieldsService,
    private readonly rbac: RbacService,
    private readonly projectStatuses: ProjectStatusesService,
    private readonly projectTableMembers: ProjectTableMembersService,
    private readonly projectTables: ProjectTablesService,
    private readonly tenantLogs: TenantLogsService,
    private readonly dataVisibility: DataVisibilityService,
  ) {}

  /**
   * Та же проверка, что RbacGuard/@RequirePermission делает для REST — до этого AI-инструменты
   * писали в Companies/Contacts/Sales/Projects напрямую через *Service, минуя RBAC вообще, и
   * пользователь с ролью, которой обычный API/UI запретит запись, мог сделать то же самое через
   * чат. resource — тот же PermissionKey, что и в @RequirePermission(resource, action) контроллера
   * (action не проверяется и RbacGuard'ом — см. rbac.guard.ts).
   */
  private async checkPermission(
    ctx: ToolCtx,
    resource: PermissionKey,
  ): Promise<{ ok: true } | { ok: false; error: string; hint: string }> {
    const role = (ctx.userRole || 'viewer') as Parameters<RbacService['can']>[1];
    // canForUser (not can) — respects a personal allow/deny override for this specific staff
    // member (staff_user_permissions), same as the REST API's RbacGuard. Without this, an
    // explicit personal deny in Staff Permissions had zero effect through the AI chat — the
    // exact gap this pass fixes.
    const allowed = await this.rbac.canForUser(ctx.tenantId, ctx.staffUserId || '', role, resource);
    if (allowed) return { ok: true };
    return {
      ok: false,
      error: 'forbidden_insufficient_permissions',
      hint: `Роль пользователя не имеет права на "${resource}" — сообщи об этом пользователю, не пытайся обойти другим инструментом.`,
    };
  }

  /**
   * Реплицирует ProjectTableAccessGuard (project-table-access.guard.ts) для AI-инструментов
   * записи по проектам: дефолтная таблица ("main") ведёт себя как раньше (без доп. проверки —
   * её уже покрывает checkPermission(ctx, 'projects') у вызывающего инструмента), а
   * НЕ-дефолтные таблицы приватны — нужно явное членство в таблице с одной из allowedRoles
   * ролей.
   */
  private async checkProjectTableAccess(
    ctx: ToolCtx,
    projectId: string,
    allowedRoles: ProjectTableRole[],
  ): Promise<{ ok: true } | { ok: false; error: string; hint: string }> {
    if ((ctx.userRole || '').toLowerCase() === 'owner') return { ok: true }; // владелец — без ограничений
    const project = await this.projectsRepo.findOne({
      where: { id: projectId, tenantId: ctx.tenantId } as any,
      select: ['id', 'tableId'] as any,
    });
    if (!project?.tableId) return { ok: true };
    let table: { id: string; slug: string } | null = null;
    try {
      table = await this.projectTables.getOne(ctx.tenantId, project.tableId);
    } catch {
      return { ok: true }; // не найдена — пусть ошибку вернёт сам projectsService
    }
    if (!table || table.slug === 'main') return { ok: true };
    const staffUserId = await this.projectTableMembers.resolveStaffUserId(ctx.tenantId, {
      loginUserId: ctx.userId,
      email: ctx.userEmail,
    });
    const effectiveRole = staffUserId
      ? await this.projectTableMembers.resolveEffectiveRole(ctx.tenantId, table.id, staffUserId)
      : null;
    if (!effectiveRole || !allowedRoles.includes(effectiveRole)) {
      return {
        ok: false,
        error: 'no_table_access',
        hint: 'У пользователя нет доступа к этой (не дефолтной) таблице проектов — сообщи об этом, не пытайся выполнить действие иначе.',
      };
    }
    return { ok: true };
  }

  /**
   * Доступ звонящего к конкретному проекту — те же правила, что ProjectsController +
   * ProjectTableAccessGuard в REST:
   *  - владелец компании (и автономные ИИ-сотрудники, они ходят с role 'owner') — всё;
   *  - приватная (не 'main') таблица: по членству в таблице (owner/editor → write, reader → read);
   *  - основная таблица: ответственный, наблюдатель (accessMembers: editor → write, reader →
   *    read) или право projects_view_all (read).
   * Раньше ИИ-чат пропускал любого с правом 'projects' к любому проекту основной таблицы, а
   * чтение (список/карточка) не проверяло даже приватные таблицы.
   */
  private async projectAccessForCtx(
    ctx: ToolCtx,
    project: Pick<Project, 'tableId' | 'ownerUserId' | 'ownerUserIds' | 'ownerName' | 'accessMembers'>,
    cache: { tables: Map<string, string | null>; staff?: StaffUser | null; staffLoaded?: boolean; viewAll?: boolean } = { tables: new Map() },
  ): Promise<'write' | 'read' | null> {
    // Владелец компании (и автономные ИИ-сотрудники — они ходят с role 'owner') видит и меняет всё.
    if ((ctx.userRole || '').toLowerCase() === 'owner') return 'write';
    if (project.tableId) {
      if (!cache.tables.has(project.tableId)) {
        let slug: string | null = null;
        try {
          slug = (await this.projectTables.getOne(ctx.tenantId, project.tableId))?.slug ?? null;
        } catch {
          slug = null;
        }
        cache.tables.set(project.tableId, slug);
      }
      const slug = cache.tables.get(project.tableId);
      if (slug && slug !== 'main') {
        const staffUserId = await this.projectTableMembers.resolveStaffUserId(ctx.tenantId, {
          loginUserId: ctx.userId,
          email: ctx.userEmail,
        });
        const role = staffUserId
          ? await this.projectTableMembers.resolveEffectiveRole(ctx.tenantId, project.tableId, staffUserId)
          : null;
        if (!role) return null;
        return role === 'reader' ? 'read' : 'write';
      }
    }
    if ((ctx.userRole || '').toLowerCase() === 'owner') return 'write';
    if (!cache.staffLoaded) {
      cache.staff = await this.getStaffForToolCtx(ctx);
      if (!cache.staff && ctx.staffUserId) {
        cache.staff = await this.staffRepo.findOne({ where: { tenantId: ctx.tenantId, id: ctx.staffUserId } });
      }
      cache.staffLoaded = true;
    }
    const staff = cache.staff;
    if (cache.viewAll === undefined) {
      cache.viewAll = (await this.checkPermission(ctx, 'projects_view_all')).ok;
    }
    if (!staff) return cache.viewAll ? 'read' : null;
    const fullName = staff.fullName?.trim();
    const mine =
      (project.ownerUserIds || []).includes(staff.id) ||
      project.ownerUserId === staff.id ||
      (!!fullName && !!project.ownerName && project.ownerName.trim() === fullName);
    if (mine) return 'write';
    const watcher = (project.accessMembers || []).find((m) => m?.staffUserId === staff.id);
    if (watcher?.role === 'editor') return 'write';
    if (watcher || cache.viewAll) return 'read';
    return null;
  }

  private projectAccessDenied(need: 'read' | 'write') {
    return {
      ok: false as const,
      error: 'no_project_access',
      hint:
        need === 'read'
          ? 'У пользователя нет доступа к этому проекту (он не ответственный и не наблюдатель, или проект в чужой закрытой таблице) — сообщи об этом, не ищи обходных путей.'
          : 'У пользователя нет права изменять этот проект (только просмотр или нет доступа) — сообщи об этом, не ищи обходных путей.',
    };
  }

  private crmFrontendBase(): string {
    return (process.env.FRONTEND_URL || '').replace(/\/$/, '');
  }

  /** Ссылки для ответов модели: всегда пути + опционально полные URL если задан FRONTEND_URL */
  private workspaceToolLinkPayload(
    workspaceAreaId: string | null | undefined,
    objectId: string,
    analyticsUrlPath: string | null,
  ) {
    const tableUrlPath = `/workspace/${objectId}/table`;
    const base = this.crmFrontendBase();
    const out: Record<string, unknown> = {
      tableUrlPath,
      analyticsUrlPath,
    };
    if (workspaceAreaId) out.workspaceAreaId = workspaceAreaId;
    if (base) {
      out.tableUrl = `${base}${tableUrlPath}`;
      if (analyticsUrlPath) out.analyticsUrl = `${base}${analyticsUrlPath}`;
      if (workspaceAreaId) {
        out.workspaceAreaUrl = `${base}/workspace/areas/${workspaceAreaId}`;
      }
    }
    return out;
  }

  /**
   * Таблицы без области не попадают в сайдбар при открытой конкретной области (/workspace/areas/:id).
   */
  private async workspaceAreaForNewTable(
    tenantId: string,
    dto: CreateCustomObjectDto,
  ): Promise<{ dto: CreateCustomObjectDto; workspaceAreaId: string | null }> {
    if (dto.workspaceAreaId) {
      return { dto, workspaceAreaId: dto.workspaceAreaId };
    }
    const areas = await this.workspaceAreas.list(tenantId);
    const wid = areas[0]?.id ?? null;
    if (!wid) return { dto, workspaceAreaId: null };
    return {
      dto: { ...dto, workspaceAreaId: wid },
      workspaceAreaId: wid,
    };
  }

  /** Совпадает с LeadsController.isLeadMine — поиск/встречи только по лидам, видимым пользователю в CRM. */
  private isLeadMineForAi(lead: Lead, staff: StaffUser): boolean {
    const staffId = staff.id;
    const fullName = staff.fullName?.trim();
    const l = lead as any;
    if (
      Array.isArray(l.assignedUserIds) &&
      l.assignedUserIds.includes(staffId)
    ) {
      return true;
    }
    if (
      Array.isArray(l.assignedToList) &&
      fullName &&
      l.assignedToList.includes(fullName)
    ) {
      return true;
    }
    if (l.assignedUserId && l.assignedUserId === staffId) {
      return true;
    }
    if (fullName && l.assignedTo && l.assignedTo === fullName) {
      return true;
    }
    return false;
  }

  private async getStaffForToolCtx(ctx: ToolCtx): Promise<StaffUser | null> {
    const email = (ctx.userEmail || '').trim();
    if (!email) return null;
    return this.staffRepo.findOne({
      where: { tenantId: ctx.tenantId, email },
    });
  }

  /**
   * Тот же «Видимость данных» (foreign_records/amounts_visibility/contact_masking), что
   * Sales/Contacts/Companies-контроллеры применяют в REST — до этого инструменты ИИ его вообще
   * не спрашивали и отдавали суммы/контакты чужих записей текстом в чат любому сотруднику с
   * базовым правом read на модуль, независимо от настроенных владельцем ограничений (тот же
   * класс пробела, что чинился для RBAC/Departments/Deduplication в предыдущих раундах — только
   * здесь дыра была не в guard'е, а в том, что этот слой в принципе не знал о существовании
   * DataVisibilityService). ctx.userId должен быть реальным users.id (интерактивный чат от
   * живого сотрудника) — у автономных прогонов AI-сотрудников своя, отдельно проверенная модель
   * доступа (assignableEntityTypes и т.п.), туда этот метод не зовётся.
   */
  private async resolveAiDataVisibility(ctx: ToolCtx): Promise<{
    privileged: boolean;
    staffId: string | null;
    foreignRecords: string;
    amountsVisibility: string;
    contactMasking: string;
  }> {
    const payload = {
      tenantId: ctx.tenantId,
      userId: ctx.userId,
      role: ctx.userRole || 'viewer',
      email: ctx.userEmail,
      staffUserId: ctx.staffUserId ?? undefined,
    } as unknown as Parameters<DataVisibilityService['getRequestContext']>[1];
    const dvCtx = await this.dataVisibility.getRequestContext(ctx.tenantId, payload);
    if (dvCtx.privileged) {
      return { privileged: true, staffId: dvCtx.staffId, foreignRecords: 'full', amountsVisibility: 'all', contactMasking: 'show' };
    }
    const role = (ctx.userRole || 'viewer') as Parameters<DataVisibilityService['getRuleValue']>[1];
    const [foreignRecords, amountsVisibility, contactMasking] = await Promise.all([
      this.dataVisibility.getRuleValue(ctx.tenantId, role, 'foreign_records'),
      this.dataVisibility.getRuleValue(ctx.tenantId, role, 'amounts_visibility'),
      this.dataVisibility.getRuleValue(ctx.tenantId, role, 'contact_masking'),
    ]);
    return { privileged: false, staffId: dvCtx.staffId, foreignRecords, amountsVisibility, contactMasking };
  }

  private activeLeadCondition(alias: string) {
    return `NOT (
      COALESCE(${alias}.meta::jsonb, '{}'::jsonb) @> '{"deleted":true}'::jsonb
      OR COALESCE(${alias}.meta::jsonb, '{}'::jsonb) @> '{"deleted":"true"}'::jsonb
      OR COALESCE(${alias}.meta::jsonb, '{}'::jsonb) @> '{"archived":true}'::jsonb
      OR COALESCE(${alias}.meta::jsonb, '{}'::jsonb) @> '{"archived":"true"}'::jsonb
    )`;
  }

  private isLeadHiddenForAi(lead: Pick<Lead, 'meta'>): boolean {
    const meta = lead.meta as { deleted?: unknown; archived?: unknown } | null | undefined;
    return meta?.deleted === true ||
      meta?.deleted === 'true' ||
      meta?.archived === true ||
      meta?.archived === 'true';
  }

  /** Все лиды тенанта в CRM-инструментах ИИ (не путать с правами UI / GET /leads). */
  private aiSeesAllTenantLeads(ctx: ToolCtx): boolean {
    const wide = (process.env.LUMIVA_AI_LEADS_TENANT_WIDE || '').trim().toLowerCase();
    if (wide === '1' || wide === 'true' || wide === 'yes') return true;
    const r = (ctx.userRole || '').trim().toLowerCase();
    return r === 'owner' || r === 'admin' || r === 'superadmin';
  }

  private async filterLeadsByAccess(ctx: ToolCtx, leads: Lead[]): Promise<Lead[]> {
    const visibleLeads = leads.filter((lead) => !this.isLeadHiddenForAi(lead));
    if (this.aiSeesAllTenantLeads(ctx)) return visibleLeads;
    const staff = await this.getStaffForToolCtx(ctx);
    if (!staff) return [];
    return visibleLeads.filter((l) => this.isLeadMineForAi(l, staff));
  }

  private async checkLeadAccessible(
    ctx: ToolCtx,
    lead: Lead,
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    if (this.isLeadHiddenForAi(lead)) return { ok: false, error: 'lead_deleted_or_archived' };
    if (this.aiSeesAllTenantLeads(ctx)) return { ok: true };
    const staff = await this.getStaffForToolCtx(ctx);
    if (!staff) return { ok: false, error: 'no_staff_profile' };
    if (!this.isLeadMineForAi(lead, staff)) {
      return { ok: false, error: 'lead_not_accessible' };
    }
    return { ok: true };
  }

  async execute(name: string, argsJson: string, ctx: ToolCtx): Promise<string> {
    let args: Record<string, unknown> = {};
    try {
      args = argsJson ? JSON.parse(argsJson) : {};
    } catch {
      return JSON.stringify({ error: 'invalid_json_arguments' });
    }
    // Изоляция тенантов: tenant только из JWT (ctx). Модель не может сменить песочницу через аргументы.
    // Если поле всё же пришло (модель сама его вставила — своей волей или из-за инъекции в тексте,
    // на который она опиралась) — это не нормальный шум, это попытка выйти за пределы своего тенанта.
    // Событие всегда шлём в pl1 (см. tenantLogs), даже если само значение потом отбрасывается и ни
    // на что не влияет: важно, что попытка вообще была.
    if (args.tenantId != null || args.tenant_id != null) {
      const attempted = String(args.tenantId ?? args.tenant_id ?? '');
      this.tenantLogs
        .record({
          tenantId: ctx.tenantId,
          type: 'ai_security_denied',
          statusCode: 403,
          method: 'AI_TOOL',
          path: `ai-tools/${name}`,
          message: `AI tool call for "${name}" tried to pass an explicit tenantId argument (ignored; sandboxed to the caller's own tenant)`,
          meta: {
            userId: ctx.userId || null,
            staffUserId: ctx.staffUserId || null,
            attemptedTenantId: safeExcerpt(attempted, 100),
          },
        })
        .catch(() => undefined);
    }
    delete args.tenantId;
    delete args.tenant_id;
    // Короткая форма checkPermission для кейсов switch ниже, которые раньше не проверяли права
    // вообще (прочитать/изменить лиды/сделки/отели/автоматизации и т.п. через AI можно было
    // независимо от роли или персональных исключений — тот же класс пробела, что чинился в
    // остальных 41 уже проверяемых инструментах). null = разрешено, иначе — готовый JSON-ответ
    // с отказом, который нужно сразу вернуть из case.
    const gate = async (key: PermissionKey): Promise<string | null> => {
      const perm = await this.checkPermission(ctx, key);
      return perm.ok ? null : JSON.stringify(perm);
    };
    try {
      switch (name) {
        case 'crm_list_leads': {
          const g = await gate('leads'); if (g) return g;
          return JSON.stringify(await this.toolListLeads(ctx, args));
        }
        case 'crm_search_leads': {
          const g = await gate('leads'); if (g) return g;
          return JSON.stringify(await this.toolSearchLeads(ctx, args));
        }
        case 'crm_search_companies': {
          const g = await gate('companies'); if (g) return g;
          return JSON.stringify(await this.toolSearchCompanies(ctx.tenantId, args));
        }
        case 'crm_sales_summary': {
          const g = await gate('sales'); if (g) return g;
          return JSON.stringify(await this.toolSalesSummary(ctx.tenantId, args));
        }
        case 'crm_marketing_report': {
          const g = await gate('marketing'); if (g) return g;
          return JSON.stringify(await this.toolMarketingReport(ctx.tenantId, args));
        }
        case 'crm_marketing_overview': {
          const g = await gate('marketing'); if (g) return g;
          return JSON.stringify(await this.toolMarketing(ctx.tenantId, args));
        }
        case 'crm_marketing_markets': {
          const g = await gate('marketing'); if (g) return g;
          return JSON.stringify(await this.toolMarketingMarkets(ctx.tenantId, args));
        }
        case 'crm_marketing_daily_series': {
          const g = await gate('marketing'); if (g) return g;
          return JSON.stringify(await this.toolMarketingDailySeries(ctx.tenantId, args));
        }
        case 'crm_marketing_monthly_breakdown': {
          const g = await gate('marketing'); if (g) return g;
          return JSON.stringify(await this.toolMarketingMonthlyBreakdown(ctx.tenantId, args));
        }
        case 'crm_marketing_roi': {
          const g = await gate('marketing'); if (g) return g;
          return JSON.stringify(await this.toolMarketingRoi(ctx.tenantId, args));
        }
        case 'crm_workspace_create_roi_table': {
          const g = await gate('custom_objects'); if (g) return g;
          return JSON.stringify(await this.createRoiWorkspaceTable(ctx.tenantId, args));
        }
        case 'crm_marketing_integrations': {
          const g = await gate('marketing'); if (g) return g;
          return JSON.stringify(await this.toolMarketingIntegrations(ctx.tenantId));
        }
        case 'crm_list_integrations': {
          const g = await gate('settings'); if (g) return g;
          return JSON.stringify(await this.toolIntegrations(ctx.tenantId));
        }
        case 'crm_list_projects': {
          const g = await gate('projects'); if (g) return g;
          return JSON.stringify(await this.toolProjects(ctx.tenantId, args, ctx));
        }
        case 'crm_create_lead':
          return JSON.stringify(
            await this.toolCreateLead(ctx.tenantId, args, ctx),
          );
        case 'crm_create_note': {
          const g = await gate('notes'); if (g) return g;
          return JSON.stringify(
            await this.toolCreateNote(ctx.tenantId, ctx.userId, ctx.userEmail, args),
          );
        }
        case 'crm_create_project':
          return JSON.stringify(
            await this.toolCreateProject(ctx.tenantId, ctx.userId, ctx.userEmail, args, ctx),
          );
        case 'crm_dashboard_configure':
          return JSON.stringify(
            await this.toolConfigureDashboard(ctx.tenantId, ctx.userId, args),
          );
        case 'crm_workspace_list_tables': {
          const g = await gate('custom_objects'); if (g) return g;
          return JSON.stringify(await this.toolWorkspaceListTables(ctx.tenantId));
        }
        case 'crm_workspace_describe_table': {
          const g = await gate('custom_objects'); if (g) return g;
          return JSON.stringify(
            await this.toolWorkspaceDescribeTable(ctx.tenantId, args),
          );
        }
        case 'crm_workspace_create_table': {
          const g = await gate('custom_objects'); if (g) return g;
          return JSON.stringify(await this.toolWorkspaceCreateTable(ctx.tenantId, args));
        }
        case 'crm_workspace_add_field': {
          const g = await gate('custom_objects'); if (g) return g;
          return JSON.stringify(await this.toolWorkspaceAddField(ctx.tenantId, args));
        }
        case 'crm_workspace_enable_views': {
          const g = await gate('custom_objects'); if (g) return g;
          return JSON.stringify(await this.toolWorkspaceEnableViews(ctx.tenantId, args));
        }
        case 'crm_workspace_add_record': {
          const g = await gate('custom_objects'); if (g) return g;
          return JSON.stringify(await this.toolWorkspaceAddRecord(ctx.tenantId, args));
        }
        case 'crm_workspace_list_records': {
          const g = await gate('custom_objects'); if (g) return g;
          return JSON.stringify(await this.toolWorkspaceListRecords(ctx.tenantId, args, ctx));
        }
        case 'crm_workspace_analytics': {
          const g = await gate('custom_objects'); if (g) return g;
          return JSON.stringify(await this.toolWorkspaceAnalytics(ctx.tenantId, args));
        }
        case 'crm_workspace_import_marketing_channels': {
          const g = await gate('custom_objects'); if (g) return g;
          return JSON.stringify(
            await this.toolWorkspaceImportMarketingChannels(ctx.tenantId, args),
          );
        }
        case 'crm_workspace_import_marketing_monthly_breakdown': {
          const g = await gate('custom_objects'); if (g) return g;
          return JSON.stringify(
            await this.toolWorkspaceImportMarketingMonthlyBreakdown(ctx.tenantId, args),
          );
        }
        case 'crm_workspace_set_auto_refresh': {
          const g = await gate('custom_objects'); if (g) return g;
          return JSON.stringify(await this.toolWorkspaceSetAutoRefresh(ctx.tenantId, args));
        }
        case 'crm_workspace_create_marketing_table': {
          const g = await gate('custom_objects'); if (g) return g;
          return JSON.stringify(await this.toolWorkspaceCreateMarketingTable(ctx.tenantId, args));
        }
        case 'crm_workspace_add_sync_source': {
          const g = await gate('custom_objects'); if (g) return g;
          return JSON.stringify(await this.toolWorkspaceAddSyncSource(ctx.tenantId, args));
        }
        case 'crm_workspace_remove_sync_source': {
          const g = await gate('custom_objects'); if (g) return g;
          return JSON.stringify(
            await this.sync.removeSource(ctx.tenantId, String(args.objectId || '').trim(), String(args.sourceId || '').trim(), {
              deleteRows: args.deleteRows === true,
            }),
          );
        }
        case 'crm_workspace_list_sync_sources': {
          const g = await gate('custom_objects'); if (g) return g;
          const sources = await this.sync.listSources(ctx.tenantId, String(args.objectId || '').trim());
          return JSON.stringify(sources ? { ok: true, sources } : { ok: false, error: 'table_not_found' });
        }
        case 'crm_workspace_refresh_now': {
          const g = await gate('custom_objects'); if (g) return g;
          const oid = String(args.objectId || '').trim();
          return JSON.stringify(
            args.sourceId
              ? await this.sync.refreshSource(ctx.tenantId, oid, String(args.sourceId).trim())
              : await this.sync.refreshTable(ctx.tenantId, oid),
          );
        }
        case 'crm_sales_import_apply': {
          const g = await gate('sales_manage_import'); if (g) return g;
          return JSON.stringify(
            await this.toolSalesImportApply(ctx.tenantId, args),
          );
        }
        case 'crm_workspace_bulk_add_records': {
          const g = await gate('custom_objects'); if (g) return g;
          return JSON.stringify(
            await this.toolWorkspaceBulkAddRecords(ctx.tenantId, args),
          );
        }
        case 'crm_workspace_import_file': {
          const g = await gate('custom_objects'); if (g) return g;
          return JSON.stringify(await this.toolWorkspaceImportFile(ctx.tenantId, args));
        }
        case 'crm_get_lead':
          return JSON.stringify(await this.toolGetLead(ctx, args));
        case 'crm_update_lead':
          return JSON.stringify(await this.toolUpdateLead(ctx, args));
        case 'crm_get_project': {
          const g = await gate('projects'); if (g) return g;
          return JSON.stringify(await this.toolGetProject(ctx.tenantId, args, ctx));
        }
        case 'crm_update_project':
          return JSON.stringify(
            await this.toolUpdateProject(ctx.tenantId, ctx, args),
          );
        case 'crm_project_list_columns': {
          const g = await gate('projects'); if (g) return g;
          return JSON.stringify(await this.toolProjectListColumns(ctx.tenantId));
        }
        case 'crm_project_create_column': {
          const g = await gate('projects_manage'); if (g) return g;
          return JSON.stringify(
            await this.toolProjectCreateColumn(ctx.tenantId, args),
          );
        }
        case 'crm_change_project_status':
          return JSON.stringify(
            await this.toolChangeProjectStatus(ctx.tenantId, ctx, args),
          );
        case 'crm_soft_delete_project':
          return JSON.stringify(
            await this.toolSoftDeleteProject(ctx.tenantId, ctx, args),
          );
        case 'crm_deal_pipelines': {
          const g = await gate('projects'); if (g) return g;
          return JSON.stringify(await this.toolDealPipelines(ctx));
        }
        case 'crm_deal_list': {
          const g = await gate('projects'); if (g) return g;
          return JSON.stringify(await this.toolDealList(ctx, args));
        }
        case 'crm_deal_summary': {
          const g = await gate('projects'); if (g) return g;
          return JSON.stringify(await this.toolDealSummary(ctx, args));
        }
        case 'crm_deal_get': {
          const g = await gate('projects'); if (g) return g;
          return JSON.stringify(await this.toolDealGet(ctx, args));
        }
        case 'crm_deal_create':
          return JSON.stringify(await this.toolDealCreate(ctx, args));
        case 'crm_deal_update':
          return JSON.stringify(await this.toolDealUpdate(ctx, args));
        case 'crm_media_overview': {
          const g = await gate('media' as PermissionKey); if (g) return g;
          return JSON.stringify(await this.toolMediaOverview(ctx, args));
        }
        case 'crm_media_files': {
          const g = await gate('media' as PermissionKey); if (g) return g;
          return JSON.stringify(await this.toolMediaFiles(ctx, args));
        }
        case 'crm_media_links': {
          const g = await gate('media' as PermissionKey); if (g) return g;
          return JSON.stringify(await this.toolMediaLinks(ctx, args));
        }
        case 'crm_media_create_folder': {
          const g = await gate('media' as PermissionKey); if (g) return g;
          return JSON.stringify(await this.toolMediaCreateFolder(ctx, args));
        }
        case 'crm_media_create_link': {
          const g = await gate('media' as PermissionKey); if (g) return g;
          return JSON.stringify(await this.toolMediaCreateLink(ctx, args));
        }
        case 'crm_media_update_link': {
          const g = await gate('media' as PermissionKey); if (g) return g;
          return JSON.stringify(await this.toolMediaUpdateLink(ctx, args));
        }
        case 'crm_media_attach_folder': {
          const g = await gate('media' as PermissionKey); if (g) return g;
          return JSON.stringify(await this.toolMediaAttachFolder(ctx, args));
        }
        case 'crm_list_sales': {
          const g = await gate('sales'); if (g) return g;
          return JSON.stringify(await this.toolListSales(ctx, args));
        }
        case 'crm_get_sale': {
          const g = await gate('sales'); if (g) return g;
          return JSON.stringify(await this.toolGetSale(ctx, args));
        }
        case 'crm_update_sale':
          return JSON.stringify(await this.toolUpdateSale(ctx, args));
        case 'crm_create_company':
          return JSON.stringify(await this.toolCreateCompany(ctx, args));
        case 'crm_get_company': {
          const g = await gate('companies'); if (g) return g;
          return JSON.stringify(await this.toolGetCompany(ctx, args));
        }
        case 'crm_update_company':
          return JSON.stringify(await this.toolUpdateCompany(ctx, args));
        case 'crm_delete_company':
          return JSON.stringify(await this.toolDeleteCompany(ctx, args));
        case 'crm_list_contacts': {
          const g = await gate('contacts'); if (g) return g;
          return JSON.stringify(await this.toolListContacts(ctx, args));
        }
        case 'crm_get_contact': {
          const g = await gate('contacts'); if (g) return g;
          return JSON.stringify(await this.toolGetContact(ctx, args));
        }
        case 'crm_create_contact':
          return JSON.stringify(await this.toolCreateContact(ctx, args));
        case 'crm_update_contact':
          return JSON.stringify(await this.toolUpdateContact(ctx, args));
        case 'crm_delete_contact':
          return JSON.stringify(await this.toolDeleteContact(ctx, args));
        case 'crm_list_notes': {
          const g = await gate('notes'); if (g) return g;
          return JSON.stringify(await this.toolListNotes(ctx.tenantId, ctx, args));
        }
        case 'crm_update_note': {
          const g = await gate('notes'); if (g) return g;
          return JSON.stringify(
            await this.toolUpdateNote(ctx.tenantId, ctx, args),
          );
        }
        case 'crm_delete_note': {
          const g = await gate('notes'); if (g) return g;
          return JSON.stringify(
            await this.toolDeleteNote(ctx.tenantId, ctx, args),
          );
        }
        case 'crm_workspace_update_record': {
          const g = await gate('custom_objects'); if (g) return g;
          return JSON.stringify(
            await this.toolWorkspaceUpdateRecord(ctx.tenantId, args),
          );
        }
        case 'crm_workspace_delete_record': {
          const g = await gate('custom_objects'); if (g) return g;
          return JSON.stringify(
            await this.toolWorkspaceDeleteRecord(ctx.tenantId, args),
          );
        }
        case 'crm_sync_marketing_integration': {
          const g = await gate('marketing'); if (g) return g;
          return JSON.stringify(
            await this.toolSyncMarketingIntegration(ctx.tenantId, args),
          );
        }
        case 'crm_generate_image':
          return JSON.stringify(
            await this.toolGenerateImage(ctx.tenantId, ctx.userId, args),
          );
        case 'crm_save_memory':
          return JSON.stringify(
            await this.toolSaveMemory(ctx.tenantId, ctx.userId, args),
          );
        case 'crm_list_staff_members': {
          const g = await gate('staff'); if (g) return g;
          return JSON.stringify(await this.toolListStaffMembers(ctx.tenantId, args));
        }
        case 'crm_list_ai_employees':
          return JSON.stringify(await this.toolListAiEmployees(ctx.tenantId));
        case 'crm_assign_ai_employee_task':
          return JSON.stringify(await this.toolAssignAiEmployeeTask(ctx, args));
        case 'crm_propose_ai_employee_action':
          return JSON.stringify(await this.toolProposeAiEmployeeAction(ctx, args));
        case 'crm_ask_ai_employee':
          return JSON.stringify(await this.toolAskAiEmployee(ctx, args));
        case 'crm_send_bulk_email': {
          const g = await gate('email'); if (g) return g;
          return JSON.stringify(await this.toolSendBulkEmail(ctx, args));
        }
        case 'crm_list_company_tasks': {
          const g = await gate('companies_manage_tasks'); if (g) return g;
          return JSON.stringify(
            await this.toolListCompanyTasks(ctx.tenantId, args),
          );
        }
        case 'crm_create_company_task':
          return JSON.stringify(
            await this.toolCreateCompanyTask(ctx, args),
          );
        case 'crm_update_company_task':
          return JSON.stringify(
            await this.toolUpdateCompanyTask(ctx, args),
          );
        case 'crm_delete_company_task':
          return JSON.stringify(
            await this.toolDeleteCompanyTask(ctx, args),
          );
        case 'crm_list_lead_meetings':
          return JSON.stringify(await this.toolListLeadMeetings(ctx, args));
        case 'crm_add_lead_meeting':
          return JSON.stringify(await this.toolAddLeadMeeting(ctx, args));
        case 'crm_update_lead_meeting':
          return JSON.stringify(
            await this.toolUpdateLeadMeeting(ctx, args),
          );
        case 'crm_remove_lead_meeting':
          return JSON.stringify(
            await this.toolRemoveLeadMeeting(ctx, args),
          );
        case 'crm_list_email_accounts': {
          const g = await gate('email'); if (g) return g;
          return JSON.stringify(await this.toolListEmailAccounts(ctx.tenantId));
        }
        case 'crm_list_email_templates': {
          const g = await gate('email'); if (g) return g;
          return JSON.stringify(await this.toolListEmailTemplates(ctx.tenantId, args));
        }
        case 'crm_preview_email_template': {
          const g = await gate('email'); if (g) return g;
          return JSON.stringify(
            await this.toolPreviewEmailTemplate(ctx.tenantId, args),
          );
        }
        case 'crm_draft_client_email': {
          const g = await gate('email'); if (g) return g;
          return JSON.stringify(await this.toolDraftClientEmail(ctx.tenantId, args));
        }
        case 'crm_send_approved_client_email': {
          const g = await gate('email'); if (g) return g;
          return JSON.stringify(
            await this.toolSendApprovedClientEmail(ctx.tenantId, args),
          );
        }
        case 'crm_list_automations': {
          const g = await gate('tools_automation'); if (g) return g;
          return JSON.stringify(await this.toolListAutomations(ctx.tenantId, args));
        }
        case 'crm_create_automation': {
          const g = await gate('tools_automation'); if (g) return g;
          return JSON.stringify(await this.toolCreateAutomation(ctx.tenantId, args));
        }
        case 'crm_update_automation': {
          const g = await gate('tools_automation'); if (g) return g;
          return JSON.stringify(await this.toolUpdateAutomation(ctx.tenantId, args));
        }
        case 'crm_delete_automation': {
          const g = await gate('tools_automation'); if (g) return g;
          return JSON.stringify(await this.toolDeleteAutomation(ctx.tenantId, args));
        }
        case 'crm_preview_crm_report': {
          const g = await gate('analytics'); if (g) return g;
          return JSON.stringify(await this.toolPreviewCrmReport(ctx.tenantId, args));
        }
        case 'crm_send_crm_report_email': {
          const g = await gate('analytics'); if (g) return g;
          return JSON.stringify(await this.toolSendCrmReportEmail(ctx.tenantId, args));
        }
        case 'crm_mailchimp_subscribe': {
          const g = await gate('marketing'); if (g) return g;
          return JSON.stringify(
            await this.toolMailchimpSubscribe(ctx.tenantId, args),
          );
        }

        // ---- Товары ----
        case 'crm_product_create':
          return JSON.stringify(await this.toolProductCreate(ctx, args));
        case 'crm_product_create_category':
          return JSON.stringify(await this.toolProductCreateCategory(ctx, args));
        case 'crm_product_search': {
          const g = await gate('products'); if (g) return g;
          return JSON.stringify(await this.toolProductSearch(ctx.tenantId, args));
        }
        case 'crm_product_get': {
          const g = await gate('products'); if (g) return g;
          return JSON.stringify(await this.toolProductGet(ctx.tenantId, args));
        }
        case 'crm_product_list_categories': {
          const g = await gate('products'); if (g) return g;
          return JSON.stringify(await this.productsService.listCategories(ctx.tenantId));
        }
        case 'crm_product_update_price':
          return JSON.stringify(await this.toolProductUpdatePrice(ctx, args));
        case 'crm_product_update_status':
          return JSON.stringify(await this.toolProductUpdateStatus(ctx, args));
        case 'crm_product_bulk_update':
          return JSON.stringify(await this.toolProductBulkUpdate(ctx, args));
        case 'crm_product_adjust_stock':
          return JSON.stringify(await this.toolProductAdjustStock(ctx, args));

        // ---- Бронирования ----
        case 'crm_booking_list_locations': {
          const g = await gate('bookings'); if (g) return g;
          return JSON.stringify(await this.bookingsCatalog.listLocations(ctx.tenantId));
        }
        case 'crm_booking_list_services': {
          const g = await gate('bookings'); if (g) return g;
          return JSON.stringify(await this.bookingsCatalog.listServices(ctx.tenantId));
        }
        case 'crm_booking_list_resources': {
          const g = await gate('bookings'); if (g) return g;
          return JSON.stringify(await this.bookingsCatalog.listResources(ctx.tenantId));
        }
        case 'crm_booking_list_staff': {
          const g = await gate('bookings'); if (g) return g;
          return JSON.stringify(await this.bookingsStaff.listStaff(ctx.tenantId));
        }
        case 'crm_booking_check_availability': {
          const g = await gate('bookings'); if (g) return g;
          return JSON.stringify(await this.toolBookingCheckAvailability(ctx.tenantId, args));
        }
        case 'crm_booking_search': {
          const g = await gate('bookings'); if (g) return g;
          return JSON.stringify(await this.toolBookingSearch(ctx.tenantId, args));
        }
        case 'crm_booking_get': {
          const g = await gate('bookings'); if (g) return g;
          return JSON.stringify(
            await this.reservationsService.findOne(ctx.tenantId, String(args.reservationId || '')),
          );
        }
        case 'crm_booking_create':
          return JSON.stringify(await this.toolBookingCreate(ctx, args));
        case 'crm_booking_update':
          return JSON.stringify(await this.toolBookingUpdate(ctx, args));
        case 'crm_booking_set_status': {
          const action = String(args.action || '');
          const map: Record<
            string,
            { confirmField: string | null; method: 'confirm' | 'cancelByBusiness' | 'reject' | 'checkIn' | 'complete' | 'markNoShow' }
          > = {
            confirm: { confirmField: 'userConfirmed', method: 'confirm' },
            cancel: { confirmField: 'userConfirmed', method: 'cancelByBusiness' },
            reject: { confirmField: 'userConfirmed', method: 'reject' },
            check_in: { confirmField: null, method: 'checkIn' },
            complete: { confirmField: null, method: 'complete' },
            mark_no_show: { confirmField: null, method: 'markNoShow' },
          };
          const cfg = map[action];
          if (!cfg) return JSON.stringify({ ok: false, error: 'invalid_action', allowed: Object.keys(map) });
          return JSON.stringify(await this.toolBookingTransition(ctx, args, cfg.confirmField, cfg.method));
        }
        case 'crm_booking_manage_location':
          return JSON.stringify(await this.toolBookingManageLocation(ctx, args));
        case 'crm_booking_manage_service':
          return JSON.stringify(await this.toolBookingManageService(ctx, args));
        case 'crm_booking_manage_resource':
          return JSON.stringify(await this.toolBookingManageResource(ctx, args));
        case 'crm_booking_manage_location_closure':
          return JSON.stringify(await this.toolBookingManageLocationClosure(ctx, args));
        case 'crm_booking_manage_staff_profile':
          return JSON.stringify(await this.toolBookingManageStaffProfile(ctx, args));
        case 'crm_booking_manage_staff_time_off':
          return JSON.stringify(await this.toolBookingManageStaffTimeOff(ctx, args));
        case 'crm_booking_analytics': {
          const g = await gate('bookings'); if (g) return g;
          return JSON.stringify(await this.toolBookingAnalytics(ctx.tenantId, args));
        }

        // ---- Отзывы отелей (Отели → Отзывы) ----
        case 'crm_reviews_overview': {
          const g = await gate('hotels'); if (g) return g;
          return JSON.stringify(await this.toolReviewsOverview(ctx, args));
        }
        case 'crm_reviews_list': {
          const g = await gate('hotels'); if (g) return g;
          return JSON.stringify(await this.toolReviewsList(ctx, args));
        }
        case 'crm_reviews_get': {
          const g = await gate('hotels'); if (g) return g;
          const { reviews, access } = await this.reputationServices();
          await access.assertReview(this.reviewsActor(ctx), String(args.reviewId || ''));
          const c: any = await reviews.card(ctx.tenantId, String(args.reviewId || ''));
          return JSON.stringify({
            id: c.id, hotel: c.hotel?.name, platform: c.platform, rating10: c.rating10, ratingRaw: c.ratingRaw, ratingScale: c.ratingScale,
            author: c.author, lang: c.lang, publishedAt: c.publishedAt, status: c.status, title: c.title, text: c.text, translation: c.textTranslated,
            subRatings: c.subRatings, topics: c.topics, versions: c.versions, replies: c.replies.map((r: any) => ({ source: r.source, status: r.status, text: r.text, at: r.postedAt })),
            hasReply: c.hasReply, replyMode: c.replyMode, draft: c.aiDraft, url: c.reviewUrl || c.sourceUrl, crmLink: `/hotels/reviews?review=${c.id}`,
          });
        }
        case 'crm_reviews_draft_reply': {
          const g = await gate('hotels'); if (g) return g;
          // черновик готовит только ИИ-менеджер отзывов (журнал сотрудника, пометка в карточке); без него — нельзя
          const { ReputationAgentService } = await import('../hotel-reputation/reputation-agent.service.js');
          const agentSvc = this.moduleRef.get(ReputationAgentService, { strict: false });
          await (await this.reputationServices()).access.assertReview(this.reviewsActor(ctx), String(args.reviewId || ''));
          const d = await agentSvc.draftReview(ctx.tenantId, String(args.reviewId || ''), args.tone ? String(args.tone) : undefined, 'chat');
          return JSON.stringify({ ok: true, draft: d.aiDraft, preparedBy: d.agentName, note: 'Черновик сохранён в карточке отзыва. Отправляет ответ человек: /hotels/reviews?review=' + String(args.reviewId || '') });
        }

        // ---- Система резервации / Отели ----
        case 'crm_hotel_list': {
          const g = await gate('hotels'); if (g) return g;
          return JSON.stringify(await this.hotelsService.list(ctx.tenantId));
        }
        case 'crm_hotel_get': {
          const g = await gate('hotels'); if (g) return g;
          return JSON.stringify(await this.hotelsService.get(ctx.tenantId, String(args.hotelId || '')));
        }
        case 'crm_hotel_list_room_types': {
          const g = await gate('hotels'); if (g) return g;
          return JSON.stringify(
            await this.hotelRoomTypesService.list(ctx.tenantId, String(args.hotelId || '')),
          );
        }
        case 'crm_hotel_list_market_groups': {
          const g = await gate('hotels'); if (g) return g;
          return JSON.stringify(
            await this.hotelsPricingService.listMarketGroups(ctx.tenantId, String(args.hotelId || '')),
          );
        }
        case 'crm_hotel_list_markets': {
          const g = await gate('hotels'); if (g) return g;
          return JSON.stringify(await this.toolHotelListMarketPrices(ctx.tenantId, args));
        }
        case 'crm_hotel_create':
          return JSON.stringify(await this.toolHotelCreate(ctx, args));
        case 'crm_hotel_create_room_type':
          return JSON.stringify(await this.toolHotelCreateRoomType(ctx, args));
        case 'crm_hotel_list_room_units': {
          const g = await gate('hotels'); if (g) return g;
          return JSON.stringify(await this.toolHotelListRoomUnits(ctx.tenantId, args));
        }
        case 'crm_hotel_manage_room_unit':
          return JSON.stringify(await this.toolHotelManageRoomUnit(ctx, args));
        case 'crm_hotel_list_occupancy_types': {
          const g = await gate('hotels'); if (g) return g;
          return JSON.stringify(await this.toolHotelListOccupancyTypes(ctx.tenantId, args));
        }
        case 'crm_hotel_manage_occupancy_type':
          return JSON.stringify(await this.toolHotelManageOccupancyType(ctx, args));
        case 'crm_hotel_update_room_type':
          return JSON.stringify(await this.toolHotelUpdateRoomType(ctx, args));
        case 'crm_hotel_analytics': {
          const g = await gate('hotels'); if (g) return g;
          return JSON.stringify(await this.toolHotelAnalytics(ctx.tenantId, args));
        }
        case 'crm_hotel_get_daily_rates': {
          const g = await gate('hotels'); if (g) return g;
          return JSON.stringify(await this.toolHotelGetDailyRates(ctx.tenantId, args));
        }
        case 'crm_hotel_update_rate': {
          const g = await gate('hotels_manage_pricing'); if (g) return g;
          return JSON.stringify(await this.toolHotelUpdateRate(ctx.tenantId, args));
        }
        case 'crm_hotel_set_stop_sale': {
          const g = await gate('hotels_manage_pricing'); if (g) return g;
          return JSON.stringify(await this.toolHotelSetStopSale(ctx.tenantId, args));
        }
        case 'crm_hotel_reservation_search': {
          const g = await gate('hotels'); if (g) return g;
          return JSON.stringify(await this.hotelReservationsService.list(ctx.tenantId, {
            hotelId: args.hotelId ? String(args.hotelId) : undefined,
            roomTypeId: args.roomTypeId ? String(args.roomTypeId) : undefined,
            status: args.status ? String(args.status) : undefined,
            market: args.market ? String(args.market) : undefined,
            search: args.search ? String(args.search) : undefined,
            // период рекламируется только в MCP (см. mcp.catalog.ts)
            from: args.from ? String(args.from) : undefined,
            to: args.to ? String(args.to) : undefined,
            dateField: args.dateField ? (String(args.dateField) as 'checkIn') : undefined,
          }));
        }
        case 'crm_hotel_reservation_get': {
          const g = await gate('hotels'); if (g) return g;
          return JSON.stringify(
            await this.hotelReservationsService.get(ctx.tenantId, String(args.reservationId || '')),
          );
        }
        case 'crm_hotel_reservation_create': {
          const g = await gate('hotels_manage_reservations'); if (g) return g;
          return JSON.stringify(await this.toolHotelReservationCreate(ctx.tenantId, args));
        }
        case 'crm_hotel_reservation_update': {
          const g = await gate('hotels_manage_reservations'); if (g) return g;
          return JSON.stringify(await this.toolHotelReservationUpdate(ctx.tenantId, args));
        }

        default:
          // Модель вызвала функцию, которой нет в её же схеме tools — реального клиентского
          // сценария для этого почти нет (обычно так проявляется инъекция из чужого текста,
          // которую модель приняла за настоящий вызов инструмента). Не выполняем ничего сверх
          // ответа об ошибке, но фиксируем для pl1.
          this.tenantLogs
            .record({
              tenantId: ctx.tenantId,
              type: 'ai_security_denied',
              statusCode: 403,
              method: 'AI_TOOL',
              path: `ai-tools/${name}`,
              message: `AI tool call requested an unknown/disallowed function name: "${name}"`,
              meta: { userId: ctx.userId || null, staffUserId: ctx.staffUserId || null },
            })
            .catch(() => undefined);
          return JSON.stringify({ error: 'unknown_tool', name });
      }
    } catch (e: any) {
      this.log.warn(`Tool ${name} failed: ${e?.message || e}`);
      const msg = String(e?.message || 'tool_failed');
      return JSON.stringify({
        error: msg,
        tool: name,
        // Частый случай: модель подставила имя/код/«0» вместо UUID — без подсказки она гадала дальше.
        ...(/invalid input syntax for type uuid/i.test(msg)
          ? { hint: 'В поле id передано не UUID. Сначала найди запись соответствующим инструментом списка/поиска и возьми её id; не подставляй имена, коды или числа.' }
          : {}),
      });
    }
  }

  /* ---------- Товары ---------- */

  private async toolProductSearch(tenantId: string, args: Record<string, unknown>) {
    const limit = Math.min(30, Math.max(1, Number(args.limit) || 10));
    const result = await this.productsService.listProducts(tenantId, {
      search: args.query ? String(args.query) : undefined,
      categoryId: args.categoryId ? String(args.categoryId) : undefined,
      status: args.status ? String(args.status) : undefined,
      limit,
    } as any);
    return result;
  }

  private async toolProductGet(tenantId: string, args: Record<string, unknown>) {
    return this.productsService.getProduct(tenantId, String(args.productId || ''));
  }

  /** categoryId (реальный UUID) в приоритете; иначе резолвит category по имени (без учёта
   * регистра) среди уже существующих категорий тенанта, а если такой нет — создаёт новую. Раньше
   * запрос "добавь в категорию Продукты" без готового UUID просто не создавал категорию. */
  private async resolveOrCreateCategoryId(
    tenantId: string,
    categoryId?: string,
    categoryName?: string,
  ): Promise<{ categoryId: string | undefined; createdCategory: boolean }> {
    if (categoryId) return { categoryId, createdCategory: false };
    const name = categoryName?.trim();
    if (!name) return { categoryId: undefined, createdCategory: false };
    const existing = await this.productsService.listCategories(tenantId);
    const match = existing.find((c) => c.name.trim().toLowerCase() === name.toLowerCase());
    if (match) return { categoryId: match.id, createdCategory: false };
    const created = await this.productsService.createCategory(tenantId, { name });
    return { categoryId: created.id, createdCategory: true };
  }

  private async toolProductCreateCategory(ctx: ToolCtx, args: Record<string, unknown>) {
    const perm = await this.checkPermission(ctx, 'products_manage_fields');
    if (!perm.ok) return perm;
    const name = String(args.name || '').trim();
    if (!name) return { ok: false, error: 'name_required' };
    const category = await this.productsService.createCategory(ctx.tenantId, {
      name,
      parentId: args.parentId ? String(args.parentId) : undefined,
      color: args.color ? String(args.color) : undefined,
    });
    return { ok: true, category: { id: category.id, name: category.name, slug: category.slug } };
  }

  private async toolProductCreate(ctx: ToolCtx, args: Record<string, unknown>) {
    const perm = await this.checkPermission(ctx, 'products');
    if (!perm.ok) return perm;
    const name = String(args.name || '').trim();
    if (!name) return { ok: false, error: 'name_required' };
    const { categoryId, createdCategory } = await this.resolveOrCreateCategoryId(
      ctx.tenantId,
      args.categoryId ? String(args.categoryId) : undefined,
      args.category ? String(args.category) : undefined,
    );
    const currency = args.currency
      ? String(args.currency)
      : await this.productsService.resolveDefaultCurrency(ctx.tenantId);
    const product = await this.productsService.createProduct(ctx.tenantId, {
      name,
      sku: args.sku ? String(args.sku) : undefined,
      description: args.description ? String(args.description) : undefined,
      categoryId,
      status: args.status ? String(args.status) : undefined,
      price: args.price !== undefined ? Number(args.price) : undefined,
      costPrice: args.costPrice !== undefined ? Number(args.costPrice) : undefined,
      currency,
      unit: args.unit ? String(args.unit) : undefined,
      quantity: args.quantity !== undefined ? Number(args.quantity) : undefined,
      barcode: args.barcode ? String(args.barcode) : undefined,
      tags: Array.isArray(args.tags) ? (args.tags as unknown[]).map(String) : undefined,
    });
    return {
      ok: true,
      product: { id: product.id, name: product.name, sku: product.sku, price: product.price, currency: product.currency, quantity: product.quantity },
      ...(createdCategory ? { createdCategory: true, categoryId } : {}),
    };
  }

  private async toolProductUpdatePrice(ctx: ToolCtx, args: Record<string, unknown>) {
    const perm = await this.checkPermission(ctx, 'products');
    if (!perm.ok) return perm;
    if (args.userConfirmedPriceChange !== true) {
      return {
        ok: false,
        error: 'userConfirmedPriceChange_must_be_true',
        hint: 'Сначала покажи текущую и новую цену пользователю и дождись явного согласия.',
      };
    }
    const productId = String(args.productId || '');
    if (!productId) return { ok: false, error: 'productId_required' };
    const dto: Record<string, unknown> = {};
    if (args.price !== undefined) dto.price = Number(args.price);
    if (args.costPrice !== undefined) dto.costPrice = Number(args.costPrice);
    if (args.currency !== undefined) dto.currency = String(args.currency);
    if (args.salePrice !== undefined) dto.salePrice = Number(args.salePrice);
    if (args.saleStartAt !== undefined) dto.saleStartAt = String(args.saleStartAt);
    if (args.saleEndAt !== undefined) dto.saleEndAt = String(args.saleEndAt);
    const product = await this.productsService.updateProduct(ctx.tenantId, productId, dto as any, ctx.userId);
    return { ok: true, product };
  }

  private async toolProductUpdateStatus(ctx: ToolCtx, args: Record<string, unknown>) {
    const perm = await this.checkPermission(ctx, 'products');
    if (!perm.ok) return perm;
    if (args.userConfirmedStatusChange !== true) {
      return {
        ok: false,
        error: 'userConfirmedStatusChange_must_be_true',
        hint: 'Сначала озвучь пользователю, на какой статус меняешь товар, и дождись согласия.',
      };
    }
    const productId = String(args.productId || '');
    const status = String(args.status || '');
    if (!productId || !status) return { ok: false, error: 'productId_and_status_required' };
    const product = await this.productsService.updateProduct(
      ctx.tenantId,
      productId,
      { status } as any,
      ctx.userId,
    );
    return { ok: true, product };
  }

  private async toolProductBulkUpdate(ctx: ToolCtx, args: Record<string, unknown>) {
    const perm = await this.checkPermission(ctx, 'products');
    if (!perm.ok) return perm;
    if (args.userConfirmedBulkUpdate !== true) {
      return {
        ok: false,
        error: 'userConfirmedBulkUpdate_must_be_true',
        hint: 'Сначала покажи пользователю список затронутых товаров и дождись согласия.',
      };
    }
    const productIds = Array.isArray(args.productIds)
      ? (args.productIds as unknown[]).map((v) => String(v)).filter(Boolean)
      : [];
    if (!productIds.length) return { ok: false, error: 'productIds_required' };
    const result = await this.productsService.bulkUpdateProducts(ctx.tenantId, {
      productIds,
      categoryId: args.categoryId ? String(args.categoryId) : undefined,
      status: args.status ? String(args.status) : undefined,
      tagsToAdd: Array.isArray(args.tagsToAdd) ? (args.tagsToAdd as unknown[]).map(String) : undefined,
      tagsToRemove: Array.isArray(args.tagsToRemove) ? (args.tagsToRemove as unknown[]).map(String) : undefined,
    });
    return { ok: true, ...result };
  }

  private async toolProductAdjustStock(ctx: ToolCtx, args: Record<string, unknown>) {
    const perm = await this.checkPermission(ctx, 'products_manage_stock');
    if (!perm.ok) return perm;
    if (args.userConfirmedStockAdjust !== true) {
      return {
        ok: false,
        error: 'userConfirmedStockAdjust_must_be_true',
        hint: 'Сначала озвучь пользователю величину корректировки остатка и дождись согласия.',
      };
    }
    const productId = String(args.productId || '');
    const delta = Number(args.delta);
    if (!productId || !Number.isFinite(delta) || delta === 0) {
      return { ok: false, error: 'productId_and_nonzero_delta_required' };
    }
    const movement = await this.productsService.adjustStock(ctx.tenantId, ctx.userId, {
      productId,
      variantId: args.variantId ? String(args.variantId) : undefined,
      locationId: args.locationId ? String(args.locationId) : undefined,
      delta,
      reason: args.reason ? String(args.reason) : undefined,
    });
    return { ok: true, movement };
  }

  /* ---------- Бронирования ---------- */

  private async toolBookingCheckAvailability(tenantId: string, args: Record<string, unknown>) {
    const startAt = new Date(String(args.startAt || ''));
    const endAt = new Date(String(args.endAt || ''));
    return this.bookingsAvailability.inspectSlot(tenantId, {
      staffUserId: args.staffUserId ? String(args.staffUserId) : undefined,
      resourceId: args.resourceId ? String(args.resourceId) : undefined,
      startAt,
      endAt,
    });
  }

  private async toolBookingSearch(tenantId: string, args: Record<string, unknown>) {
    const limit = Math.min(50, Math.max(1, Number(args.limit) || 15));
    const query = args.query ? String(args.query) : undefined;
    const from = args.from ? String(args.from) : undefined;
    const to = args.to ? String(args.to) : undefined;
    const baseFilters = {
      from,
      to,
      status: args.status ? String(args.status) : undefined,
      staffUserId: args.staffUserId ? String(args.staffUserId) : undefined,
      locationId: args.locationId ? String(args.locationId) : undefined,
      serviceId: args.serviceId ? String(args.serviceId) : undefined,
    };
    const primary = await this.reservationsService.list(tenantId, { ...baseFilters, search: query });
    const results = primary.slice(0, limit);
    if (results.length || !query || !(from || to)) {
      return { results };
    }
    // Раньше модель должна была САМА догадаться повторить вызов без имени, когда поиск с
    // именем дал пусто (напр. "Александр" в базе vs "Александра" у пользователя) — на
    // практике она чаще просто сообщала "не найдено", не пытаясь ещё раз. Теперь второй,
    // более широкий поиск (без query) выполняется здесь же, за один вызов инструмента.
    const byDate = await this.reservationsService.list(tenantId, { ...baseFilters, search: undefined });
    return {
      results: [],
      note: byDate.length
        ? `По имени "${query}" на эту дату/период ничего не найдено, но БЕЗ фильтра по имени нашлось ${byDate.length} запись(ей) — см. possibleMatchesByDate. Имя в базе может отличаться от того, что назвал пользователь (опечатка/другое имя, напр. "Александр" вместо "Александра"). Покажи пользователю найденные записи (имя из базы, время, услугу) и уточни, это ли нужная — НЕ говори просто "не найдено".`
        : `Ничего не найдено ни по имени "${query}", ни по тому же периоду без фильтра по имени — похоже, брони на этот период действительно нет.`,
      possibleMatchesByDate: byDate.slice(0, limit),
    };
  }

  private async toolBookingCreate(ctx: ToolCtx, args: Record<string, unknown>) {
    const perm = await this.checkPermission(ctx, 'bookings');
    if (!perm.ok) return perm;
    if (args.userConfirmedBooking !== true) {
      return {
        ok: false,
        error: 'userConfirmedBooking_must_be_true',
        hint: 'Сначала озвучь клиента, мастера/услугу, дату и время пользователю и дождись согласия.',
      };
    }
    const locationId = String(args.locationId || '');
    const startAt = String(args.startAt || '');
    const endAt = String(args.endAt || '');
    if (!locationId || !startAt || !endAt) {
      return { ok: false, error: 'locationId_startAt_endAt_required' };
    }
    const actingStaffUserId = await this.reservationsService.findActingStaffUserId(
      ctx.tenantId,
      ctx.userEmail,
    );
    const reservation = await this.reservationsService.create(
      ctx.tenantId,
      {
        locationId,
        serviceId: args.serviceId ? String(args.serviceId) : undefined,
        staffUserId: args.staffUserId ? String(args.staffUserId) : undefined,
        resourceId: args.resourceId ? String(args.resourceId) : undefined,
        startAt,
        endAt,
        participants: args.participants !== undefined ? Number(args.participants) : undefined,
        customerName: args.customerName ? String(args.customerName) : undefined,
        customerPhone: args.customerPhone ? String(args.customerPhone) : undefined,
        customerEmail: args.customerEmail ? String(args.customerEmail) : undefined,
        price: args.price !== undefined ? String(args.price) : undefined,
        currency: args.currency ? String(args.currency) : undefined,
      },
      actingStaffUserId,
    );
    return { ok: true, reservation };
  }

  /**
   * Если reservationId не найден — не просто "not found": ищем среди броней тенанта
   * ближайший по расстоянию Левенштейна id (см. ReservationsService.findNearestByTypo) —
   * частый случай, когда модель перепечатывает UUID из своего же текста и путает 1 символ.
   * Найденное только ПРЕДЛАГАЕМ модели (не подставляем и не выполняем автоматически).
   */
  private async suggestReservationIdOnNotFound(tenantId: string, wrongId: string) {
    const near = await this.reservationsService.findNearestByTypo(tenantId, wrongId).catch(() => null);
    if (!near) return { ok: false, error: 'reservation_not_found' };
    return {
      ok: false,
      error: 'reservation_not_found',
      hint: 'reservationId не существует — похоже на опечатку в UUID (модель могла перепечатать его из своего текста, а не взять из результата инструмента). Ниже — ближайшая реальная запись по этому тенанту; если это она, повтори вызов с её настоящим id, ничего не выдумывая.',
      closestMatch: {
        id: near.id,
        customerName: near.customerName,
        startAt: near.startAt,
        serviceId: near.serviceId,
        staffUserId: near.staffUserId,
      },
    };
  }

  private async toolBookingUpdate(ctx: ToolCtx, args: Record<string, unknown>) {
    const perm = await this.checkPermission(ctx, 'bookings');
    if (!perm.ok) return perm;
    if (args.userConfirmedChange !== true) {
      return {
        ok: false,
        error: 'userConfirmedChange_must_be_true',
        hint: 'Сначала озвучь пользователю, что именно меняется в брони, и дождись согласия.',
      };
    }
    const reservationId = String(args.reservationId || '');
    if (!reservationId) return { ok: false, error: 'reservationId_required' };
    const actingStaffUserId = await this.reservationsService.findActingStaffUserId(
      ctx.tenantId,
      ctx.userEmail,
    );
    // Раньше здесь пропускались только startAt/endAt/staffUserId/resourceId — смена услуги
    // (serviceId) не имела параметра в схеме инструмента вообще, из-за чего модель не могла
    // её передать: сервис-слой (ReservationsService.update) и так принимает любое поле брони.
    const dto: Record<string, unknown> = {};
    for (const key of [
      'startAt', 'endAt', 'staffUserId', 'resourceId', 'serviceId', 'locationId',
      'customerName', 'customerPhone', 'customerEmail', 'participants',
      'price', 'currency', 'paymentStatus',
    ]) {
      if (args[key] === undefined) continue;
      dto[key] = key === 'participants' ? Number(args[key]) : args[key];
    }
    if (!Object.keys(dto).length) return { ok: false, error: 'no_fields_to_update' };
    let reservation;
    try {
      reservation = await this.reservationsService.update(ctx.tenantId, reservationId, dto, actingStaffUserId);
    } catch (e: any) {
      if (e instanceof NotFoundException) {
        return this.suggestReservationIdOnNotFound(ctx.tenantId, reservationId);
      }
      throw e;
    }
    return { ok: true, reservation };
  }

  private async toolBookingTransition(
    ctx: ToolCtx,
    args: Record<string, unknown>,
    confirmField: string | null,
    method: 'confirm' | 'cancelByBusiness' | 'reject' | 'checkIn' | 'complete' | 'markNoShow',
  ) {
    const perm = await this.checkPermission(ctx, 'bookings');
    if (!perm.ok) return perm;
    if (confirmField && args[confirmField] !== true) {
      return {
        ok: false,
        error: `${confirmField}_must_be_true`,
        hint: 'Сначала озвучь пользователю, что именно произойдёт с бронью, и дождись согласия.',
      };
    }
    const reservationId = String(args.reservationId || '');
    if (!reservationId) return { ok: false, error: 'reservationId_required' };
    const actingStaffUserId = await this.reservationsService.findActingStaffUserId(
      ctx.tenantId,
      ctx.userEmail,
    );
    let reservation;
    try {
      reservation = await this.reservationsService[method](ctx.tenantId, reservationId, actingStaffUserId);
    } catch (e: any) {
      if (e instanceof NotFoundException) {
        return this.suggestReservationIdOnNotFound(ctx.tenantId, reservationId);
      }
      throw e;
    }
    return { ok: true, reservation };
  }

  private async toolBookingManageLocation(ctx: ToolCtx, args: Record<string, unknown>) {
    const perm = await this.checkPermission(ctx, 'bookings_manage_settings');
    if (!perm.ok) return perm;
    const action = String(args.action || '');
    if (action === 'create') {
      const name = String(args.name || '').trim();
      if (!name) return { ok: false, error: 'name_required' };
      const location = await this.bookingsCatalog.createLocation(ctx.tenantId, {
        name,
        address: args.address ? String(args.address) : undefined,
        timezone: args.timezone ? String(args.timezone) : undefined,
        phone: args.phone ? String(args.phone) : undefined,
        email: args.email ? String(args.email) : undefined,
        notes: args.notes ? String(args.notes) : undefined,
      } as any);
      return { ok: true, location: { id: location.id, name: location.name } };
    }
    const id = String(args.locationId || '').trim();
    if (!id) return { ok: false, error: 'locationId_required' };
    if (action === 'delete') {
      await this.bookingsCatalog.deleteLocation(ctx.tenantId, id);
      return { ok: true, locationId: id, deleted: true };
    }
    if (action === 'update') {
      const patch = this.pickArgs(args, ['locationId', 'action']);
      if (!Object.keys(patch).length) return { ok: false, error: 'no_fields_to_update' };
      const location = await this.bookingsCatalog.updateLocation(ctx.tenantId, id, patch as any);
      return { ok: true, location };
    }
    return { ok: false, error: 'invalid_action', allowed: ['create', 'update', 'delete'] };
  }

  private async toolBookingManageService(ctx: ToolCtx, args: Record<string, unknown>) {
    const perm = await this.checkPermission(ctx, 'bookings_manage_settings');
    if (!perm.ok) return perm;
    const action = String(args.action || '');
    if (action === 'create') {
      const name = String(args.name || '').trim();
      if (!name) return { ok: false, error: 'name_required' };
      const service = await this.bookingsCatalog.createService(ctx.tenantId, {
        name,
        category: args.category ? String(args.category) : undefined,
        color: args.color ? String(args.color) : undefined,
        durationMinutes: args.durationMinutes !== undefined ? Number(args.durationMinutes) : undefined,
        price: args.price !== undefined ? String(args.price) : undefined,
        currency: args.currency ? String(args.currency) : undefined,
        capacityMin: args.capacityMin !== undefined ? Number(args.capacityMin) : undefined,
        capacityMax: args.capacityMax !== undefined ? Number(args.capacityMax) : undefined,
        locationIds: Array.isArray(args.locationIds) ? (args.locationIds as unknown[]).map(String) : undefined,
        staffUserIds: Array.isArray(args.staffUserIds) ? (args.staffUserIds as unknown[]).map(String) : undefined,
        autoConfirm: typeof args.autoConfirm === 'boolean' ? args.autoConfirm : undefined,
      } as any);
      return { ok: true, service: { id: service.id, name: service.name } };
    }
    const id = String(args.serviceId || '').trim();
    if (!id) return { ok: false, error: 'serviceId_required' };
    if (action === 'delete') {
      await this.bookingsCatalog.deleteService(ctx.tenantId, id);
      return { ok: true, serviceId: id, deleted: true };
    }
    if (action === 'update') {
      const patch = this.pickArgs(args, ['serviceId', 'action']);
      if (!Object.keys(patch).length) return { ok: false, error: 'no_fields_to_update' };
      const service = await this.bookingsCatalog.updateService(ctx.tenantId, id, patch as any);
      return { ok: true, service };
    }
    return { ok: false, error: 'invalid_action', allowed: ['create', 'update', 'delete'] };
  }

  private async toolBookingManageResource(ctx: ToolCtx, args: Record<string, unknown>) {
    const perm = await this.checkPermission(ctx, 'bookings_manage_settings');
    if (!perm.ok) return perm;
    const action = String(args.action || '');
    if (action === 'create') {
      const name = String(args.name || '').trim();
      const locationId = String(args.locationId || '').trim();
      const type = String(args.type || '').trim();
      if (!name || !locationId || !type) {
        return { ok: false, error: 'name_locationId_type_required' };
      }
      const resource = await this.bookingsCatalog.createResource(ctx.tenantId, {
        name,
        locationId,
        type,
        quantity: args.quantity !== undefined ? Number(args.quantity) : undefined,
        capacity: args.capacity !== undefined ? Number(args.capacity) : undefined,
        assignedServiceIds: Array.isArray(args.assignedServiceIds)
          ? (args.assignedServiceIds as unknown[]).map(String)
          : undefined,
      } as any);
      return { ok: true, resource: { id: resource.id, name: resource.name, type: resource.type } };
    }
    const id = String(args.resourceId || '').trim();
    if (!id) return { ok: false, error: 'resourceId_required' };
    if (action === 'delete') {
      await this.bookingsCatalog.deleteResource(ctx.tenantId, id);
      return { ok: true, resourceId: id, deleted: true };
    }
    if (action === 'update') {
      const patch = this.pickArgs(args, ['resourceId', 'action']);
      if (!Object.keys(patch).length) return { ok: false, error: 'no_fields_to_update' };
      const resource = await this.bookingsCatalog.updateResource(ctx.tenantId, id, patch as any);
      return { ok: true, resource };
    }
    return { ok: false, error: 'invalid_action', allowed: ['create', 'update', 'delete'] };
  }

  private async toolBookingManageLocationClosure(ctx: ToolCtx, args: Record<string, unknown>) {
    const perm = await this.checkPermission(ctx, 'bookings_manage_settings');
    if (!perm.ok) return perm;
    const action = String(args.action || '');
    const locationId = String(args.locationId || '').trim();
    if (!locationId) return { ok: false, error: 'locationId_required' };
    if (action === 'add') {
      const date = String(args.date || '').trim();
      if (!date) return { ok: false, error: 'date_required' };
      const location = await this.bookingsCatalog.addLocationClosure(ctx.tenantId, locationId, {
        date,
        reason: args.reason ? String(args.reason) : null,
        customHours: Array.isArray(args.customHours) ? (args.customHours as any) : undefined,
      });
      return { ok: true, closures: location.closures };
    }
    if (action === 'remove') {
      const index = Number(args.index);
      if (!Number.isFinite(index)) return { ok: false, error: 'index_required' };
      const location = await this.bookingsCatalog.removeLocationClosure(ctx.tenantId, locationId, index);
      return { ok: true, closures: location.closures };
    }
    return { ok: false, error: 'invalid_action', allowed: ['add', 'remove'] };
  }

  private async toolBookingManageStaffProfile(ctx: ToolCtx, args: Record<string, unknown>) {
    const perm = await this.checkPermission(ctx, 'bookings_manage_settings');
    if (!perm.ok) return perm;
    const staffUserId = String(args.staffUserId || '').trim();
    if (!staffUserId) return { ok: false, error: 'staffUserId_required' };
    const patch: Record<string, unknown> = {};
    if (args.weeklyAvailability !== undefined && typeof args.weeklyAvailability === 'object') {
      patch.weeklyAvailability = args.weeklyAvailability;
    }
    if (typeof args.availableForBooking === 'boolean') patch.availableForBooking = args.availableForBooking;
    if (Array.isArray(args.assignedLocationIds)) patch.assignedLocationIds = (args.assignedLocationIds as unknown[]).map(String);
    if (Array.isArray(args.assignedServiceIds)) patch.assignedServiceIds = (args.assignedServiceIds as unknown[]).map(String);
    if (args.maxSimultaneousBookings !== undefined) patch.maxSimultaneousBookings = Number(args.maxSimultaneousBookings);
    if (args.calendarColor !== undefined) patch.calendarColor = String(args.calendarColor);
    if (!Object.keys(patch).length) return { ok: false, error: 'no_fields_to_update' };
    const profile = await this.bookingsStaff.upsertProfile(ctx.tenantId, staffUserId, patch as any);
    return {
      ok: true,
      profile: {
        staffUserId: profile.staffUserId,
        availableForBooking: profile.availableForBooking,
        assignedLocationIds: profile.assignedLocationIds,
        assignedServiceIds: profile.assignedServiceIds,
        weeklyAvailability: profile.weeklyAvailability,
        maxSimultaneousBookings: profile.maxSimultaneousBookings,
        calendarColor: profile.calendarColor,
      },
    };
  }

  private async toolBookingManageStaffTimeOff(ctx: ToolCtx, args: Record<string, unknown>) {
    const perm = await this.checkPermission(ctx, 'bookings_manage_settings');
    if (!perm.ok) return perm;
    const action = String(args.action || '');
    const staffUserId = String(args.staffUserId || '').trim();
    if (!staffUserId) return { ok: false, error: 'staffUserId_required' };
    if (action === 'add') {
      const from = String(args.from || '').trim();
      const to = String(args.to || '').trim();
      if (!from || !to) return { ok: false, error: 'from_to_required' };
      const profile = await this.bookingsAvailability.addStaffTimeOff(ctx.tenantId, staffUserId, {
        from,
        to,
        reason: args.reason ? String(args.reason) : null,
      });
      return { ok: true, timeOff: profile.timeOff };
    }
    if (action === 'remove') {
      const index = Number(args.index);
      if (!Number.isFinite(index)) return { ok: false, error: 'index_required' };
      const profile = await this.bookingsAvailability.removeStaffTimeOff(ctx.tenantId, staffUserId, index);
      if (!profile) return { ok: false, error: 'staff_profile_not_found' };
      return { ok: true, timeOff: profile.timeOff };
    }
    return { ok: false, error: 'invalid_action', allowed: ['add', 'remove'] };
  }

  private async toolBookingAnalytics(tenantId: string, args: Record<string, unknown>) {
    const from = args.from ? String(args.from) : undefined;
    const to = args.to ? String(args.to) : undefined;
    const summary = await this.bookingsAnalytics.getSummary(tenantId, from, to);
    return { ok: true, from: from ?? null, to: to ?? null, summary };
  }

  /* ---------- Система резервации / Отели ---------- */

  private async toolHotelGetDailyRates(tenantId: string, args: Record<string, unknown>) {
    const roomTypeId = String(args.roomTypeId || '');
    const dates = Array.isArray(args.dates) ? (args.dates as unknown[]).map(String) : [];
    return this.hotelsPricingService.getDailyRates(tenantId, roomTypeId, dates);
  }

  private async toolHotelUpdateRate(tenantId: string, args: Record<string, unknown>) {
    if (args.userConfirmedRateChange !== true) {
      return {
        ok: false,
        error: 'userConfirmedRateChange_must_be_true',
        hint: 'Сначала покажи группу рынков, старую и новую цену пользователю и дождись согласия.',
      };
    }
    const roomTypeId = String(args.roomTypeId || '');
    const marketGroupId = String(args.marketGroupId || '');
    const date = String(args.date || '');
    if (!roomTypeId || !marketGroupId || !date) {
      return { ok: false, error: 'roomTypeId_marketGroupId_date_required' };
    }
    const roomType = await this.hotelRoomTypesService.get(tenantId, roomTypeId);
    const groups = await this.hotelsPricingService.listMarketGroups(tenantId, roomType.hotelId);
    const validGroupIds = new Set((groups as Array<{ id: string }>).map((g) => g.id));
    if (!validGroupIds.has(marketGroupId)) {
      return {
        ok: false,
        error: 'invalid_or_missing_market_group',
        marketGroups: groups,
        hint: 'marketGroupId не относится к этому отелю — выбери из marketGroups и уточни у пользователя, если их несколько.',
      };
    }
    const dto: Record<string, unknown> = {};
    if (args.budgetPP !== undefined) dto.budgetPP = String(args.budgetPP);
    if (args.ppAvg !== undefined) dto.ppAvg = String(args.ppAvg);
    if (args.grossPP !== undefined) dto.grossPP = String(args.grossPP);
    if (args.discountPct !== undefined) dto.discountPct = String(args.discountPct);
    const rate = await this.hotelsPricingService.upsertDailyRate(
      tenantId,
      roomTypeId,
      marketGroupId,
      date,
      dto,
    );
    return { ok: true, rate };
  }

  private async toolHotelSetStopSale(tenantId: string, args: Record<string, unknown>) {
    if (args.userConfirmedStopSale !== true) {
      return {
        ok: false,
        error: 'userConfirmedStopSale_must_be_true',
        hint: 'Сначала озвучь пользователю дату и направление (стоп/снять стоп) и дождись согласия.',
      };
    }
    const roomTypeId = String(args.roomTypeId || '');
    const date = String(args.date || '');
    if (!roomTypeId || !date || typeof args.stopped !== 'boolean') {
      return { ok: false, error: 'roomTypeId_date_stopped_required' };
    }
    const result = await this.hotelsPricingService.setStopSaleDate(tenantId, roomTypeId, date, args.stopped);
    return { ok: true, ...result };
  }

  private async toolHotelCreate(ctx: ToolCtx, args: Record<string, unknown>) {
    const perm = await this.checkPermission(ctx, 'hotels');
    if (!perm.ok) return perm;
    const name = String(args.name || '').trim();
    if (!name) return { ok: false, error: 'name_required' };
    const hotel = await this.hotelsService.create(ctx.tenantId, {
      name,
      city: args.city ? String(args.city) : undefined,
      country: args.country ? String(args.country) : undefined,
      stars: args.stars !== undefined ? Number(args.stars) : undefined,
      currency: args.currency ? String(args.currency) : undefined,
      address: args.address ? String(args.address) : undefined,
    } as any);
    return { ok: true, hotel: { id: hotel.id, name: hotel.name } };
  }

  private async toolHotelCreateRoomType(ctx: ToolCtx, args: Record<string, unknown>) {
    const perm = await this.checkPermission(ctx, 'hotels');
    if (!perm.ok) return perm;
    const hotelId = String(args.hotelId || '').trim();
    const name = String(args.name || '').trim();
    if (!hotelId || !name) return { ok: false, error: 'hotelId_and_name_required' };
    const roomType = await this.hotelRoomTypesService.create(ctx.tenantId, hotelId, {
      name,
      sizeM2: args.sizeM2 !== undefined ? String(args.sizeM2) : undefined,
      capacityLabel: args.capacityLabel ? String(args.capacityLabel) : undefined,
      basePrice: args.basePrice !== undefined ? String(args.basePrice) : undefined,
      currency: args.currency ? String(args.currency) : undefined,
      quantity: args.quantity !== undefined ? Number(args.quantity) : undefined,
      amenities: Array.isArray(args.amenities) ? (args.amenities as unknown[]).map(String) : undefined,
    } as any);
    return {
      ok: true,
      roomType: { id: roomType.id, name: roomType.name },
      note: 'Автоматически созданы два базовых варианта размещения (SGL, 2 AD) — при необходимости измени/добавь через crm_hotel_create_occupancy_type.',
    };
  }

  private async toolHotelListRoomUnits(tenantId: string, args: Record<string, unknown>) {
    return {
      ok: true,
      units: await this.hotelRoomUnitsService.list(tenantId, {
        hotelId: args.hotelId ? String(args.hotelId) : undefined,
        roomTypeId: args.roomTypeId ? String(args.roomTypeId) : undefined,
      }),
    };
  }

  private async toolHotelManageRoomUnit(ctx: ToolCtx, args: Record<string, unknown>) {
    const perm = await this.checkPermission(ctx, 'hotels');
    if (!perm.ok) return perm;
    const action = String(args.action || '');
    if (action === 'create') {
      const roomTypeId = String(args.roomTypeId || '').trim();
      const label = String(args.label || '').trim();
      if (!roomTypeId || !label) return { ok: false, error: 'roomTypeId_and_label_required' };
      const unit = await this.hotelRoomUnitsService.create(ctx.tenantId, {
        roomTypeId,
        label,
        note: args.note ? String(args.note) : undefined,
      });
      return { ok: true, unit: { id: unit.id, label: unit.label } };
    }
    const id = String(args.roomUnitId || '').trim();
    if (!id) return { ok: false, error: 'roomUnitId_required' };
    if (action === 'delete') {
      return this.hotelRoomUnitsService.remove(ctx.tenantId, id);
    }
    if (action === 'update') {
      const patch = this.pickArgs(args, ['roomUnitId', 'action']);
      if (!Object.keys(patch).length) return { ok: false, error: 'no_fields_to_update' };
      const unit = await this.hotelRoomUnitsService.update(ctx.tenantId, id, patch as any);
      return { ok: true, unit };
    }
    return { ok: false, error: 'invalid_action', allowed: ['create', 'update', 'delete'] };
  }

  private async toolHotelListOccupancyTypes(tenantId: string, args: Record<string, unknown>) {
    const roomTypeId = String(args.roomTypeId || '').trim();
    if (!roomTypeId) return { ok: false, error: 'roomTypeId_required' };
    return { ok: true, occupancyTypes: await this.hotelRoomTypesService.listOccupancyTypes(tenantId, roomTypeId) };
  }

  private async toolHotelManageOccupancyType(ctx: ToolCtx, args: Record<string, unknown>) {
    const perm = await this.checkPermission(ctx, 'hotels_manage_pricing');
    if (!perm.ok) return perm;
    const action = String(args.action || '');
    if (action === 'create') {
      const roomTypeId = String(args.roomTypeId || '').trim();
      if (!roomTypeId) return { ok: false, error: 'roomTypeId_required' };
      const row = await this.hotelRoomTypesService.createOccupancyType(ctx.tenantId, roomTypeId, {
        label: args.label ? String(args.label) : undefined,
        coefficient: args.coefficient !== undefined ? String(args.coefficient) : undefined,
        paidChildCount: args.paidChildCount !== undefined ? Number(args.paidChildCount) : undefined,
        sortOrder: args.sortOrder !== undefined ? Number(args.sortOrder) : undefined,
      } as any);
      return { ok: true, occupancyType: row };
    }
    const id = String(args.occupancyTypeId || '').trim();
    if (!id) return { ok: false, error: 'occupancyTypeId_required' };
    if (action === 'remove') {
      return this.hotelRoomTypesService.removeOccupancyType(ctx.tenantId, id);
    }
    if (action === 'update') {
      const patch = this.pickArgs(args, ['occupancyTypeId', 'action']);
      if (!Object.keys(patch).length) return { ok: false, error: 'no_fields_to_update' };
      const row = await this.hotelRoomTypesService.updateOccupancyType(ctx.tenantId, id, patch as any);
      return { ok: true, occupancyType: row };
    }
    return { ok: false, error: 'invalid_action', allowed: ['create', 'update', 'remove'] };
  }

  private async toolHotelUpdateRoomType(ctx: ToolCtx, args: Record<string, unknown>) {
    const perm = await this.checkPermission(ctx, 'hotels');
    if (!perm.ok) return perm;
    const id = String(args.roomTypeId || '').trim();
    if (!id) return { ok: false, error: 'roomTypeId_required' };
    const patch: Record<string, unknown> = {};
    if (args.name !== undefined) patch.name = String(args.name);
    if (args.sizeM2 !== undefined) patch.sizeM2 = String(args.sizeM2);
    if (args.capacityLabel !== undefined) patch.capacityLabel = String(args.capacityLabel);
    if (args.quantity !== undefined) patch.quantity = Number(args.quantity);
    if (args.amenities !== undefined && Array.isArray(args.amenities)) {
      patch.amenities = (args.amenities as unknown[]).map(String);
    }
    if (args.coverPhotoUrl !== undefined) patch.coverPhotoUrl = String(args.coverPhotoUrl);
    if (args.stopSale !== undefined) patch.stopSale = Boolean(args.stopSale);
    if (!Object.keys(patch).length) return { ok: false, error: 'no_fields_to_update' };
    const roomType = await this.hotelRoomTypesService.update(ctx.tenantId, id, patch as any);
    return { ok: true, roomType };
  }

  private async toolHotelAnalytics(tenantId: string, args: Record<string, unknown>) {
    const summary = await this.hotelAnalyticsService.getSummary(tenantId, {
      hotelIds: args.hotelId ? String(args.hotelId) : undefined,
      roomTypeId: args.roomTypeId ? String(args.roomTypeId) : undefined,
      dateFrom: args.from ? String(args.from) : undefined,
      dateTo: args.to ? String(args.to) : undefined,
      marketId: args.market ? String(args.market) : undefined,
      agencyId: args.agencyId ? String(args.agencyId) : undefined,
    } as any);
    return { ok: true, ...summary };
  }

  private async toolHotelListMarketPrices(tenantId: string, args: Record<string, unknown>) {
    const roomTypeId = String(args.roomTypeId || '');
    if (!roomTypeId) return { ok: false, error: 'roomTypeId_required' };
    const rows = await this.hotelRoomTypesService.listMarketPrices(tenantId, roomTypeId);
    return {
      ok: true,
      markets: rows.map((m) => ({ marketId: m.marketId, code: m.code, name: m.name, price: m.price })),
    };
  }

  private async toolHotelReservationCreate(tenantId: string, args: Record<string, unknown>) {
    if (args.userConfirmedReservation !== true) {
      return {
        ok: false,
        error: 'userConfirmedReservation_must_be_true',
        hint: 'Сначала озвучь отель, тип номера, даты, имя гостя И цену за ночь пользователю и дождись согласия.',
      };
    }
    const hotelId = String(args.hotelId || '');
    const roomTypeId = String(args.roomTypeId || '');
    const guestName = String(args.guestName || '');
    const checkIn = String(args.checkIn || '');
    const checkOut = String(args.checkOut || '');
    if (!hotelId || !roomTypeId || !guestName || !checkIn || !checkOut) {
      return { ok: false, error: 'hotelId_roomTypeId_guestName_checkIn_checkOut_required' };
    }
    const market = args.market ? String(args.market) : undefined;
    let grossPerNight = args.grossPerNight !== undefined ? String(args.grossPerNight) : undefined;
    let marketPriceNote: string | undefined;
    // Раньше цена бралась ровно тем, что пришло от модели (или не бралась вовсе) — плоский
    // per-market тариф (см. crm_hotel_list_markets / listMarketPrices), настроенный для этого
    // типа номера, никогда не проверялся, хотя именно он должен перекрывать Brutto/ночь при
    // выбранном рынке.
    if (market && !grossPerNight) {
      const rows = await this.hotelRoomTypesService.listMarketPrices(tenantId, roomTypeId);
      const q = market.trim().toLowerCase();
      const match = rows.find(
        (m) => m.code?.toLowerCase() === q || m.name?.toLowerCase() === q,
      );
      if (match && Number(match.price) > 0) {
        grossPerNight = String(match.price);
        marketPriceNote = `Цена ${match.price} автоматически взята из настроенного тарифа рынка "${match.name}" (${match.code}) для этого типа номера.`;
      } else {
        marketPriceNote =
          'Для указанного market нет настроенного тарифа (или он равен 0) — цену нужно указать явно через grossPerNight/ppPerNight/costPerNight; используй crm_hotel_list_markets, чтобы увидеть реальные тарифы по рынкам, не угадывай цену.';
      }
    }
    const dto: HotelReservationInput = {
      hotelId,
      roomTypeId,
      guestName,
      checkIn,
      checkOut,
      guestEmail: args.guestEmail ? String(args.guestEmail) : undefined,
      guestPhone: args.guestPhone ? String(args.guestPhone) : undefined,
      pax: args.pax !== undefined ? Number(args.pax) : undefined,
      market,
      costPerNight: args.costPerNight !== undefined ? String(args.costPerNight) : undefined,
      ppPerNight: args.ppPerNight !== undefined ? String(args.ppPerNight) : undefined,
      grossPerNight,
      discountPct: args.discountPct !== undefined ? String(args.discountPct) : undefined,
    };
    const reservation = await this.hotelReservationsService.create(tenantId, dto);
    return { ok: true, reservation, ...(marketPriceNote ? { marketPriceNote } : {}) };
  }

  private async toolHotelReservationUpdate(tenantId: string, args: Record<string, unknown>) {
    if (args.userConfirmedReservationChange !== true) {
      return {
        ok: false,
        error: 'userConfirmedReservationChange_must_be_true',
        hint: 'Сначала озвучь пользователю, что именно меняется в брони, и дождись согласия.',
      };
    }
    const reservationId = String(args.reservationId || '');
    if (!reservationId) return { ok: false, error: 'reservationId_required' };
    const dto: Record<string, unknown> = {};
    for (const key of [
      'checkIn', 'checkOut', 'pax', 'guestName', 'guestEmail', 'guestPhone',
      'costPerNight', 'ppPerNight', 'grossPerNight', 'discountPct', 'status', 'paidStatus',
    ]) {
      if (args[key] !== undefined) {
        dto[key] = key === 'pax' ? Number(args[key]) : args[key];
      }
    }
    const reservation = await this.hotelReservationsService.update(tenantId, reservationId, dto as any);
    return { ok: true, reservation };
  }

  private async toolListLeads(ctx: ToolCtx, args: Record<string, unknown>) {
    const limit = Math.min(50, Math.max(1, Number(args.limit) || 15));
    const page = Math.max(1, Number(args.page) || 1);
    const status = args.status ? String(args.status) : undefined;
    const source = args.source ? String(args.source) : undefined;
    const search = args.search ? String(args.search).trim() : undefined;
    const fetchCap = Math.min(500, Math.max(limit * 5, 50));
    const skip = (page - 1) * limit;
    const qb = this.leadsRepo
      .createQueryBuilder('l')
      .where('l.tenantId = :tenantId', { tenantId: ctx.tenantId })
      .andWhere(this.activeLeadCondition('l'))
      .orderBy('l.createdAt', 'DESC')
      .take(fetchCap + skip);
    if (status) qb.andWhere('l.status = :status', { status });
    // источник: ключ канала («website», «whatsapp»…), его название или своё значение — все варианты написания
    const srcInfo = await this.crmDictionaries.leadSourceInfo(ctx.tenantId);
    if (source) qb.andWhere('LOWER(l.source) IN (:...srcRaw)', { srcRaw: srcInfo.rawValues(source).map((x) => x.toLowerCase()) });
    if (search) {
      const like = `%${search}%`;
      qb.andWhere(
        "(COALESCE(l.name,'') ILIKE :like OR COALESCE(l.email,'') ILIKE :like OR COALESCE(l.phone,'') ILIKE :like)",
        { like },
      );
    }
    const rows = await qb.getMany();
    const filtered = await this.filterLeadsByAccess(ctx, rows);
    const stInfo = await this.leadStatusInfo(ctx.tenantId);
    const srcLabel = await this.crmDictionaries.leadSourceInfo(ctx.tenantId);
    const sliced = filtered.slice(skip, skip + limit);
    return {
      leads: sliced.map((l) => ({
        id: l.id,
        name: l.name,
        status: l.status,
        ...stInfo(l.status),
        source: l.source,
        sourceName: srcLabel.label(l.source),
        email: l.email,
        phone: l.phone,
        createdAt: l.createdAt,
      })),
      page,
      limit,
      returned: sliced.length,
      hasMore: filtered.length > skip + limit,
    };
  }

  private async toolSearchLeads(ctx: ToolCtx, args: Record<string, unknown>) {
    const q = String(args.query || '').trim();
    const limit = Math.min(30, Math.max(1, Number(args.limit) || 15));
    if (!q) {
      return { ok: false, error: 'query_required', leads: [] };
    }
    const like = `%${q}%`;
    const fetchCap = Math.min(250, Math.max(limit * 10, limit));
    const rows = await this.leadsRepo
      .createQueryBuilder('l')
      .where('l.tenantId = :tenantId', { tenantId: ctx.tenantId })
      .andWhere(this.activeLeadCondition('l'))
      .andWhere(
        '(COALESCE(l.name, \'\') ILIKE :like OR COALESCE(l.email, \'\') ILIKE :like OR COALESCE(l.phone, \'\') ILIKE :like)',
        { like },
      )
      .orderBy('l.updatedAt', 'DESC')
      .take(fetchCap)
      .getMany();
    const filtered = await this.filterLeadsByAccess(ctx, rows);
    const stInfo = await this.leadStatusInfo(ctx.tenantId);
    const srcLabel = await this.crmDictionaries.leadSourceInfo(ctx.tenantId);
    const sliced = filtered.slice(0, limit);
    return {
      ok: true,
      leads: sliced.map((l) => ({
        id: l.id,
        name: l.name,
        status: l.status,
        ...stInfo(l.status),
        source: l.source,
        sourceName: srcLabel.label(l.source),
        email: l.email,
        phone: l.phone,
        createdAt: l.createdAt,
      })),
    };
  }

  private async toolSearchCompanies(
    tenantId: string,
    args: Record<string, unknown>,
  ) {
    const q = String(args.query || '').trim();
    const limit = Math.min(30, Math.max(1, Number(args.limit) || 10));
    if (!q) return { companies: [] };
    // Раньше искало только по name напрямую через репозиторий — CompaniesService.findAll уже
    // ищет по name/legalName/email/website, здесь дублировали более слабую версию.
    const { items } = await this.companies.findAll(tenantId, { search: q, limit });
    return {
      companies: items.map((c) => ({
        id: c.id,
        name: c.name,
        industry: c.industry,
      })),
    };
  }

  private async toolSalesSummary(
    tenantId: string,
    args: Record<string, unknown>,
  ) {
    const day = (v: unknown) => {
      const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(v ?? '').trim());
      return m ? m[1] : undefined;
    };
    const from = day(args.from);
    const to = day(args.to);
    const qb = this.salesRepo
      .createQueryBuilder('s')
      // Те же продажи, что в списке «Продажи» (SalesService.applyListedSalesOnlyJoin): только
      // с живым каналом — иначе ИИ считал продажи удалённых каналов, которых на странице нет.
      .innerJoin('s.channel', 'ch', 'ch.isDeleted = false')
      .where('s.tenantId = :tenantId', { tenantId });
    // Раньше фильтровало по несуществующему s.purchaseDate — любой вопрос «за период» падал
    // ошибкой SQL. Дата продажи — saleDate; to включает весь день, как getStats страницы.
    if (from) qb.andWhere('s.saleDate >= :from', { from: `${from}T00:00:00.000Z` });
    if (to) qb.andWhere('s.saleDate <= :to', { to: `${to}T23:59:59.999Z` });
    // Продажи бывают в разных валютах — складывать amount числами нельзя. Группируем по валюте и
    // статусу, приводим итог к основной валюте тенанта по курсу; разбивки отдаём тоже.
    const rows = await qb
      .select('s.currency', 'currency')
      .addSelect('s.status', 'status')
      .addSelect('COUNT(s.id)', 'cnt')
      .addSelect('COALESCE(SUM(s.amount),0)', 'sum')
      .groupBy('s.currency')
      .addGroupBy('s.status')
      .getRawMany<{ currency: string | null; status: string | null; cnt: string; sum: string }>();
    const tenant = await this.tenantRepo.findOne({ where: { id: tenantId }, select: ['id', 'primaryCurrency'] });
    const currency = (tenant?.primaryCurrency || 'EUR').toUpperCase();
    const CANCELLED = new Set(['cancelled', 'refunded']);
    const byCurrencyMap: Record<string, number> = {};
    const netByCurrency: Record<string, number> = {};
    const statusMap: Record<string, { count: number; byCurrency: Record<string, number> }> = {};
    let count = 0;
    let cancelledCount = 0;
    for (const r of rows) {
      const cur = (r.currency || 'EUR').toUpperCase();
      const st = r.status || 'other';
      const sum = Number(r.sum || 0);
      const cnt = Number(r.cnt || 0);
      byCurrencyMap[cur] = (byCurrencyMap[cur] || 0) + sum;
      count += cnt;
      if (CANCELLED.has(st)) cancelledCount += cnt;
      else netByCurrency[cur] = (netByCurrency[cur] || 0) + sum;
      const sm = (statusMap[st] ??= { count: 0, byCurrency: {} });
      sm.count += cnt;
      sm.byCurrency[cur] = (sm.byCurrency[cur] || 0) + sum;
    }
    const round = (n: number) => Math.round(n * 100) / 100;
    const totalAmount = round(await this.currencyRates.convertMapToSingle(byCurrencyMap, currency));
    const netAmount = round(await this.currencyRates.convertMapToSingle(netByCurrency, currency));
    const byStatus = await Promise.all(
      Object.entries(statusMap).map(async ([status, v]) => ({
        status,
        count: v.count,
        amount: round(await this.currencyRates.convertMapToSingle(v.byCurrency, currency)),
      })),
    );
    return {
      period: { from: from ?? null, to: to ?? null, by: 'saleDate' },
      count,
      totalAmount,
      currency,
      netAmount,
      cancelledCount,
      byStatus,
      byCurrency: Object.entries(byCurrencyMap).map(([cur, amount]) => ({ currency: cur, amount: round(amount) })),
      note: 'totalAmount — все продажи (как итог на странице «Продажи»); netAmount — без отменённых и возвратов (cancelled/refunded). На вопрос «сколько заработали / выручка» отвечай netAmount и упоминай отмены, если они есть. Суммы уже приведены к currency по курсу ECB — не пересчитывай сам.',
    };
  }

  /**
   * Разбирает args.market: пусто → { code: undefined }; известное значение (ISO2 или RU/EN/TR
   * название из каталога) → { code }; нераспознанное → { code: undefined, unknownRaw } —
   * вызывающий метод НЕ должен в этом случае молча вернуть нефильтрованные данные.
   */
  private resolveMarketArg(
    args: Record<string, unknown>,
  ): { code?: string; unknownRaw?: string } {
    const raw = args.market ? String(args.market).trim() : '';
    if (!raw) return {};
    const code = resolveMarketQuery(raw);
    return code ? { code } : { unknownRaw: raw };
  }

  private async toolMarketingMarkets(
    tenantId: string,
    args: Record<string, unknown>,
  ) {
    const from = args.from ? String(args.from) : undefined;
    const to = args.to ? String(args.to) : undefined;
    const dataSource = args.dataSource ? String(args.dataSource).trim() : undefined;
    const displayOpt = this.resolveDisplayCurrencyArg(args);
    const { fx, fxError } = await this.loadMarketingFx(displayOpt);
    const { currencies, markets, unclassified } = await this.marketing.getMarketingMarketsBreakdown(
      tenantId,
      from,
      to,
      dataSource,
      fx ? fx.multiplyToDisplay : null,
    );
    const r2 = (n: number) => Math.round(n * 100) / 100;
    const totalCost = markets.reduce((s, m) => s + m.cost, 0) + unclassified.cost;
    const currency = fx ? fx.display : currencies.length === 1 ? currencies[0] : currencies.length ? 'MIXED' : null;
    return {
      from: from ?? null,
      to: to ?? null,
      currency,
      ...(fx
        ? {
            displayCurrency: fx.display,
            fxAsOf: fx.asOf,
            fxSource: fx.source,
            fxNote: `Суммы cost/revenue уже пересчитаны в ${fx.display} (каждая строка из своей валюты) — отвечай ими, сам валюту НЕ пересчитывай.`,
          }
        : currencies.length > 1
          ? { mixedCurrencyWarning: `Исходные суммы в разных валютах (${currencies.join(', ')}) — без displayCurrency суммы по рынку некорректны. Повтори вызов с displayCurrency.` }
          : {}),
      ...(displayOpt && !fx && fxError ? { fxConversionFailed: true, fxConversionError: fxError } : {}),
      markets: markets.map((m) => ({ ...m, cost: r2(m.cost), revenue: r2(m.revenue) })),
      unclassified: { ...unclassified, cost: r2(unclassified.cost) },
      note:
        unclassified.cost > 0
          ? `Расход по кампаниям без определённого рынка: ${unclassified.cost.toFixed(2)} из ${totalCost.toFixed(2)} суммарно — эти кампании НЕ входят ни в один market ниже.`
          : undefined,
    };
  }

  private resolveGroupByArg(args: Record<string, unknown>): 'dataSource' | 'market' {
    return String(args.groupBy || '').trim().toLowerCase() === 'market' ? 'market' : 'dataSource';
  }

  private resolveDisplayCurrencyArg(args: Record<string, unknown>): string | null {
    const raw = args.displayCurrency
      ? String(args.displayCurrency).toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3)
      : '';
    return /^[A-Z]{3}$/.test(raw) ? raw : null;
  }

  /**
   * Единая точка получения курсов ECB/Frankfurter для маркетинговых инструментов — чтобы ИИ
   * никогда не считал конвертацию валют сам (прошлый реальный баг: модель придумала курс
   * TRY→EUR "на глаз" вместо вызова инструмента, дала неверную сумму).
   */
  private async loadMarketingFx(displayOpt: string | null): Promise<{
    fx: {
      multiplyToDisplay: Record<string, number>;
      display: string;
      asOf: string;
      source: string;
    } | null;
    fxError: string | null;
  }> {
    if (!displayOpt) return { fx: null, fxError: null };
    try {
      const loaded = await this.marketing.getMarketingFxRates(displayOpt);
      return {
        fx: {
          multiplyToDisplay: loaded.multiplyToDisplay,
          display: loaded.display,
          asOf: loaded.asOf,
          source: loaded.source,
        },
        fxError: null,
      };
    } catch (e: unknown) {
      return { fx: null, fxError: e instanceof Error ? e.message : String(e) };
    }
  }

  /** Удалить таблицу, созданную ИИ в этом разговоре, если в ней так и не появилось ни одной строки. */
  async discardEmptyAiTable(tenantId: string, objectId: string): Promise<boolean> {
    try {
      const { total } = await this.customObjects.listRecords(tenantId, objectId, { limit: 1 });
      if (total > 0) return false;
      await this.customObjects.deleteObject(tenantId, objectId);
      return true;
    } catch {
      return false;
    }
  }

  /** crm_marketing_report: таблица считается и рендерится сервером; в чат она попадает по метке insert. */
  private async toolMarketingReport(tenantId: string, args: Record<string, unknown>) {
    const lang = ['ru', 'en', 'tr'].includes(String(args.lang)) ? (String(args.lang) as 'ru' | 'en' | 'tr') : 'ru';
    const clients = Array.isArray(args.clients) ? args.clients.map(String) : typeof args.clients === 'string' ? String(args.clients).split(',') : [];
    const groupBy = ['client', 'account', 'platform'].includes(String(args.groupBy)) ? (String(args.groupBy) as 'client' | 'account' | 'platform') : 'client';
    let report: Awaited<ReturnType<MarketingRoiService['getAdsReport']>>;
    try {
      report = await this.roi.getAdsReport(tenantId, {
        from: String(args.from || ''),
        to: String(args.to || ''),
        platform: args.platform ? String(args.platform) : null,
        groupBy,
        clients,
        displayCurrency: args.displayCurrency ? String(args.displayCurrency) : null,
        lang,
      });
    } catch (e) {
      return { ok: false, error: 'report_failed', message: (e as Error).message };
    }
    if (!report.ok) return report;
    const { markdown, ...data } = report;
    const withDerived = <T extends { total: AdsMetrics }>(x: T) => ({ ...x, total: { ...x.total, ...derivedMetrics(x.total) } });
    return {
      ...data,
      rows: data.rows.map(({ perAccount: _pa, ...row }) => withDerived(row)),
      totals: data.totals.map(withDerived),
      derivedNote: 'cpa = цена конверсии, cpc = цена клика (в валюте строки), ctr — в %. Посчитано сервером — бери отсюда, сам не дели.',
      insert: `[[REPORT:${randomUUID().slice(0, 8)}]]`,
      // забирается чатом (AiAssistantService) и не показывается модели
      _markdown: markdown,
      note: 'Вставь insert в ответ на место таблицы. Таблицу не перепечатывай и ничего не складывай сам — суммы уже в rows/totals. В тексте — выводы.',
    };
  }

  /**
   * Итоги по брендам: все кабинеты, в названии которых есть слова бренда. Реальный случай
   * 2026-10-08: на «по всем кабинетам» модель взяла только "The Norm Hotels" и потеряла
   * "HA - The Norm Hotels" (139 564 TRY), а итоги по брендам несколько раз складывала с ошибкой.
   */
  private brandTotals(
    brandsArg: unknown,
    breakdown: Array<{ dataSource: string; cost: number; clicks: number; impressions: number; currency: string }>,
    labels: Record<string, string>,
    conv: ((amount: number, cur: string) => number) | null,
    displayCurrency?: string,
  ): Record<string, unknown> {
    const brands = (Array.isArray(brandsArg) ? brandsArg : typeof brandsArg === 'string' ? brandsArg.split(',') : [])
      .map((b) => String(b).trim())
      .filter((b) => b.length >= 2)
      .slice(0, 20);
    if (!brands.length) return {};
    const STOP = new Set(['hotels', 'hotel', 'the', 'resorts', 'resort', 'group', 'and', 'ads']);
    const words = (b: string) => b.toLocaleLowerCase('ru').split(/[\s\-_/]+/).filter((w) => w.length >= 3 && !STOP.has(w));
    const r2 = (n: number) => Math.round(n * 100) / 100;
    const used = new Set<string>();
    const brandTotals: Array<Record<string, unknown>> = [];
    for (const brand of brands) {
      const ws = words(brand).length ? words(brand) : [brand.toLocaleLowerCase('ru')];
      const byCur = new Map<string, { cost: number; clicks: number; impressions: number; accounts: string[] }>();
      for (const p of breakdown) {
        const label = String(labels[p.dataSource] || p.dataSource).toLocaleLowerCase('ru');
        if (!ws.every((w) => label.includes(w))) continue;
        used.add(p.dataSource);
        const cur = conv ? displayCurrency || p.currency : p.currency;
        const t = byCur.get(cur) ?? { cost: 0, clicks: 0, impressions: 0, accounts: [] };
        t.cost = r2(t.cost + (conv ? conv(p.cost, p.currency) : p.cost));
        t.clicks += p.clicks;
        t.impressions += p.impressions;
        t.accounts.push(labels[p.dataSource] || p.dataSource);
        byCur.set(cur, t);
      }
      if (!byCur.size) brandTotals.push({ brand, matched: false, note: 'нет кабинетов с таким названием' });
      for (const [currency, t] of byCur) brandTotals.push({ brand, currency, ...t });
    }
    const unmatched = breakdown
      .filter((p) => !used.has(p.dataSource) && (p.cost > 0 || p.clicks > 0))
      .map((p) => labels[p.dataSource] || p.dataSource);
    return {
      brandTotals,
      accountsNotInAnyBrand: unmatched,
      brandTotalsNote:
        'Суммы по брендам посчитаны сервером по ВСЕМ кабинетам бренда — копируй их и перечисли accounts; accountsNotInAnyBrand не входят ни в один бренд.',
    };
  }

  private async toolMarketing(
    tenantId: string,
    args: Record<string, unknown>,
  ) {
    const from = args.from ? String(args.from) : undefined;
    const to = args.to ? String(args.to) : undefined;
    const dataSourceFilter = args.dataSource ? String(args.dataSource).trim() : undefined;
    const { code: marketCode, unknownRaw: unknownMarket } = this.resolveMarketArg(args);
    const displayOptRaw = args.displayCurrency
      ? String(args.displayCurrency).toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3)
      : '';
    const displayOpt = /^[A-Z]{3}$/.test(displayOptRaw) ? displayOptRaw : null;

    if (unknownMarket) {
      const { markets } = await this.marketing.getMarketingMarketsBreakdown(
        tenantId,
        from,
        to,
        dataSourceFilter,
      );
      // Модель часто передаёт в market название бренда («Asteria», «Selectum») — это рекламный
      // аккаунт, а не страна. Раньше в ответ шёл лишь список стран, бот спрашивал пользователя
      // «к какому рынку относится бренд», и на «ко всем» дёргал инструмент по каждой стране,
      // выдавая срез одного рынка (TR) за итог аккаунта (реальный случай: 216 396 вместо 727 887 TRY).
      const needle = unknownMarket.toLocaleLowerCase('ru');
      const labels = await this.marketing.getMarketingDataSourceLabels(tenantId);
      const matchingAccounts = (needle.length >= 3 ? Object.entries(labels || {}) : [])
        .filter(([key, label]) => String(label || key).toLocaleLowerCase('ru').includes(needle))
        .map(([key, label]) => ({ dataSource: key, label }));
      if (matchingAccounts.length) {
        return {
          ok: false,
          error: 'market_is_account_name',
          requestedMarket: unknownMarket,
          matchingAccounts,
          hint: `«${unknownMarket}» — это название рекламного аккаунта/бренда, а не рынок. Вызови инструмент заново БЕЗ market: либо с dataSource = ключ из matchingAccounts, либо без dataSource и возьми строки providerBreakdown с этими label. Не спрашивай пользователя про страны и не суммируй/не подставляй срезы по отдельным рынкам.`,
        };
      }
      return {
        ok: false,
        error: 'unknown_market',
        requestedMarket: unknownMarket,
        hint: 'Этот рынок не распознан справочником. Не показывай пользователю нефильтрованные данные под этим названием — уточни у пользователя код страны или используй один из availableMarkets. Если пользователь хочет «все рынки» — вызови без market.',
        availableMarkets: markets.map((m) => ({ code: m.code, label: m.label, cost: m.cost })),
      };
    }

    const stats = await this.marketing.getTrafficChannelsStats(
      tenantId,
      from,
      to,
      dataSourceFilter,
      500,
      marketCode,
      { splitMetaAccounts: true },
    );

    // При фильтре по рынку — итоги тех же аккаунтов без фильтра, чтобы срез одного рынка
    // нельзя было принять за весь расход аккаунта (см. market_is_account_name выше).
    const unfilteredStats = marketCode
      ? await this.marketing.getTrafficChannelsStats(tenantId, from, to, dataSourceFilter, 1, undefined, {
          splitMetaAccounts: true,
        })
      : null;
    const unfilteredByDs = new Map((unfilteredStats?.providerBreakdown || []).map((p) => [p.dataSource, p]));

    let fx: {
      multiplyToDisplay: Record<string, number>;
      display: string;
      asOf: string;
      source: string;
    } | null = null;
    let fxError: string | null = null;
    if (displayOpt) {
      try {
        const loaded = await this.marketing.getMarketingFxRates(displayOpt);
        fx = {
          multiplyToDisplay: loaded.multiplyToDisplay,
          display: loaded.display,
          asOf: loaded.asOf,
          source: loaded.source,
        };
      } catch (e: unknown) {
        fx = null;
        fxError = e instanceof Error ? e.message : String(e);
      }
    }

    const conv = (amount: number, cur: string | null | undefined): number => {
      if (!fx || !amount) return amount;
      const code = (cur || 'EUR').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3) || 'EUR';
      const m = fx.multiplyToDisplay[code];
      if (m == null || !Number.isFinite(m)) return amount;
      return amount * m;
    };

    const topChannels = (stats.items || []).slice(0, 50).map((i) => {
      const cur = i.currency;
      return {
        dataSource: i.dataSource,
        campaign: i.campaign,
        source: i.source,
        medium: i.medium,
        sessions: i.sessions,
        clicks: i.clicks,
        impressions: i.impressions,
        leads: i.leads,
        revenue: fx ? conv(i.revenue, cur) : i.revenue,
        cost: fx ? conv(i.cost, cur) : i.cost,
        ...(fx ? { originalCurrency: cur } : { currency: cur }),
      };
    });

    const providerBreakdown = (stats.providerBreakdown || []).slice(0, 20).map((p) => ({
      dataSource: p.dataSource,
      label: stats.dataSourceLabels?.[p.dataSource] || p.dataSource,
      rowCount: p.rowCount,
      sessions: p.sessions,
      clicks: p.clicks,
      impressions: p.impressions,
      leads: p.leads,
      revenue: fx ? conv(p.revenue, p.currency) : p.revenue,
      cost: fx ? conv(p.cost, p.currency) : p.cost,
      currency: fx ? fx.display : p.currency,
      ...(unfilteredStats
        ? (() => {
            const all = unfilteredByDs.get(p.dataSource);
            return {
              accountAllMarketsCost: all ? (fx ? conv(all.cost, all.currency) : all.cost) : null,
              accountAllMarketsClicks: all ? all.clicks : null,
            };
          })()
        : {}),
    }));

    // Список доступных источников с человекочитаемыми именами
    const dataSources = (stats.dataSources || []).map((ds) => ({
      key: ds,
      label: stats.dataSourceLabels?.[ds] || ds,
    }));

    // При displayCurrency итоги тоже должны быть в ней: раньше totalCost оставался «сырой» суммой
    // в исходной валюте с currency: TRY рядом с уже пересчитанными строками, и модель брала его,
    // деля на курс «из головы» (реальный случай: 858 857 TRY → «10 024 EUR» вместо 15 503 EUR).
    // Считаем по ПОЛНОМУ providerBreakdown (не по срезу в 20 строк), каждую строку в её валюте.
    const fullBreakdown = stats.providerBreakdown || [];
    const fxTotals = fx
      ? {
          cost: Math.round(fullBreakdown.reduce((sum, p) => sum + conv(p.cost, p.currency), 0) * 100) / 100,
          revenue: Math.round(fullBreakdown.reduce((sum, p) => sum + conv(p.revenue, p.currency), 0) * 100) / 100,
        }
      : null;

    // Без displayCurrency итоги — сумма разных валют с пометкой MIXED (реальный случай: выручка
    // GA4 8,29 млн TRY + 0,6 млн EUR → «8 863 744 MIXED»). Поэтому раскладываем по валютам и
    // отдаём одно число только когда у метрики действительно одна валюта.
    const perCurrency = (metric: 'cost' | 'revenue') => {
      const m: Record<string, number> = {};
      for (const p of fullBreakdown) {
        const v = Number(p[metric]) || 0;
        if (!v) continue;
        const cur = String(p.currency || 'EUR').toUpperCase();
        m[cur] = Math.round(((m[cur] || 0) + v) * 100) / 100;
      }
      return m;
    };
    const costByCurrency = fx ? null : perCurrency('cost');
    const revenueByCurrency = fx ? null : perCurrency('revenue');
    const single = (m: Record<string, number> | null) => (m && Object.keys(m).length <= 1 ? Object.keys(m)[0] ?? null : undefined);
    const costCur = single(costByCurrency);
    const revenueCur = single(revenueByCurrency);

    const out: Record<string, unknown> = {
      from: stats.from,
      to: stats.to,
      currency: fxTotals && fx ? fx.display : stats.currency,
      totalSessions: stats.totalSessions,
      totalClicks: stats.totalClicks,
      totalImpressions: stats.totalImpressions,
      totalLeads: stats.totalLeads,
      totalRevenue: fxTotals ? fxTotals.revenue : revenueCur !== undefined ? stats.totalRevenue : null,
      totalCost: fxTotals ? fxTotals.cost : costCur !== undefined ? stats.totalCost : null,
      ...(!fx
        ? {
            totalCostCurrency: costCur ?? null,
            totalRevenueCurrency: revenueCur ?? null,
            costByCurrency,
            revenueByCurrency,
            ...(costCur === undefined || revenueCur === undefined
              ? { mixedCurrencyNote: 'Где total* = null — суммы в разных валютах, одним числом их не назвать. Покажи costByCurrency/revenueByCurrency или вызови заново с displayCurrency. Курс сам не оценивай.' }
              : {}),
          }
        : {}),
      ...(fxTotals
        ? { totalCostOriginal: stats.totalCost, totalRevenueOriginal: stats.totalRevenue, originalCurrency: stats.currency }
        : {}),
      providerBreakdown,
      topChannels,
      dataSources,
      ...(dataSourceFilter ? { filteredByDataSource: dataSourceFilter } : {}),
      ...this.brandTotals(args.brands, fullBreakdown, stats.dataSourceLabels || {}, fx ? (a: number, c: string) => conv(a, c) : null, fx?.display),
      ...(marketCode
        ? {
            filteredByMarket: marketCode,
            marketFilterNote:
              `Это ТОЛЬКО часть расхода, отнесённая к рынку ${marketCode}, а не итог аккаунтов: полный расход каждого аккаунта по всем рынкам — в providerBreakdown[].accountAllMarketsCost. Если пользователь просил «все рынки» или итог по бренду/аккаунту — бери accountAllMarketsCost (или вызови без market), не этот срез и не сумму срезов по рынкам. Фильтр по рынку эвристический (GA4 country / тег в названии кампании / название страны в тексте), т.к. у большинства рекламных источников нет отдельного поля страны.`,
          }
        : {}),
    };

    if (fx) {
      out.displayCurrency = fx.display;
      out.fxAsOf = fx.asOf;
      out.fxSource = fx.source;
      out.financialTotalsNote =
        `totalCost/totalRevenue уже пересчитаны в ${fx.display} по курсу на ${fx.asOf} (каждая строка из своей валюты) — отвечай этими числами. totalCostOriginal — та же сумма в исходной валюте. НИКОГДА не пересчитывай валюту сам.`;
    } else if (displayOpt && fxError) {
      out.fxConversionFailed = true;
      out.fxConversionError = fxError;
      out.fxConversionNote =
        `Не удалось получить курс для конвертации в ${displayOpt} — суммы ниже в ИСХОДНОЙ валюте каждой строки (см. currency/originalCurrency у каждой записи), это не 0 и не ошибка данных. Сообщи пользователю, что конвертация недоступна прямо сейчас, и покажи суммы как есть, в их родной валюте.`;
    }

    return out;
  }

  private async toolMarketingDailySeries(
    tenantId: string,
    args: Record<string, unknown>,
  ) {
    const from = args.from ? String(args.from) : undefined;
    const to = args.to ? String(args.to) : undefined;
    const dataSource = args.dataSource ? String(args.dataSource).trim() : undefined;
    const { code: marketCode, unknownRaw: unknownMarket } = this.resolveMarketArg(args);

    if (unknownMarket) {
      const { markets } = await this.marketing.getMarketingMarketsBreakdown(
        tenantId,
        from,
        to,
        dataSource,
      );
      return {
        ok: false,
        error: 'unknown_market',
        requestedMarket: unknownMarket,
        hint: 'Этот рынок не распознан справочником. Не показывай нефильтрованный ряд под этим названием — уточни у пользователя или используй один из availableMarkets.',
        availableMarkets: markets.map((m) => ({ code: m.code, label: m.label, cost: m.cost })),
      };
    }

    const { series } = await this.marketing.getTrafficDailySeries(
      tenantId,
      from,
      to,
      dataSource,
      undefined,
      marketCode,
    );

    // Сжатый формат для экономии токенов: массив массивов [date, sessions, clicks, impressions, cost, leads]
    const rows = series.map((d) => ({
      date: d.date,
      sessions: d.sessions,
      clicks: d.clicks,
      impressions: d.impressions,
      cost: d.cost,
      leads: d.leads,
    }));

    const totalCost = rows.reduce((s, r) => s + (r.cost || 0), 0);
    const totalSessions = rows.reduce((s, r) => s + (r.sessions || 0), 0);
    const totalLeads = rows.reduce((s, r) => s + (r.leads || 0), 0);

    // Дневной ряд складывает cost всех кабинетов без учёта валюты и раньше не сообщал её вовсе —
    // ИИ называл TRY «евро». Валюты расхода берём из помесячной разбивки с теми же фильтрами.
    const { rows: costRows } = await this.marketing.getTrafficMonthlyBreakdown(
      tenantId, from, to, dataSource, marketCode, 'dataSource',
    );
    const costByCurrency: Record<string, number> = {};
    for (const r of costRows) {
      if (!r.totalCost) continue;
      const cur = String(r.currency || 'EUR').toUpperCase();
      costByCurrency[cur] = Math.round(((costByCurrency[cur] || 0) + r.totalCost) * 100) / 100;
    }
    const costCurrencies = Object.keys(costByCurrency);

    return {
      from: from ?? null,
      to: to ?? null,
      ...(dataSource ? { dataSource } : {}),
      ...(marketCode ? { filteredByMarket: marketCode } : {}),
      totalDays: rows.length,
      totals: { sessions: totalSessions, cost: totalCost, leads: totalLeads },
      ...(costCurrencies.length <= 1
        ? { costCurrency: costCurrencies[0] ?? null }
        : {
            costByCurrency,
            mixedCurrencyWarning: `cost в series и totals — сумма РАЗНЫХ валют (${costCurrencies.join(', ')}), её нельзя называть ни в одной валюте. Для денег используй costByCurrency или crm_marketing_monthly_breakdown с displayCurrency.`,
          }),
      series: rows,
    };
  }

  private async toolMarketingMonthlyBreakdown(
    tenantId: string,
    args: Record<string, unknown>,
  ) {
    const from = args.from ? String(args.from) : undefined;
    const to = args.to ? String(args.to) : undefined;
    const dataSourceFilter = args.dataSource ? String(args.dataSource).trim() : undefined;
    const { code: marketCode, unknownRaw: unknownMarket } = this.resolveMarketArg(args);

    if (unknownMarket) {
      const { markets } = await this.marketing.getMarketingMarketsBreakdown(
        tenantId,
        from,
        to,
        dataSourceFilter,
      );
      return {
        ok: false,
        error: 'unknown_market',
        requestedMarket: unknownMarket,
        hint: 'Этот рынок не распознан справочником. Не показывай нефильтрованную разбивку под этим названием — уточни у пользователя или используй один из availableMarkets.',
        availableMarkets: markets.map((m) => ({ code: m.code, label: m.label, cost: m.cost })),
      };
    }

    const groupBy = this.resolveGroupByArg(args);
    const { months, rows } = await this.marketing.getTrafficMonthlyBreakdown(
      tenantId,
      from,
      to,
      dataSourceFilter,
      marketCode,
      groupBy,
    );

    const displayOpt = this.resolveDisplayCurrencyArg(args);
    const { fx, fxError } = await this.loadMarketingFx(displayOpt);

    const convertedRows = rows.map((r) => {
      if (!fx) return r;
      const code = (r.currency || 'EUR').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3) || 'EUR';
      const m = fx.multiplyToDisplay[code];
      if (m == null || !Number.isFinite(m)) return r;
      const monthly: Record<string, number> = {};
      for (const [mo, v] of Object.entries(r.monthly)) monthly[mo] = v * m;
      return {
        ...r,
        monthly,
        totalCost: r.totalCost * m,
        originalCurrency: r.currency,
        currency: fx.display,
      };
    });

    // Строки с нулевым расходом (напр. GA4 в EUR) валюту итога не определяют.
    const currencies = [...new Set(convertedRows.filter((r) => r.totalCost).map((r) => r.currency).filter(Boolean))];
    // Итог по валютам: строки, которые не удалось конвертировать, остаются в своей валюте —
    // одна сумма «TRY + EUR» была бы бессмысленной (та же ошибка, что раньше в crm_marketing_overview).
    const grandTotalByCurrency: Record<string, number> = {};
    for (const r of convertedRows) {
      if (!r.totalCost) continue;
      const cur = String(r.currency || 'EUR');
      grandTotalByCurrency[cur] = Math.round(((grandTotalByCurrency[cur] || 0) + r.totalCost) * 100) / 100;
    }
    const grandTotal = currencies.length <= 1 ? Math.round(convertedRows.reduce((s, r) => s + r.totalCost, 0) * 100) / 100 : null;

    return {
      from: from ?? null,
      to: to ?? null,
      groupedBy: groupBy,
      ...(dataSourceFilter ? { filteredByDataSource: dataSourceFilter } : {}),
      ...(groupBy === 'dataSource' && marketCode ? { filteredByMarket: marketCode } : {}),
      months,
      rows: convertedRows,
      grandTotal,
      ...(currencies.length === 1 ? { grandTotalCurrency: currencies[0] } : {}),
      grandTotalByCurrency,
      ...(fx ? { displayCurrency: fx.display, fxAsOf: fx.asOf, fxSource: fx.source } : {}),
      ...(displayOpt && !fx && fxError
        ? {
            fxConversionFailed: true,
            fxConversionError: fxError,
            fxConversionNote: `Не удалось получить курс для конвертации в ${displayOpt} — суммы ниже в исходной валюте каждой строки (currency), это не ошибка данных. НЕ оценивай курс сам — сообщи пользователю, что конвертация сейчас недоступна, и покажи суммы как есть.`,
          }
        : {}),
      currencyNote:
        currencies.length > 1
          ? `В строках смешаны валюты (${currencies.join(', ')}) — grandTotal не считается, итоги по валютам в grandTotalByCurrency. Не складывай суммы разных валют и не конвертируй сам — вызови заново с displayCurrency.`
          : undefined,
      usageNote:
        groupBy === 'market'
          ? 'Это готовая сводная таблица (rows × months) ПО РЫНКАМ, уже посчитанная и классифицирована в БД одним проходом (эвристика по названию кампании/GA4 country — та же, что в crm_marketing_markets). dataSource в каждой row — это код рынка (ISO2 или "UNCLASSIFIED" для кампаний без определённого рынка, не выбрасывай эту строку молча — её бюджет реален). НЕ вызывай этот же инструмент повторно по одному рынку за раз — все страны уже в одном ответе; так и не пересчитывай/не оценивай суммы сам.'
          : 'Это готовая сводная таблица (rows × months), уже посчитанная в БД (включая конвертацию валют, если запрошена через displayCurrency). Не пересчитывай и не досчитывай суммы сам, не оценивай курсы конвертации на глаз, не выдумывай значения для месяцев без данных (их просто нет в объекте monthly у этой строки — трактуй как 0, но не подменяй реальные ненулевые значения нулями).',
    };
  }

  private async toolMarketingIntegrations(tenantId: string) {
    const [integrations, stats] = await Promise.all([
      this.marketing.listMarketingIntegrations(tenantId),
      this.marketing
        .getTrafficChannelsStats(tenantId, undefined, undefined, undefined, 1, undefined, { splitMetaAccounts: true })
        .catch(() => null),
    ]);

    const dataSourceLabels = stats?.dataSourceLabels ?? {};
    const existingDataSources = new Set(stats?.dataSources ?? []);

    const result = integrations.map((m) => {
      const s =
        m.settings && typeof m.settings === 'object' ? (m.settings as Record<string, unknown>) : {};
      const mode = String(s.googleAdsAccountMode || s.google_ads_account_mode || 'customer')
        .trim()
        .toLowerCase();

      const entry: Record<string, unknown> = {
        id: m.id,
        provider: m.provider,
        name: m.name,
        active: m.isActive,
        primaryId: m.primaryId,
        updatedAt: m.updatedAt,
      };

      if (m.provider === 'google_ads') {
        entry.accountMode = mode;
        if (mode === 'mcc_managed') {
          // Collect sub-accounts from the stored labels map
          const lblMap =
            (s.googleAdsManagedAccountLabels as Record<string, string> | undefined) ??
            (s.google_ads_managed_account_labels as Record<string, string> | undefined);
          if (lblMap && typeof lblMap === 'object') {
            entry.managedAccounts = Object.entries(lblMap).map(([cid, name]) => {
              const key = `google_ads_${cid.replace(/\D/g, '')}`.slice(0, 80);
              return {
                customerId: cid,
                name: name || `Google Ads · ${cid}`,
                dataSourceKey: key,
                hasTrafficData: existingDataSources.has(key),
              };
            });
          }
          entry.mccManagerId = m.primaryId;
        } else {
          const cid = String(m.primaryId || '').replace(/\D/g, '');
          const key = `google_ads_${cid}`.slice(0, 80);
          entry.dataSourceKey = key;
          entry.hasTrafficData = existingDataSources.has(key);
        }
      } else if (m.provider === 'ga4' || String(m.provider).startsWith('google_analytics')) {
        const pid = String(m.primaryId || '').replace(/\D/g, '');
        const key = `ga4_${pid}`.slice(0, 80);
        entry.dataSourceKey = key;
        entry.label = dataSourceLabels[key] || m.name;
        entry.hasTrafficData = existingDataSources.has(key);
      } else if (m.provider === 'meta_ads') {
        // Каждый кабинет Meta — свой ключ meta_ads_<id кабинета> (как google_ads_<cid>);
        // родовой "meta_ads" по-прежнему суммирует все кабинеты.
        const act = String(m.primaryId || '').replace(/\D/g, '');
        const key = act ? `meta_ads_${act}`.slice(0, 80) : 'meta_ads';
        entry.dataSourceKey = key;
        entry.adAccountId = act || null;
        entry.label = dataSourceLabels[key] || m.name;
        entry.hasTrafficData = existingDataSources.has(key);
      } else {
        // yandex_metrika, etc.
        const key = m.provider;
        entry.dataSourceKey = key;
        entry.hasTrafficData = existingDataSources.has(key);
      }

      return entry;
    });

    // Also expose all known data source keys so AI can use them in crm_marketing_overview
    const allDataSources = [...existingDataSources].map((ds) => ({
      key: ds,
      label: dataSourceLabels[ds] || ds,
    }));

    return {
      integrations: result,
      allDataSources,
      hint: 'Используй dataSourceKey как параметр dataSource в crm_marketing_overview для получения данных по конкретному аккаунту.',
    };
  }

  private async toolIntegrations(tenantId: string) {
    const [salesRows, marketingRows] = await Promise.all([
      this.intRepo.find({
        where: { tenantId, isDeleted: false },
        order: { createdAt: 'DESC' },
        take: 40,
      }),
      this.marketing.listMarketingIntegrations(tenantId),
    ]);
    const marketingSlice = marketingRows.slice(0, 40);
    const salesIntegrations = salesRows.map((r) => {
      let catalogId: string | null = null;
      if (r.kind === 'third_party_link' && r.configJson) {
        try {
          const c = JSON.parse(r.configJson) as { catalogId?: string };
          if (c && typeof c.catalogId === 'string' && c.catalogId.trim()) {
            catalogId = c.catalogId.trim();
          }
        } catch {
          /* ignore */
        }
      }
      return {
        id: r.id,
        kind: r.kind,
        name: r.name,
        enabled: r.isEnabled,
        lastSyncStatus: r.lastSyncStatus,
        catalogId,
      };
    });
    return {
      salesIntegrations,
      marketingIntegrations: marketingSlice.map((m) => ({
        id: m.id,
        provider: m.provider,
        kind: m.kind,
        name: m.name,
        active: m.isActive,
        primaryId: m.primaryId,
        updatedAt: m.updatedAt,
      })),
      /** Совместимость: раньше был только один массив integrations (= продажи). */
      integrations: salesIntegrations,
    };
  }

  private async toolProjects(
    tenantId: string,
    args: Record<string, unknown>,
    ctx?: ToolCtx,
  ) {
    const limit = Math.min(40, Math.max(1, Number(args.limit) || 15));
    const page = Math.max(1, Number(args.page) || 1);
    const isOwner = !ctx || (ctx.userRole || '').toLowerCase() === 'owner';
    if (!isOwner && ctx) {
      // Не-владелец: фильтруем по доступу, затем пагинируем в памяти (как GET /projects).
      const { items: all } = await this.projectsService.findAllForTenant({
        tenantId,
        status: args.status ? (String(args.status) as ProjectStatus) : undefined,
        leadId: args.leadId ? String(args.leadId) : undefined,
        companyId: args.companyId ? String(args.companyId) : undefined,
        contactId: args.contactId ? String(args.contactId) : undefined,
        q: args.q ? String(args.q) : undefined,
        limit: 1000,
        offset: 0,
      });
      const cache = { tables: new Map<string, string | null>() };
      const visible: typeof all = [];
      for (const p of all) {
        if (await this.projectAccessForCtx(ctx, p, cache)) visible.push(p);
      }
      return {
        total: visible.length,
        page,
        projects: visible.slice((page - 1) * limit, page * limit).map((p) => ({
          id: p.id,
          name: p.name,
          status: p.status,
          amount: p.amount,
          currency: p.currency,
        })),
      };
    }
    // Владелец компании: все проекты, кроме закрытых таблиц, куда его не приглашали.
    // Раньше это был прямой repo.find({where:{tenantId}}) без единого фильтра — тенант с
    // сотнями проектов физически не мог получить через ИИ ничего, кроме последних 40.
    const { items, total } = await this.projectsService.findAllForTenant({
      tenantId,
      status: args.status ? (String(args.status) as ProjectStatus) : undefined,
      leadId: args.leadId ? String(args.leadId) : undefined,
      companyId: args.companyId ? String(args.companyId) : undefined,
      contactId: args.contactId ? String(args.contactId) : undefined,
      q: args.q ? String(args.q) : undefined,
      limit,
      offset: (page - 1) * limit,
    });
    const ownerCache = { tables: new Map<string, string | null>() };
    const ownerVisible: typeof items = [];
    for (const p of items) {
      if (!ctx || (await this.projectAccessForCtx(ctx, p, ownerCache))) ownerVisible.push(p);
    }
    return {
      total: total - (items.length - ownerVisible.length),
      page,
      projects: ownerVisible.map((p) => ({
        id: p.id,
        name: p.name,
        status: p.status,
        amount: p.amount,
        currency: p.currency,
      })),
    };
  }

  private async toolCreateLead(
    tenantId: string,
    args: Record<string, unknown>,
    ctx?: ToolCtx,
  ) {
    if (ctx) {
      const perm = await this.checkPermission(ctx, 'leads');
      if (!perm.ok) return perm;
    }
    const tgMeta = ctx?.telegramChatId
      ? { telegram: { chatId: ctx.telegramChatId, username: ctx.telegramUsername ?? null } }
      : undefined;

    const lead = await this.leadsService.createForTenant(tenantId, {
      name: String(args.name || 'Без имени'),
      email: args.email ? String(args.email) : undefined,
      phone: args.phone ? String(args.phone) : undefined,
      source: args.source ? String(args.source) : (ctx?.telegramChatId ? 'telegram' : 'ai_assistant'),
      status: args.status ? String(args.status) : 'new',
      country: args.country ? String(args.country) : undefined,
      meta: tgMeta,
    });
    return {
      ok: true,
      leadId: lead.id,
      message: `Лид создан: ${lead.name} (${lead.id})`,
    };
  }

  private async toolCreateNote(
    tenantId: string,
    userId: string,
    userEmail: string | undefined,
    args: Record<string, unknown>,
  ) {
    const entityType = String(args.entityType || '') as EntityType;
    if (!Object.values(EntityType).includes(entityType)) {
      return { ok: false, error: 'invalid_entityType' };
    }
    const note = await this.notesService.create(
      tenantId,
      {
        entityType,
        entityId: String(args.entityId),
        content: String(args.content || ''),
        title: args.title ? String(args.title) : undefined,
      },
      userId,
      userEmail,
    );
    return { ok: true, noteId: note.id };
  }

  private async toolCreateProject(
    tenantId: string,
    userId: string,
    userEmail: string | undefined,
    args: Record<string, unknown>,
    ctx: ToolCtx,
  ) {
    {
      const perm = await this.checkPermission(ctx, 'projects');
      if (!perm.ok) return perm;
      // как POST /projects
      const permManage = await this.checkPermission(ctx, 'projects_manage');
      if (!permManage.ok) return permManage;
    }
    const amt =
      args.amount != null && args.amount !== ''
        ? String(Number(args.amount))
        : '0';
    // Статусы проектов настраиваются тенантом (см. project-statuses.service.ts) и НЕ
    // ограничены фиксированным списком — раньше здесь был хардкод, и любой кастомный/
    // переименованный статус молча подменялся на "Новый" без предупреждения модели.
    const rawStatus = args.status ? String(args.status).trim() : '';
    let status: ProjectStatus = 'Новый';
    if (rawStatus) {
      const valid = await this.projectStatuses.isValidValue(tenantId, rawStatus);
      if (!valid) {
        const statuses = await this.projectStatuses.findAll(tenantId);
        return {
          ok: false,
          error: 'invalid_status',
          allowed: statuses.map((s) => s.value),
          hint: 'Статус не совпадает ни с одним настроенным статусом этого тенанта — уточни у пользователя точное название, не создавай проект с другим статусом молча.',
        };
      }
      status = rawStatus as ProjectStatus;
    }
    const proj = await this.projectsService.createForTenant(
      tenantId,
      {
        name: String(args.name || 'Проект'),
        description: args.description ? String(args.description) : undefined,
        amount: amt,
        currency: args.currency ? String(args.currency) : 'EUR',
        status,
        leadId: args.leadId ? String(args.leadId) : undefined,
        companyId: args.companyId ? String(args.companyId) : undefined,
        customFields:
          args.customFields && typeof args.customFields === 'object'
            ? (args.customFields as Record<string, any>)
            : undefined,
      },
      { userId, email: userEmail },
    );
    return { ok: true, projectId: proj.id, name: proj.name };
  }

  /** Тот же формат, что frontend/src/dashboard/dashboardLayout.ts::defaultLayout() сериализует
   * (serializeLayout) — используется, когда у пользователя ещё нет сохранённого на сервере
   * layout (никогда не открывал /dashboard, либо ещё не долетел первый push с фронта). */
  private dashboardDefaultLayout(): DashboardLayoutJson {
    return {
      order: [...DASHBOARD_CORE_WIDGET_IDS, ...DASHBOARD_EXTRA_WIDGET_IDS],
      // главная v3: KPI, ленту, таймлайн и т.п. рисует сама страница — стандартные блоки по умолчанию скрыты
      hidden: [...DASHBOARD_CORE_WIDGET_IDS, ...DASHBOARD_EXTRA_WIDGET_IDS],
      sizes: {},
      heights: {},
      presetInstances: {},
      titleOverrides: {},
      homeV3: true,
    };
  }

  private newDashboardPresetInstanceId(): string {
    return `pid_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
  }

  private async toolConfigureDashboard(
    tenantId: string,
    userId: string,
    args: Record<string, unknown>,
  ) {
    const action = String(args.action || '');
    if (!['replace', 'add', 'remove'].includes(action)) {
      return { ok: false, error: 'invalid_action', hint: 'action должен быть replace, add или remove.' };
    }

    const user = await this.usersRepo.findOne({ where: { id: userId, tenantId } });
    if (!user) return { ok: false, error: 'user_not_found' };
    const prefs = (user.preferences || {}) as Record<string, any>;
    let current: DashboardLayoutJson =
      (prefs.dashboardLayout as DashboardLayoutJson | undefined) || this.dashboardDefaultLayout();
    // Та же разовая миграция на главную v3, что во фронте (normalizeDashboardLayoutState): иначе
    // добавленный сюда стандартный блок фронт скрыл бы при первом чтении раскладки без флага.
    if (!current.homeV3) {
      current = { ...current, hidden: [...new Set([...(current.hidden || []), ...DASHBOARD_CORE_WIDGET_IDS])], homeV3: true };
    }

    // Резолвим один widget-спек в { orderId, presetEntry? } или ошибку с понятной причиной для модели.
    const resolveWidget = (
      w: DashboardWidgetSpec,
    ): { orderId: string; presetId?: string; presetValue?: Record<string, unknown>; source?: string; sourceRef?: string } | { error: string; hint: string } => {
      const kind = String(w.kind || '');
      if (kind === 'core') {
        const id = String(w.id || '');
        if (!(DASHBOARD_CORE_WIDGET_IDS as readonly string[]).includes(id)) {
          return { error: 'unknown_core_widget', hint: `id "${id}" не входит в список core-виджетов из описания инструмента.` };
        }
        return { orderId: id };
      }
      if (kind === 'extra') {
        const id = String(w.id || '');
        if (!(DASHBOARD_EXTRA_WIDGET_IDS as readonly string[]).includes(id)) {
          return { error: 'unknown_extra_widget', hint: `id "${id}" не входит в список extra-блоков из описания инструмента.` };
        }
        return { orderId: id };
      }
      if (kind === 'preset') {
        const source = String(w.source || '');
        const slug = String(w.slug || '');
        if (!(DASHBOARD_PRESET_SOURCES as readonly string[]).includes(source)) {
          return { error: 'unknown_preset_source', hint: `source "${source}" — допустимы только leads, projects, sales, workspace (Бронирования/Отели/Товары — только kind:"extra").` };
        }
        if (!(DASHBOARD_PRESET_SLUGS as readonly string[]).includes(slug)) {
          return { error: 'unknown_preset_slug', hint: `slug "${slug}" не входит в список пресетов из описания инструмента.` };
        }
        const sourceRef = w.sourceRef ? String(w.sourceRef).trim() : '';
        if (source === 'workspace' && !sourceRef) {
          return { error: 'source_ref_required', hint: 'Для source:"workspace" обязателен sourceRef (objectId из crm_workspace_list_tables) — сначала вызови crm_workspace_list_tables, чтобы найти нужную таблицу.' };
        }
        const pid = this.newDashboardPresetInstanceId();
        const value: Record<string, unknown> = { source, slug, ...(sourceRef ? { sourceRef } : {}) };
        const dateFrom = w.filters?.dateFrom ? String(w.filters.dateFrom) : '';
        const dateTo = w.filters?.dateTo ? String(w.filters.dateTo) : '';
        if (dateFrom || dateTo) {
          value.filters = { ...(dateFrom ? { dateFrom } : {}), ...(dateTo ? { dateTo } : {}) };
        }
        return { orderId: pid, presetId: pid, presetValue: value, sourceRef: sourceRef || undefined, source };
      }
      return { error: 'invalid_widget_kind', hint: 'kind должен быть core, extra или preset.' };
    };

    const rawWidgets = Array.isArray(args.widgets) ? (args.widgets as DashboardWidgetSpec[]) : [];

    if (action === 'remove') {
      const removeIds = new Set((Array.isArray(args.remove) ? args.remove : []).map((x) => String(x)));
      if (!removeIds.size) return { ok: false, error: 'remove_required', hint: 'Для action:"remove" передай непустой remove.' };
      const order = current.order.filter((id) => !removeIds.has(id));
      const hidden = new Set(current.hidden);
      for (const id of removeIds) {
        if ((DASHBOARD_CORE_WIDGET_IDS as readonly string[]).includes(id) || (DASHBOARD_EXTRA_WIDGET_IDS as readonly string[]).includes(id)) {
          hidden.add(id);
        }
      }
      const presetInstances = { ...current.presetInstances };
      for (const id of removeIds) delete presetInstances[id];
      const titleOverrides = { ...current.titleOverrides };
      for (const id of removeIds) delete titleOverrides[id];
      const next = { ...current, order, hidden: [...hidden], presetInstances, titleOverrides };
      const ts = new Date().toISOString();
      user.preferences = { ...prefs, dashboardLayout: next, dashboardLayoutUpdatedAt: ts };
      await this.usersRepo.save(user);
      return { ok: true, action, removed: [...removeIds], structure: this.describeDashboardLayout(next) };
    }

    if (!rawWidgets.length) {
      return { ok: false, error: 'widgets_required', hint: 'Для action:"replace"/"add" передай непустой widgets.' };
    }

    const resolved: { orderId: string; presetId?: string; presetValue?: Record<string, unknown>; source?: string; sourceRef?: string }[] = [];
    const newTitleOverrides: Record<string, string> = {};
    for (const w of rawWidgets) {
      const r = resolveWidget(w);
      if ('error' in r) return { ok: false, error: r.error, hint: r.hint };
      // sourceRef приходит от модели — проверяем, что таблица реально существует и принадлежит
      // этому тенанту, до того как сохранить её id в presetInstances (иначе виджет на дашборде
      // всегда будет пустым/битым, а хуже — теоретически можно сослаться на чужой tenant).
      if (r.source === 'workspace' && r.sourceRef) {
        try {
          await this.customObjects.getObject(tenantId, r.sourceRef);
        } catch {
          return {
            ok: false,
            error: 'workspace_table_not_found',
            hint: `Таблица рабочей области с objectId "${r.sourceRef}" не найдена у этого тенанта — вызови crm_workspace_list_tables и возьми правильный objectId, не выдумывай его.`,
          };
        }
      }
      resolved.push(r);
      const size = w.size ? String(w.size) : '';
      if (size && ['sm', 'md', 'lg'].includes(size)) {
        current.sizes[r.orderId] = size; // применится и для replace (sizes ниже пересобирается с нуля из current для новых id), и для add
      }
      const title = w.title ? String(w.title).trim() : '';
      if (title) newTitleOverrides[r.orderId] = title;
    }

    const newPresetInstances: Record<string, unknown> = {};
    for (const r of resolved) {
      if (r.presetId && r.presetValue) newPresetInstances[r.presetId] = r.presetValue;
    }

    let next: typeof current;
    if (action === 'replace') {
      const requestedIds = resolved.map((r) => r.orderId);
      const requestedSet = new Set(requestedIds);
      const standardIds = [...DASHBOARD_CORE_WIDGET_IDS, ...DASHBOARD_EXTRA_WIDGET_IDS];
      const hidden = standardIds.filter((id) => !requestedSet.has(id));
      const sizes: Record<string, string> = {};
      for (const id of requestedIds) if (current.sizes[id]) sizes[id] = current.sizes[id];
      next = {
        order: requestedIds,
        hidden,
        sizes,
        heights: {},
        presetInstances: newPresetInstances,
        titleOverrides: newTitleOverrides,
        home: current.home,
        homeV3: true,
      };
    } else {
      const order = [...current.order];
      const hidden = new Set(current.hidden);
      for (const r of resolved) {
        if (!order.includes(r.orderId)) order.push(r.orderId);
        hidden.delete(r.orderId);
      }
      next = {
        ...current,
        order,
        hidden: [...hidden],
        presetInstances: { ...current.presetInstances, ...newPresetInstances },
        titleOverrides: { ...current.titleOverrides, ...newTitleOverrides },
      };
    }

    const ts = new Date().toISOString();
    user.preferences = { ...prefs, dashboardLayout: next, dashboardLayoutUpdatedAt: ts };
    await this.usersRepo.save(user);
    return {
      ok: true,
      action,
      createdPresetIds: Object.keys(newPresetInstances),
      structure: this.describeDashboardLayout(next),
    };
  }

  /** Человеко-читаемое резюме итоговой структуры — модель пересказывает это пользователю и
   * использует id/title отсюда для последующих action:"remove" в этом же диалоге. */
  private describeDashboardLayout(layout: {
    order: string[];
    presetInstances: Record<string, any>;
    titleOverrides?: Record<string, string>;
  }): { id: string; kind: 'core' | 'extra' | 'preset'; source?: string; slug?: string; sourceRef?: string; filters?: unknown; title?: string }[] {
    return layout.order.map((id) => {
      const title = layout.titleOverrides?.[id];
      if (id.startsWith('pid_') && layout.presetInstances[id]) {
        const p = layout.presetInstances[id];
        return { id, kind: 'preset' as const, source: p.source, slug: p.slug, sourceRef: p.sourceRef, filters: p.filters, title };
      }
      const kind = (DASHBOARD_EXTRA_WIDGET_IDS as readonly string[]).includes(id) ? ('extra' as const) : ('core' as const);
      return { id, kind, title };
    }).filter((w) => w.kind !== 'preset' || layout.presetInstances[w.id]);
  }

  private mergeWorkspaceEnabledViews(
    meta: Record<string, unknown> | null | undefined,
    extra: string[],
  ): string[] {
    const ev = new Set<string>(['table']);
    const existing = meta?.enabledViews;
    if (Array.isArray(existing)) {
      for (const x of existing) ev.add(String(x));
    }
    for (const x of extra) {
      const s = String(x).toLowerCase();
      if ((WORKSPACE_EXTRA_VIEWS as readonly string[]).includes(s)) ev.add(s);
    }
    return [...ev];
  }

  private async toolWorkspaceListTables(tenantId: string) {
    const rows = await this.customObjects.listObjects(tenantId);
    return {
      tables: rows.map((o) => ({
        objectId: o.id,
        name: o.name,
        slug: o.slug,
        description: o.description,
        updatedAt: o.updatedAt,
      })),
    };
  }

  private async toolWorkspaceDescribeTable(
    tenantId: string,
    args: Record<string, unknown>,
  ) {
    const objectId = String(args.objectId || '').trim();
    if (!objectId) return { ok: false, error: 'objectId_required' };
    try {
      const o = await this.customObjects.getObject(tenantId, objectId);
      const fields = await this.customObjects.listFields(tenantId, objectId);
      const meta =
        o.meta && typeof o.meta === 'object' && !Array.isArray(o.meta)
          ? (o.meta as Record<string, unknown>)
          : {};
      return {
        ok: true,
        objectId: o.id,
        name: o.name,
        slug: o.slug,
        description: o.description,
        enabledViews: Array.isArray(meta.enabledViews)
          ? meta.enabledViews
          : ['table'],
        fields: fields.map((f) => ({
          id: f.id,
          key: f.key,
          label: f.label,
          type: f.type,
          required: f.required,
        })),
      };
    } catch {
      return { ok: false, error: 'table_not_found' };
    }
  }

  private async toolWorkspaceCreateTable(
    tenantId: string,
    args: Record<string, unknown>,
  ) {
    const name = String(args.name || '').trim();
    if (!name) return { ok: false, error: 'name_required' };
    const description = args.description
      ? String(args.description).trim()
      : undefined;
    const extra: string[] = [];
    if (Array.isArray(args.enabledViews)) {
      for (const x of args.enabledViews) {
        const s = String(x).toLowerCase();
        if ((WORKSPACE_EXTRA_VIEWS as readonly string[]).includes(s)) {
          extra.push(s);
        }
      }
    }
    const meta = { enabledViews: this.mergeWorkspaceEnabledViews({}, extra) };
    let fields: NonNullable<CreateCustomObjectDto['fields']> | undefined;
    if (Array.isArray(args.fields) && args.fields.length) {
      fields = [];
      for (const raw of args.fields) {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
        const r = raw as Record<string, unknown>;
        const key = String(r.key || '').trim();
        const label = String(r.label || '').trim();
        const t = String(r.type || '').trim();
        if (!key || !label) continue;
        if (!WORKSPACE_FIELD_TYPES.includes(t as CustomObjectFieldType)) {
          return {
            ok: false,
            error: 'invalid_field_type',
            fieldKey: key,
            type: t,
            allowed: WORKSPACE_FIELD_TYPES,
          };
        }
        fields.push({
          key,
          label,
          type: t as CustomObjectFieldType,
          required: Boolean(r.required),
        });
      }
    }
    const dtoBase: CreateCustomObjectDto = {
      name,
      description,
      meta,
      ...(fields?.length ? { fields } : {}),
    };
    const { dto, workspaceAreaId } = await this.workspaceAreaForNewTable(
      tenantId,
      dtoBase,
    );
    const created = await this.customObjects.createObject(tenantId, dto);
    const hasAnalytics = (meta.enabledViews as string[]).includes('analytics');
    const analyticsUrlPath = hasAnalytics
      ? `/workspace/${created.id}/analytics`
      : null;
    return {
      ok: true,
      objectId: created.id,
      name: created.name,
      slug: created.slug,
      ...this.workspaceToolLinkPayload(workspaceAreaId, created.id, analyticsUrlPath),
    };
  }

  private async toolWorkspaceEnableViews(
    tenantId: string,
    args: Record<string, unknown>,
  ) {
    const objectId = String(args.objectId || '').trim();
    if (!objectId) return { ok: false, error: 'objectId_required' };
    const raw = args.enabledViews;
    if (!Array.isArray(raw) || !raw.length) {
      return { ok: false, error: 'enabledViews_required' };
    }
    const extra: string[] = [];
    for (const x of raw) {
      const s = String(x).toLowerCase();
      if ((WORKSPACE_EXTRA_VIEWS as readonly string[]).includes(s)) extra.push(s);
    }
    if (!extra.length) return { ok: false, error: 'no_valid_views' };
    try {
      const o = await this.customObjects.getObject(tenantId, objectId);
      const prev =
        o.meta && typeof o.meta === 'object' && !Array.isArray(o.meta)
          ? (o.meta as Record<string, unknown>)
          : {};
      const meta = {
        ...prev,
        enabledViews: this.mergeWorkspaceEnabledViews(prev, extra),
      };
      await this.customObjects.updateObject(tenantId, objectId, { meta });
      const ev = meta.enabledViews as string[];
      return {
        ok: true,
        objectId,
        enabledViews: ev,
        analyticsUrlPath: ev.includes('analytics')
          ? `/workspace/${objectId}/analytics`
          : null,
      };
    } catch {
      return { ok: false, error: 'table_not_found' };
    }
  }

  private async toolWorkspaceAddRecord(
    tenantId: string,
    args: Record<string, unknown>,
  ) {
    const objectId = String(args.objectId || '').trim();
    if (!objectId) return { ok: false, error: 'objectId_required' };
    const values = args.values;
    if (!values || typeof values !== 'object' || Array.isArray(values)) {
      return { ok: false, error: 'values_must_be_object' };
    }
    try {
      const rec = await this.customObjects.createRecord(tenantId, objectId, {
        values: values as Record<string, any>,
      });
      return { ok: true, recordId: rec.id, objectId };
    } catch (e: any) {
      return {
        ok: false,
        error: e?.message || 'create_record_failed',
        objectId,
      };
    }
  }

  private async toolWorkspaceListRecords(
    tenantId: string,
    args: Record<string, unknown>,
    ctx?: ToolCtx,
  ) {
    const objectId = String(args.objectId || '').trim();
    if (!objectId) return { ok: false, error: 'objectId_required' };
    const limit = Math.min(50, Math.max(1, Number(args.limit) || 20));
    const page = Math.max(1, Number(args.page) || 1);
    const search = args.search ? String(args.search) : undefined;
    const sortBy = args.sortBy ? String(args.sortBy) : undefined;
    const sortOrder = args.sortOrder === 'ASC' || args.sortOrder === 'DESC' ? args.sortOrder : undefined;
    try {
      // Раньше передавался только limit (жёсткий потолок 50, без поиска/страницы) — сервис
      // уже умеет искать по values::text и листать через offset, здесь этим не пользовались.
      // Колонки с ограниченным просмотром: живой сотрудник в чате видит через ИИ ровно то же,
      // что и в таблице. Автономные ИИ-сотрудники (без userRole) работают как раньше.
      let hidden = new Set<string>();
      if (ctx?.userRole) {
        const fields = await this.customObjects.listFields(tenantId, objectId);
        hidden = hiddenValueKeys(fields, { tenantRole: ctx.userRole, staffUserId: ctx.staffUserId ?? null, areaRole: null });
      }
      const { items, total } = await this.customObjects.listRecords(
        tenantId,
        objectId,
        { limit, offset: (page - 1) * limit, search, sortBy, sortOrder, hiddenKeys: hidden },
      );
      return {
        ok: true,
        total,
        page,
        ...(total > page * limit
          ? { moreRecordsAvailable: true, hint: 'Есть ещё записи за пределами этой страницы — увеличь page или сузи search, не утверждай, что это все записи.' }
          : {}),
        records: items.map((r) => ({
          id: r.id,
          values: stripValues(r.values, hidden),
          updatedAt: r.updatedAt,
        })),
      };
    } catch {
      return { ok: false, error: 'table_not_found' };
    }
  }

  private async toolWorkspaceAnalytics(
    tenantId: string,
    args: Record<string, unknown>,
  ) {
    const objectId = String(args.objectId || '').trim();
    if (!objectId) return { ok: false, error: 'objectId_required' };
    try {
      const a = await this.customObjects.getAnalytics(tenantId, objectId);
      return {
        ok: true,
        objectId,
        totalRecords: a.totalRecords,
        byStatus: a.byStatus,
        byDay: a.byDay,
        analyticsPath: `/workspace/${objectId}/analytics`,
      };
    } catch {
      return { ok: false, error: 'table_not_found' };
    }
  }

  private async toolWorkspaceAddField(
    tenantId: string,
    args: Record<string, unknown>,
  ) {
    const objectId = String(args.objectId || '').trim();
    if (!objectId) return { ok: false, error: 'objectId_required' };
    const key = String(args.key || '').trim();
    const label = String(args.label || '').trim();
    const type = String(args.type || '').trim();
    if (!key || !label) return { ok: false, error: 'key_and_label_required' };
    if (!WORKSPACE_FIELD_TYPES.includes(type as CustomObjectFieldType)) {
      return {
        ok: false,
        error: 'invalid_field_type',
        allowed: WORKSPACE_FIELD_TYPES,
      };
    }
    try {
      const f = await this.customObjects.createField(tenantId, objectId, {
        key,
        label,
        type: type as CustomObjectFieldType,
        required: Boolean(args.required),
      });
      return {
        ok: true,
        fieldId: f.id,
        key: f.key,
        label: f.label,
        type: f.type,
      };
    } catch (e: any) {
      return {
        ok: false,
        error: e?.message || 'create_field_failed',
      };
    }
  }

  /**
   * Деньги в таблицы рабочей области пишем округлёнными до копеек — иначе FX-конвертация
   * (умножение на курс с плавающей точкой) даёт "834.411091215223" вместо "834.41", что
   * нечитаемо в таблице и не лечится настройками колонки (у number-поля рабочей области нет
   * параметра "знаков после запятой" в принципе).
   */
  private round2(n: number): number {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  private async toolWorkspaceImportMarketingChannels(
    tenantId: string,
    args: Record<string, unknown>,
  ) {
    const tableName = String(args.tableName || '').trim();
    if (!tableName) return { ok: false, error: 'tableName_required' };
    const marketGuard = this.countryNamedTableWithoutMarket(args);
    if (marketGuard) return marketGuard;
    const from = args.from ? String(args.from) : undefined;
    const to = args.to ? String(args.to) : undefined;
    const dataSourceFilter = args.dataSource ? String(args.dataSource).trim() : undefined;
    const maxRows = Math.min(300, Math.max(1, Number(args.maxRows) || 120));
    const description = args.description
      ? String(args.description).trim()
      : undefined;
    const { code: marketCode, unknownRaw: unknownMarket } = this.resolveMarketArg(args);

    if (unknownMarket) {
      const { markets } = await this.marketing.getMarketingMarketsBreakdown(
        tenantId,
        from,
        to,
        dataSourceFilter,
      );
      return {
        ok: false,
        error: 'unknown_market',
        requestedMarket: unknownMarket,
        hint: 'Этот рынок не распознан справочником. НЕ создавай таблицу с нефильтрованными данными под этим названием — уточни у пользователя или используй один из availableMarkets.',
        availableMarkets: markets.map((m) => ({ code: m.code, label: m.label, cost: m.cost })),
      };
    }

    const itemsLimit = Math.min(50_000, Math.max(maxRows * 15, 6_000));
    const stats = await this.marketing.getTrafficChannelsStats(
      tenantId,
      from,
      to,
      dataSourceFilter,
      itemsLimit,
      marketCode,
      { splitMetaAccounts: true },
    );

    const items = (stats.items || []).slice(0, maxRows);
    if (!items.length) {
      return {
        ok: false,
        error: marketCode ? 'no_rows_for_market' : 'no_marketing_channel_rows',
        hint: marketCode
          ? `За выбранный период нет ни одной строки, распознанной как рынок ${marketCode}. НЕ создавай таблицу с данными по всем странам под этим названием — сообщи пользователю, что по этому рынку данных не найдено (проверь crm_marketing_markets на предмет реального написания рынка в кампаниях).`
          : 'В CRM нет агрегированных строк по каналам за выбранный период (таблица marketing_traffic пуста или даты не попадают в данные). Проверьте период и импорт трафика / интеграции.',
        period: { from: stats.from, to: stats.to },
        totalRawRowsInDb: stats.totalRows,
        dataSources: stats.dataSources || [],
      };
    }

    const columnDefs: Array<{
      key: string;
      label: string;
      type: CustomObjectFieldType;
      order: number;
    }> = [
      { key: 'data_source', label: 'Источник данных', type: 'text', order: 0 },
      { key: 'source', label: 'Source', type: 'text', order: 1 },
      { key: 'medium', label: 'Medium', type: 'text', order: 2 },
      { key: 'campaign', label: 'Кампания', type: 'text', order: 3 },
      { key: 'sessions', label: 'Сессии', type: 'number', order: 4 },
      { key: 'clicks', label: 'Клики', type: 'number', order: 5 },
      { key: 'leads', label: 'Лиды', type: 'number', order: 6 },
      { key: 'revenue', label: 'Выручка', type: 'number', order: 7 },
      { key: 'impressions', label: 'Показы', type: 'number', order: 8 },
      { key: 'cost', label: 'Расход', type: 'number', order: 9 },
      { key: 'currency', label: 'Валюта', type: 'text', order: 10 },
    ];

    const dtoBase: CreateCustomObjectDto = {
      name: tableName,
      description:
        description ||
        (marketCode
          ? `Каналы маркетинга / рекламы, отфильтровано по рынку ${marketCode} (эвристика: GA4 country / тег кампании / название страны в тексте; выгрузка из CRM, marketing_traffic)`
          : 'Каналы маркетинга / рекламы (выгрузка из CRM, marketing_traffic)'),
      // 'analytics' НЕ включаем: генерик-виджеты этого вида (статусы/категории/ответственные,
      // как в аналитике проектов) не понимают произвольную схему таблицы и на таких данных дают
      // бессмысленные числа (реальный случай: "Ответственные: 1", просуммированные вперемешку
      // разные числовые колонки). Пользователь может включить вид сам через
      // crm_workspace_enable_views и настроить виджеты вручную под конкретные поля.
      meta: { enabledViews: ['table'] },
      fields: columnDefs.map((c) => ({
        key: c.key,
        label: c.label,
        type: c.type,
        required: false,
        order: c.order,
      })),
    };

    const { dto, workspaceAreaId } = await this.workspaceAreaForNewTable(
      tenantId,
      dtoBase,
    );

    const created = await this.customObjects.createObject(tenantId, dto);
    let recordsImported = 0;
    const importErrors: string[] = [];

    for (const it of items) {
      try {
        await this.customObjects.createRecord(tenantId, created.id, {
          values: {
            data_source: it.dataSource ?? '',
            source: it.source ?? '',
            medium: it.medium ?? '',
            campaign: it.campaign ?? '',
            sessions: it.sessions,
            clicks: it.clicks,
            leads: it.leads,
            revenue: this.round2(it.revenue),
            impressions: it.impressions,
            cost: this.round2(it.cost),
            currency: it.currency ?? '',
          },
        });
        recordsImported += 1;
      } catch (e: any) {
        importErrors.push(e?.message || String(e));
        if (importErrors.length >= 8) break;
      }
    }

    return {
      ok: true,
      objectId: created.id,
      name: created.name,
      slug: created.slug,
      recordsImported,
      recordsAvailable: items.length,
      importErrors: importErrors.length ? importErrors : undefined,
      period: { from: stats.from, to: stats.to },
      reportCurrency: stats.currency,
      totalsFromCrm: {
        sessions: stats.totalSessions,
        leads: stats.totalLeads,
        revenue: stats.totalRevenue,
        cost: stats.totalCost,
        clicks: stats.totalClicks,
        impressions: stats.totalImpressions,
      },
      ...(marketCode
        ? {
            filteredByMarket: marketCode,
            marketFilterNote:
              'Фильтр по рынку эвристический (GA4 country / тег в названии кампании / название страны в тексте) — сообщи об этом пользователю, если он спросит про точность.',
          }
        : {}),
      ...this.workspaceToolLinkPayload(workspaceAreaId, created.id, null),
    };
  }

  /**
   * Импорт УЖЕ посчитанной в БД помесячной сводки (getTrafficMonthlyBreakdown) в таблицу рабочей
   * области — по одной строке на источник/аккаунт, с одной числовой колонкой на каждый месяц.
   * В отличие от crm_workspace_import_marketing_channels (сырые строки по кампаниям, без даты —
   * там физически нет месяца как поля, поэтому построить помесячный вид в UI после импорта
   * невозможно), эта таблица уже в нужной пользователю форме — колонки не нужно досчитывать.
   */
  /** Таблица названа по стране, а фильтр market не передан — данные будут по ВСЕМ странам под
   * именем одной (реальный случай: «Meta Ads - Германия - 2026» = 140 414 EUR вместо 15 503 EUR
   * по Германии). Отказываем с подсказкой, чтобы модель повторила вызов правильно. */
  private countryNamedTableWithoutMarket(args: Record<string, unknown>): Record<string, unknown> | null {
    const groupBy = String(args.groupBy || '').trim().toLowerCase();
    if (groupBy === 'market' || (args.market != null && String(args.market).trim())) return null;
    const detected = resolveRowMarket(String(args.tableName || ''), null);
    if (!detected) return null;
    return {
      ok: false,
      error: 'market_filter_missing',
      detectedMarket: detected,
      detectedMarketLabel: marketLabel(detected),
      hint:
        `Название таблицы указывает на рынок ${marketLabel(detected)} (${detected}), но параметр market не передан — таблица содержала бы расходы по ВСЕМ странам. ` +
        `Повтори вызов с market: "${detected}". Если таблица про несколько стран — используй groupBy: "market" и не указывай страну в названии.`,
    };
  }

  private async toolWorkspaceImportMarketingMonthlyBreakdown(
    tenantId: string,
    args: Record<string, unknown>,
  ) {
    const tableName = String(args.tableName || '').trim();
    if (!tableName) return { ok: false, error: 'tableName_required' };
    const description = args.description ? String(args.description).trim() : undefined;
    const marketGuard = this.countryNamedTableWithoutMarket(args);
    if (marketGuard) return marketGuard;

    const built = await this.sync.buildMonthlyBreakdownData(tenantId, args);
    if (!built.ok) return built.payload;
    const { from, to, dataSourceFilter, marketCode, groupBy, months, convertedRows, fx, fxError, displayOpt } = built;

    const columnDefs = this.sync.monthlyBreakdownColumns(months, groupBy);

    // Автообновление включено по умолчанию: такая таблица — витрина marketing_traffic, и без
    // регулярной пересборки она устаревала бы сразу после создания.
    const autoRefresh = args.autoRefresh === undefined ? true : args.autoRefresh !== false;
    const sourceId = randomUUID().replace(/-/g, '').slice(0, 12);
    const syncSource: SyncSource = {
      id: sourceId,
      kind: 'marketing_monthly',
      params: {
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
        ...(dataSourceFilter ? { dataSource: dataSourceFilter } : {}),
        ...(marketCode ? { market: marketCode } : {}),
        groupBy,
        ...(displayOpt ? { displayCurrency: displayOpt } : {}),
        ...(groupBy === 'client' && 'clients' in built && built.clients?.length ? { clients: built.clients } : {}),
      },
      autoRefresh,
      schedule: { type: 'nightly' },
      lastRefreshAt: new Date().toISOString(),
      lastRefreshStatus: 'ok',
    };

    const dtoBase: CreateCustomObjectDto = {
      name: tableName,
      description:
        description ||
        (groupBy === 'client'
          ? 'Расходы по месяцам по клиентам (все кабинеты клиента из «ROI по клиентам», выгрузка из CRM)'
          : groupBy === 'market'
          ? 'Расходы по месяцам в разрезе рынка/страны (выгрузка из CRM, marketing_traffic)'
          : `Расходы по месяцам в разрезе источника/аккаунта (выгрузка из CRM, marketing_traffic${marketCode ? `, рынок ${marketCode}` : ''})`),
      // 'analytics' НЕ включаем — см. комментарий в toolWorkspaceImportMarketingChannels: генерик-
      // виджеты этого вида не понимают схему "строка × колонка-на-месяц" и дают бессмысленные
      // числа (реальный случай: "Ответственные: 1", сумма по всем числовым колонкам разом).
      meta: { enabledViews: ['table'], syncSources: [syncSource] },
      fields: columnDefs.map((c) => ({
        key: c.key,
        label: c.label,
        type: c.type,
        required: false,
        order: c.order,
      })),
    };

    const { dto, workspaceAreaId } = await this.workspaceAreaForNewTable(tenantId, dtoBase);
    const created = await this.customObjects.createObject(tenantId, dto);

    const res = await this.customObjects.replaceSyncedRecords(
      tenantId,
      created.id,
      sourceId,
      convertedRows.map((r) => ({ values: this.sync.monthlyBreakdownRecordValues(r, months) })),
      { deleteAll: true },
    );

    return {
      ok: true,
      objectId: created.id,
      name: created.name,
      slug: created.slug,
      recordsImported: res.created,
      recordsAvailable: convertedRows.length,
      months,
      period: { from: from ?? null, to: to ?? null },
      autoRefresh,
      ...(autoRefresh
        ? { autoRefreshNote: 'Таблица будет пересобираться автоматически каждую ночь после синхронизации рекламных кабинетов (строки этого источника обновляются целиком, ручные правки в них не сохраняются).' }
        : {}),
      ...(fx ? { displayCurrency: fx.display, fxAsOf: fx.asOf, fxSource: fx.source } : {}),
      ...(displayOpt && !fx && fxError
        ? { fxConversionFailed: true, fxConversionError: fxError }
        : {}),
      ...(marketCode
        ? {
            filteredByMarket: marketCode,
            marketFilterNote:
              'Фильтр по рынку эвристический (GA4 country / тег в названии кампании / название страны в тексте) — сообщи об этом пользователю, если он спросит про точность.',
          }
        : {}),
      ...this.workspaceToolLinkPayload(workspaceAreaId, created.id, null),
    };
  }

  /** Новая таблица рабочей области с источником marketing_rows (несколько провайдеров, автообновление). */
  private async toolMarketingRoi(tenantId: string, args: Record<string, unknown>) {
    const ALL_SOURCES = ['manual', 'ads', 'ga4', 'crm'] as const;
    const picked = (Array.isArray(args.sources) ? (args.sources as unknown[]).map(String) : [])
      .filter((x): x is (typeof ALL_SOURCES)[number] => (ALL_SOURCES as readonly string[]).includes(x));
    const report = await this.roi.getRoi(tenantId, {
      fromMonth: args.from ? String(args.from) : undefined,
      toMonth: args.to ? String(args.to) : undefined,
      displayCurrency: args.displayCurrency ? String(args.displayCurrency) : undefined,
      // Как на странице «ROI по клиентам» и в таблице рабочей области: по умолчанию ВСЕ источники.
      // Дефолт сервиса — только manual, и у клиентов без ручного ввода ИИ видел выручку 0.
      sources: picked.length ? picked : [...ALL_SOURCES],
    });
    const want = String(args.client || '').trim().toLocaleLowerCase('tr');
    const clients = want
      ? report.clients.filter((c) => (c.name || '').toLocaleLowerCase('tr').includes(want))
      : report.clients;
    return {
      period: `${report.fromMonth}…${report.toMonth}`,
      currency: report.displayCurrency,
      revenueSources: report.sources,
      total: report.total,
      clients: clients.map((c) => ({
        client: c.name,
        accounts: c.accounts.map((a) => a.label),
        total: c.total,
        revenueBySource: Object.values(c.months).reduce(
          (acc, v) => {
            for (const k of ALL_SOURCES) acc[k] = Math.round((acc[k] + (v.revenueBySource?.[k] || 0)) * 100) / 100;
            return acc;
          },
          { manual: 0, ads: 0, ga4: 0, crm: 0 } as Record<(typeof ALL_SOURCES)[number], number>,
        ),
        ...(c.overlapMonths?.length
          ? { overlapWarning: `В месяцах ${c.overlapMonths.join(', ')} есть и ads, и ga4 — это может быть одна и та же выручка, посчитанная дважды. Скажи об этом пользователю.` }
          : {}),
        // По месяцам — только для одного клиента или когда их немного, чтобы не раздувать ответ.
        ...(want || clients.length <= 3
          ? {
              months: Object.fromEntries(
                Object.entries(c.months).map(([m, v]) => [m, { spend: v.spend, revenue: v.revenue, roi: v.roi, roas: v.roas, conversions: v.conversions, cpa: v.cpa, revenueBySource: v.revenueBySource }]),
              ),
            }
          : {}),
      })),
      unassignedSpend: report.unassigned?.total.spend ?? 0,
      unassignedAccounts: report.unassigned?.accounts.map((a) => a.label) ?? [],
      crmUnattributed: report.crmUnattributed,
      ...(want && !clients.length ? { hint: `Клиент «${args.client}» не найден среди клиентов с привязанными кабинетами.` } : {}),
    };
  }

  /** Таблица «ROI по клиентам» в рабочей области (инструмент ИИ и кнопка на странице ROI). */
  async createRoiWorkspaceTable(tenantId: string, args: Record<string, unknown>) {
    const tableName = String(args.tableName || '').trim() || 'ROI по клиентам';
    const dtoBase: CreateCustomObjectDto = {
      name: tableName,
      description: 'ROI по клиентам: расход кабинетов против выручки (обновляется автоматически каждую ночь)',
      meta: { enabledViews: ['table', 'analytics'] },
      fields: [],
    };
    const { dto, workspaceAreaId } = await this.workspaceAreaForNewTable(tenantId, dtoBase);
    const created = await this.customObjects.createObject(tenantId, dto);
    const params: Record<string, any> = {};
    if (args.displayCurrency) params.displayCurrency = String(args.displayCurrency).trim().toUpperCase().slice(0, 3);
    if (args.monthsBack) params.monthsBack = Number(args.monthsBack);
    if (Array.isArray(args.sources) && args.sources.length) params.sources = (args.sources as unknown[]).map(String);
    const res = await this.sync.addSource(tenantId, created.id, { kind: 'marketing_roi', params, autoRefresh: true });
    if (!res.ok) {
      try { await this.customObjects.deleteObject(tenantId, created.id); } catch { /* ignore */ }
      return res;
    }
    return { ...res, objectId: created.id, name: created.name, ...this.workspaceToolLinkPayload(workspaceAreaId, created.id, null) };
  }

  private async toolWorkspaceCreateMarketingTable(tenantId: string, args: Record<string, unknown>) {
    const tableName = String(args.tableName || '').trim();
    if (!tableName) return { ok: false, error: 'tableName_required' };
    const input = this.syncSourceInputFromArgs(args);
    if ('error' in input) return { ok: false, ...input };
    const dtoBase: CreateCustomObjectDto = {
      name: tableName,
      description: args.description ? String(args.description).trim() : 'Данные рекламных кабинетов (выгрузка из CRM, marketing_traffic, обновляются автоматически)',
      meta: { enabledViews: ['table'] },
      fields: [],
    };
    const { dto, workspaceAreaId } = await this.workspaceAreaForNewTable(tenantId, dtoBase);
    const created = await this.customObjects.createObject(tenantId, dto);
    const res = await this.sync.addSource(tenantId, created.id, input);
    if (!res.ok) {
      // Пустую таблицу не оставляем: ошибка источника — таблицы нет.
      try { await this.customObjects.deleteObject(tenantId, created.id); } catch { /* ignore */ }
      return res;
    }
    return { ...res, objectId: created.id, name: created.name, ...this.workspaceToolLinkPayload(workspaceAreaId, created.id, null) };
  }

  /** Аргументы инструмента → вход WorkspaceSyncService.addSource (marketing_rows | marketing_monthly). */
  private syncSourceInputFromArgs(args: Record<string, unknown>):
    | { kind: SyncSourceKind; params: Record<string, any>; label?: string; autoRefresh?: boolean }
    | { error: string; hint: string } {
    const kind = String(args.kind || 'marketing_rows') as SyncSourceKind;
    if (kind !== 'marketing_rows' && kind !== 'marketing_monthly') {
      return { error: 'invalid_kind', hint: 'Через чат можно добавить только marketing_rows (строки из рекламных кабинетов) или marketing_monthly (расходы по месяцам). Импорт Woo/Meta/GA4 с маппингом колонок сохраняется на странице импорта таблицы.' };
    }
    const params: Record<string, any> = {};
    for (const k of ['from', 'to', 'market', 'displayCurrency', 'grain', 'groupBy', 'dataSource']) {
      if (args[k] != null && String(args[k]).trim()) params[k] = String(args[k]).trim();
    }
    if (Array.isArray(args.providers)) params.providers = args.providers.map((x) => String(x).trim()).filter(Boolean);
    if (args.maxRows != null) params.maxRows = Number(args.maxRows);
    // Из чата по умолчанию — итог по кампаниям: «по дням» за весь период по нескольким кабинетам
    // даёт десятки тысяч строк (реальный случай: 49 644 строки, обрезано до 20 000, аналитика
    // грузилась полторы минуты). По дням — только если пользователь явно попросил.
    if (kind === 'marketing_rows' && !params.grain) params.grain = 'campaign';
    return {
      kind,
      params,
      label: args.label ? String(args.label).trim() : undefined,
      autoRefresh: args.autoRefresh === undefined ? true : args.autoRefresh !== false,
    };
  }

  /** Совместимость со старым инструментом: включить/выключить автообновление всех источников таблицы. */
  private async toolWorkspaceSetAutoRefresh(tenantId: string, args: Record<string, unknown>) {
    const objectId = String(args.objectId || '').trim();
    if (!objectId) return { ok: false, error: 'objectId_required' };
    const enabled = args.enabled !== false;
    const sources = await this.sync.listSources(tenantId, objectId);
    if (!sources) return { ok: false, error: 'table_not_found' };
    if (!sources.length) {
      if (!enabled) return { ok: true, autoRefresh: false };
      const params: Record<string, any> = {};
      for (const k of ['groupBy', 'from', 'to', 'dataSource', 'market', 'displayCurrency']) {
        if (args[k] != null && String(args[k]).trim()) params[k] = String(args[k]).trim();
      }
      if (!Object.keys(params).length) {
        return { ok: false, error: 'params_required', hint: 'Для существующей таблицы укажи параметры выгрузки: groupBy (dataSource|market), from/to, dataSource, market, displayCurrency — ровно те, с какими её строили; либо используй crm_workspace_add_sync_source.' };
      }
      return this.sync.addSource(tenantId, objectId, { kind: 'marketing_monthly', params });
    }
    for (const src of sources) await this.sync.updateSource(tenantId, objectId, src.id, { autoRefresh: enabled });
    if (!enabled) return { ok: true, autoRefresh: false };
    return { ...(await this.sync.refreshTable(tenantId, objectId)), autoRefresh: true };
  }

  private async toolWorkspaceAddSyncSource(tenantId: string, args: Record<string, unknown>) {
    const objectId = String(args.objectId || '').trim();
    if (!objectId) return { ok: false, error: 'objectId_required' };
    const input = this.syncSourceInputFromArgs(args);
    if ('error' in input) return { ok: false, ...input };
    return this.sync.addSource(tenantId, objectId, input);
  }

  private async toolSalesImportApply(
    tenantId: string,
    args: Record<string, unknown>,
  ) {
    const importId = String(args.importId || '').trim();
    if (!importId) return { ok: false, error: 'importId_required' };
    let fieldMapping = args.fieldMapping as
      | Record<string, string | null>
      | undefined;
    const explicit =
      fieldMapping &&
      Object.values(fieldMapping).some(
        (v) => v != null && String(v).trim().length > 0,
      );
    if (!explicit) {
      const meta = await this.salesImport.getImportSession(importId);
      if (!meta) return { ok: false, error: 'import_session_not_found' };
      if (meta.status === 'applied') {
        return { ok: false, error: 'import_already_applied' };
      }
      fieldMapping = meta.suggestedMapping || {};
    }
    const channelId = args.channelId ? String(args.channelId).trim() : undefined;
    try {
      return await this.salesImport.apply(
        {
          importId,
          channelId: channelId || undefined,
          fieldMapping: fieldMapping!,
        },
        tenantId,
      );
    } catch (e: any) {
      return { ok: false, error: e?.message || 'apply_failed' };
    }
  }

  private async toolWorkspaceBulkAddRecords(
    tenantId: string,
    args: Record<string, unknown>,
  ) {
    const objectId = String(args.objectId || '').trim();
    const records = args.records;
    if (!objectId) return { ok: false, error: 'objectId_required' };
    if (!Array.isArray(records) || !records.length) {
      return { ok: false, error: 'records_required' };
    }
    const max = Math.min(80, records.length);
    let created = 0;
    const rowErrors: Array<{ index: number; error: string }> = [];
    for (let i = 0; i < max; i++) {
      const row = records[i];
      if (!row || typeof row !== 'object' || Array.isArray(row)) {
        rowErrors.push({ index: i, error: 'invalid_row' });
        continue;
      }
      try {
        await this.customObjects.createRecord(tenantId, objectId, {
          values: row as Record<string, any>,
        });
        created += 1;
      } catch (e: any) {
        rowErrors.push({
          index: i,
          error: e?.message || String(e),
        });
        if (rowErrors.length >= 20) break;
      }
    }
    return {
      ok: true,
      objectId,
      created,
      attempted: max,
      errors: rowErrors.length ? rowErrors : undefined,
    };
  }

  private async toolWorkspaceImportFile(
    tenantId: string,
    args: Record<string, unknown>,
  ) {
    const objectId = String(args.objectId || '').trim();
    const importId = String(args.importId || '').trim();
    if (!objectId) return { ok: false, error: 'objectId_required' };
    if (!importId) return { ok: false, error: 'importId_required' };
    const fieldMapping = args.fieldMapping as Record<string, string | null> | undefined;
    try {
      const result = await this.customObjects.attachImportAndApply(
        tenantId,
        importId,
        objectId,
        fieldMapping && typeof fieldMapping === 'object' ? fieldMapping : undefined,
      );
      return { ...result, objectId, ...this.workspaceToolLinkPayload(null, objectId, null) };
    } catch (e: any) {
      return { ok: false, error: e?.message || 'import_failed' };
    }
  }

  /** Тот же BYOK-override, что и в AiAssistantService.resolveTenantOpenAiOverride — свой ключ
   * OpenAI (Интеграции → OpenAI) тенанта, если подключён. Раньше toolGenerateImage (и REST
   * /ai/image) полностью игнорировали BYOK: картинка всегда генерировалась на платформенном
   * ключе, а платформенная квота при этом ещё и списывалась — двойной ущерб для тенанта,
   * у которого уже настроен свой ключ и он ожидает не тратить лимитированную квоту чата. */
  private async resolveTenantOpenAiOverride(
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

  private async toolGenerateImage(
    tenantId: string,
    userId: string,
    args: Record<string, unknown>,
  ) {
    const prompt = String(args.prompt || '').trim();
    if (!prompt.length) return { ok: false, error: 'empty_prompt' };
    const rawSize = args.size ? String(args.size) : '';
    const allowed = ['1024x1024', '1792x1024', '1024x1792'] as const;
    const size = (allowed as readonly string[]).includes(rawSize)
      ? (rawSize as (typeof allowed)[number])
      : undefined;
    const cfg = await this.platformSettings.getSettings();
    const cost =
      cfg?.aiImageCostCents != null && cfg.aiImageCostCents > 0
        ? cfg.aiImageCostCents
        : 8;
    const openAiOverride = await this.resolveTenantOpenAiOverride(tenantId);
    const img = await this.openai.generateImage({ prompt, size }, openAiOverride, tenantId);
    if (!openAiOverride || openAiOverride.provider === 'anthropic') {
      await this.quota.chargeCents(tenantId, cost, {
        userId,
        kind: 'image',
        model: resolveOpenAiImageModel(cfg?.openAiImageModel),
        promptTokens: 0,
        completionTokens: 0,
      });
    }
    return {
      ok: true,
      url: img.url,
      revised_prompt: img.revised_prompt,
    };
  }

  private async toolSaveMemory(
    tenantId: string,
    userId: string,
    args: Record<string, unknown>,
  ) {
    const content = String(args.content || '').trim();
    if (!content) return { ok: false, error: 'empty_content' };
    const addBytes = BigInt(Buffer.byteLength(content, 'utf8'));
    await this.quota.assertStorageHeadroom(tenantId, addBytes);
    const chunk = this.memoryRepo.create({
      tenantId,
      userId,
      title: args.title ? String(args.title).slice(0, 500) : null,
      content: content.slice(0, 50_000),
    });
    await this.memoryRepo.save(chunk);
    await this.quota.addStorageUsedBytes(tenantId, addBytes);
    return { ok: true, memoryId: chunk.id };
  }

  private pickArgs(
    args: Record<string, unknown>,
    omit: string[],
  ): Record<string, unknown> {
    const o: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(args)) {
      if (omit.includes(k) || v === undefined) continue;
      o[k] = v;
    }
    return o;
  }

  /** Название и смысл статуса лида по настройкам компании (свои статусы — ключи c_…, ИИ должен видеть имя). */
  /** Названия источника и меток лида (для ответов ИИ вместо сырых ключей). */
  private async leadLabelers(tenantId: string) {
    const [src, tags] = await Promise.all([this.crmDictionaries.leadSourceInfo(tenantId), this.crmDictionaries.leadTagNames(tenantId)]);
    return { sourceName: (raw: string | null) => src.label(raw), tagNames: (keys: string[] | null) => tags(keys) };
  }

  private async leadStatusInfo(tenantId: string): Promise<(key: string) => { statusName: string | null; statusOutcome: 'won' | 'lost' | null }> {
    const o = await this.crmDictionaries.leadOutcomes(tenantId);
    const byKey = new Map(o.items.map((i) => [i.key, i]));
    return (key: string) => ({ statusName: byKey.get(key)?.label ?? null, statusOutcome: o.isWon(key) ? 'won' : o.isLost(key) ? 'lost' : null });
  }

  private serializeLead(
    l: Lead,
    st?: (key: string) => { statusName: string | null; statusOutcome: 'won' | 'lost' | null },
    extra?: { sourceName?: (raw: string | null) => string; tagNames?: (keys: string[] | null) => string[] },
  ) {
    return {
      id: l.id,
      tenantId: l.tenantId,
      name: l.name,
      phone: l.phone,
      email: l.email,
      country: l.country,
      status: l.status,
      ...(st ? st(l.status) : {}),
      source: l.source,
      ...(extra?.sourceName ? { sourceName: extra.sourceName(l.source) } : {}),
      tags: l.tags ?? [],
      ...(extra?.tagNames ? { tagNames: extra.tagNames(l.tags) } : {}),
      lostReason: l.lostReason,
      utmSource: l.utmSource,
      utmMedium: l.utmMedium,
      utmCampaign: l.utmCampaign,
      utmContent: l.utmContent,
      utmTerm: l.utmTerm,
      contactId: l.contactId,
      companyId: l.companyId,
      siteId: l.siteId,
      assignedUserId: l.assignedUserId,
      assignedUserIds: l.assignedUserIds,
      assignedTo: l.assignedTo,
      assignedToList: l.assignedToList,
      meta: l.meta,
      customFields: l.customFields,
      createdAt: l.createdAt,
      updatedAt: l.updatedAt,
    };
  }

  // ───────────── Сделки (воронки) и Медиа ─────────────

  /** Модуль «Сделки» по умолчанию выключен — включается в pl1 (enabledComponents.deals = true). */
  private async dealsModuleOff(tenantId: string): Promise<{ ok: false; error: string; hint: string } | null> {
    const t = await this.tenantRepo.findOne({ where: { id: tenantId }, select: ['id', 'enabledComponents'] as any });
    if ((t as any)?.enabledComponents?.deals === true) return null;
    return { ok: false, error: 'deals_module_disabled', hint: 'Модуль «Сделки» у компании выключен — скажи об этом пользователю (включается администратором платформы).' };
  }

  private async mediaModuleOff(tenantId: string): Promise<{ ok: false; error: string; hint: string } | null> {
    const t = await this.tenantRepo.findOne({ where: { id: tenantId }, select: ['id', 'enabledComponents'] as any });
    if ((t as any)?.enabledComponents?.media === false) return { ok: false, error: 'media_module_disabled', hint: 'Модуль «Медиа» у компании выключен.' };
    return null;
  }

  private dealPipelinesSvc() {
    return this.moduleRef.get(DealPipelinesService, { strict: false });
  }

  /** Воронки с этапами: id воронки (null — основная), название, statusKind, этапы {value, outcome}. */
  private async dealPipelinesWithStages(tenantId: string): Promise<AiDealPipeline[]> {
    const list = await this.dealPipelinesSvc().list(tenantId);
    const out: AiDealPipeline[] = [];
    for (const p of list) {
      const stages = await this.projectStatuses.findAll(tenantId, p.statusKind);
      out.push({ id: p.id, name: p.name || 'Основная', statusKind: p.statusKind, dealsCount: p.dealsCount, stages: stages.map((st) => ({ value: st.value, outcome: st.outcome ?? null })) });
    }
    return out;
  }

  private findPipeline<T extends { id: string | null; name: string }>(pipes: T[], raw: unknown): T | null | undefined {
    const v = String(raw ?? '').trim();
    if (!v) return undefined;
    const low = v.toLowerCase();
    if (low === 'main' || low === 'основная' || low === 'main pipeline' || low === 'ana') return pipes.find((p) => p.id === null) ?? null;
    return pipes.find((p) => p.id === v || p.name.toLowerCase() === low) ?? null;
  }

  private dealView(p: Project, pipes: Array<{ id: string | null; name: string; stages: Array<{ value: string; outcome: string | null }> }>) {
    const pipe = pipes.find((x) => x.id === (p.pipelineId ?? null)) ?? pipes[0];
    const outcome = pipe?.stages.find((st) => st.value === p.status)?.outcome ?? null;
    return {
      id: p.id,
      name: p.name,
      pipeline: pipe?.name ?? null,
      pipelineId: p.pipelineId ?? null,
      stage: p.status,
      outcome: outcome ?? 'open',
      amount: p.amount,
      currency: p.currency,
      owner: p.ownerName ?? null,
      leadId: p.leadId,
      companyId: p.companyId,
      contactId: p.contactId,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    };
  }

  /** Сделки, видимые вызывающему (те же правила доступа, что у проектов), с фильтром по воронке. */
  private async visibleDeals(ctx: ToolCtx, args: Record<string, unknown>, pipes: Array<{ id: string | null; name: string }>) {
    const pipe = this.findPipeline(pipes as any, args.pipeline);
    if (pipe === null) return { error: { ok: false, error: 'unknown_pipeline', allowed: pipes.map((x) => x.name) } };
    const { items } = await this.projectsService.findAllForTenant({
      tenantId: ctx.tenantId,
      kind: 'deal',
      pipeline: pipe ? (pipe.id ?? 'main') : undefined,
      status: args.stage ? (String(args.stage) as ProjectStatus) : undefined,
      leadId: args.leadId ? String(args.leadId) : undefined,
      companyId: args.companyId ? String(args.companyId) : undefined,
      contactId: args.contactId ? String(args.contactId) : undefined,
      q: args.q ? String(args.q) : undefined,
      limit: 5000,
      offset: 0,
    });
    const cache = { tables: new Map<string, string | null>() };
    const visible: Project[] = [];
    for (const p of items) if (await this.projectAccessForCtx(ctx, p, cache)) visible.push(p);
    return { deals: visible };
  }

  private async toolDealPipelines(ctx: ToolCtx) {
    const off = await this.dealsModuleOff(ctx.tenantId);
    if (off) return off;
    const pipes = await this.dealPipelinesWithStages(ctx.tenantId);
    return { ok: true, pipelines: pipes.map(({ statusKind, ...rest }) => rest) };
  }

  private async toolDealList(ctx: ToolCtx, args: Record<string, unknown>) {
    const off = await this.dealsModuleOff(ctx.tenantId);
    if (off) return off;
    const pipes = await this.dealPipelinesWithStages(ctx.tenantId);
    const r = await this.visibleDeals(ctx, args, pipes);
    if ('error' in r) return r.error;
    let rows = r.deals.map((p) => this.dealView(p, pipes));
    const oc = String(args.outcome || '');
    if (oc === 'open' || oc === 'won' || oc === 'lost') rows = rows.filter((d) => d.outcome === oc);
    const limit = Math.min(50, Math.max(1, Number(args.limit) || 20));
    const page = Math.max(1, Number(args.page) || 1);
    return { ok: true, total: rows.length, page, deals: rows.slice((page - 1) * limit, page * limit) };
  }

  private async toolDealSummary(ctx: ToolCtx, args: Record<string, unknown>) {
    const off = await this.dealsModuleOff(ctx.tenantId);
    if (off) return off;
    const pipes = await this.dealPipelinesWithStages(ctx.tenantId);
    const r = await this.visibleDeals(ctx, { pipeline: args.pipeline }, pipes);
    if ('error' in r) return r.error;
    const from = /^\d{4}-\d{2}-\d{2}$/.test(String(args.from || '')) ? new Date(`${args.from}T00:00:00Z`) : null;
    const to = /^\d{4}-\d{2}-\d{2}$/.test(String(args.to || '')) ? new Date(`${args.to}T23:59:59Z`) : null;
    const deals = r.deals.filter((p) => (!from || p.createdAt >= from) && (!to || p.createdAt <= to)).map((p) => this.dealView(p, pipes));
    const add = (m: Record<string, number>, cur: string, amt: unknown) => {
      const n = Number(amt) || 0;
      m[cur || '—'] = Math.round(((m[cur || '—'] || 0) + n) * 100) / 100;
    };
    const byPipe = new Map<string, { pipeline: string; stages: Map<string, { stage: string; outcome: string; count: number; sums: Record<string, number> }>; totals: Record<string, { count: number; sums: Record<string, number> }> }>();
    for (const pp of pipes) {
      if (args.pipeline && !deals.some((d) => (d.pipelineId ?? null) === pp.id)) continue;
      byPipe.set(String(pp.id ?? 'main'), {
        pipeline: pp.name,
        stages: new Map(pp.stages.map((st) => [st.value, { stage: st.value, outcome: st.outcome ?? 'open', count: 0, sums: {} }])),
        totals: { open: { count: 0, sums: {} }, won: { count: 0, sums: {} }, lost: { count: 0, sums: {} } },
      });
    }
    for (const d of deals) {
      const b = byPipe.get(String(d.pipelineId ?? 'main'));
      if (!b) continue;
      let st = b.stages.get(d.stage);
      if (!st) {
        st = { stage: d.stage, outcome: d.outcome, count: 0, sums: {} };
        b.stages.set(d.stage, st);
      }
      st.count++;
      add(st.sums, d.currency, d.amount);
      const tot = b.totals[d.outcome] ?? b.totals.open;
      tot.count++;
      add(tot.sums, d.currency, d.amount);
    }
    return {
      ok: true,
      period: { from: args.from || null, to: args.to || null },
      note: 'Суммы указаны отдельно по каждой валюте — не складывай разные валюты.',
      totalDeals: deals.length,
      pipelines: [...byPipe.values()].map((b) => ({ pipeline: b.pipeline, totals: b.totals, stages: [...b.stages.values()] })),
    };
  }

  private async taskLabelers(tenantId: string) {
    const [pr, ty] = await Promise.all([this.crmDictionaries.list(tenantId, 'task_priority'), this.crmDictionaries.list(tenantId, 'task_type')]);
    const prBy = new Map(pr.map((i) => [i.key, i.label || i.key]));
    const tyBy = new Map(ty.map((i) => [i.key, i.label || i.key]));
    return (t: any) => ({ ...t, priorityName: prBy.get(t?.priority) ?? t?.priority ?? null, typeName: t?.type ? tyBy.get(t.type) ?? null : null });
  }

  private async toolDealGet(ctx: ToolCtx, args: Record<string, unknown>) {
    const off = await this.dealsModuleOff(ctx.tenantId);
    if (off) return off;
    const id = String(args.dealId || '').trim();
    if (!id) return { ok: false, error: 'dealId_required' };
    const p = await this.projectsService.findOneForTenant(ctx.tenantId, id);
    if (p.kind !== 'deal') return { ok: false, error: 'not_a_deal', hint: 'Это проект, а не сделка — используй crm_get_project.' };
    if (!(await this.projectAccessForCtx(ctx, p))) return this.projectAccessDenied('read');
    const pipes = await this.dealPipelinesWithStages(ctx.tenantId);
    const lab = await this.taskLabelers(ctx.tenantId);
    return { ok: true, deal: { ...this.dealView(p, pipes), description: p.description, tags: p.tags, customFields: p.customFields, tasks: (p.tasks || []).map(lab) } };
  }

  private async toolDealCreate(ctx: ToolCtx, args: Record<string, unknown>) {
    const off = await this.dealsModuleOff(ctx.tenantId);
    if (off) return off;
    for (const key of ['projects', 'projects_manage'] as PermissionKey[]) {
      const perm = await this.checkPermission(ctx, key);
      if (!perm.ok) return perm;
    }
    const pipes = await this.dealPipelinesWithStages(ctx.tenantId);
    const pipe = this.findPipeline(pipes, args.pipeline);
    if (pipe === null) return { ok: false, error: 'unknown_pipeline', allowed: pipes.map((x) => x.name) };
    const target = pipe ?? pipes[0];
    const stage = String(args.stage || '').trim();
    if (stage && !target.stages.some((st) => st.value === stage)) {
      return { ok: false, error: 'invalid_stage', pipeline: target.name, allowed: target.stages.map((st) => st.value), hint: 'Этапа нет в этой воронке — уточни у пользователя, не подставляй другой молча.' };
    }
    let currency = args.currency ? String(args.currency).toUpperCase() : '';
    if (!/^[A-Z]{3}$/.test(currency)) {
      const t = await this.tenantRepo.findOne({ where: { id: ctx.tenantId }, select: ['id', 'primaryCurrency'] });
      currency = (t?.primaryCurrency || 'EUR').toUpperCase();
    }
    const created = await this.projectsService.createForTenant(
      ctx.tenantId,
      {
        kind: 'deal',
        pipelineId: target.id,
        name: String(args.name || 'Сделка'),
        description: args.description ? String(args.description) : undefined,
        amount: args.amount != null && args.amount !== '' ? String(Number(args.amount) || 0) : '0',
        currency,
        status: (stage || undefined) as any,
        leadId: args.leadId ? String(args.leadId) : undefined,
        companyId: args.companyId ? String(args.companyId) : undefined,
        contactId: args.contactId ? String(args.contactId) : undefined,
      } as any,
      { userId: ctx.userId, email: ctx.userEmail },
    );
    return { ok: true, deal: this.dealView(created, pipes) };
  }

  private async toolDealUpdate(ctx: ToolCtx, args: Record<string, unknown>) {
    const off = await this.dealsModuleOff(ctx.tenantId);
    if (off) return off;
    for (const key of ['projects', 'projects_manage'] as PermissionKey[]) {
      const perm = await this.checkPermission(ctx, key);
      if (!perm.ok) return perm;
    }
    const id = String(args.dealId || '').trim();
    if (!id) return { ok: false, error: 'dealId_required' };
    const deal = await this.projectsService.findOneForTenant(ctx.tenantId, id);
    if (deal.kind !== 'deal') return { ok: false, error: 'not_a_deal', hint: 'Это проект — используй crm_update_project.' };
    if ((await this.projectAccessForCtx(ctx, deal)) !== 'write') return this.projectAccessDenied('write');
    const pipes = await this.dealPipelinesWithStages(ctx.tenantId);
    const patch: Record<string, unknown> = {};
    let targetPipe = pipes.find((x) => x.id === (deal.pipelineId ?? null)) ?? pipes[0];
    if (args.pipeline !== undefined && args.pipeline !== '') {
      const pp = this.findPipeline(pipes, args.pipeline);
      if (!pp) return { ok: false, error: 'unknown_pipeline', allowed: pipes.map((x) => x.name) };
      targetPipe = pp;
      patch.pipelineId = pp.id;
    }
    if (args.stage !== undefined && args.stage !== '') {
      const stage = String(args.stage).trim();
      if (!targetPipe.stages.some((st) => st.value === stage)) {
        return { ok: false, error: 'invalid_stage', pipeline: targetPipe.name, allowed: targetPipe.stages.map((st) => st.value) };
      }
      patch.status = stage;
    }
    if (args.amount !== undefined && args.amount !== '') {
      const permAmount = await this.checkPermission(ctx, 'projects_edit_amount');
      if (!permAmount.ok) return permAmount;
      patch.amount = String(Number(args.amount) || 0);
    }
    if (args.currency) patch.currency = String(args.currency).toUpperCase();
    if (args.name) patch.name = String(args.name);
    if (args.description !== undefined) patch.description = String(args.description ?? '');
    if (!Object.keys(patch).length) return { ok: false, error: 'no_fields_to_update' };
    // правило компании «выиграна только с суммой» — как при ручной смене этапа
    if (patch.status && patch.status !== deal.status && targetPipe.stages.find((st) => st.value === patch.status)?.outcome === 'won') {
      const rules = await this.crmDictionaries.getRules(ctx.tenantId);
      const amount = patch.amount !== undefined ? patch.amount : deal.amount;
      if (rules.deal.wonAmountRequired && !(Number(amount) > 0)) {
        return { ok: false, error: 'crm_rule', rule: 'deal.wonAmountRequired', hint: 'По правилам компании выигранная сделка должна быть с суммой — спроси сумму у пользователя.' };
      }
    }
    const updated = await this.projectsService.updateForTenant(ctx.tenantId, id, patch as any, { userId: ctx.userId, email: ctx.userEmail });
    return { ok: true, deal: this.dealView(updated, pipes) };
  }

  private mediaSvc() {
    return this.moduleRef.get(MediaService, { strict: false });
  }

  private async mediaAcc(ctx: ToolCtx) {
    return this.mediaSvc().allowedHotels(ctx.tenantId, ctx.userId || null, ctx.userRole);
  }

  private async toolMediaOverview(ctx: ToolCtx, args: Record<string, unknown>) {
    const off = await this.mediaModuleOff(ctx.tenantId);
    if (off) return off;
    const ov = await this.mediaSvc().overview(ctx.tenantId, await this.mediaAcc(ctx));
    const q = String(args.q || '').trim().toLowerCase();
    const sec = new Map<string, string>([...ov.collections.map((c: any) => [c.id, c.name] as [string, string]), ...ov.hotels.map((h: any) => [h.id, h.name] as [string, string])]);
    const byId = new Map(ov.folders.map((f: any) => [f.id, f]));
    const pathOf = (f: any): string => {
      const parts: string[] = [];
      let cur = f;
      for (let i = 0; cur && i < 12; i++) {
        parts.unshift(cur.name);
        cur = cur.parentId ? byId.get(cur.parentId) : null;
      }
      return parts.join(' / ');
    };
    const folders = ov.folders
      .filter((f: any) => !q || String(f.name).toLowerCase().includes(q))
      .slice(0, 80)
      .map((f: any) => ({
        id: f.id,
        path: pathOf(f),
        section: sec.get(f.collectionId || f.hotelId || '') ?? null,
        files: f.filesCount,
        mb: Math.round((f.bytes / 1048576) * 10) / 10,
        sharedByLink: f.shared,
        linkedProjects: f.projects,
      }));
    return {
      ok: true,
      totals: { folders: ov.folders.length, files: ov.totals.files, activeLinks: ov.totals.activeLinks },
      storage: { usedMb: Math.round(Number(ov.storage.usedBytes || 0) / 1048576), quotaMb: ov.storage.quotaBytes ? Math.round(Number(ov.storage.quotaBytes) / 1048576) : null },
      sections: [...ov.collections.map((c: any) => ({ type: 'section', name: c.name })), ...ov.hotels.map((h: any) => ({ type: 'hotel', name: h.name }))],
      folders,
      ...(ov.folders.length > folders.length && !q ? { note: `Показаны первые ${folders.length} папок — для остальных передай q.` } : {}),
    };
  }

  private async toolMediaFiles(ctx: ToolCtx, args: Record<string, unknown>) {
    const off = await this.mediaModuleOff(ctx.tenantId);
    if (off) return off;
    const acc = await this.mediaAcc(ctx);
    const limit = Math.min(100, Math.max(1, Number(args.limit) || 30));
    const brief = (f: any) => ({ id: f.id, folderId: f.folderId, name: f.name, kind: f.kind, ext: f.ext, mb: Math.round((Number(f.sizeBytes) / 1048576) * 10) / 10, downloads: f.downloads, lastDownloadAt: f.lastDownloadAt, createdAt: f.createdAt });
    const folderId = String(args.folderId || '').trim();
    const q = String(args.q || '').trim();
    if (folderId) {
      const files = await this.mediaSvc().listFiles(ctx.tenantId, folderId, q || undefined, acc);
      return { ok: true, total: files.length, files: files.slice(0, limit).map(brief) };
    }
    if (!q) return { ok: false, error: 'folderId_or_q_required' };
    // поиск по всем видимым папкам
    const ov = await this.mediaSvc().overview(ctx.tenantId, acc);
    const ids = ov.folders.map((f: any) => f.id);
    if (!ids.length) return { ok: true, total: 0, files: [] };
    const rows: any[] = await this.projectsRepo.manager.query(
      `SELECT id, "folderId", name, kind, ext, "sizeBytes", downloads, "lastDownloadAt", "createdAt" FROM media_files
        WHERE "tenantId" = $1 AND "folderId" = ANY($2::uuid[]) AND name ILIKE $3 ORDER BY name LIMIT $4`,
      [ctx.tenantId, ids, `%${q.replace(/[%_]/g, '\\$&')}%`, limit],
    );
    const fname = new Map(ov.folders.map((f: any) => [f.id, f.name]));
    return { ok: true, total: rows.length, files: rows.map((f) => ({ ...brief(f), folder: fname.get(f.folderId) ?? null })) };
  }

  private async toolMediaLinks(ctx: ToolCtx, args: Record<string, unknown>) {
    const off = await this.mediaModuleOff(ctx.tenantId);
    if (off) return off;
    const acc = await this.mediaAcc(ctx);
    const links = await this.mediaSvc().listLinks(ctx.tenantId, acc);
    const out: Record<string, unknown> = {
      ok: true,
      links: links.slice(0, 50).map((l: any) => ({
        id: l.id,
        name: l.name,
        url: l.url,
        enabled: l.enabled,
        expired: l.expired,
        expiresAt: l.expiresAt,
        hasPassword: l.hasPassword,
        formBeforeDownload: l.gate,
        folders: (l.folderIds || []).length,
        files: (l.fileIds || []).length,
        views: l.views,
        uniqueVisitors: l.uniq,
        downloads: l.downloads,
        leads: l.leads,
        lastActivityAt: l.lastActivityAt,
      })),
    };
    const period = ['7', '30', '90', 'all'].includes(String(args.period)) ? (String(args.period) as '7' | '30' | '90' | 'all') : null;
    if (period) {
      const st: any = await this.mediaSvc().stats(ctx.tenantId, args.linkId ? String(args.linkId) : 'all', period, acc);
      out.stats = { period, kpi: st.kpi, funnel: st.funnel, topFiles: (st.topFiles || []).slice(0, 10).map((f: any) => ({ name: f?.name, downloads: f?.periodDownloads })) };
    }
    return out;
  }

  private async toolMediaCreateFolder(ctx: ToolCtx, args: Record<string, unknown>) {
    const off = await this.mediaModuleOff(ctx.tenantId);
    if (off) return off;
    const acc = await this.mediaAcc(ctx);
    const name = String(args.name || '').trim();
    if (!name) return { ok: false, error: 'name_required' };
    const body: { name: string; parentId?: string; hotelId?: string; collectionId?: string } = { name };
    if (args.parentFolderId) body.parentId = String(args.parentFolderId);
    else if (args.section) {
      const ov = await this.mediaSvc().overview(ctx.tenantId, acc);
      const q = String(args.section).trim().toLowerCase();
      const c = ov.collections.find((x: any) => String(x.name).toLowerCase() === q);
      const h = ov.hotels.find((x: any) => String(x.name).toLowerCase() === q);
      if (c) body.collectionId = c.id;
      else if (h) body.hotelId = h.id;
      else return { ok: false, error: 'unknown_section', allowed: [...ov.collections.map((x: any) => x.name), ...ov.hotels.map((x: any) => x.name)] };
    }
    try {
      const f = await this.mediaSvc().createFolder(ctx.tenantId, ctx.userId || null, body, acc);
      return { ok: true, folder: { id: f.id, name: f.name, parentId: f.parentId } };
    } catch (e: any) {
      return { ok: false, error: e?.message || 'create_folder_failed' };
    }
  }

  private daysToIso(days: unknown): string | null | undefined {
    if (days === undefined || days === null || days === '') return undefined;
    const n = Math.round(Number(days));
    if (!Number.isFinite(n) || n <= 0) return null;
    return new Date(Date.now() + Math.min(n, 3650) * 86_400_000).toISOString();
  }

  private async toolMediaCreateLink(ctx: ToolCtx, args: Record<string, unknown>) {
    const off = await this.mediaModuleOff(ctx.tenantId);
    if (off) return off;
    if (args.userConfirmed !== true) {
      return { ok: false, error: 'confirmation_required', hint: 'Ссылка откроет файлы людям вне компании — озвучь, что откроется, и дождись согласия пользователя (userConfirmed: true).' };
    }
    const acc = await this.mediaAcc(ctx);
    const ids = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
    try {
      const link: any = await this.mediaSvc().createLink(
        ctx.tenantId,
        ctx.userId || null,
        {
          name: String(args.name || '').trim() || undefined,
          folderIds: ids(args.folderIds),
          fileIds: ids(args.fileIds),
          gate: args.formBeforeDownload === undefined ? undefined : !!args.formBeforeDownload,
          expiresAt: this.daysToIso(args.expiresInDays) ?? undefined,
          password: args.password ? String(args.password) : undefined,
          title: args.title ? String(args.title) : undefined,
          lang: args.lang ? String(args.lang) : undefined,
          autoFolders: false,
        },
        acc,
      );
      return { ok: true, link: { id: link?.id, name: link?.name, url: link?.url, expiresAt: link?.expiresAt, formBeforeDownload: link?.gate, hasPassword: link?.hasPassword } };
    } catch (e: any) {
      return { ok: false, error: e?.message || 'create_link_failed' };
    }
  }

  private async toolMediaUpdateLink(ctx: ToolCtx, args: Record<string, unknown>) {
    const off = await this.mediaModuleOff(ctx.tenantId);
    if (off) return off;
    const acc = await this.mediaAcc(ctx);
    const id = String(args.linkId || '').trim();
    const links = await this.mediaSvc().listLinks(ctx.tenantId, acc);
    const cur: any = links.find((l: any) => l.id === id);
    if (!cur) return { ok: false, error: 'link_not_found' };
    const opens = args.enabled === true || (Array.isArray(args.addFolderIds) && args.addFolderIds.length) || (Array.isArray(args.addFileIds) && args.addFileIds.length);
    if (opens && args.userConfirmed !== true) {
      return { ok: false, error: 'confirmation_required', hint: 'Это откроет файлы наружу — озвучь и дождись согласия (userConfirmed: true).' };
    }
    const patch: Record<string, unknown> = {};
    if (args.enabled !== undefined) patch.enabled = !!args.enabled;
    if (args.name) patch.name = String(args.name);
    if (args.formBeforeDownload !== undefined) patch.gate = !!args.formBeforeDownload;
    if (args.expiresInDays !== undefined) patch.expiresAt = this.daysToIso(args.expiresInDays) ?? null;
    if (Array.isArray(args.addFolderIds) && args.addFolderIds.length) patch.folderIds = [...new Set([...(cur.folderIds || []), ...args.addFolderIds.map(String)])];
    if (Array.isArray(args.addFileIds) && args.addFileIds.length) patch.fileIds = [...new Set([...(cur.fileIds || []), ...args.addFileIds.map(String)])];
    if (!Object.keys(patch).length) return { ok: false, error: 'no_fields_to_update' };
    try {
      const l: any = await this.mediaSvc().updateLink(ctx.tenantId, id, patch as any, acc);
      return { ok: true, link: { id: l?.id ?? id, name: l?.name, url: l?.url, enabled: l?.enabled, expiresAt: l?.expiresAt, folders: (l?.folderIds || []).length, files: (l?.fileIds || []).length } };
    } catch (e: any) {
      return { ok: false, error: e?.message || 'update_link_failed' };
    }
  }

  private async toolMediaAttachFolder(ctx: ToolCtx, args: Record<string, unknown>) {
    const off = await this.mediaModuleOff(ctx.tenantId);
    if (off) return off;
    const recordId = String(args.recordId || '').trim();
    const folderId = String(args.folderId || '').trim();
    if (!recordId || !folderId) return { ok: false, error: 'folderId_and_recordId_required' };
    const perm = await this.checkPermission(ctx, 'projects');
    if (!perm.ok) return perm;
    const rec = await this.projectsService.findOneForTenant(ctx.tenantId, recordId);
    if ((await this.projectAccessForCtx(ctx, rec)) !== 'write') return this.projectAccessDenied('write');
    const acc = await this.mediaAcc(ctx);
    try {
      const pm = this.moduleRef.get(ProjectMediaService, { strict: false });
      const r: any = await pm.link(ctx.tenantId, ctx.userId || null, rec.id, folderId, args.mode === 'read' ? 'read' : 'edit', acc);
      const f = (r?.folders || []).find((x: any) => x.folderId === folderId);
      return { ok: true, record: { id: rec.id, kind: rec.kind, name: rec.name }, folder: f ? { id: f.folderId, name: f.name, mode: f.mode } : { id: folderId } };
    } catch (e: any) {
      return { ok: false, error: e?.message || 'attach_failed' };
    }
  }

  private serializeProject(p: Project) {
    return {
      id: p.id,
      kind: p.kind,
      pipelineId: p.pipelineId ?? null,
      tenantId: p.tenantId,
      name: p.name,
      description: p.description,
      amount: p.amount,
      currency: p.currency,
      status: p.status,
      category: p.category,
      tags: p.tags,
      leadId: p.leadId,
      companyId: p.companyId,
      contactId: p.contactId,
      ownerName: p.ownerName,
      ownerUserId: p.ownerUserId,
      ownerUserIds: p.ownerUserIds,
      relatedProjectIds: p.relatedProjectIds,
      briefFileName: p.briefFileName,
      briefFileUrl: p.briefFileUrl,
      tasks: p.tasks,
      comments: p.comments,
      customFields: p.customFields,
      isArchived: p.isArchived,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    };
  }

  private async toolGetLead(ctx: ToolCtx, args: Record<string, unknown>) {
    const id = String(args.leadId || '').trim();
    if (!id) return { ok: false, error: 'leadId_required' };
    const lead = await this.leadsService.findOneForTenant(ctx.tenantId, id);
    const acc = await this.checkLeadAccessible(ctx, lead);
    if (!acc.ok) return { ok: false, error: acc.error };
    return { ok: true, lead: this.serializeLead(lead, await this.leadStatusInfo(lead.tenantId), await this.leadLabelers(lead.tenantId)) };
  }

  private async toolUpdateLead(ctx: ToolCtx, args: Record<string, unknown>) {
    const perm = await this.checkPermission(ctx, 'leads');
    if (!perm.ok) return perm;
    const id = String(args.leadId || '').trim();
    if (!id) return { ok: false, error: 'leadId_required' };
    const existing = await this.leadsService.findOneForTenant(ctx.tenantId, id);
    const acc = await this.checkLeadAccessible(ctx, existing);
    if (!acc.ok) return { ok: false, error: acc.error };
    const patch = this.pickArgs(args, ['leadId']);
    // crm_update_lead's схема сейчас не рекламирует amount модели, но patch не валидируется по
    // схеме — проверяем на всякий случай теми же granular-правами, что и REST PATCH /leads/:id.
    if (patch.amount !== undefined) {
      const permAmount = await this.checkPermission(ctx, 'leads_edit_amount');
      if (!permAmount.ok) return permAmount;
    }
    if (!Object.keys(patch).length) return { ok: false, error: 'no_fields_to_update' };
    const updated = await this.leadsService.updateForTenant(
      ctx.tenantId,
      id,
      patch as any,
    );
    return { ok: true, lead: this.serializeLead(updated, await this.leadStatusInfo(updated.tenantId), await this.leadLabelers(updated.tenantId)) };
  }

  private async toolGetProject(tenantId: string, args: Record<string, unknown>, ctx?: ToolCtx) {
    const id = String(args.projectId || '').trim();
    if (!id) return { ok: false, error: 'projectId_required' };
    const p = await this.projectsService.findOneForTenant(tenantId, id);
    if (ctx && !(await this.projectAccessForCtx(ctx, p))) return this.projectAccessDenied('read');
    const lab = await this.taskLabelers(tenantId);
    const ser = this.serializeProject(p);
    return {
      ok: true,
      project: { ...ser, tasks: (p.tasks || []).map(lab) },
      ...(p.kind === 'deal' ? { note: 'Это сделка (модуль «Сделки»): для воронки/этапа используй crm_deal_get / crm_deal_update.' } : {}),
    };
  }

  private async toolUpdateProject(
    tenantId: string,
    ctx: ToolCtx,
    args: Record<string, unknown>,
  ) {
    const perm = await this.checkPermission(ctx, 'projects');
    if (!perm.ok) {
      return perm;
    }
    const id = String(args.projectId || '').trim();
    if (!id) return { ok: false, error: 'projectId_required' };
    const permManage = await this.checkPermission(ctx, 'projects_manage');
    if (!permManage.ok) return permManage;
    const target = await this.projectsService.findOneForTenant(tenantId, id);
    if ((await this.projectAccessForCtx(ctx, target)) !== 'write') return this.projectAccessDenied('write');
    const patch = this.pickArgs(args, ['projectId']);
    if (patch.amount !== undefined && typeof patch.amount === 'number') {
      patch.amount = String(patch.amount);
    }
    // Те же granular-права, что и в PATCH /projects/:id (leads/projects controllers) — раньше
    // AI мог менять сумму и переназначать владельца проекта без единой проверки прав вообще.
    if (patch.amount !== undefined) {
      const permAmount = await this.checkPermission(ctx, 'projects_edit_amount');
      if (!permAmount.ok) return permAmount;
    }
    if (patch.ownerUserId !== undefined || patch.ownerUserIds !== undefined || patch.ownerName !== undefined) {
      const permOwner = await this.checkPermission(ctx, 'projects_edit_owner');
      if (!permOwner.ok) return permOwner;
    }
    if (!Object.keys(patch).length) return { ok: false, error: 'no_fields_to_update' };
    const actor = { userId: ctx.userId, email: ctx.userEmail };
    const updated = await this.projectsService.updateForTenant(
      tenantId,
      id,
      patch as any,
      actor,
    );
    return { ok: true, project: this.serializeProject(updated) };
  }

  private readonly allowedProjectColumnTypes: CustomFieldType[] = [
    CustomFieldType.TEXT,
    CustomFieldType.TEXTAREA,
    CustomFieldType.NUMBER,
    CustomFieldType.EMAIL,
    CustomFieldType.PHONE,
    CustomFieldType.DATE,
    CustomFieldType.DATETIME,
    CustomFieldType.DATERANGE,
    CustomFieldType.BOOLEAN,
    CustomFieldType.SELECT,
    CustomFieldType.MULTISELECT,
    CustomFieldType.URL,
  ];

  /** Тот же слаг-алгоритм, что и на фронте (normalizeCustomFieldKey) — совпадающие ключи не критичны, но лучше держать в одном стиле. */
  private slugifyColumnKey(value: string): string {
    return value
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 48);
  }

  private async toolProjectListColumns(tenantId: string) {
    const fields = await this.customFieldsService.findByEntityType(
      tenantId,
      CustomFieldEntityType.PROJECT,
    );
    return {
      ok: true,
      columns: fields.map((f) => ({
        id: f.id,
        key: f.key,
        label: f.label,
        type: f.type,
        options: f.options ?? undefined,
        source: (f.meta as any)?.source || 'manual',
      })),
    };
  }

  private async toolProjectCreateColumn(
    tenantId: string,
    args: Record<string, unknown>,
  ) {
    const label = String(args.label || '').trim();
    const type = String(args.type || '').trim() as CustomFieldType;
    if (!label) return { ok: false, error: 'label_required' };
    if (!this.allowedProjectColumnTypes.includes(type)) {
      return {
        ok: false,
        error: 'invalid_type',
        allowed: this.allowedProjectColumnTypes,
      };
    }
    const needsOptions = type === CustomFieldType.SELECT || type === CustomFieldType.MULTISELECT;
    const rawOptions = Array.isArray(args.options)
      ? (args.options as unknown[]).map((v) => String(v).trim()).filter(Boolean)
      : [];
    if (needsOptions && !rawOptions.length) {
      return { ok: false, error: 'options_required_for_select_type' };
    }
    const options = needsOptions
      ? rawOptions.map((optLabel) => ({ value: this.slugifyColumnKey(optLabel) || optLabel, label: optLabel }))
      : undefined;

    const source = args.source === 'lead' || args.source === 'company' ? args.source : undefined;
    const meta =
      (type === CustomFieldType.EMAIL || type === CustomFieldType.PHONE) && source
        ? { source }
        : undefined;

    const existing = await this.customFieldsService.findByEntityType(
      tenantId,
      CustomFieldEntityType.PROJECT,
    );
    const baseKey = this.slugifyColumnKey(label) || 'field';
    const existingKeys = new Set(existing.map((f) => f.key));
    let key = `cf_${baseKey}`;
    let suffix = 2;
    while (existingKeys.has(key)) {
      key = `cf_${baseKey}_${suffix}`;
      suffix += 1;
    }

    try {
      const created = await this.customFieldsService.create(tenantId, {
        entityType: CustomFieldEntityType.PROJECT,
        key,
        label,
        type,
        options,
        order: existing.length,
        isActive: true,
        meta,
      });
      return {
        ok: true,
        column: {
          id: created.id,
          key: created.key,
          label: created.label,
          type: created.type,
          options: created.options ?? undefined,
        },
      };
    } catch (e: any) {
      return { ok: false, error: e?.message || 'create_column_failed' };
    }
  }

  private async toolChangeProjectStatus(
    tenantId: string,
    ctx: ToolCtx,
    args: Record<string, unknown>,
  ) {
    const perm = await this.checkPermission(ctx, 'projects');
    if (!perm.ok) return perm;
    const id = String(args.projectId || '').trim();
    const status = String(args.status || '').trim() as ProjectStatus;
    if (!id) return { ok: false, error: 'projectId_required' };
    const permManage = await this.checkPermission(ctx, 'projects_manage');
    if (!permManage.ok) return permManage;
    const target = await this.projectsService.findOneForTenant(tenantId, id);
    if ((await this.projectAccessForCtx(ctx, target)) !== 'write') return this.projectAccessDenied('write');
    // Статусы тенант-специфичны и настраиваются в /projects/settings — раньше здесь был
    // хардкод из 7 старых значений, из-за чего переименованные/добавленные тенантом статусы
    // отклонялись как "неверные".
    // у сделки — этапы её воронки, у проекта — статусы проектов
    const statusKind = await this.projectsService.statusKindOf(tenantId, target);
    const valid = await this.projectStatuses.isValidValue(tenantId, status, statusKind);
    if (!valid) {
      const statuses = await this.projectStatuses.findAll(tenantId, statusKind);
      return {
        ok: false,
        error: 'invalid_status',
        allowed: statuses.map((s) => s.value),
        hint: target.kind === 'deal'
          ? 'Это сделка: этапа нет в её воронке — уточни у пользователя (этапы: crm_deal_pipelines; для сделок удобнее crm_deal_update).'
          : 'Статус не совпадает ни с одним настроенным статусом этого тенанта — уточни у пользователя точное название.',
      };
    }
    const actor = { userId: ctx.userId, email: ctx.userEmail };
    const updated = await this.projectsService.changeStatusForTenant(
      tenantId,
      id,
      status,
      actor,
    );
    return { ok: true, project: this.serializeProject(updated) };
  }

  private async toolSoftDeleteProject(
    tenantId: string,
    ctx: ToolCtx,
    args: Record<string, unknown>,
  ) {
    const perm = await this.checkPermission(ctx, 'projects_manage_trash');
    if (!perm.ok) return perm;
    const id = String(args.projectId || '').trim();
    if (!id) return { ok: false, error: 'projectId_required' };
    const tableAccess = await this.checkProjectTableAccess(ctx, id, ['owner', 'editor']);
    if (!tableAccess.ok) return tableAccess;
    const actor = { userId: ctx.userId, email: ctx.userEmail };
    await this.projectsService.softDeleteForTenant(tenantId, id, actor);
    return { ok: true, projectId: id, deleted: true };
  }

  private async toolListSales(ctx: ToolCtx, args: Record<string, unknown>) {
    const tenantId = ctx.tenantId;
    const query: ListSalesQueryDto = {
      page: Math.min(100, Math.max(1, Number(args.page) || 1)),
      pageSize: Math.min(50, Math.max(1, Number(args.pageSize) || 25)),
      from: args.from ? String(args.from) : undefined,
      to: args.to ? String(args.to) : undefined,
      status: args.status ? (String(args.status) as any) : undefined,
      channelId: args.channelId ? String(args.channelId) : undefined,
      search: args.search ? String(args.search) : undefined,
    };
    // Тот же «Видимость данных», что SalesController.list применяет к REST — own-only фильтр на
    // уровне SQL (не постфильтр, чтобы total/page оставались верными) плюс маскирование amount
    // для чужих записей, когда так настроено. См. resolveAiDataVisibility.
    const visibility = await this.resolveAiDataVisibility(ctx);
    const ownScopeFilter =
      !visibility.privileged && visibility.foreignRecords === 'hide' && visibility.staffId
        ? this.dataVisibility.salesOwnFilterSql(visibility.staffId)
        : undefined;
    const maskAmount =
      !visibility.privileged &&
      (visibility.amountsVisibility === 'owner_manager' || visibility.amountsVisibility === 'hidden');
    const res = await this.sales.list(tenantId, query, ownScopeFilter);
    const items = await Promise.all(
      res.items.map(async (s) => {
        const isOwn = maskAmount && visibility.staffId
          ? await this.dataVisibility.isSaleOwnedByStaff(s as any, visibility.staffId)
          : false;
        return {
          id: s.id,
          amount: maskAmount && !isOwn ? null : s.amount,
          currency: s.currency,
          status: s.status,
          saleDate: s.saleDate,
          channelId: s.channelId,
          externalId: s.externalId,
          agentName: s.agentName,
          hotel: s.hotel,
          createdAt: s.createdAt,
        };
      }),
    );
    return {
      ok: true,
      total: res.total,
      page: res.page,
      pageSize: res.pageSize,
      sales: items,
    };
  }

  private async toolGetSale(ctx: ToolCtx, args: Record<string, unknown>) {
    const tenantId = ctx.tenantId;
    const id = String(args.saleId || '').trim();
    if (!id) return { ok: false, error: 'saleId_required' };
    const detail = await this.sales.findOneDetailed(tenantId, id);
    const visibility = await this.resolveAiDataVisibility(ctx);
    const isOwn = visibility.staffId
      ? await this.dataVisibility.isSaleOwnedByStaff(detail.sale as any, visibility.staffId)
      : false;
    if (!visibility.privileged && visibility.foreignRecords === 'hide' && !isOwn) {
      return { ok: false, error: 'sale_not_found' };
    }
    if (
      !visibility.privileged &&
      !isOwn &&
      (visibility.amountsVisibility === 'owner_manager' || visibility.amountsVisibility === 'hidden')
    ) {
      return { ok: true, ...detail, sale: { ...detail.sale, amount: null } };
    }
    return { ok: true, ...detail };
  }

  private async toolUpdateSale(ctx: ToolCtx, args: Record<string, unknown>) {
    const perm = await this.checkPermission(ctx, 'sales');
    if (!perm.ok) return perm;
    const id = String(args.saleId || '').trim();
    if (!id) return { ok: false, error: 'saleId_required' };
    const patch = this.pickArgs(args, ['saleId']);
    if (!Object.keys(patch).length) return { ok: false, error: 'no_fields_to_update' };
    const updated = await this.sales.update(ctx.tenantId, id, patch as any);
    return {
      ok: true,
      sale: {
        id: updated.id,
        status: updated.status,
        amount: updated.amount,
        saleDate: updated.saleDate,
        notes: (updated as any).notes,
        managerName: (updated as any).managerName,
      },
    };
  }

  private async toolCreateCompany(ctx: ToolCtx, args: Record<string, unknown>) {
    const perm = await this.checkPermission(ctx, 'companies');
    if (!perm.ok) return perm;
    const name = String(args.name || '').trim();
    if (!name) return { ok: false, error: 'name_required' };
    const dto = { ...this.pickArgs(args, []), name } as unknown as CreateCompanyDto;
    const c = await this.companies.create(ctx.tenantId, dto);
    return { ok: true, company: { id: c.id, name: c.name } };
  }

  private async toolGetCompany(ctx: ToolCtx, args: Record<string, unknown>) {
    const tenantId = ctx.tenantId;
    const id = String(args.companyId || '').trim();
    if (!id) return { ok: false, error: 'companyId_required' };
    const c = await this.companies.findOne(tenantId, id);
    // Тот же «Видимость данных», что CompaniesController.findOne применяет к REST — own-only
    // hide + email/phone masking. Companies have no separate "detail" masking, only contact
    // fields (matches CompaniesController's own comment).
    const visibility = await this.resolveAiDataVisibility(ctx);
    if (!visibility.privileged && visibility.foreignRecords === 'hide' && (c as any).assignedUserId !== visibility.staffId) {
      return { ok: false, error: 'company_not_found' };
    }
    const isOwn = !!(visibility.staffId && (c as any).assignedUserId === visibility.staffId);
    const maskContact =
      !visibility.privileged &&
      (visibility.contactMasking === 'always_mask' ||
        (visibility.contactMasking === 'mask_until_assigned' && !isOwn));
    return {
      ok: true,
      company: {
        id: c.id,
        name: c.name,
        legalName: c.legalName,
        email: maskContact ? null : c.email,
        phone: maskContact ? null : c.phone,
        website: c.website,
        country: c.country,
        city: c.city,
        industry: c.industry,
        status: c.status,
        tags: c.tags,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
      },
    };
  }

  private async toolUpdateCompany(ctx: ToolCtx, args: Record<string, unknown>) {
    const perm = await this.checkPermission(ctx, 'companies');
    if (!perm.ok) return perm;
    const id = String(args.companyId || '').trim();
    if (!id) return { ok: false, error: 'companyId_required' };
    const patch = this.pickArgs(args, ['companyId']) as UpdateCompanyDto;
    if (!Object.keys(patch).length) return { ok: false, error: 'no_fields_to_update' };
    const c = await this.companies.update(ctx.tenantId, id, patch);
    return { ok: true, company: { id: c.id, name: c.name } };
  }

  private async toolDeleteCompany(ctx: ToolCtx, args: Record<string, unknown>) {
    const perm = await this.checkPermission(ctx, 'companies');
    if (!perm.ok) return perm;
    const id = String(args.companyId || '').trim();
    if (!id) return { ok: false, error: 'companyId_required' };
    await this.companies.delete(ctx.tenantId, id);
    return { ok: true, companyId: id, deleted: true };
  }

  /** Mirrors ContactsController.maskOne — same rules, same field list (phone/email under
   * contact_masking; customFields as the one "detail" field worth hiding for foreign records). */
  private maskContactForAi<T extends { assignedUserId?: string | null; phone?: unknown; email?: unknown; customFields?: unknown }>(
    contact: T,
    visibility: { privileged: boolean; staffId: string | null; foreignRecords: string; contactMasking: string },
  ): T {
    if (visibility.privileged) return contact;
    const isOwn = !!(visibility.staffId && contact.assignedUserId === visibility.staffId);
    const maskDetails = visibility.foreignRecords === 'masked' && !isOwn;
    const maskContact =
      visibility.contactMasking === 'always_mask' ||
      (visibility.contactMasking === 'mask_until_assigned' && !isOwn);
    if (!maskDetails && !maskContact) return contact;
    return {
      ...contact,
      ...(maskDetails ? { customFields: null } : null),
      ...(maskContact ? { phone: null, email: null } : null),
    };
  }

  private async toolListContacts(ctx: ToolCtx, args: Record<string, unknown>) {
    const tenantId = ctx.tenantId;
    const limit = Math.min(80, Math.max(1, Number(args.limit) || 30));
    const search = args.search ? String(args.search) : undefined;
    const status = args.status ? String(args.status) : undefined;
    const requestedAssignedUserId = args.assignedUserId ? String(args.assignedUserId) : undefined;
    const tags = Array.isArray(args.tags)
      ? (args.tags as unknown[]).map((t) => String(t).trim()).filter(Boolean)
      : undefined;
    // Тот же «Видимость данных», что ContactsController.findAll применяет к REST: own-only
    // форсируется на уровне SQL-запроса (перекрывает то, что попросила модель), плюс
    // маскирование контактов/деталей постфактум. См. resolveAiDataVisibility.
    const visibility = await this.resolveAiDataVisibility(ctx);
    const forceOwnOnly = !visibility.privileged && visibility.foreignRecords === 'hide' ? visibility.staffId : null;
    const assignedUserId = forceOwnOnly ?? requestedAssignedUserId;
    const { items, total } = await this.contacts.findAll(tenantId, {
      search,
      status,
      assignedUserId,
      tags,
      limit,
    });
    return {
      ok: true,
      total,
      contacts: items.map((c) => {
        const masked = this.maskContactForAi(c, visibility);
        return {
          id: masked.id,
          fullName: masked.fullName,
          email: masked.email,
          phone: masked.phone,
          companyId: masked.companyId,
          status: masked.status,
          updatedAt: masked.updatedAt,
        };
      }),
    };
  }

  private async toolGetContact(ctx: ToolCtx, args: Record<string, unknown>) {
    const tenantId = ctx.tenantId;
    const id = String(args.contactId || '').trim();
    if (!id) return { ok: false, error: 'contactId_required' };
    const c = await this.contacts.findOne(tenantId, id);
    const visibility = await this.resolveAiDataVisibility(ctx);
    if (!visibility.privileged && visibility.foreignRecords === 'hide' && c.assignedUserId !== visibility.staffId) {
      return { ok: false, error: 'contact_not_found' };
    }
    const masked = this.maskContactForAi(c, visibility);
    return {
      ok: true,
      contact: {
        id: masked.id,
        firstName: masked.firstName,
        lastName: masked.lastName,
        fullName: masked.fullName,
        email: masked.email,
        phone: masked.phone,
        companyId: masked.companyId,
        position: masked.position,
        country: masked.country,
        city: masked.city,
        status: masked.status,
        tags: masked.tags,
        customFields: masked.customFields,
        createdAt: masked.createdAt,
        updatedAt: masked.updatedAt,
      },
    };
  }

  private async toolCreateContact(ctx: ToolCtx, args: Record<string, unknown>) {
    const perm = await this.checkPermission(ctx, 'contacts');
    if (!perm.ok) return perm;
    const has =
      String(args.email || '').trim() ||
      String(args.firstName || '').trim() ||
      String(args.lastName || '').trim() ||
      String(args.phone || '').trim();
    if (!has) {
      return {
        ok: false,
        error: 'need_email_or_name_or_phone',
      };
    }
    const dto = this.pickArgs(args, []) as CreateContactDto;
    const c = await this.contacts.create(ctx.tenantId, dto);
    return { ok: true, contact: { id: c.id, fullName: c.fullName, email: c.email } };
  }

  private async toolUpdateContact(ctx: ToolCtx, args: Record<string, unknown>) {
    const perm = await this.checkPermission(ctx, 'contacts');
    if (!perm.ok) return perm;
    const id = String(args.contactId || '').trim();
    if (!id) return { ok: false, error: 'contactId_required' };
    const patch = this.pickArgs(args, ['contactId']) as UpdateContactDto;
    if (!Object.keys(patch).length) return { ok: false, error: 'no_fields_to_update' };
    const c = await this.contacts.update(ctx.tenantId, id, patch);
    return { ok: true, contact: { id: c.id, fullName: c.fullName, email: c.email } };
  }

  private async toolDeleteContact(ctx: ToolCtx, args: Record<string, unknown>) {
    const perm = await this.checkPermission(ctx, 'contacts');
    if (!perm.ok) return perm;
    const id = String(args.contactId || '').trim();
    if (!id) return { ok: false, error: 'contactId_required' };
    await this.contacts.delete(ctx.tenantId, id);
    return { ok: true, contactId: id, deleted: true };
  }

  private async toolListNotes(
    tenantId: string,
    ctx: ToolCtx,
    args: Record<string, unknown>,
  ) {
    const entityType = String(args.entityType || '').trim();
    const entityId = String(args.entityId || '').trim();
    if (!entityId) return { ok: false, error: 'entityId_required' };
    const valid = ['contact', 'company', 'lead', 'sale', 'project'];
    if (!valid.includes(entityType)) {
      return { ok: false, error: 'invalid_entityType', allowed: valid };
    }
    const limit = Math.min(80, Math.max(1, Number(args.limit) || 40));
    const { items, total } = await this.notesService.findByEntity(
      tenantId,
      entityType,
      entityId,
      { createdById: ctx.userId, limit },
    );
    return {
      ok: true,
      total,
      notes: items.map((n) => ({
        id: n.id,
        entityType: n.entityType,
        entityId: n.entityId,
        title: n.title,
        content: n.content,
        type: n.type,
        isPrivate: n.isPrivate,
        createdAt: n.createdAt,
        createdById: n.createdById,
      })),
    };
  }

  private async toolUpdateNote(
    tenantId: string,
    ctx: ToolCtx,
    args: Record<string, unknown>,
  ) {
    const id = String(args.noteId || '').trim();
    if (!id) return { ok: false, error: 'noteId_required' };
    const patch = this.pickArgs(args, ['noteId']) as UpdateNoteDto;
    if (!Object.keys(patch).length) return { ok: false, error: 'no_fields_to_update' };
    const n = await this.notesService.update(tenantId, id, patch, ctx.userId);
    return { ok: true, note: { id: n.id, title: n.title } };
  }

  private async toolDeleteNote(
    tenantId: string,
    ctx: ToolCtx,
    args: Record<string, unknown>,
  ) {
    const id = String(args.noteId || '').trim();
    if (!id) return { ok: false, error: 'noteId_required' };
    await this.notesService.delete(tenantId, id, ctx.userId);
    return { ok: true, noteId: id, deleted: true };
  }

  private async toolWorkspaceUpdateRecord(
    tenantId: string,
    args: Record<string, unknown>,
  ) {
    const objectId = String(args.objectId || '').trim();
    const recordId = String(args.recordId || '').trim();
    const values = args.values;
    if (!objectId || !recordId) return { ok: false, error: 'objectId_and_recordId_required' };
    if (!values || typeof values !== 'object' || Array.isArray(values)) {
      return { ok: false, error: 'values_must_be_object' };
    }
    const rec = await this.customObjects.updateRecord(tenantId, objectId, recordId, {
      values: values as Record<string, any>,
    });
    return { ok: true, recordId: rec.id, objectId };
  }

  private async toolWorkspaceDeleteRecord(
    tenantId: string,
    args: Record<string, unknown>,
  ) {
    const objectId = String(args.objectId || '').trim();
    const recordId = String(args.recordId || '').trim();
    if (!objectId || !recordId) return { ok: false, error: 'objectId_and_recordId_required' };
    await this.customObjects.deleteRecord(tenantId, objectId, recordId);
    return { ok: true, recordId, objectId, deleted: true };
  }

  private async toolSyncMarketingIntegration(
    tenantId: string,
    args: Record<string, unknown>,
  ) {
    const raw = String(args.integrationId || '').trim();
    if (!raw) return { ok: false, error: 'integrationId_required' };
    // Модель часто передаёт ключ провайдера/источника («google_ads», «meta_ads_<id>») вместо UUID —
    // раньше это падало ошибкой SQL «invalid input syntax for type uuid». Разрешаем в id интеграций.
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    let ids: string[];
    if (UUID_RE.test(raw)) {
      ids = [raw];
    } else {
      const key = raw.toLowerCase();
      const all = await this.marketing.listMarketingIntegrations(tenantId);
      const matched = all.filter((m: any) => {
        const provider = String(m.provider || '').toLowerCase();
        return provider === key || key.startsWith(`${provider}_`) || (key === 'ga4' && provider === 'google_analytics');
      });
      if (!matched.length) {
        return {
          ok: false,
          error: 'integration_not_found',
          hint: 'Передай UUID интеграции из crm_marketing_integrations (поле id).',
          integrations: all.map((m: any) => ({ id: m.id, provider: m.provider, isActive: m.isActive })),
        };
      }
      ids = matched.map((m: any) => String(m.id));
    }
    const results: Array<{ integrationId: string; rowsWritten?: number; error?: string }> = [];
    for (const id of ids) {
      try {
        results.push({ integrationId: id, rowsWritten: await this.marketing.syncMarketingIntegrationById(tenantId, id) });
      } catch (e: any) {
        results.push({ integrationId: id, error: e?.message || 'sync_failed' });
      }
    }
    if (results.length === 1) {
      const r = results[0];
      return r.error ? { ok: false, integrationId: r.integrationId, error: r.error } : { ok: true, ...r };
    }
    return { ok: results.some((r) => !r.error), synced: results };
  }

  private async toolListCompanyTasks(
    tenantId: string,
    args: Record<string, unknown>,
  ) {
    const companyId = String(args.companyId || '').trim();
    if (!companyId) return { ok: false, error: 'companyId_required' };
    const status = args.status ? String(args.status) : undefined;
    const tasks = await this.companies.findCompanyTasks(
      tenantId,
      companyId,
      status as any,
    );
    return {
      ok: true,
      tasks: tasks.map((t) => ({
        id: t.id,
        companyId: t.companyId,
        title: t.title,
        status: t.status,
        dueDate: t.dueDate,
        priority: t.priority,
      })),
    };
  }

  private async toolCreateCompanyTask(
    ctx: ToolCtx,
    args: Record<string, unknown>,
  ) {
    const perm = await this.checkPermission(ctx, 'companies_manage_tasks');
    if (!perm.ok) return perm;
    const tenantId = ctx.tenantId;
    const companyId = String(args.companyId || '').trim();
    const title = String(args.title || '').trim();
    if (!companyId || !title) return { ok: false, error: 'companyId_and_title_required' };
    const dto = this.pickArgs(args, []) as unknown as CreateCompanyTaskDto;
    dto.companyId = companyId;
    dto.title = title;
    const task = await this.companies.createTask(tenantId, dto);
    return { ok: true, task: { id: task.id, title: task.title, companyId: task.companyId } };
  }

  private async toolUpdateCompanyTask(
    ctx: ToolCtx,
    args: Record<string, unknown>,
  ) {
    const perm = await this.checkPermission(ctx, 'companies_manage_tasks');
    if (!perm.ok) return perm;
    const tenantId = ctx.tenantId;
    const taskId = String(args.taskId || '').trim();
    if (!taskId) return { ok: false, error: 'taskId_required' };
    const patch = this.pickArgs(args, ['taskId']) as unknown as UpdateCompanyTaskDto;
    if (!Object.keys(patch).length) return { ok: false, error: 'no_fields_to_update' };
    const task = await this.companies.updateTask(tenantId, taskId, patch);
    return { ok: true, task: { id: task.id, title: task.title, status: task.status, companyId: task.companyId } };
  }

  private async toolDeleteCompanyTask(
    ctx: ToolCtx,
    args: Record<string, unknown>,
  ) {
    const perm = await this.checkPermission(ctx, 'companies_manage_tasks');
    if (!perm.ok) return perm;
    const tenantId = ctx.tenantId;
    const taskId = String(args.taskId || '').trim();
    if (!taskId) return { ok: false, error: 'taskId_required' };
    await this.companies.deleteTask(tenantId, taskId);
    return { ok: true, taskId, deleted: true };
  }

  private readLeadMeetingsRaw(lead: Lead): any[] {
    const raw = (lead.meta as any)?.meetings;
    if (!Array.isArray(raw)) return [];
    return raw.filter((item) => item && typeof item.id === 'string');
  }

  private async toolListLeadMeetings(
    ctx: ToolCtx,
    args: Record<string, unknown>,
  ) {
    const leadId = String(args.leadId || '').trim();
    if (!leadId) return { ok: false, error: 'leadId_required' };
    const lead = await this.leadsService.findOneForTenant(ctx.tenantId, leadId);
    const acc = await this.checkLeadAccessible(ctx, lead);
    if (!acc.ok) return { ok: false, error: acc.error };
    return { ok: true, meetings: this.readLeadMeetingsRaw(lead) };
  }

  private async toolAddLeadMeeting(
    ctx: ToolCtx,
    args: Record<string, unknown>,
  ) {
    const leadId = String(args.leadId || '').trim();
    const title = String(args.title || '').trim();
    const startsAt = String(args.startsAt || '').trim();
    if (!leadId || !title || !startsAt) {
      return { ok: false, error: 'leadId_title_startsAt_required' };
    }
    const lead = await this.leadsService.findOneForTenant(ctx.tenantId, leadId);
    const access = await this.checkLeadAccessible(ctx, lead);
    if (!access.ok) return { ok: false, error: access.error };
    const meta =
      typeof lead.meta === 'object' && lead.meta && !Array.isArray(lead.meta)
        ? { ...(lead.meta as Record<string, any>) }
        : {};
    const meetings = [...this.readLeadMeetingsRaw(lead)];
    const id = randomUUID();
    meetings.push({
      id,
      title,
      startsAt,
      endsAt: args.endsAt ? String(args.endsAt) : '',
      meetingUrl: args.meetingUrl ? String(args.meetingUrl) : '',
      notes: args.notes ? String(args.notes) : '',
      attendeeUserIds: Array.isArray(args.attendeeUserIds)
        ? (args.attendeeUserIds as unknown[]).map(String)
        : [],
    });
    meta.meetings = meetings;
    await this.leadsService.updateForTenant(ctx.tenantId, leadId, {
      meta,
    } as UpdateLeadDto);
    return { ok: true, meetingId: id, leadId };
  }

  private async toolUpdateLeadMeeting(
    ctx: ToolCtx,
    args: Record<string, unknown>,
  ) {
    const leadId = String(args.leadId || '').trim();
    const meetingId = String(args.meetingId || '').trim();
    if (!leadId || !meetingId) return { ok: false, error: 'leadId_meetingId_required' };
    const lead = await this.leadsService.findOneForTenant(ctx.tenantId, leadId);
    const access = await this.checkLeadAccessible(ctx, lead);
    if (!access.ok) return { ok: false, error: access.error };
    const meetings = this.readLeadMeetingsRaw(lead);
    const idx = meetings.findIndex((m) => m.id === meetingId);
    if (idx < 0) return { ok: false, error: 'meeting_not_found' };
    const cur = { ...meetings[idx] };
    if (args.title !== undefined) cur.title = String(args.title);
    if (args.startsAt !== undefined) cur.startsAt = String(args.startsAt);
    if (args.endsAt !== undefined) cur.endsAt = String(args.endsAt);
    if (args.meetingUrl !== undefined) cur.meetingUrl = String(args.meetingUrl);
    if (args.notes !== undefined) cur.notes = String(args.notes);
    if (args.attendeeUserIds !== undefined) {
      cur.attendeeUserIds = Array.isArray(args.attendeeUserIds)
        ? (args.attendeeUserIds as unknown[]).map(String)
        : [];
    }
    meetings[idx] = cur;
    const meta =
      typeof lead.meta === 'object' && lead.meta && !Array.isArray(lead.meta)
        ? { ...(lead.meta as Record<string, any>) }
        : {};
    meta.meetings = meetings;
    await this.leadsService.updateForTenant(ctx.tenantId, leadId, { meta } as UpdateLeadDto);
    return { ok: true, meetingId, leadId };
  }

  private async toolRemoveLeadMeeting(
    ctx: ToolCtx,
    args: Record<string, unknown>,
  ) {
    const leadId = String(args.leadId || '').trim();
    const meetingId = String(args.meetingId || '').trim();
    if (!leadId || !meetingId) return { ok: false, error: 'leadId_meetingId_required' };
    const lead = await this.leadsService.findOneForTenant(ctx.tenantId, leadId);
    const access = await this.checkLeadAccessible(ctx, lead);
    if (!access.ok) return { ok: false, error: access.error };
    const meetings = this.readLeadMeetingsRaw(lead).filter((m) => m.id !== meetingId);
    const meta =
      typeof lead.meta === 'object' && lead.meta && !Array.isArray(lead.meta)
        ? { ...(lead.meta as Record<string, any>) }
        : {};
    meta.meetings = meetings;
    await this.leadsService.updateForTenant(ctx.tenantId, leadId, { meta } as UpdateLeadDto);
    return { ok: true, removed: true, meetingId, leadId };
  }

  private async toolListEmailAccounts(tenantId: string) {
    const accounts = await this.emailService.findAllAccounts(tenantId);
    return {
      ok: true,
      accounts: accounts.map((a) => ({
        id: a.id,
        email: a.email,
        name: a.name,
        status: a.status,
      })),
    };
  }

  private async toolListEmailTemplates(
    tenantId: string,
    args: Record<string, unknown>,
  ) {
    const activeOnly = args.activeOnly === true;
    const templates = await this.emailService.findAllTemplates(
      tenantId,
      activeOnly ? true : undefined,
    );
    return {
      ok: true,
      templates: templates.map((t) => ({
        id: t.id,
        name: t.name,
        subject: t.subject,
        isActive: t.isActive,
      })),
    };
  }

  private async buildEmailTemplateData(
    tenantId: string,
    args: {
      variables?: Record<string, unknown>;
      contactId?: string;
      leadId?: string;
      companyId?: string;
      saleId?: string;
    },
  ): Promise<Record<string, any>> {
    const data: Record<string, any> = {
      ...(args.variables && typeof args.variables === 'object' && !Array.isArray(args.variables)
        ? (args.variables as Record<string, any>)
        : {}),
    };
    if (args.leadId) {
      const lead = await this.leadsService.findOneForTenant(
        tenantId,
        String(args.leadId),
      );
      data.lead = {
        id: lead.id,
        name: lead.name,
        email: lead.email,
        phone: lead.phone,
        status: lead.status,
      };
      if (data.name == null || data.name === '') data.name = lead.name || '';
      if (data.email == null || data.email === '') data.email = lead.email || '';
    }
    if (args.contactId) {
      const c = await this.contacts.findOne(tenantId, String(args.contactId));
      data.contact = {
        id: c.id,
        firstName: c.firstName,
        lastName: c.lastName,
        email: c.email,
        phone: c.phone,
      };
      const full = [c.firstName, c.lastName].filter(Boolean).join(' ').trim();
      if (data.name == null || data.name === '') data.name = full;
      if (data.email == null || data.email === '') data.email = c.email || '';
    }
    if (args.companyId) {
      const company = await this.companies.findOne(tenantId, String(args.companyId));
      data.company = { id: company.id, name: company.name };
      if (data.companyName == null || data.companyName === '') {
        data.companyName = company.name || '';
      }
    }
    if (args.saleId) {
      const sale = await this.salesRepo.findOne({
        where: { id: String(args.saleId), tenantId },
      });
      if (sale) {
        data.sale = {
          id: sale.id,
          amount: sale.amount,
          status: sale.status,
        };
      }
    }
    return data;
  }

  private async toolPreviewEmailTemplate(
    tenantId: string,
    args: Record<string, unknown>,
  ) {
    const templateId = String(args.templateId || '').trim();
    if (!templateId) return { ok: false, error: 'templateId_required' };
    const data = await this.buildEmailTemplateData(tenantId, {
      variables: args.variables as Record<string, unknown>,
      contactId: args.contactId ? String(args.contactId) : undefined,
      leadId: args.leadId ? String(args.leadId) : undefined,
    });
    const preview = await this.emailService.applyTemplate(tenantId, templateId, data);
    return { ok: true, ...preview, variablesUsedHint: Object.keys(data) };
  }

  private async toolDraftClientEmail(
    tenantId: string,
    args: Record<string, unknown>,
  ) {
    const templateId = args.templateId ? String(args.templateId).trim() : '';
    const contactId = args.contactId ? String(args.contactId).trim() : undefined;
    const leadId = args.leadId ? String(args.leadId).trim() : undefined;
    const companyId = args.companyId ? String(args.companyId).trim() : undefined;
    const saleId = args.saleId ? String(args.saleId).trim() : undefined;

    const triggerData = await this.buildEmailTemplateData(tenantId, {
      variables: args.variables as Record<string, unknown>,
      contactId,
      leadId,
      companyId,
      saleId,
    });

    const hint =
      'Покажи пользователю тему и тело письма (textBody и/или htmlBody). Напиши «Письмо готово (черновик)». Отправка только вручную: кнопка «Письмо» в панели AI — там можно отредактировать и отправить. Не говори, что письмо уже ушло.';

    if (templateId) {
      const applied = await this.emailService.applyTemplate(
        tenantId,
        templateId,
        triggerData,
      );
      return {
        ok: true,
        subject: applied.subject,
        htmlBody: applied.htmlBody,
        textBody: applied.textBody,
        hint,
      };
    }

    const subject = args.subject != null ? String(args.subject) : '';
    const textBody = args.textBody != null ? String(args.textBody) : '';
    const htmlBody = args.htmlBody != null ? String(args.htmlBody) : '';
    if (!subject.trim() && !textBody.trim() && !htmlBody.trim()) {
      return {
        ok: false,
        error: 'templateId_or_subject_or_body_required',
      };
    }
    return {
      ok: true,
      subject: subject
        ? this.emailService.interpolateTemplate(subject, triggerData)
        : '',
      textBody: textBody
        ? this.emailService.interpolateTemplate(textBody, triggerData)
        : '',
      htmlBody: htmlBody
        ? this.emailService.interpolateTemplate(htmlBody, triggerData)
        : '',
      hint,
    };
  }

  private async toolSendApprovedClientEmail(
    tenantId: string,
    args: Record<string, unknown>,
  ) {
    if (args.userConfirmedSend !== true) {
      return {
        ok: false,
        error: 'userConfirmedSend_must_be_true',
        hint: 'Вызывай только после явного «отправляй» / «да, отправь» от пользователя.',
      };
    }
    const accountId = String(args.accountId || '').trim();
    const toRaw = args.to;
    const subject = String(args.subject || '').trim();
    const to = Array.isArray(toRaw)
      ? (toRaw as unknown[]).map((e) => String(e).trim()).filter(Boolean)
      : [];
    if (!accountId || !to.length || !subject) {
      return { ok: false, error: 'accountId_to_subject_required' };
    }
    const bodyText = args.bodyText != null ? String(args.bodyText) : '';
    const bodyHtml = args.bodyHtml != null ? String(args.bodyHtml) : '';
    if (!bodyText.trim() && !bodyHtml.trim()) {
      return { ok: false, error: 'bodyText_or_bodyHtml_required' };
    }
    try {
      const msg = await this.emailService.sendStyledTransactionalMail(tenantId, {
        accountId,
        to,
        subject,
        bodyText: bodyText.trim() || undefined,
        bodyHtml: bodyHtml.trim() || undefined,
        headline: args.headline != null ? String(args.headline) : undefined,
        contactId: args.contactId ? String(args.contactId) : undefined,
        leadId: args.leadId ? String(args.leadId) : undefined,
        companyId: args.companyId ? String(args.companyId) : undefined,
        saleId: args.saleId ? String(args.saleId) : undefined,
        variables:
          args.variables && typeof args.variables === 'object' && !Array.isArray(args.variables)
            ? (args.variables as Record<string, any>)
            : undefined,
      });
      return {
        ok: true,
        messageId: msg.id,
        subject: msg.subject,
        sentTo: to,
      };
    } catch (e: any) {
      return { ok: false, error: e?.message || 'send_failed' };
    }
  }

  private async toolListAutomations(
    tenantId: string,
    args: Record<string, unknown>,
  ) {
    const isActive =
      args.isActive === true ? true : args.isActive === false ? false : undefined;
    const rows = await this.automationsService.findAll(tenantId, isActive);
    return {
      ok: true,
      automations: rows.map((a) => ({
        id: a.id,
        name: a.name,
        triggerEvent: a.triggerEvent,
        isActive: a.isActive,
        actionsCount: a.actions?.length ?? 0,
        meta: a.meta,
      })),
    };
  }

  private async toolCreateAutomation(
    tenantId: string,
    args: Record<string, unknown>,
  ) {
    const name = String(args.name || '').trim();
    const triggerRaw = String(args.triggerEvent || '').trim();
    const actionsIn = args.actions;
    if (!name) return { ok: false, error: 'name_required' };
    if (!triggerRaw) return { ok: false, error: 'triggerEvent_required' };
    if (!Object.values(TriggerEvent).includes(triggerRaw as TriggerEvent)) {
      return { ok: false, error: 'invalid_triggerEvent' };
    }
    if (!Array.isArray(actionsIn) || actionsIn.length === 0) {
      return { ok: false, error: 'actions_required' };
    }
    const actions = actionsIn.map((a: any) => {
      const type = String(a?.type || '');
      if (!Object.values(ActionType).includes(type as ActionType)) {
        throw new Error(`invalid_action_type:${type}`);
      }
      return { type: type as ActionType, config: a?.config && typeof a.config === 'object' ? a.config : {} };
    });
    const dto: CreateAutomationDto = {
      name,
      description: args.description != null ? String(args.description) : undefined,
      triggerEvent: triggerRaw as TriggerEvent,
      conditions: Array.isArray(args.conditions) ? (args.conditions as any) : undefined,
      actions,
      isActive: args.isActive === false ? false : true,
      maxExecutions:
        args.maxExecutions != null ? Number(args.maxExecutions) : undefined,
      cooldownSeconds:
        args.cooldownSeconds != null ? Number(args.cooldownSeconds) : undefined,
      meta:
        args.meta && typeof args.meta === 'object' && !Array.isArray(args.meta)
          ? (args.meta as Record<string, any>)
          : undefined,
    };
    try {
      const created = await this.automationsService.create(tenantId, dto);
      return { ok: true, automation: { id: created.id, name: created.name } };
    } catch (e: any) {
      return { ok: false, error: e?.message || 'create_failed' };
    }
  }

  private async toolUpdateAutomation(
    tenantId: string,
    args: Record<string, unknown>,
  ) {
    const automationId = String(args.automationId || '').trim();
    if (!automationId) return { ok: false, error: 'automationId_required' };
    const patch: UpdateAutomationDto = {};
    if (args.name !== undefined) patch.name = String(args.name);
    if (args.description !== undefined) patch.description = String(args.description);
    if (args.triggerEvent !== undefined) {
      const t = String(args.triggerEvent);
      if (!Object.values(TriggerEvent).includes(t as TriggerEvent)) {
        return { ok: false, error: 'invalid_triggerEvent' };
      }
      patch.triggerEvent = t as TriggerEvent;
    }
    if (args.conditions !== undefined) {
      patch.conditions = Array.isArray(args.conditions) ? (args.conditions as any) : [];
    }
    if (args.actions !== undefined) {
      if (!Array.isArray(args.actions)) return { ok: false, error: 'actions_must_be_array' };
      patch.actions = args.actions.map((a: any) => {
        const type = String(a?.type || '');
        if (!Object.values(ActionType).includes(type as ActionType)) {
          throw new Error(`invalid_action_type:${type}`);
        }
        return {
          type: type as ActionType,
          config: a?.config && typeof a.config === 'object' ? a.config : {},
        };
      });
    }
    if (args.isActive !== undefined) patch.isActive = Boolean(args.isActive);
    if (args.maxExecutions !== undefined) patch.maxExecutions = Number(args.maxExecutions);
    if (args.cooldownSeconds !== undefined) {
      patch.cooldownSeconds = Number(args.cooldownSeconds);
    }
    if (
      args.meta !== undefined &&
      args.meta &&
      typeof args.meta === 'object' &&
      !Array.isArray(args.meta)
    ) {
      patch.meta = args.meta as Record<string, any>;
    }
    if (!Object.keys(patch).length) return { ok: false, error: 'no_fields_to_update' };
    try {
      const updated = await this.automationsService.update(
        tenantId,
        automationId,
        patch,
      );
      return { ok: true, automation: { id: updated.id, name: updated.name } };
    } catch (e: any) {
      return { ok: false, error: e?.message || 'update_failed' };
    }
  }

  private async toolDeleteAutomation(
    tenantId: string,
    args: Record<string, unknown>,
  ) {
    const automationId = String(args.automationId || '').trim();
    if (!automationId) return { ok: false, error: 'automationId_required' };
    await this.automationsService.delete(tenantId, automationId);
    return { ok: true, automationId, deleted: true };
  }

  private stripHtmlReport(html: string): string {
    return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }

  private async aiBuildReportPayload(
    tenantId: string,
    reportType: string,
    range: { from: Date; to: Date },
    args: Record<string, unknown>,
  ) {
    if (reportType === 'sales') {
      let rateMap = args.rates as Record<string, number> | string | undefined;
      if (typeof rateMap === 'string') {
        try {
          rateMap = JSON.parse(rateMap) as Record<string, number>;
        } catch {
          rateMap = undefined;
        }
      }
      return this.reportsService.buildSalesReport(tenantId, range, {
        currencyMode: args.currencyMode as 'native' | 'converted' | undefined,
        displayCurrency: args.displayCurrency as string | undefined,
        rates: rateMap as Record<string, number> | undefined,
        dateField: args.dateField as 'saleDate' | 'createdAt' | undefined,
      });
    }
    if (reportType === 'projects') {
      return this.reportsService.buildProjectsReport(tenantId, range);
    }
    if (reportType === 'tasks') {
      return this.reportsService.buildTasksReport(tenantId, range);
    }
    if (reportType === 'marketing') {
      return this.reportsService.buildMarketingReport(tenantId, range);
    }
    return this.reportsService.buildLeadsReport(tenantId, range);
  }

  private previewReportJson(payload: import('../automations/reports.service').ReportPayload) {
    return {
      title: payload.title,
      from: payload.range.from.toISOString().slice(0, 10),
      to: payload.range.to.toISOString().slice(0, 10),
      summary: payload.summary,
      summaryLabels: payload.summaryLabels,
      sections: payload.sections.map((s) => ({
        title: s.title,
        rows: s.rows.map((r) => ({
          label: r.label,
          count: r.count,
          amount: r.amount,
        })),
      })),
    };
  }

  private async toolPreviewCrmReport(
    tenantId: string,
    args: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const reportType = String(args.reportType || '').trim();
    const df = String(args.dateFrom || '').trim().slice(0, 10);
    const dt = String(args.dateTo || '').trim().slice(0, 10);
    if (!reportType || df.length !== 10 || dt.length !== 10) {
      return { ok: false, error: 'reportType_dateFrom_dateTo_required' };
    }
    const range = this.reportsService.parseInclusiveDateRange(df, dt);
    const payload = await this.aiBuildReportPayload(tenantId, reportType, range, args);
    return { ok: true, report: this.previewReportJson(payload) };
  }

  private async toolSendCrmReportEmail(
    tenantId: string,
    args: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    if (args.userConfirmedSend !== true) {
      return {
        ok: false,
        error: 'userConfirmedSend_must_be_true',
        hint:
          'Нужно явное согласие пользователя на отправку отчёта на почту; повтори вызов с userConfirmedSend: true (строго boolean true).',
      };
    }
    const reportType = String(args.reportType || '').trim();
    const df = String(args.dateFrom || '').trim().slice(0, 10);
    const dt = String(args.dateTo || '').trim().slice(0, 10);
    const accountId = String(args.accountId || '').trim();
    const toRaw = args.to;
    const toList = Array.isArray(toRaw)
      ? toRaw.map((x) => String(x).trim()).filter(Boolean)
      : String(toRaw || '')
          .split(/[,;]/)
          .map((s) => s.trim())
          .filter(Boolean);
    if (!reportType || df.length !== 10 || dt.length !== 10 || !accountId || !toList.length) {
      return {
        ok: false,
        error: 'missing_fields',
        need: ['reportType', 'dateFrom', 'dateTo', 'accountId', 'to'],
      };
    }
    const range = this.reportsService.parseInclusiveDateRange(df, dt);
    const payload = await this.aiBuildReportPayload(tenantId, reportType, range, args);
    const html = this.reportsService.renderEmailHtml(payload);
    const subject =
      (args.subject && String(args.subject).trim()) ||
      `${payload.title} · ${df} – ${dt}`;
    const attachments: Array<{ filename: string; contentType: string; content: Buffer }> = [];
    const wantPdf = args.formatPdf !== false;
    const wantXlsx = args.formatXlsx !== false;
    const wantCsv = Boolean(args.formatCsv);
    if (wantPdf) {
      attachments.push({
        filename: 'report.pdf',
        contentType: 'application/pdf',
        content: await this.reportsService.renderPdf(payload),
      });
    }
    if (wantXlsx) {
      attachments.push({
        filename: 'report.xlsx',
        contentType:
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        content: await this.reportsService.renderXlsx(payload),
      });
    }
    if (wantCsv) {
      attachments.push({
        filename: 'report.csv',
        contentType: 'text/csv; charset=utf-8',
        content: await this.reportsService.renderCsv(payload),
      });
    }
    await this.emailService.sendEmail(
      tenantId,
      {
        accountId,
        to: toList,
        subject,
        htmlBody: html,
        textBody: this.stripHtmlReport(html),
        attachments,
      } as any,
    );
    return {
      ok: true,
      subject,
      to: toList,
      attachments: attachments.map((a) => a.filename),
    };
  }

  private async toolMailchimpSubscribe(
    tenantId: string,
    args: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    if (args.userConfirmedAdd !== true) {
      return {
        ok: false,
        error: 'userConfirmedAdd_must_be_true',
        hint:
          'Нужно явное согласие пользователя на добавление в аудиторию Mailchimp; передай userConfirmedAdd: true (строго boolean true).',
      };
    }
    const connectionId = String(args.integrationConnectionId || '').trim();
    const listId = String(args.listId || '').trim();
    const email = String(args.email || '').trim().toLowerCase();
    if (!connectionId || !listId || !email) {
      return {
        ok: false,
        error: 'missing_fields',
        need: ['integrationConnectionId', 'listId', 'email'],
      };
    }
    const apiKey = await this.integrationsService.getMailchimpApiKeyForConnection(
      tenantId,
      connectionId,
    );
    if (!apiKey) {
      return {
        ok: false,
        error: 'invalid_mailchimp_connection',
        hint:
          'Проверь id подключения в crm_list_integrations (kind third_party_link, catalogId mailchimp).',
      };
    }
    let merge: Record<string, unknown> = {};
    const mf = args.mergeFields;
    if (mf != null) {
      if (typeof mf !== 'object' || Array.isArray(mf)) {
        return { ok: false, error: 'mergeFields_must_be_object' };
      }
      merge = mf as Record<string, unknown>;
    } else if (
      typeof args.mergeFieldsJson === 'string' &&
      args.mergeFieldsJson.trim()
    ) {
      try {
        const parsed = JSON.parse(args.mergeFieldsJson) as unknown;
        if (
          parsed === null ||
          typeof parsed !== 'object' ||
          Array.isArray(parsed)
        ) {
          return { ok: false, error: 'mergeFieldsJson_must_be_object' };
        }
        merge = parsed as Record<string, unknown>;
      } catch {
        return { ok: false, error: 'mergeFieldsJson_invalid_json' };
      }
    }
    const statusStr = String(args.subscriptionStatus || 'subscribed')
      .trim()
      .toLowerCase();
    const memberStatus = statusStr === 'pending' ? 'pending' : 'subscribed';
    await this.integrationsService.mailchimpUpsertMemberRaw(
      apiKey,
      listId,
      email,
      merge,
      { status: memberStatus },
    );
    return { ok: true, email, listId, subscriptionStatus: memberStatus };
  }

  private async toolListStaffMembers(
    tenantId: string,
    args: Record<string, unknown>,
  ) {
    const activeOnly = args.activeOnly !== false;
    const where: Record<string, unknown> = { tenantId };
    if (activeOnly) where.isActive = true;
    const staff = await this.staffRepo.find({
      where: where as any,
      order: { fullName: 'ASC' },
      take: 200,
    });
    return {
      ok: true,
      staff: staff.map((s) => ({
        id: s.id,
        fullName: s.fullName,
        email: s.email,
        role: s.role,
        department: s.department,
        isActive: s.isActive,
      })),
      total: staff.length,
    };
  }

  private async findAiEmployeeForTool(
    tenantId: string,
    args: Record<string, unknown>,
  ): Promise<AiAgent | null> {
    const agentId = String(args.agentId || '').trim();
    if (agentId) {
      return this.aiAgentsRepo.findOne({
        where: { tenantId, id: agentId, status: 'active' as any },
      });
    }
    const role = String(args.role || '').trim().toLowerCase();
    const name = String(args.name || '').trim().toLowerCase();
    const agents = await this.aiAgentsRepo.find({
      where: { tenantId, status: 'active' as any },
      order: { createdAt: 'ASC' },
      take: 200,
    });
    if (role) {
      const byRole = agents.find((a) => String(a.role).toLowerCase() === role);
      if (byRole) return byRole;
    }
    if (name) {
      const byName = agents.find((a) => a.name.toLowerCase().includes(name));
      if (byName) return byName;
    }
    return agents[0] ?? null;
  }

  private async toolListAiEmployees(tenantId: string) {
    const agents = await this.aiAgentsRepo.find({
      where: { tenantId, status: 'active' as any },
      order: { createdAt: 'ASC' },
      take: 200,
    });
    return {
      ok: true,
      employees: agents.map((agent) => {
        const role = getAiEmployeeRole(agent.role);
        return {
          id: agent.id,
          name: agent.name,
          role: agent.role,
          roleTitle: role?.title ?? agent.role,
          department: agent.department,
          jobTitle: agent.jobTitle,
          autonomyMode: agent.autonomyMode,
          scheduleMode: agent.scheduleMode,
          dailyReportTime: agent.dailyReportTime,
          createdAt: agent.createdAt,
        };
      }),
      total: agents.length,
    };
  }

  private async toolAssignAiEmployeeTask(
    ctx: ToolCtx,
    args: Record<string, unknown>,
  ) {
    const agent = await this.findAiEmployeeForTool(ctx.tenantId, args);
    if (!agent) return { ok: false, error: 'ai_employee_not_found' };
    const title = String(args.title || '').trim().slice(0, 255);
    const task = String(args.task || '').trim();
    if (!title || !task) {
      return { ok: false, error: 'title_and_task_required' };
    }
    const priority = String(args.priority || 'normal').trim().toLowerCase();
    const dueAt = args.dueAt ? String(args.dueAt).trim() : null;
    const action = this.aiAgentActionsRepo.create({
      tenantId: ctx.tenantId,
      agentId: agent.id,
      actionType: 'assigned_task',
      targetType: 'ai_employee',
      targetId: agent.id,
      title,
      reason: task.slice(0, 4000),
      payload: {
        task,
        priority,
        dueAt,
        assignedBy: {
          userId: ctx.userId,
          userEmail: ctx.userEmail ?? null,
        },
      },
      status: 'pending',
      requiresApproval: false,
      executedAt: null,
    });
    await this.aiAgentActionsRepo.save(action);
    await this.aiAgentLogsRepo.save(
      this.aiAgentLogsRepo.create({
        tenantId: ctx.tenantId,
        agentId: agent.id,
        actionId: action.id,
        userId: ctx.userId,
        eventType: 'task_assigned_from_main_ai',
        targetType: 'ai_employee',
        targetId: agent.id,
        inputSummary: title,
        outputSummary: task.slice(0, 500),
        status: 'success',
      }),
    );
    return {
      ok: true,
      assignedTo: {
        id: agent.id,
        name: agent.name,
        role: agent.role,
      },
      task: action,
    };
  }

  /** Не выполняет ничего: собирает карточку предложения; чат покажет кнопки «Одобрить / Отклонить». */
  private async toolProposeAiEmployeeAction(ctx: ToolCtx, args: Record<string, unknown>) {
    const agent = await this.findAiEmployeeForTool(ctx.tenantId, args);
    if (!agent) return { ok: false, error: 'ai_employee_not_found' };
    const title = String(args.title || '').trim().slice(0, 120);
    const task = String(args.task || '').trim().slice(0, 4000);
    if (!title || !task) return { ok: false, error: 'title_and_task_required' };
    let entityType: string | null = null;
    let entityId: string | null = null;
    let entityLabel: string | null = null;
    if (args.entityType && args.entityId) {
      const { AiEmployeesService } = await import('../ai-employees/ai-employees.service.js');
      const label = await this.moduleRef
        .get(AiEmployeesService, { strict: false })
        .entityLabel(ctx.tenantId, String(args.entityType), String(args.entityId));
      if (!label) return { ok: false, error: 'record_not_found' };
      entityType = String(args.entityType);
      entityId = String(args.entityId);
      entityLabel = label.name;
    }
    return {
      ok: true,
      proposal: {
        id: randomUUID(),
        agentId: agent.id,
        agentName: agent.name,
        entityType,
        entityId,
        entityLabel,
        title,
        task,
        assign: entityType ? args.assign !== false : false,
        status: 'pending',
      },
      hint: 'Пользователю показаны кнопки «Одобрить»/«Отклонить». Кратко объясни, что предлагаешь и почему; НЕ пиши, что это уже сделано, и не проси печатать «да».',
    };
  }

  private async toolAskAiEmployee(ctx: ToolCtx, args: Record<string, unknown>) {
    const agent = await this.findAiEmployeeForTool(ctx.tenantId, args);
    if (!agent) return { ok: false, error: 'ai_employee_not_found' };
    const question = String(args.question || '').trim();
    if (!question) return { ok: false, error: 'question_required' };
    const role = getAiEmployeeRole(agent.role);
    // Динамический импорт — статический замыкает цикл ai-tools ↔ ai-employees (см. AutomationsService)
    const { AiEmployeesService } = await import('../ai-employees/ai-employees.service.js');
    const snapshot = await this.moduleRef
      .get(AiEmployeesService, { strict: false })
      .snapshotForAgent(ctx.tenantId, agent);
    const { message, usage } = await this.openai.chatCompletion({
      tenantId: ctx.tenantId,
      messages: [
        {
          role: 'system',
          content: `Ты отвечаешь как AI-сотрудник Lumiva CRM, а не как общий ассистент.
Имя: ${agent.name}
Роль: ${role?.title ?? agent.role}
Отдел: ${agent.department || role?.department || 'CRM'}
Должность: ${agent.jobTitle || role?.jobTitle || agent.role}
Тон: ${agent.tone}
Инструкция роли: ${role?.systemPrompt || 'Отвечай строго по данным CRM.'}
Отвечай на языке пользователя. Не выдумывай цифры. Если данных нет в snapshot, так и скажи.`,
        },
        {
          role: 'user',
          content: `Вопрос пользователя к AI-сотруднику:
${question}

CRM snapshot для ответа:
${JSON.stringify(snapshot).slice(0, 24000)}`,
        },
      ],
      toolChoice: 'none',
    });
    const answer = message.content || '';
    await this.aiAgentLogsRepo.save(
      this.aiAgentLogsRepo.create({
        tenantId: ctx.tenantId,
        agentId: agent.id,
        userId: ctx.userId,
        eventType: 'question_answered_from_main_ai',
        inputSummary: question.slice(0, 500),
        outputSummary: answer.slice(0, 500),
        status: 'success',
        tokensUsed: (usage.prompt_tokens || 0) + (usage.completion_tokens || 0),
      }),
    );
    return {
      ok: true,
      employee: {
        id: agent.id,
        name: agent.name,
        role: agent.role,
        roleTitle: role?.title ?? agent.role,
      },
      answer,
      snapshotGeneratedAt: snapshot.generatedAt,
    };
  }

  private async toolSendBulkEmail(
    ctx: ToolCtx,
    args: Record<string, unknown>,
  ) {
    if (args.userConfirmedSend !== true) {
      return {
        ok: false,
        error: 'userConfirmedSend_must_be_true',
        hint: 'Вызывай только после явного подтверждения рассылки пользователем.',
      };
    }

    const accountId = String(args.accountId || '').trim();
    // алиас «Отправлять как» подключённого Gmail; пусто — адрес ящика по умолчанию
    const fromEmail = String(args.fromEmail || '').trim() || undefined;
    const subject = String(args.subject || '').trim();
    const targetType = String(args.targetType || 'leads');
    const bodyText = args.bodyText ? String(args.bodyText) : '';
    const bodyHtml = args.bodyHtml ? String(args.bodyHtml) : '';
    const templateId = args.templateId ? String(args.templateId).trim() : '';
    const headline = args.headline ? String(args.headline).trim() : undefined;
    const maxRecipients = Math.min(500, Math.max(1, Number(args.maxRecipients) || 200));

    if (!accountId || !subject) {
      return { ok: false, error: 'accountId_subject_required' };
    }
    if (!bodyText.trim() && !bodyHtml.trim() && !templateId) {
      return { ok: false, error: 'bodyText_or_bodyHtml_or_templateId_required' };
    }

    type Recipient = { id: string; name: string; email: string; entityType: 'lead' | 'contact' };
    const recipients: Recipient[] = [];

    if (targetType === 'leads') {
      const qb = this.leadsRepo
        .createQueryBuilder('l')
        .where('l.tenantId = :tenantId', { tenantId: ctx.tenantId })
        .andWhere(this.activeLeadCondition('l'))
        .andWhere("COALESCE(l.email,'') != ''")
        .orderBy('l.createdAt', 'DESC')
        .take(maxRecipients * 4);
      if (args.filterStatus) qb.andWhere('l.status = :status', { status: String(args.filterStatus) });
      if (args.filterSource) qb.andWhere('l.source = :source', { source: String(args.filterSource) });
      if (args.filterDateFrom) qb.andWhere('l.createdAt >= :from', { from: new Date(String(args.filterDateFrom)) });
      if (args.filterDateTo) qb.andWhere('l.createdAt <= :to', { to: new Date(String(args.filterDateTo) + 'T23:59:59') });
      if (args.filterSearch) {
        const like = `%${args.filterSearch}%`;
        qb.andWhere("(COALESCE(l.name,'') ILIKE :like OR COALESCE(l.email,'') ILIKE :like)", { like });
      }
      const leads = await qb.getMany();
      const filtered = await this.filterLeadsByAccess(ctx, leads);
      for (const l of filtered.slice(0, maxRecipients)) {
        if (l.email) recipients.push({ id: l.id, name: l.name || '', email: l.email, entityType: 'lead' });
      }
    } else {
      const { items } = await this.contacts.findAll(ctx.tenantId, {
        search: args.filterSearch ? String(args.filterSearch) : undefined,
        status: args.filterStatus ? String(args.filterStatus) : undefined,
        limit: maxRecipients * 2,
      });
      for (const c of items.slice(0, maxRecipients)) {
        if (c.email) {
          const fullName = [c.firstName, c.lastName].filter(Boolean).join(' ').trim();
          recipients.push({ id: c.id, name: fullName, email: c.email, entityType: 'contact' });
        }
      }
    }

    if (!recipients.length) {
      return { ok: false, error: 'no_recipients_with_email', hint: 'В выбранном сегменте нет записей с email.' };
    }

    let sent = 0;
    let failed = 0;
    const errors: string[] = [];

    for (const r of recipients) {
      try {
        const vars = { name: r.name, email: r.email };
        const entityOpts =
          r.entityType === 'lead'
            ? { leadId: r.id, variables: vars }
            : { contactId: r.id, variables: vars };

        if (templateId) {
          // сам шаблон (его тема/текст/HTML и своя настройка обёртки) с данными получателя —
          // раньше templateId терялся и уходила пустая обёртка
          await this.emailService.sendEmail(ctx.tenantId, {
            accountId,
            fromEmail,
            to: [r.email],
            subject: subject || undefined,
            templateId,
            ...(r.entityType === 'lead' ? { leadId: r.id } : { contactId: r.id }),
          } as any, r.entityType === 'lead' ? { lead: { id: r.id, name: r.name, email: r.email } } : { contact: { id: r.id, name: r.name, email: r.email } });
        } else {
          const personalizedText = bodyText
            ? bodyText.replace(/\{\{name\}\}/g, r.name).replace(/\{\{email\}\}/g, r.email)
            : '';
          const personalizedHtml = bodyHtml
            ? bodyHtml.replace(/\{\{name\}\}/g, r.name).replace(/\{\{email\}\}/g, r.email)
            : '';
          await this.emailService.sendStyledTransactionalMail(ctx.tenantId, {
            accountId,
            fromEmail,
            to: [r.email],
            subject: subject.replace(/\{\{name\}\}/g, r.name).replace(/\{\{email\}\}/g, r.email),
            bodyText: personalizedText || undefined,
            bodyHtml: personalizedHtml || undefined,
            headline,
            ...entityOpts,
          });
        }
        sent++;
      } catch (e: any) {
        failed++;
        if (errors.length < 5) errors.push(`${r.email}: ${e?.message || 'error'}`);
      }
    }

    return {
      ok: sent > 0,
      sent,
      failed,
      total: recipients.length,
      ...(errors.length ? { sampleErrors: errors } : {}),
    };
  }

  // ───────────── Отзывы отелей (hotel-reputation) для чата ─────────────

  private async reputationServices() {
    const [{ ReputationAnalyticsService }, { ReputationReviewsService }, { ReputationAccessService }] = await Promise.all([
      import('../hotel-reputation/reputation-analytics.service.js'),
      import('../hotel-reputation/reputation-reviews.service.js'),
      import('../hotel-reputation/reputation-access.service.js'),
    ]);
    return {
      analytics: this.moduleRef.get(ReputationAnalyticsService, { strict: false }),
      reviews: this.moduleRef.get(ReputationReviewsService, { strict: false }),
      access: this.moduleRef.get(ReputationAccessService, { strict: false }),
    };
  }

  /** Тот, кто спрашивает в чате: сотрудник с доступом только к своим отелям видит в ответах только их. */
  private reviewsActor(ctx: ToolCtx) {
    return { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.userRole || '' };
  }

  /** Название/id отеля и бренда → id (поиск без учёта регистра по части названия). */
  private async resolveReviewScope(tenantId: string, args: Record<string, any>) {
    const uuid = /^[0-9a-f-]{36}$/i;
    const { DataSource } = await import('typeorm');
    const ds = this.moduleRef.get(DataSource, { strict: false });
    const q = (sql: string, p: unknown[]) => ds.query(sql, p);
    let hotelId: string | undefined;
    let brandId: string | undefined;
    if (args.hotel) {
      const v = String(args.hotel).trim();
      hotelId = uuid.test(v) ? v : (await q(`SELECT id FROM hotels WHERE "tenantId" = $1 AND name ILIKE $2 ORDER BY length(name) LIMIT 1`, [tenantId, `%${v}%`]))[0]?.id;
      if (!hotelId) return { error: `hotel_not_found: ${v}` };
    }
    if (args.brand) {
      const v = String(args.brand).trim();
      brandId = uuid.test(v) ? v : (await q(`SELECT id FROM hotel_brands WHERE "tenantId" = $1 AND name ILIKE $2 ORDER BY length(name) LIMIT 1`, [tenantId, `%${v}%`]))[0]?.id;
      if (!brandId) return { error: `brand_not_found: ${v}` };
    }
    return { hotelId, brandId };
  }

  private async toolReviewsOverview(ctx: ToolCtx, args: Record<string, any>) {
    const tenantId = ctx.tenantId;
    const sc: any = await this.resolveReviewScope(tenantId, args);
    if (sc.error) return { ok: false, error: sc.error };
    const days = Math.min(730, Math.max(1, Number(args.days) || 30));
    const from = args.from ? String(args.from) : new Date(Date.now() - (days - 1) * 864e5).toISOString().slice(0, 10);
    const { analytics, access } = await this.reputationServices();
    const d: any = await analytics.dashboard(
      tenantId,
      await access.restrict(this.reviewsActor(ctx), { hotelId: sc.hotelId, brandId: sc.brandId, platform: args.platform || undefined, from, to: args.to || undefined }),
    );
    return {
      ok: true,
      period: d.period,
      scale: 'ratings 0–10 for all platforms; reputation index 0–100',
      kpis: d.kpis,
      byHotel: d.byHotel.slice(0, 20).map((h: any) => ({ hotel: h.name, brand: h.brand, reviews: h.count, avg10: h.avg10, change: h.delta, index: h.reputationIndex, negativePct: h.negativeShare, responseRatePct: h.responseRate, unansweredNegative: h.openNegative, topComplaint: h.topComplaint?.label })),
      byPlatform: d.byPlatform,
      complaints: d.complaints.slice(0, 8).map((t: any) => ({ topic: t.label, negative: t.negative, prevPeriod: t.prevNegative, quotes: t.negQuotes })),
      praises: d.praises.slice(0, 5).map((t: any) => ({ topic: t.label, positive: t.positive, quotes: t.posQuotes })),
      link: '/hotels/reviews/dashboard',
    };
  }

  private async toolReviewsList(ctx: ToolCtx, args: Record<string, any>) {
    const tenantId = ctx.tenantId;
    const sc: any = await this.resolveReviewScope(tenantId, args);
    if (sc.error) return { ok: false, error: sc.error };
    const { reviews, access } = await this.reputationServices();
    const actor = this.reviewsActor(ctx);
    const days = Number(args.days) || 0;
    const feed: any = await reviews.feed(tenantId, await access.restrict(actor, {
      hotelId: sc.hotelId, brandId: sc.brandId, platform: args.platform || undefined, reply: args.reply || undefined, sentiment: args.sentiment || undefined,
      ratingMax: args.ratingMax != null ? String(args.ratingMax) : undefined, ratingMin: args.ratingMin != null ? String(args.ratingMin) : undefined,
      topic: args.topic || undefined, from: days ? new Date(Date.now() - (days - 1) * 864e5).toISOString().slice(0, 10) : undefined,
      limit: String(Math.min(20, Math.max(1, Number(args.limit) || 10))),
    }), await access.allowed(actor));
    return {
      ok: true,
      total: feed.total,
      unansweredNegativeTotal: feed.unansweredNegative,
      items: feed.items.map((x: any) => ({
        id: x.id, platform: x.platform, rating10: x.rating10, author: x.author, date: x.publishedAt?.slice(0, 10), lang: x.lang,
        text: (x.text || '').slice(0, 260), translation: (x.textTranslated || '').slice(0, 260), hasReply: x.hasReply, draftReady: x.draftReady,
        topics: x.topics.map((t: any) => `${t.label || t.topic}:${t.sentiment}`), crmLink: `/hotels/reviews?review=${x.id}`,
      })),
    };
  }
}
