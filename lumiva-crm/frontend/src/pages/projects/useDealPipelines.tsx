// src/pages/projects/useDealPipelines.tsx — воронки сделок: список (общий кэш), выбранная воронка на доске/в таблице
// (?pipeline=main|<id>, запоминается в браузере) и переключатель над видом.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { fetchDealPipelines, type DealPipeline } from '../../api/dealPipelines';
import { getSession } from '../../auth/session';
import './dealPipelines.css';

const cache = new Map<string, DealPipeline[]>();
const listeners = new Set<(l: DealPipeline[]) => void>();
const tenantKey = () => getSession()?.tenantId ?? 'current';
const MAIN: DealPipeline = { id: null, name: null, statusKind: 'deal', order: -1, dealsCount: 0 };

/** Перечитать после изменений в Настройках — открытые страницы обновятся. */
export async function refreshDealPipelines(): Promise<DealPipeline[]> {
  const list = await fetchDealPipelines();
  cache.set(tenantKey(), list);
  listeners.forEach((fn) => fn(list));
  return list;
}

export function useDealPipelines(enabled = true) {
  const { t } = useTranslation();
  const [list, setList] = useState<DealPipeline[]>(cache.get(tenantKey()) ?? [MAIN]);
  useEffect(() => {
    if (!enabled) return;
    const on = (l: DealPipeline[]) => setList(l);
    listeners.add(on);
    if (!cache.has(tenantKey())) void refreshDealPipelines().catch(() => undefined);
    return () => {
      listeners.delete(on);
    };
  }, [enabled]);
  const nameOf = useCallback((p: DealPipeline | null | undefined) => (p?.name ? p.name : t('crm.deals.pipelines.main')), [t]);
  const byId = useCallback((id: string | null | undefined) => list.find((p) => (p.id ?? null) === (id ?? null)) ?? MAIN, [list]);
  return { pipelines: list, nameOf, byId, statusKindOf: (id: string | null | undefined) => byId(id).statusKind };
}

const LS_KEY = () => `lumiva.dealPipeline.${tenantKey()}`;

/** Выбранная воронка на доске/в таблице сделок. param — для API (?pipeline=main|id). */
export function useDealPipelineSelection(isDeal: boolean) {
  const { pipelines, nameOf, byId } = useDealPipelines(isDeal);
  const [sp, setSp] = useSearchParams();
  const fromUrl = sp.get('pipeline');
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(LS_KEY());
  } catch {
    /* ignore */
  }
  const raw = fromUrl || stored || 'main';
  const exists = raw === 'main' || pipelines.some((p) => p.id === raw);
  const param = exists ? raw : 'main';
  const current = byId(param === 'main' ? null : param);
  const select = useCallback(
    (id: string | null) => {
      const v = id ?? 'main';
      try {
        localStorage.setItem(LS_KEY(), v);
      } catch {
        /* ignore */
      }
      const next = new URLSearchParams(sp);
      if (v === 'main') next.delete('pipeline');
      else next.set('pipeline', v);
      setSp(next, { replace: true });
    },
    [sp, setSp],
  );
  return useMemo(
    () => ({ pipelines, current, param, statusKind: current.statusKind, select, nameOf, multiple: pipelines.length > 1 }),
    [pipelines, current, param, select, nameOf],
  );
}

/** Переключатель воронок над доской/таблицей (показывается, только если воронок больше одной). */
export const DealPipelineTabs: React.FC<{ sel: ReturnType<typeof useDealPipelineSelection> }> = ({ sel }) => {
  const { t } = useTranslation();
  if (!sel.multiple) return null;
  return (
    <div className="dp-tabs" role="tablist" aria-label={t('crm.deals.pipelines.switch')}>
      {sel.pipelines.map((p) => {
        const on = (p.id ?? 'main') === sel.param;
        return (
          <button key={p.id ?? 'main'} type="button" role="tab" aria-selected={on} className={`dp-tab${on ? ' on' : ''}`} onClick={() => sel.select(p.id)}>
            {sel.nameOf(p)}
            <span className="dp-n">{p.dealsCount}</span>
          </button>
        );
      })}
    </div>
  );
};
