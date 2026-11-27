/**
 * Единый прайс платформы по финмодели (md/billing_finmodel_plan.md, 2026-11-22).
 * Значения по умолчанию — здесь; владелец меняет цены в pl1 → «Цены» (таблица billing_price_catalog,
 * хранит только переопределения). Всё, что берёт деньги, считает суммы ТОЛЬКО через этот файл.
 */
export type PlanCode = 'standard' | 'professional' | 'enterprise' | 'ultimate';
export const PLAN_CODES: PlanCode[] = ['standard', 'professional', 'enterprise', 'ultimate'];

export type SubscriptionItemKey =
  | 'user_seat'
  | 'ai_copilot'
  | 'ai_employee'
  | 'ai_department'
  | 'ai_office'
  | 'client_accounts'
  | 'bookings'
  | 'pms'
  | 'reviews'
  | 'smm'
  | 'prospecting'
  | 'telephony';

export type OneOffKey =
  | 'pack_employee_dialogs'
  | 'pack_department_tasks'
  | 'pack_office_tasks'
  | 'setup_ai_department'
  | 'setup_ai_office'
  | 'implementation';

export type AiUnit = 'employee_dialog' | 'office_task' | 'copilot_request';

type L = { ru: string; en: string; tr: string; uk?: string };

export interface ItemDef {
  key: SubscriptionItemKey;
  group: 'ai' | 'module' | 'addon';
  title: L;
  /** за что считается количество */
  unit: 'item' | 'user' | 'room' | 'object';
  /** € в месяц за 1 единицу */
  monthEur: number;
  /** € в месяц за единицу при годовой оплате (если не задано — monthEur × (1 − скидка)) */
  yearMonthEur?: number;
  /** минимальная сумма позиции в месяц (PMS: 99 €) */
  minMonthEur?: number;
  /** на этих тарифах входит бесплатно */
  includedIn?: PlanCode[];
  /** количество только 0/1 */
  single?: boolean;
  maxQty: number;
  /** лимит в штуках на 1 единицу позиции */
  limit?: { unit: AiUnit; perQty: number };
  /** компоненты CRM, которые открывает позиция */
  components?: string[];
}

export interface OneOffDef {
  key: OneOffKey;
  title: L;
  eur: number;
  /** пакет лимита: сколько единиц добавляет в текущий месяц */
  pack?: { unit: AiUnit; units: number };
  /** цена зависит от тарифа (внедрение) */
  byPlan?: Record<PlanCode, number>;
}

export interface PlanPrice {
  monthEur: number;
  includedUsers: number;
  /** € в месяц за каждого пользователя сверх включённых (модель monday) */
  extraUserMonthEur: number;
  /** тариф «по запросу»: клиент не покупает сам, на сайте — «по запросу»; цена — ориентир для счёта из pl1 */
  onRequest?: boolean;
  /** ИИ-сотрудников входит в тариф */
  includedAiEmployees: number;
}

export interface PriceCatalog {
  yearlyDiscountPct: number;
  trialDays: number;
  /** сколько пользователей можно завести на пробном периоде */
  trialMaxUsers: number;
  graceDays: number;
  reminderDaysBefore: number;
  /** во сколько раз цена ИИ выше стоимости API (правило финмодели: минимум 4–5×) */
  aiMarkup: number;
  plans: Record<PlanCode, PlanPrice>;
  items: Record<SubscriptionItemKey, ItemDef>;
  oneOff: Record<OneOffKey, OneOffDef>;
}

/** Разделы отелей, которые открывает PMS (интеграции каналов/туроператоров/e-Fatura — по-прежнему по запросу). */
export const PMS_COMPONENTS = [
  'hotels',
  'hotels_reservations',
  'hotels_frontdesk',
  'hotels_pricing',
  'hotels_calendar',
  'hotels_analytics',
  'hotels_partners',
  'hotels_groups',
  'hotels_guests',
  'hotels_rack',
  'hotels_housekeeping',
  'hotels_guest_care',
  'hotels_precheckin',
  'hotels_cashier',
  'hotels_pos',
  'hotels_pay_links',
  'hotels_loyalty',
  'hotels_stock',
  'hotels_guest_register',
  'hotels_rate_plans',
  'hotels_promotions',
  'hotels_revenue',
];

export const DEFAULT_PRICE_CATALOG: PriceCatalog = {
  yearlyDiscountPct: 15,
  trialDays: 14,
  trialMaxUsers: 5,
  graceDays: 7,
  reminderDaysBefore: 3,
  aiMarkup: 4.5,
  plans: {
    standard: { monthEur: 14, includedUsers: 3, extraUserMonthEur: 7, includedAiEmployees: 1 },
    professional: { monthEur: 23, includedUsers: 5, extraUserMonthEur: 7, includedAiEmployees: 3 },
    enterprise: { monthEur: 40, includedUsers: 20, extraUserMonthEur: 5, includedAiEmployees: 5 },
    ultimate: { monthEur: 100, includedUsers: 30, extraUserMonthEur: 5, includedAiEmployees: 8, onRequest: true },
  },
  items: {
    user_seat: {
      // цена берётся из тарифа (plans[p].extraUserMonthEur) — см. itemMonthEur
      key: 'user_seat', group: 'addon', unit: 'user', monthEur: 7, maxQty: 500,
      title: { ru: 'Доп. пользователь', en: 'Extra user', tr: 'Ek kullanıcı', uk: 'Додатковий користувач' },
    },
    ai_copilot: {
      key: 'ai_copilot', group: 'ai', unit: 'user', monthEur: 6, maxQty: 500, includedIn: ['enterprise', 'ultimate'],
      limit: { unit: 'copilot_request', perQty: 300 },
      title: { ru: 'ИИ-ассистент', en: 'AI assistant', tr: 'Yapay zekâ asistanı', uk: 'ШІ-асистент' },
    },
    ai_employee: {
      key: 'ai_employee', group: 'ai', unit: 'item', monthEur: 79, maxQty: 50,
      limit: { unit: 'employee_dialog', perQty: 500 },
      title: { ru: 'ИИ-сотрудник', en: 'AI employee', tr: 'Yapay zekâ çalışanı', uk: 'ШІ-співробітник' },
    },
    ai_department: {
      key: 'ai_department', group: 'ai', unit: 'item', monthEur: 199, maxQty: 37,
      limit: { unit: 'office_task', perQty: 2000 },
      title: { ru: 'ИИ-отдел (3 агента + база знаний)', en: 'AI department (3 agents + knowledge base)', tr: 'Yapay zekâ departmanı (3 ajan + bilgi tabanı)', uk: 'ШІ-відділ (3 агенти + база знань)' },
    },
    ai_office: {
      key: 'ai_office', group: 'ai', unit: 'item', monthEur: 449, maxQty: 1, single: true,
      limit: { unit: 'office_task', perQty: 6000 },
      title: { ru: 'ИИ-офис (до 10 агентов + BI)', en: 'AI office (up to 10 agents + BI)', tr: 'Yapay zekâ ofisi (10 ajana kadar + BI)', uk: 'ШІ-офіс (до 10 агентів + BI)' },
    },
    client_accounts: {
      key: 'client_accounts', group: 'module', unit: 'item', monthEur: 29, maxQty: 1, single: true, includedIn: ['enterprise', 'ultimate'],
      components: ['client_accounts'],
      title: { ru: 'Счета клиентов', en: 'Client accounts', tr: 'Müşteri hesapları', uk: 'Рахунки клієнтів' },
    },
    bookings: {
      key: 'bookings', group: 'module', unit: 'item', monthEur: 49, maxQty: 1, single: true,
      components: ['bookings'],
      title: { ru: 'Бронирование / онлайн-запись', en: 'Bookings / online appointments', tr: 'Rezervasyon / online randevu', uk: 'Бронювання / онлайн-запис' },
    },
    pms: {
      key: 'pms', group: 'module', unit: 'room', monthEur: 3, minMonthEur: 99, maxQty: 2000,
      components: PMS_COMPONENTS,
      title: { ru: 'PMS для отеля', en: 'Hotel PMS', tr: 'Otel PMS', uk: 'PMS для готелю' },
    },
    reviews: {
      key: 'reviews', group: 'module', unit: 'object', monthEur: 39, maxQty: 100,
      components: ['hotels_reviews'],
      title: { ru: 'Отзывы и репутация', en: 'Reviews & reputation', tr: 'Yorumlar ve itibar', uk: 'Відгуки та репутація' },
    },
    smm: {
      key: 'smm', group: 'module', unit: 'item', monthEur: 29, maxQty: 1, single: true,
      components: ['marketing_smm'],
      title: { ru: 'Соцсети (контент-план + публикации)', en: 'Social media (content plan + publishing)', tr: 'Sosyal medya (içerik planı + yayın)', uk: 'Соцмережі (контент-план + публікації)' },
    },
    prospecting: {
      // поиск клиентов (md/prospecting_plan.md): квоты в месяц — PROSPECTING_QUOTA в prospecting/prospecting.constants.ts
      key: 'prospecting', group: 'module', unit: 'item', monthEur: 49, maxQty: 1, single: true,
      components: ['marketing_prospecting'],
      title: { ru: 'Поиск клиентов (база + рассылка предложений)', en: 'Prospecting (lead base + outreach)', tr: 'Müşteri bulma (veri tabanı + teklif gönderimi)', uk: 'Пошук клієнтів (база + розсилка пропозицій)' },
    },
    telephony: {
      key: 'telephony', group: 'addon', unit: 'item', monthEur: 14, maxQty: 1, single: true, includedIn: ['ultimate'],
      title: { ru: 'IP-телефония', en: 'IP telephony', tr: 'IP telefoni', uk: 'IP-телефонія' },
    },
  },
  oneOff: {
    pack_employee_dialogs: {
      key: 'pack_employee_dialogs', eur: 120, pack: { unit: 'employee_dialog', units: 1000 },
      title: { ru: 'Пакет 1 000 диалогов ИИ-сотрудников', en: '1,000 AI employee dialogs pack', tr: '1.000 yapay zekâ çalışanı diyaloğu paketi', uk: 'Пакет 1 000 діалогів ШІ-співробітників' },
    },
    pack_department_tasks: {
      key: 'pack_department_tasks', eur: 90, pack: { unit: 'office_task', units: 1000 },
      title: { ru: 'Пакет 1 000 задач ИИ-отделов', en: '1,000 AI department tasks pack', tr: '1.000 yapay zekâ departman görevi paketi', uk: 'Пакет 1 000 задач ШІ-відділів' },
    },
    pack_office_tasks: {
      key: 'pack_office_tasks', eur: 80, pack: { unit: 'office_task', units: 1000 },
      title: { ru: 'Пакет 1 000 задач ИИ-офиса', en: '1,000 AI office tasks pack', tr: '1.000 yapay zekâ ofis görevi paketi', uk: 'Пакет 1 000 задач ШІ-офісу' },
    },
    setup_ai_department: {
      key: 'setup_ai_department', eur: 390,
      title: { ru: 'Настройка ИИ-отдела', en: 'AI department setup', tr: 'Yapay zekâ departmanı kurulumu', uk: 'Налаштування ШІ-відділу' },
    },
    setup_ai_office: {
      key: 'setup_ai_office', eur: 790,
      title: { ru: 'Настройка ИИ-офиса', en: 'AI office setup', tr: 'Yapay zekâ ofisi kurulumu', uk: 'Налаштування ШІ-офісу' },
    },
    implementation: {
      key: 'implementation', eur: 150, byPlan: { standard: 150, professional: 150, enterprise: 490, ultimate: 990 },
      title: { ru: 'Внедрение CRM', en: 'CRM implementation', tr: 'CRM kurulumu', uk: 'Впровадження CRM' },
    },
  },
};

export const ITEM_KEYS = Object.keys(DEFAULT_PRICE_CATALOG.items) as SubscriptionItemKey[];
export const ONE_OFF_KEYS = Object.keys(DEFAULT_PRICE_CATALOG.oneOff) as OneOffKey[];

const num = (v: unknown, min: number, max: number): number | undefined => {
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n * 100) / 100 : undefined;
};

/**
 * Переопределения из pl1 поверх значений по умолчанию. Меняются только цены/лимиты/проценты —
 * состав позиций, ключи и компоненты задаёт код (иначе pl1 мог бы «продать» несуществующее).
 */
export function mergePriceCatalog(overrides: any): PriceCatalog {
  const base: PriceCatalog = JSON.parse(JSON.stringify(DEFAULT_PRICE_CATALOG));
  const o = overrides && typeof overrides === 'object' ? overrides : {};
  base.yearlyDiscountPct = num(o.yearlyDiscountPct, 0, 50) ?? base.yearlyDiscountPct;
  base.trialDays = num(o.trialDays, 0, 90) ?? base.trialDays;
  base.trialMaxUsers = num(o.trialMaxUsers, 1, 1000) ?? base.trialMaxUsers;
  base.graceDays = num(o.graceDays, 0, 30) ?? base.graceDays;
  base.reminderDaysBefore = num(o.reminderDaysBefore, 1, 14) ?? base.reminderDaysBefore;
  base.aiMarkup = num(o.aiMarkup, 1, 20) ?? base.aiMarkup;
  for (const p of PLAN_CODES) {
    const src = o.plans?.[p] || {};
    base.plans[p].monthEur = num(src.monthEur, 0, 100000) ?? base.plans[p].monthEur;
    base.plans[p].includedUsers = num(src.includedUsers, 1, 10000) ?? base.plans[p].includedUsers;
    base.plans[p].extraUserMonthEur = num(src.extraUserMonthEur, 0, 10000) ?? base.plans[p].extraUserMonthEur;
    base.plans[p].includedAiEmployees = num(src.includedAiEmployees, 0, 50) ?? base.plans[p].includedAiEmployees;
  }
  for (const k of ITEM_KEYS) {
    const src = o.items?.[k] || {};
    const it = base.items[k];
    it.monthEur = num(src.monthEur, 0, 100000) ?? it.monthEur;
    if (it.yearMonthEur != null || src.yearMonthEur != null) it.yearMonthEur = num(src.yearMonthEur, 0, 100000) ?? it.yearMonthEur;
    if (it.minMonthEur != null) it.minMonthEur = num(src.minMonthEur, 0, 100000) ?? it.minMonthEur;
    if (it.limit) it.limit.perQty = num(src.limitPerQty, 0, 10_000_000) ?? it.limit.perQty;
  }
  for (const k of ONE_OFF_KEYS) {
    const src = o.oneOff?.[k] || {};
    const it = base.oneOff[k];
    it.eur = num(src.eur, 0, 1_000_000) ?? it.eur;
    if (it.pack) it.pack.units = num(src.packUnits, 1, 10_000_000) ?? it.pack.units;
    if (it.byPlan) for (const p of PLAN_CODES) it.byPlan[p] = num(src.byPlan?.[p], 0, 1_000_000) ?? it.byPlan[p];
  }
  return base;
}

export function isItemIncludedInPlan(cat: PriceCatalog, key: SubscriptionItemKey, plan: string | null | undefined): boolean {
  return !!cat.items[key]?.includedIn?.includes(plan as PlanCode);
}

/** € за месяц для позиции с количеством qty (с учётом минимума и годовой цены). */
export function itemMonthEur(cat: PriceCatalog, key: SubscriptionItemKey, qty: number, period: 'month' | 'year', plan?: string | null): number {
  const it = cat.items[key];
  if (!it || qty <= 0) return 0;
  if (key === 'user_seat') {
    const m = cat.plans[(PLAN_CODES.includes(plan as PlanCode) ? plan : 'standard') as PlanCode].extraUserMonthEur;
    return Math.round(m * qty * (period === 'year' ? 1 - cat.yearlyDiscountPct / 100 : 1) * 100) / 100;
  }
  const unit = period === 'year'
    ? (it.yearMonthEur ?? it.monthEur * (1 - cat.yearlyDiscountPct / 100))
    : it.monthEur;
  const sum = unit * qty;
  const min = it.minMonthEur != null ? (period === 'year' ? it.minMonthEur * (1 - cat.yearlyDiscountPct / 100) : it.minMonthEur) : 0;
  return Math.round(Math.max(sum, min) * 100) / 100;
}

export function planMonthEur(cat: PriceCatalog, plan: PlanCode, period: 'month' | 'year'): number {
  const m = cat.plans[plan]?.monthEur ?? 0;
  return Math.round((period === 'year' ? m * (1 - cat.yearlyDiscountPct / 100) : m) * 100) / 100;
}

export function oneOffEur(cat: PriceCatalog, key: OneOffKey, plan: string | null | undefined): number {
  const it = cat.oneOff[key];
  if (!it) return 0;
  if (it.byPlan) return it.byPlan[(PLAN_CODES.includes(plan as PlanCode) ? plan : 'standard') as PlanCode] ?? it.eur;
  return it.eur;
}

export const localized = (l: L, lang?: string | null) => {
  const k = (lang || 'ru').slice(0, 2);
  return k === 'en' ? l.en : k === 'tr' ? l.tr : k === 'uk' ? l.uk || l.ru : l.ru;
};

/**
 * Правило апгрейда (финмодель): если тариф + доп. пользователи дороже или почти равны следующему тарифу,
 * который вмещает ту же команду, — подсказываем переход. Возвращает выгодный тариф или null.
 */
export function cheaperPlanFor(cat: PriceCatalog, plan: PlanCode, users: number): { plan: PlanCode; monthEur: number; currentMonthEur: number } | null {
  const cost = (p: PlanCode) => cat.plans[p].monthEur + Math.max(0, users - cat.plans[p].includedUsers) * cat.plans[p].extraUserMonthEur;
  const current = cost(plan);
  const idx = PLAN_CODES.indexOf(plan);
  for (const next of PLAN_CODES.slice(idx + 1)) {
    if (cat.plans[next].onRequest) continue;
    if (cost(next) <= current * 1.05) return { plan: next, monthEur: cost(next), currentMonthEur: current };
  }
  return null;
}

/**
 * Действующий прайс в памяти процесса — для синхронных проверок (лимит мест, включённые ИИ-сотрудники).
 * Обновляет BillingPricingService при старте, при сохранении в pl1 и раз в 5 минут.
 */
let currentCatalogValue: PriceCatalog = mergePriceCatalog({});
export function currentCatalog(): PriceCatalog {
  return currentCatalogValue;
}
export function setCurrentCatalog(c: PriceCatalog) {
  currentCatalogValue = c;
}
