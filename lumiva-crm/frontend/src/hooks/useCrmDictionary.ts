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

const FALLBACK: Record<CrmDictionary, CrmDictionaryItem[]> = { lead_status: BUILT_IN_LEAD_STATUSES, lead_lost_reason: [] };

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

/** Причины проигрыша компании: название по ключу. */
export function useLostReasons() {
  const { items, loaded } = useCrmDictionary('lead_lost_reason');
  return useMemo(() => {
    const byKey = new Map(items.map((i) => [i.key, i]));
    return { all: items, visible: items.filter((i) => !i.hidden), loaded, label: (key?: string | null) => (key ? byKey.get(key)?.label || key : '') };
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
