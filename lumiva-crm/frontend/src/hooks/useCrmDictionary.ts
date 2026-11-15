// src/hooks/useCrmDictionary.ts — справочники компании с общим кэшем (одна загрузка на вкладку браузера).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  DEFAULT_CRM_RULES,
  fetchCrmDictionary,
  fetchCrmRules,
  type CrmDictionary,
  type CrmDictionaryItem,
  type CrmRules,
} from '../api/crmDictionaries';
import { getSession } from '../auth/session';
import i18n from '../i18n';

/** Встроенные статусы лидов — пока справочник не загрузился (и на случай ошибки сети). */
const BUILT_IN_LEAD_STATUSES: CrmDictionaryItem[] = [
  { key: 'new', color: '#3b82f6', outcome: null },
  { key: 'in_progress', color: '#22c55e', outcome: null },
  { key: 'waiting', color: '#f59e0b', outcome: null },
  { key: 'won', color: '#10b981', outcome: 'won' as const },
  { key: 'lost', color: '#ef4444', outcome: 'lost' as const },
].map((s, i) => ({ ...s, id: `builtin-${s.key}`, dictionary: 'lead_status' as const, label: null, order: i, isBuiltIn: true, hidden: false }));

/** Статусы продаж — фиксированный набор (как SaleStatus на бэкенде); компания меняет название/цвет/порядок/видимость. */
export const BUILT_IN_SALE_STATUSES: CrmDictionaryItem[] = [
  { key: 'new', color: '#3b82f6', outcome: null },
  { key: 'pending', color: '#f59e0b', outcome: null },
  { key: 'confirmed', color: '#10b981', outcome: 'won' as const },
  { key: 'cancelled', color: '#94a3b8', outcome: 'lost' as const },
  { key: 'refunded', color: '#ef4444', outcome: 'lost' as const },
  { key: 'other', color: '#a78bfa', outcome: null },
].map((s, i) => ({ ...s, id: `builtin-sale-${s.key}`, dictionary: 'sale_status' as const, label: null, order: i, isBuiltIn: true, hidden: false }));

/** Приоритеты задач: ключ = значение в задачах ('Высокий'/'Обычный'/'Низкий'); компания меняет название, цвет, порядок. */
export const BUILT_IN_TASK_PRIORITIES: CrmDictionaryItem[] = [
  { key: 'Высокий', color: '#ef4444' },
  { key: 'Обычный', color: '#94a3b8' },
  { key: 'Низкий', color: '#3b82f6' },
].map((s, i) => ({ ...s, id: `builtin-tp-${i}`, dictionary: 'task_priority' as const, label: null, order: i, isBuiltIn: true, hidden: false, outcome: null }));

const FALLBACK: Record<CrmDictionary, CrmDictionaryItem[]> = {
  lead_status: BUILT_IN_LEAD_STATUSES,
  lead_lost_reason: [],
  sale_status: BUILT_IN_SALE_STATUSES,
  lead_tag: [],
  lead_source: [],
  task_priority: BUILT_IN_TASK_PRIORITIES,
  task_type: [],
};

const tenantKey = () => getSession()?.tenantId ?? 'current';
const cache = new Map<string, CrmDictionaryItem[]>();
const inflight = new Map<string, Promise<CrmDictionaryItem[]>>();
const listeners = new Map<string, Set<(items: CrmDictionaryItem[]) => void>>();

function load(dict: CrmDictionary, force = false): Promise<CrmDictionaryItem[]> {
  const ck = `${tenantKey()}:${dict}`;
  if (!force && cache.has(ck)) return Promise.resolve(cache.get(ck)!);
  let req = !force ? inflight.get(ck) : undefined;
  if (!req) {
    req = fetchCrmDictionary(dict)
      .then((items) => {
        const sorted = [...items].sort((a, b) => a.order - b.order);
        cache.set(ck, sorted);
        listeners.get(ck)?.forEach((fn) => fn(sorted));
        return sorted;
      })
      .finally(() => inflight.delete(ck));
    inflight.set(ck, req);
  }
  return req;
}

/** Перечитать справочник после изменения в Настройках — открытые канбан/списки сразу обновятся. */
export const refreshCrmDictionary = (dict: CrmDictionary) => load(dict, true);
/** Загрузить справочник, если ещё не загружен (для функций вне компонентов). */
export const ensureCrmDictionary = (dict: CrmDictionary) => load(dict);

export function useCrmDictionary(dict: CrmDictionary): { items: CrmDictionaryItem[]; loaded: boolean; reload: () => Promise<CrmDictionaryItem[]> } {
  const ck = `${tenantKey()}:${dict}`;
  const [items, setItems] = useState<CrmDictionaryItem[]>(cache.get(ck) ?? FALLBACK[dict]);
  const [loaded, setLoaded] = useState(cache.has(ck));
  useEffect(() => {
    let alive = true;
    const on = (next: CrmDictionaryItem[]) => alive && setItems(next);
    if (!listeners.has(ck)) listeners.set(ck, new Set());
    listeners.get(ck)!.add(on);
    load(dict)
      .then((next) => {
        if (!alive) return;
        setItems(next);
        setLoaded(true);
      })
      .catch(() => alive && setLoaded(true));
    return () => {
      alive = false;
      listeners.get(ck)?.delete(on);
    };
  }, [ck, dict]);
  const reload = useCallback(() => load(dict, true), [dict]);
  return { items, loaded, reload };
}

const builtInI18nKey = (key: string) => (key === 'in_progress' ? 'inProgress' : key);

export interface LeadStatusesApi {
  /** Все статусы компании по порядку (включая скрытые). */
  all: CrmDictionaryItem[];
  /** То, что предлагается в выборе и колонках канбана (без скрытых). */
  visible: CrmDictionaryItem[];
  loaded: boolean;
  label: (key: string | null | undefined) => string;
  color: (key: string | null | undefined) => string;
  outcome: (key: string | null | undefined) => 'won' | 'lost' | null;
  isWon: (key: string | null | undefined) => boolean;
  isLost: (key: string | null | undefined) => boolean;
  isClosed: (key: string | null | undefined) => boolean;
  /** Для выбора статуса у конкретного лида: видимые + его текущий, даже если тот скрыт. */
  optionsFor: (current?: string | null) => CrmDictionaryItem[];
}

function buildLeadStatusesApi(items: CrmDictionaryItem[], loaded: boolean, t: (k: string, o?: any) => string): LeadStatusesApi {
  const byKey = new Map(items.map((i) => [i.key, i]));
  const label = (key: string | null | undefined) => {
    const k = key || 'new';
    const it = byKey.get(k);
    if (it?.label) return it.label;
    if (it?.isBuiltIn || BUILT_IN_LEAD_STATUSES.some((b) => b.key === k)) {
      return t(`crm.leads.statusValues.${builtInI18nKey(k)}`, { defaultValue: k }) as string;
    }
    return k;
  };
  const outcome = (key: string | null | undefined) => {
    if (!key) return null;
    if (key === 'won') return 'won' as const;
    if (key === 'lost') return 'lost' as const;
    return byKey.get(key)?.outcome ?? null;
  };
  const visible = items.filter((i) => !i.hidden);
  return {
    all: items,
    visible,
    loaded,
    label,
    color: (key) => byKey.get(key || 'new')?.color || '#777777',
    outcome,
    isWon: (key) => outcome(key) === 'won',
    isLost: (key) => outcome(key) === 'lost',
    isClosed: (key) => outcome(key) !== null,
    optionsFor: (current) => {
      if (!current || visible.some((v) => v.key === current)) return visible;
      const cur = byKey.get(current);
      return cur ? [...visible, cur].sort((a, b) => a.order - b.order) : visible;
    },
  };
}

/** Статусы лидов компании: название, цвет и смысл (выигрыш/проигрыш) — по настройкам компании. */
export function useLeadStatuses(): LeadStatusesApi {
  const { t } = useTranslation();
  const { items, loaded } = useCrmDictionary('lead_status');
  return useMemo(() => buildLeadStatusesApi(items, loaded, t as any), [items, loaded, t]);
}

/**
 * Тот же API без хука — для вспомогательных функций вне компонентов (аналитика). Компонент
 * при этом должен сам вызывать useLeadStatuses(), чтобы перерисоваться, когда справочник загрузится.
 */
export function leadStatusesSnapshot(): LeadStatusesApi {
  const ck = `${tenantKey()}:lead_status`;
  const items = cache.get(ck);
  return buildLeadStatusesApi(items ?? BUILT_IN_LEAD_STATUSES, !!items, i18n.t.bind(i18n) as any);
}

export interface SaleStatusesApi {
  all: CrmDictionaryItem[];
  visible: CrmDictionaryItem[];
  loaded: boolean;
  label: (key: string | null | undefined) => string;
  color: (key: string | null | undefined) => string;
  /** Выбор статуса у конкретной продажи: видимые + её текущий, даже если тот скрыт. */
  optionsFor: (current?: string | null) => CrmDictionaryItem[];
  /** Цвет изменён компанией (иначе оставляем штатное оформление плашки). */
  customColor: (key: string | null | undefined) => string | null;
}

function buildSaleStatusesApi(items: CrmDictionaryItem[], loaded: boolean, t: (k: string, o?: any) => string): SaleStatusesApi {
  const byKey = new Map(items.map((i) => [i.key, i]));
  const defColor = new Map(BUILT_IN_SALE_STATUSES.map((b) => [b.key, b.color]));
  // неизвестные коды (WooCommerce и т.п.) показываются как «Другое»
  const norm = (key: string | null | undefined) => {
    const k = (key || '').trim() || 'other';
    return defColor.has(k) ? k : 'other';
  };
  const visible = items.filter((i) => !i.hidden);
  return {
    all: items,
    visible,
    loaded,
    label: (key) => {
      const k = norm(key);
      return byKey.get(k)?.label || (t(`crm.sales.status.${k}`, { defaultValue: k }) as string);
    },
    color: (key) => byKey.get(norm(key))?.color || defColor.get(norm(key)) || '#777777',
    customColor: (key) => {
      const k = norm(key);
      const c = byKey.get(k)?.color;
      return c && c.toLowerCase() !== (defColor.get(k) || '').toLowerCase() ? c : null;
    },
    optionsFor: (current) => {
      if (!current || visible.some((v) => v.key === current)) return visible;
      const cur = byKey.get(current);
      return cur ? [...visible, cur].sort((a, b) => a.order - b.order) : visible;
    },
  };
}

/** Статусы продаж: названия, цвета и порядок — по настройкам компании. */
export function useSaleStatuses(): SaleStatusesApi {
  const { t } = useTranslation();
  const { items, loaded } = useCrmDictionary('sale_status');
  return useMemo(() => buildSaleStatusesApi(items, loaded, t as any), [items, loaded, t]);
}

/** Без хука — для функций вне компонентов (компонент сам вызывает useSaleStatuses, чтобы перерисоваться). */
export function saleStatusesSnapshot(): SaleStatusesApi {
  const items = cache.get(`${tenantKey()}:sale_status`);
  return buildSaleStatusesApi(items ?? BUILT_IN_SALE_STATUSES, !!items, i18n.t.bind(i18n) as any);
}

/** Метки лидов компании: название и цвет по ключу; скрытые не предлагаются, но у лидов видны. */
export function useLeadTags() {
  const { items, loaded } = useCrmDictionary('lead_tag');
  return useMemo(() => {
    const byKey = new Map(items.map((i) => [i.key, i]));
    return {
      all: items,
      visible: items.filter((i) => !i.hidden),
      loaded,
      has: (key: string) => byKey.has(key),
      label: (key: string) => byKey.get(key)?.label || key,
      color: (key: string) => byKey.get(key)?.color || '#777777',
      /** Только известные ключи, в порядке справочника. */
      sort: (keys: string[] | null | undefined) =>
        (keys || []).filter((k) => byKey.has(k)).sort((a, b) => byKey.get(a)!.order - byKey.get(b)!.order),
    };
  }, [items, loaded]);
}

/** Причины проигрыша компании: название по ключу. */
export function useLostReasons() {
  const { items, loaded } = useCrmDictionary('lead_lost_reason');
  return useMemo(() => {
    const byKey = new Map(items.map((i) => [i.key, i]));
    return { all: items, visible: items.filter((i) => !i.hidden), loaded, label: (key?: string | null) => (key ? byKey.get(key)?.label || key : '') };
  }, [items, loaded]);
}

/**
 * Источники лидов. В leads.source лежит как ключ справочника, так и старое свободное значение
 * ('web', 'online-chat'…): встроенный источник знает свои варианты написания (aliases), остальное — «Другое»
 * (тогда показываем исходное значение как есть).
 */
export interface LeadSourcesApi {
  all: CrmDictionaryItem[];
  visible: CrmDictionaryItem[];
  loaded: boolean;
  keyOf: (raw: string | null | undefined) => string;
  label: (raw: string | null | undefined) => string;
  /** Название источника по ключу справочника (для настроек и правил). */
  labelOfKey: (key: string) => string;
  color: (raw: string | null | undefined) => string;
  /** Выбор у конкретного лида: видимые + его текущий, даже если тот скрыт. */
  optionsFor: (raw: string | null | undefined) => CrmDictionaryItem[];
}

const normSource = (v: string) => v.trim().toLowerCase().replace(/\s+/g, '_');

function buildLeadSourcesApi(items: CrmDictionaryItem[], loaded: boolean, t: (k: string, o?: any) => string): LeadSourcesApi {
  const byKey = new Map(items.map((i) => [i.key, i]));
  const alias = new Map<string, string>();
  for (const i of items) {
    if (!i.isBuiltIn) continue;
    alias.set(i.key, i.key);
    (i.aliases || []).forEach((a) => alias.set(normSource(a), i.key));
  }
  const keyOf = (raw: string | null | undefined) => {
    const v = String(raw ?? '').trim();
    if (!v) return 'manual';
    const it = byKey.get(v);
    if (it && !it.isBuiltIn) return v;
    return alias.get(normSource(v)) ?? (loaded || items.length ? 'other' : v);
  };
  const labelOfKey = (key: string) => {
    const it = byKey.get(key);
    if (it?.label) return it.label;
    return t(`crm.leads.sources.${key}`, { defaultValue: key }) as string;
  };
  const visible = items.filter((i) => !i.hidden);
  return {
    all: items,
    visible,
    loaded,
    keyOf,
    labelOfKey,
    label: (raw) => {
      const k = keyOf(raw);
      const v = String(raw ?? '').trim();
      if (k === 'other' && v && normSource(v) !== 'other') return v;
      return labelOfKey(k);
    },
    color: (raw) => byKey.get(keyOf(raw))?.color || '#a1a1aa',
    optionsFor: (raw) => {
      const k = keyOf(raw);
      if (visible.some((v) => v.key === k)) return visible;
      const cur = byKey.get(k);
      return cur ? [...visible, cur].sort((a, b) => a.order - b.order) : visible;
    },
  };
}

/** Без хука — для функций вне компонентов (аналитика); компонент сам вызывает useLeadSources(), чтобы перерисоваться. */
export function leadSourcesSnapshot(): LeadSourcesApi {
  const items = cache.get(`${tenantKey()}:lead_source`);
  return buildLeadSourcesApi(items ?? [], !!items, i18n.t.bind(i18n) as any);
}

export function useLeadSources(): LeadSourcesApi {
  const { t } = useTranslation();
  const { items, loaded } = useCrmDictionary('lead_source');
  return useMemo(() => buildLeadSourcesApi(items, loaded, t as any), [items, loaded, t]);
}

const TASK_PRIORITY_I18N: Record<string, string> = { Высокий: 'high', Обычный: 'normal', Низкий: 'low' };

/** Приоритеты задач компании: название, цвет и порядок; выбор у задачи — видимые + её текущий. */
export function useTaskPriorities() {
  const { t } = useTranslation();
  const { items, loaded } = useCrmDictionary('task_priority');
  return useMemo(() => {
    const byKey = new Map(items.map((i) => [i.key, i]));
    const visible = items.filter((i) => !i.hidden);
    const label = (key: string | null | undefined) => {
      const k = key || 'Обычный';
      const it = byKey.get(k);
      if (it?.label) return it.label;
      return TASK_PRIORITY_I18N[k] ? (t(`crm.projects.detail.tasks.priority.${TASK_PRIORITY_I18N[k]}`) as string) : k;
    };
    return {
      all: items,
      visible,
      loaded,
      label,
      color: (key: string | null | undefined) => byKey.get(key || 'Обычный')?.color || '#94a3b8',
      optionsFor: (current?: string | null) => {
        if (!current || visible.some((v) => v.key === current)) return visible;
        const cur = byKey.get(current);
        return cur ? [...visible, cur].sort((a, b) => a.order - b.order) : visible;
      },
    };
  }, [items, loaded, t]);
}

/** Типы задач компании (свои значения): название и цвет по ключу; неизвестный ключ — не показывается. */
export function useTaskTypes() {
  const { items, loaded } = useCrmDictionary('task_type');
  return useMemo(() => {
    const byKey = new Map(items.map((i) => [i.key, i]));
    const visible = items.filter((i) => !i.hidden);
    return {
      all: items,
      visible,
      loaded,
      has: (key: string | null | undefined) => !!key && byKey.has(key),
      label: (key: string | null | undefined) => (key ? byKey.get(key)?.label || '' : ''),
      color: (key: string | null | undefined) => (key ? byKey.get(key)?.color : null) || '#94a3b8',
      optionsFor: (current?: string | null) => {
        if (!current || visible.some((v) => v.key === current)) return visible;
        const cur = byKey.get(current);
        return cur ? [...visible, cur] : visible;
      },
    };
  }, [items, loaded]);
}

/* ===== правила ===== */

let rulesCache: { tenant: string; rules: CrmRules } | null = null;
const rulesListeners = new Set<(r: CrmRules) => void>();

export function setCrmRulesCache(rules: CrmRules) {
  rulesCache = { tenant: tenantKey(), rules };
  rulesListeners.forEach((fn) => fn(rules));
}

export function useCrmRules(): CrmRules {
  const fresh = rulesCache && rulesCache.tenant === tenantKey() ? rulesCache.rules : null;
  const [rules, setRules] = useState<CrmRules>(fresh ?? DEFAULT_CRM_RULES);
  useEffect(() => {
    let alive = true;
    const on = (r: CrmRules) => alive && setRules(r);
    rulesListeners.add(on);
    if (!fresh) {
      fetchCrmRules()
        .then((r) => {
          rulesCache = { tenant: tenantKey(), rules: r };
          if (alive) setRules(r);
        })
        .catch(() => undefined);
    }
    return () => {
      alive = false;
      rulesListeners.delete(on);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return rules;
}
