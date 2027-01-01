import type { AuditLogEntityType } from '../audit-log/audit-log.entity';
import { AI_TOOL_DEFINITIONS } from '../ai/ai-tools.service';
import type { PermissionKey } from '../rbac/permission.types';
import { omit, pick } from './mcp-output.util';

/**
 * Какие инструменты ИИ-ассистента отдаём наружу по MCP. Список закрытый: новый инструмент ассистента
 * сам сюда не попадает. Осознанно НЕ отдаём удаление, рассылки/письма, цены и стоп-продажи, создание
 * броней и рабочую область: у ассистента их страхует чат (проверка чисел, диалог подтверждения), а здесь его нет.
 */
export interface McpToolSpec {
  name: string;
  title: string;
  /** Название для компаний с нерусским интерфейсом и для каталога Claude. */
  titleEn: string;
  permission: PermissionKey;
  /** Разделы CRM (tenant.enabledComponents): выключен любой из них — инструмента нет. */
  components: string[];
  /** Не задано — только чтение. */
  write?: 'create' | 'update';
  /**
   * Для журнала изменений: чья запись изменена и где взять её id (аргумент или поле ответа).
   * action: 'update' — когда создаётся вложенное (встреча, задача, заметка), а сама запись уже есть.
   */
  audit?: {
    entity: (args: Obj) => AuditLogEntityType;
    id: (args: Obj, result: any) => unknown;
    action?: 'update';
  };
  /** Замена описания: исходное ссылается на инструменты или механику чата, которых в MCP нет. */
  description?: string;
  /** Аргументы, которые не отдаём (перезаписывают данные целиком). */
  omitArgs?: string[];
  extraArgs?: Obj;
  /** Проверить доступ к упомянутым записям и для инструмента чтения (для записи проверяется всегда). */
  checkRefs?: true;
  /** Белый список полей ответа — для инструментов, которые возвращают запись БД как есть. */
  output?: (result: any, args: Obj) => unknown;
}

type Obj = Record<string, unknown>;

/** Модули, которые выключены, пока их не включили явно (как в AiAssistantService). */
const DEFAULT_OFF_COMPONENTS = new Set(['deals']);

const DATE = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' };

const HOTEL_RESERVATION_FIELDS = [
  'id',
  'bookingCode',
  'hotelId',
  'roomTypeId',
  'guestName',
  'guestEmail',
  'guestPhone',
  'pax',
  'children',
  'guestCountry',
  'market',
  'checkIn',
  'checkOut',
  'status',
  'paidStatus',
  'boardType',
  'source',
  'otaName',
  'operatorName',
  'voucherNo',
  'grossPerNight',
  'total',
  'commissionAmount',
  'netTotal',
  'depositAmount',
  'depositDueDate',
  'cancelReason',
  'cancelledAt',
  'cancellationFee',
  'noShowAt',
  'createdAt',
];
// guests[] (паспорта, T.C. Kimlik, миграционные данные), payments и заметки гостя не отдаём никогда
const hotelReservation = pick(HOTEL_RESERVATION_FIELDS);

const booking = pick([
  'id',
  'customerName',
  'customerPhone',
  'customerEmail',
  'startAt',
  'endAt',
  'participants',
  'status',
  'confirmationStatus',
  'paymentStatus',
  'price',
  'currency',
  'source',
  'serviceId',
  'staffUserId',
  'locationId',
  'resourceId',
  'leadId',
  'contactId',
  'createdAt',
]);

const withoutMeta = (r: { lead?: Obj }) => ({
  ...r,
  lead: omit(r.lead, ['meta']),
});

const leads = { permission: 'leads' as const, components: ['leads'] };
const contacts = { permission: 'contacts' as const, components: ['contacts'] };
const companies = {
  permission: 'companies' as const,
  components: ['companies'],
};
const projects = { permission: 'projects' as const, components: ['projects'] };
const deals = { permission: 'projects' as const, components: ['deals'] };
const sales = { permission: 'sales' as const, components: ['sales'] };
const marketing = {
  permission: 'marketing' as const,
  components: ['marketing'],
};
const bookings = { permission: 'bookings' as const, components: ['bookings'] };
const hotels = { permission: 'hotels' as const, components: ['hotels'] };
const tasks = {
  permission: 'companies_manage_tasks' as const,
  components: ['companies'],
};

const leadAudit = {
  entity: () => 'lead' as const,
  id: (a: Obj, r: any) => a.leadId ?? r.leadId,
};
const projectAudit = {
  entity: () => 'project' as const,
  id: (a: Obj, r: any) => a.projectId ?? a.dealId ?? r.projectId ?? r.deal?.id,
};
const taskAudit = {
  entity: () => 'company' as const,
  id: (_a: Obj, r: any) => r.task?.companyId,
  action: 'update' as const,
};

// Описания для встроенного ИИ командуют моделью («всегда вызывай…»), для каталога Claude нужны нейтральные
const DATA_SOURCE_ARG = {
  type: 'string',
  description:
    'Ключ источника: аккаунт (google_ads_<id>, meta_ads_<id>, ga4_<id>) или вся площадка (google_ads, meta_ads, yandex_direct, vk_ads).',
};
const MARKET_ARG = {
  type: 'string',
  description:
    'Страна: код ISO2 или название. Без неё — все рынки. У Meta Ads страна берётся из кабинета, у остальных площадок — из названия кампании.',
};
const CURRENCY_ARG = {
  type: 'string',
  description: 'Валюта отчёта (EUR, USD, TRY…), пересчёт по курсу ЕЦБ.',
};

export const MCP_TOOL_SPECS: McpToolSpec[] = [
  // ---- Маркетинг ----
  {
    name: 'crm_marketing_report',
    title: 'Отчёт по рекламным расходам',
    titleEn: 'Ad spend report',
    ...marketing,
    description:
      'Рекламные расходы (Google Ads, Meta, Яндекс Директ, VK) за период: по клиентам/брендам/отелям, кабинетам или площадкам, с разбивкой по месяцам. ' +
      'Суммы и итоги посчитаны сервером: rows/totals — данные, table — готовая таблица в Markdown, её можно показать как есть.',
    output: (r: Obj) => ({
      ...omit(r, ['insert', 'note', '_markdown']),
      table: r._markdown,
    }),
  },
  {
    name: 'crm_marketing_overview',
    title: 'Обзор маркетинга: трафик и каналы',
    titleEn: 'Marketing overview: traffic and channels',
    ...marketing,
    description:
      'Сводная аналитика маркетинга: сессии, лиды, расход, выручка по каналам за период from/to (YYYY-MM-DD). Можно сузить до источника (dataSource), страны (market) или брендов (brands). ',
    extraArgs: {
      dataSource: DATA_SOURCE_ARG,
      market: MARKET_ARG,
      displayCurrency: CURRENCY_ARG,
      brands: {
        type: 'array',
        items: { type: 'string' },
        description:
          'Бренды, отели или компании, по которым нужны итоги. Кабинеты одного бренда суммируются.',
      },
    },
  },
  {
    name: 'crm_marketing_markets',
    title: 'Рынки и страны в рекламе',
    titleEn: 'Ad markets and countries',
    ...marketing,
    description:
      'Рынки и страны в рекламных данных за период: расход, сессии, клики, число кампаний. unclassified — кампании без определённого рынка, их расход не входит ни в одну страну.',
    extraArgs: { dataSource: DATA_SOURCE_ARG, displayCurrency: CURRENCY_ARG },
  },
  {
    name: 'crm_marketing_daily_series',
    title: 'Маркетинг по дням',
    titleEn: 'Marketing by day',
    ...marketing,
    description:
      'Метрики маркетинга по дням: сессии, клики, показы, расход, лиды. Подходит для вопросов о динамике.',
    extraArgs: { dataSource: DATA_SOURCE_ARG, market: MARKET_ARG },
  },
  {
    name: 'crm_marketing_monthly_breakdown',
    title: 'Расходы по месяцам',
    titleEn: 'Spend by month',
    ...marketing,
    description:
      'Расходы на рекламу по месяцам: строка на источник или на рынок (groupBy). Итоги — в totalCost и grandTotal. Месяц без данных в строке отсутствует. Кампании без определённого рынка — в строке UNCLASSIFIED.',
    extraArgs: {
      groupBy: {
        type: 'string',
        enum: ['dataSource', 'market'],
        description:
          'Строки: dataSource — источники (по умолчанию), market — рынки.',
      },
      dataSource: DATA_SOURCE_ARG,
      market: MARKET_ARG,
      displayCurrency: CURRENCY_ARG,
    },
  },
  {
    name: 'crm_marketing_roi',
    title: 'ROI по клиентам',
    titleEn: 'ROI by client',
    permission: 'marketing',
    components: ['marketing', 'marketing_roi'],
    description:
      'ROI по клиентам: расход привязанных рекламных кабинетов и выручка по месяцам — ROI, ROAS, конверсии, CPA, CPC в одной валюте. Источники выручки (sources): manual — введённая вручную, ads — данные рекламных площадок, ga4 — покупки на сайте, crm — продажи CRM. unassigned — расход кабинетов, не привязанных к клиентам.',
  },
  {
    name: 'crm_marketing_integrations',
    title: 'Подключённые рекламные кабинеты',
    titleEn: 'Connected ad accounts',
    ...marketing,
    description:
      'Подключённые рекламные и аналитические источники: название, активность, ключ dataSource. У Google Ads — список аккаунтов, у Meta Ads — отдельный ключ на каждый кабинет.',
  },

  // ---- Лиды и заявки ----
  {
    name: 'crm_list_leads',
    title: 'Лиды и заявки',
    titleEn: 'Leads and requests',
    ...leads,
  },
  {
    name: 'crm_get_lead',
    title: 'Карточка лида',
    titleEn: 'Lead details',
    ...leads,
    output: withoutMeta,
  },
  {
    name: 'crm_list_lead_meetings',
    title: 'Встречи лида',
    titleEn: 'Lead meetings',
    ...leads,
    description:
      'Встречи, назначенные по лиду: название, время начала и конца, ссылка, заметки.',
  },

  // ---- Контакты и компании ----
  {
    name: 'crm_list_contacts',
    title: 'Контакты',
    titleEn: 'Contacts',
    ...contacts,
  },
  {
    name: 'crm_get_contact',
    title: 'Карточка контакта',
    titleEn: 'Contact details',
    ...contacts,
  },
  {
    name: 'crm_search_companies',
    title: 'Поиск компаний',
    titleEn: 'Find companies',
    ...companies,
  },
  {
    name: 'crm_get_company',
    title: 'Карточка компании',
    titleEn: 'Company details',
    ...companies,
  },

  // ---- Проекты, задачи, заметки ----
  {
    name: 'crm_list_projects',
    title: 'Проекты',
    titleEn: 'Projects',
    ...projects,
    description:
      'Проекты компании с фильтрами по статусу, лиду, компании, контакту и названию. Полная карточка с задачами — crm_get_project.',
    extraArgs: {
      status: {
        type: 'string',
        description:
          'Точное название статуса проекта, как в ответах этого инструмента',
      },
    },
  },
  {
    name: 'crm_get_project',
    title: 'Карточка проекта с задачами',
    titleEn: 'Project details with tasks',
    ...projects,
    description: 'Проект по UUID: поля, суммы и список задач проекта.',
  },
  {
    name: 'crm_list_company_tasks',
    title: 'Задачи компании',
    titleEn: 'Company tasks',
    ...tasks,
    checkRefs: true,
  },
  {
    name: 'crm_list_notes',
    title: 'Заметки',
    titleEn: 'Notes',
    permission: 'notes',
    components: ['notes'],
    checkRefs: true,
  },

  // ---- Сделки и продажи ----
  {
    name: 'crm_deal_pipelines',
    title: 'Воронки и этапы сделок',
    titleEn: 'Deal pipelines and stages',
    ...deals,
    description:
      'Воронки сделок и их этапы с точными названиями, числом сделок и исходом этапа: won — выигрыш, lost — проигрыш, null — в работе.',
  },
  { name: 'crm_deal_list', title: 'Сделки', titleEn: 'Deals', ...deals },
  {
    name: 'crm_deal_summary',
    title: 'Сводка по воронкам',
    titleEn: 'Pipeline summary',
    ...deals,
  },
  {
    name: 'crm_deal_get',
    title: 'Карточка сделки',
    titleEn: 'Deal details',
    ...deals,
  },
  {
    name: 'crm_sales_summary',
    title: 'Сводка продаж',
    titleEn: 'Sales summary',
    ...sales,
    description:
      'Сводка продаж за период from/to (YYYY-MM-DD, включительно): количество, сумма, чистая сумма без отмен и возвратов, разбивка по статусам и валютам, итог в основной валюте.',
  },
  { name: 'crm_list_sales', title: 'Продажи', titleEn: 'Sales', ...sales },

  // ---- Отели: резервации ----
  {
    name: 'crm_hotel_list',
    title: 'Отели',
    titleEn: 'Hotels',
    ...hotels,
    output: (r) => ({
      hotels: (r as unknown[]).map(
        pick([
          'id',
          'name',
          'city',
          'country',
          'stars',
          'currency',
          'status',
          'checkInTime',
          'checkOutTime',
          'timezone',
        ]),
      ),
    }),
  },
  {
    name: 'crm_hotel_list_room_types',
    title: 'Типы номеров',
    titleEn: 'Room types',
    ...hotels,
    output: (r) => ({
      roomTypes: (r as unknown[]).map(
        pick([
          'id',
          'hotelId',
          'name',
          'capacityLabel',
          'sizeM2',
          'basePrice',
          'currency',
          'quantity',
          'stopSale',
        ]),
      ),
    }),
  },
  {
    name: 'crm_hotel_reservation_search',
    title: 'Резервации отелей',
    titleEn: 'Hotel reservations',
    ...hotels,
    description:
      'Брони номеров отеля с фильтрами: отель, тип номера, статус, рынок, гость/код брони/ваучер (search) и период (from/to по полю dateField). ' +
      'Для «кто заезжает завтра» — dateField=checkIn, «кто выезжает» — checkOut, «новые брони за неделю» — createdAt, «кто живёт сейчас» — stay. ' +
      'Суммы — в валюте отеля (crm_hotel_list). Ответ постраничный: total — всего найдено.',
    extraArgs: {
      status: {
        type: 'string',
        enum: [
          'confirmed',
          'pending',
          'checked_in',
          'checked_out',
          'cancelled',
          'no_show',
        ],
      },
      search: {
        type: 'string',
        description: 'Имя, email или телефон гостя, код брони, ваучер',
      },
      from: { ...DATE, description: 'YYYY-MM-DD, начало периода' },
      to: { ...DATE, description: 'YYYY-MM-DD, конец периода включительно' },
      dateField: {
        type: 'string',
        enum: ['checkIn', 'checkOut', 'createdAt', 'stay'],
        description: 'К какой дате относится период; по умолчанию checkIn',
      },
      page: { type: 'integer', minimum: 1, default: 1 },
      limit: { type: 'integer', minimum: 1, maximum: 50, default: 25 },
    },
    output: (r, args) => {
      const rows = r as unknown[];
      const limit = Number(args.limit) || 25;
      const page = Number(args.page) || 1;
      const slice = rows.slice((page - 1) * limit, page * limit);
      return {
        total: rows.length,
        page,
        limit,
        hasMore: rows.length > page * limit,
        reservations: slice.map(hotelReservation),
      };
    },
  },
  {
    name: 'crm_hotel_reservation_get',
    title: 'Карточка резервации',
    titleEn: 'Reservation details',
    ...hotels,
    output: hotelReservation,
  },
  {
    name: 'crm_hotel_analytics',
    title: 'Аналитика отелей: загрузка и доход',
    titleEn: 'Hotel analytics: occupancy and revenue',
    permission: 'hotels',
    components: ['hotels', 'hotels_analytics'],
  },
  {
    name: 'crm_reviews_overview',
    title: 'Репутация отелей',
    titleEn: 'Hotel reputation',
    permission: 'hotels',
    components: ['hotels', 'hotels_reviews'],
  },
  {
    name: 'crm_reviews_list',
    title: 'Отзывы гостей',
    titleEn: 'Guest reviews',
    permission: 'hotels',
    components: ['hotels', 'hotels_reviews'],
  },

  // ---- Бронирования (запись на услуги) ----
  {
    name: 'crm_booking_search',
    title: 'Бронирования услуг',
    titleEn: 'Service bookings',
    ...bookings,
    description:
      'Записи на услуги (не номера отеля) по клиенту, периоду from/to, статусу, мастеру, локации или услуге. ' +
      'Если по имени за период ничего нет, ответ содержит possibleMatchesByDate — записи того же периода с другими именами: покажи их пользователю на уточнение.',
    output: (r) => ({
      ...r,
      results: (r.results ?? []).map(booking),
      ...(r.possibleMatchesByDate
        ? { possibleMatchesByDate: r.possibleMatchesByDate.map(booking) }
        : {}),
    }),
  },
  {
    name: 'crm_booking_get',
    title: 'Карточка бронирования',
    titleEn: 'Booking details',
    ...bookings,
    output: booking,
  },
  {
    name: 'crm_booking_analytics',
    title: 'Аналитика бронирований',
    titleEn: 'Booking analytics',
    ...bookings,
  },
  {
    name: 'crm_booking_check_availability',
    title: 'Свободно ли время',
    titleEn: 'Check time availability',
    ...bookings,
    description: 'Свободен ли мастер или ресурс в указанный интервал времени.',
  },
  {
    name: 'crm_booking_list_services',
    title: 'Услуги',
    titleEn: 'Services',
    ...bookings,
    output: (r) => ({
      services: (r as unknown[]).map(
        pick([
          'id',
          'name',
          'category',
          'durationMinutes',
          'price',
          'currency',
          'active',
          'locationIds',
          'staffUserIds',
        ]),
      ),
    }),
  },
  {
    name: 'crm_booking_list_staff',
    title: 'Мастера',
    titleEn: 'Service staff',
    ...bookings,
    output: (r) => ({
      staff: (r as any[]).map((s) => ({
        staffUserId: s.staffUserId,
        name: s.staffUser?.fullName,
        ...pick([
          'availableForBooking',
          'assignedLocationIds',
          'assignedServiceIds',
          'weeklyAvailability',
        ])(s),
      })),
    }),
  },
  {
    name: 'crm_booking_list_locations',
    title: 'Локации',
    titleEn: 'Locations',
    ...bookings,
    output: (r) => ({
      locations: (r as unknown[]).map(
        pick([
          'id',
          'name',
          'address',
          'timezone',
          'phone',
          'email',
          'workingHours',
          'status',
        ]),
      ),
    }),
  },

  // ---- Команда ----
  {
    name: 'crm_list_staff_members',
    title: 'Сотрудники',
    titleEn: 'Staff members',
    permission: 'staff',
    components: [],
  },

  // ---- Запись (только для токенов «чтение и запись») ----
  {
    name: 'crm_create_lead',
    title: 'Создать лид',
    titleEn: 'Create a lead',
    ...leads,
    write: 'create',
    audit: leadAudit,
    description: 'Создать лид (заявку) в CRM.',
  },
  {
    name: 'crm_update_lead',
    title: 'Изменить лид',
    titleEn: 'Update a lead',
    ...leads,
    write: 'update',
    audit: leadAudit,
    description:
      'Изменить поля лида: контакты, статус, источник, UTM, ответственный, связи. Непереданные поля не меняются.',
    omitArgs: ['meta', 'customFields'],
    output: withoutMeta,
  },
  {
    name: 'crm_add_lead_meeting',
    title: 'Назначить встречу лиду',
    titleEn: 'Schedule a lead meeting',
    ...leads,
    write: 'create',
    audit: { ...leadAudit, action: 'update' },
    description:
      'Назначить встречу по лиду: видна в карточке лида и календаре. startsAt/endsAt — ISO 8601 с часовым поясом, например 2026-04-05T10:00:00+03:00.',
  },
  {
    name: 'crm_create_contact',
    title: 'Создать контакт',
    titleEn: 'Create a contact',
    ...contacts,
    write: 'create',
    audit: { entity: () => 'contact', id: (_a, r) => r.contact?.id },
  },
  {
    name: 'crm_create_project',
    title: 'Создать проект',
    titleEn: 'Create a project',
    ...projects,
    write: 'create',
    audit: projectAudit,
    description:
      'Создать проект. Неизвестный статус вернёт ошибку со списком допустимых (allowed).',
    omitArgs: ['customFields'],
  },
  {
    name: 'crm_update_project',
    title: 'Изменить проект',
    titleEn: 'Update a project',
    ...projects,
    write: 'update',
    audit: projectAudit,
    description:
      'Изменить проект: название, описание, сумму, валюту, категорию, связи. Статус меняет crm_change_project_status.',
    omitArgs: [
      'status',
      'tags',
      'tasks',
      'comments',
      'customFields',
      'briefFileName',
      'briefFileUrl',
      'ownerUserId',
    ],
  },
  {
    name: 'crm_change_project_status',
    title: 'Сменить статус проекта',
    titleEn: 'Change project status',
    ...projects,
    write: 'update',
    audit: projectAudit,
  },
  {
    name: 'crm_create_company_task',
    title: 'Создать задачу компании',
    titleEn: 'Create a company task',
    ...tasks,
    write: 'create',
    audit: taskAudit,
  },
  {
    name: 'crm_update_company_task',
    title: 'Изменить задачу компании',
    titleEn: 'Update a company task',
    ...tasks,
    write: 'update',
    audit: taskAudit,
    description:
      'Изменить задачу компании по taskId: название, описание, статус, приоритет, срок, ответственный, теги.',
    omitArgs: ['order'],
  },
  {
    name: 'crm_deal_create',
    title: 'Создать сделку',
    titleEn: 'Create a deal',
    ...deals,
    write: 'create',
    audit: projectAudit,
  },
  {
    name: 'crm_deal_update',
    title: 'Изменить сделку',
    titleEn: 'Update a deal',
    ...deals,
    write: 'update',
    audit: projectAudit,
  },
  {
    name: 'crm_create_note',
    title: 'Добавить заметку',
    titleEn: 'Add a note',
    permission: 'notes',
    components: ['notes'],
    write: 'create',
    audit: {
      entity: (a) => a.entityType as AuditLogEntityType,
      id: (a) => a.entityId,
      action: 'update',
    },
  },
];

export interface McpToolDefinition {
  name: string;
  title: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Obj;
    required?: string[];
    additionalProperties: false;
  };
  annotations: {
    title: string;
    readOnlyHint: boolean;
    destructiveHint: boolean;
    idempotentHint: boolean;
    openWorldHint: false;
  };
}

export interface McpTool {
  spec: McpToolSpec;
  definition: McpToolDefinition;
}

type OpenAiTool = {
  function: {
    name: string;
    description: string;
    parameters: { properties?: Obj; required?: string[] };
  };
};

function build(spec: McpToolSpec): McpTool {
  const src = (AI_TOOL_DEFINITIONS as OpenAiTool[]).find(
    (t) => t.function.name === spec.name,
  )?.function;
  if (!src)
    throw new Error(`MCP catalog: AI tool "${spec.name}" does not exist`);
  const hidden = new Set(spec.omitArgs);
  const properties = Object.fromEntries(
    Object.entries({
      ...(src.parameters.properties ?? {}),
      ...(spec.extraArgs ?? {}),
    }).filter(([k]) => !hidden.has(k)),
  );
  return {
    spec,
    definition: {
      name: spec.name,
      title: spec.title,
      description: spec.description ?? src.description,
      inputSchema: {
        type: 'object',
        properties,
        ...(src.parameters.required?.length
          ? { required: src.parameters.required }
          : {}),
        // инструменты обновления пишут в запись всё, что им передали, — лишние поля отсекает схема
        additionalProperties: false,
      },
      annotations: {
        title: spec.title,
        readOnlyHint: !spec.write,
        // изменение перезаписывает прежние значения — клиент должен спросить подтверждение
        destructiveHint: spec.write === 'update',
        idempotentHint: spec.write !== 'create',
        openWorldHint: false,
      },
    },
  };
}

export const MCP_TOOLS: ReadonlyMap<string, McpTool> = new Map(
  MCP_TOOL_SPECS.map((s) => [s.name, build(s)]),
);

/** Аргумент со ссылкой на запись → инструмент, который откроет её только тому, кому она доступна. */
const REF_TOOLS: Record<string, string> = {
  leadId: 'crm_get_lead',
  contactId: 'crm_get_contact',
  companyId: 'crm_get_company',
  projectId: 'crm_get_project',
  saleId: 'crm_get_sale',
};

/**
 * Сервисы сохраняют ссылки (лид у проекта, сущность у заметки) без проверки, что запись существует,
 * своя и видна сотруднику. Возвращает вызовы, которые должны пройти до самого инструмента.
 */
export function refChecks(
  spec: McpToolSpec,
  args: Obj,
): Array<{ tool: string; args: Obj }> {
  if (!spec.write && !spec.checkRefs) return [];
  const refs: Obj = { ...args };
  if (args.entityType) refs[`${args.entityType as string}Id`] = args.entityId;
  return Object.entries(REF_TOOLS)
    .filter(([key]) => refs[key])
    .map(([key, tool]) => ({ tool, args: { [key]: refs[key] } }));
}

export function isToolEnabled(spec: McpToolSpec, enabled: Obj): boolean {
  return spec.components.every((c) =>
    DEFAULT_OFF_COMPONENTS.has(c) ? enabled[c] === true : enabled[c] !== false,
  );
}
