// src/pages/marketing/CampaignsTableSection.tsx
// «Список кампаний» на странице «Кампании»: фильтры, сортировка и постраничный вывод на сервере
// (GET /marketing/campaigns-table) — в браузер приходит одна страница, а не тысячи строк GA4.
import React, { useEffect, useMemo, useState } from 'react';
import type { TFunction } from 'i18next';
import {
  fetchCampaignsTable,
  type CampaignsTableResponse,
  type CampaignsTableRow,
  type CampaignsTableSort,
} from '../../api/marketing';
import { marketingDataSourceLabel } from '../../utils/marketingDataSourceLabel';
import { formatMarketingChannelDimension } from '../../utils/marketingChannelDisplay';
import {
  marketingCard,
  marketingChipActive,
  marketingChipInactive,
  marketingFilterBar,
  marketingMetaLine,
  marketingSectionSub,
  marketingSectionTitle,
  marketingSelect,
  marketingTableWrap,
  marketingTd,
  marketingTh,
  marketingThead,
  marketingTr,
} from './marketingPageChrome';

type Props = {
  t: TFunction;
  from?: string;
  to?: string;
  dataSource?: string;
  dataSourceLabels?: Record<string, string>;
  formatNumber: (n: number) => string;
  /** Сумма в валюте строки → строка с учётом режима валюты страницы. */
  fmtMoney: (amount: number, currency?: string | null) => string;
};

type Col = { id: CampaignsTableSort | 'source'; label: string; num?: boolean; sortable?: boolean };

const PAGE_SIZES = [25, 50, 100];

export const CampaignsTableSection: React.FC<Props> = ({ t, from, to, dataSource, dataSourceLabels, formatNumber, fmtMoney }) => {
  const k = (key: string, o?: Record<string, unknown>) => t(`crm.marketingCampaigns.list.${key}`, o) as string;
  const [qInput, setQInput] = useState('');
  const [q, setQ] = useState('');
  const [source, setSource] = useState('');
  const [medium, setMedium] = useState('');
  const [onlySpend, setOnlySpend] = useState(false);
  const [group, setGroup] = useState<'campaign' | 'full'>('campaign');
  const [sort, setSort] = useState<CampaignsTableSort>('cost');
  const [dir, setDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [data, setData] = useState<CampaignsTableResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // поиск — с небольшой задержкой, чтобы не дёргать сервер на каждую букву
  useEffect(() => {
    const id = window.setTimeout(() => setQ(qInput.trim()), 300);
    return () => window.clearTimeout(id);
  }, [qInput]);

  // любой фильтр — с первой страницы
  useEffect(() => {
    setPage(1);
  }, [q, source, medium, onlySpend, group, sort, dir, pageSize, from, to, dataSource]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    fetchCampaignsTable({ from, to, dataSource, q, source, medium, onlySpend, group, sort, dir, page, pageSize })
      .then((r) => alive && setData(r))
      .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : k('loadError')))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to, dataSource, q, source, medium, onlySpend, group, sort, dir, page, pageSize]);

  const cols: Col[] = useMemo(
    () => [
      { id: 'campaign', label: k('col.campaign'), sortable: true },
      { id: 'source', label: k('col.sourceMedium') },
      { id: 'impressions', label: k('col.impressions'), num: true, sortable: true },
      { id: 'clicks', label: k('col.clicks'), num: true, sortable: true },
      { id: 'sessions', label: k('col.sessions'), num: true, sortable: true },
      { id: 'conversions', label: k('col.conversions'), num: true, sortable: true },
      { id: 'cost', label: k('col.cost'), num: true, sortable: true },
      { id: 'value', label: k('col.value'), num: true, sortable: true },
      { id: 'roas', label: k('col.roas'), num: true, sortable: true },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t],
  );

  const toggleSort = (id: CampaignsTableSort) => {
    if (sort === id) setDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    else {
      setSort(id);
      setDir(id === 'campaign' ? 'asc' : 'desc');
    }
  };

  const resetFilters = () => {
    setQInput('');
    setSource('');
    setMedium('');
    setOnlySpend(false);
  };
  const hasFilters = !!(qInput || source || medium || onlySpend);

  const cell = (r: CampaignsTableRow, id: Col['id']) => {
    switch (id) {
      case 'campaign':
        return (
          <td key={id} className={`${marketingTd} max-w-[320px]`}>
            <div className="truncate font-medium" title={formatMarketingChannelDimension(t, r.campaign, 'campaign')}>
              {formatMarketingChannelDimension(t, r.campaign, 'campaign')}
            </div>
            <div className="truncate text-[10.5px] text-[#888]">
              {r.dataSource ? marketingDataSourceLabel(t, r.dataSource, dataSourceLabels) : k('noDataSource')}
            </div>
          </td>
        );
      case 'source':
        return (
          <td key={id} className={`${marketingTd} max-w-[220px]`}>
            <span className="truncate block">
              {formatMarketingChannelDimension(t, r.source, 'source')} / {formatMarketingChannelDimension(t, r.medium, 'medium')}
            </span>
            {group === 'campaign' && r.sourcesCount > 1 ? (
              <span className="text-[10.5px] text-[#888]">{k('moreSources', { count: r.sourcesCount - 1 })}</span>
            ) : null}
          </td>
        );
      case 'impressions':
      case 'clicks':
      case 'sessions':
        return (
          <td key={id} className={`${marketingTd} text-right tabular-nums`}>
            {r[id] ? formatNumber(r[id]) : '—'}
          </td>
        );
      case 'conversions': {
        const v = (r.conversions || 0) + (r.leads || 0);
        return (
          <td key={id} className={`${marketingTd} text-right tabular-nums`}>
            {v ? formatNumber(v) : '—'}
          </td>
        );
      }
      case 'cost':
        return (
          <td key={id} className={`${marketingTd} text-right tabular-nums`}>
            {r.cost ? fmtMoney(r.cost, r.currency) : '—'}
          </td>
        );
      case 'value':
        return (
          <td key={id} className={`${marketingTd} text-right tabular-nums font-medium`}>
            {r.value ? fmtMoney(r.value, r.currency) : '—'}
          </td>
        );
      case 'roas':
        return (
          <td key={id} className={`${marketingTd} text-right tabular-nums`}>
            {r.roas != null ? r.roas.toFixed(2) : '—'}
          </td>
        );
      default:
        return null;
    }
  };

  const total = data?.total ?? 0;
  const pages = data?.pages ?? 1;
  const firstRow = total ? (page - 1) * pageSize + 1 : 0;
  const lastRow = Math.min(page * pageSize, total);

  return (
    <section data-tour="campaigns-table" className={marketingCard}>
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2 mb-4">
        <div>
          <div className={marketingSectionTitle}>{t('crm.marketingCampaigns.table.title')}</div>
          <div className={marketingSectionSub}>{k('subtitle')}</div>
        </div>
        <div className={marketingMetaLine}>{k('found', { count: total })}</div>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input
          className="h-[30px] w-full sm:w-[260px] rounded-full border border-[#222222]/12 bg-white px-3 text-[12px] text-[#222] outline-none focus:border-[#222]"
          value={qInput}
          onChange={(e) => setQInput(e.target.value)}
          placeholder={k('search')}
          aria-label={k('search')}
        />
        <select className={marketingSelect} value={source} onChange={(e) => setSource(e.target.value)} aria-label={k('source')}>
          <option value="">{k('sourceAll')}</option>
          {(data?.facets.sources ?? []).concat(source && !data?.facets.sources.includes(source) ? [source] : []).map((s) => (
            <option key={s} value={s}>
              {formatMarketingChannelDimension(t, s, 'source')}
            </option>
          ))}
        </select>
        <select className={marketingSelect} value={medium} onChange={(e) => setMedium(e.target.value)} aria-label={k('medium')}>
          <option value="">{k('mediumAll')}</option>
          {(data?.facets.mediums ?? []).concat(medium && !data?.facets.mediums.includes(medium) ? [medium] : []).map((m) => (
            <option key={m} value={m}>
              {formatMarketingChannelDimension(t, m, 'medium')}
            </option>
          ))}
        </select>
        <label className="inline-flex items-center gap-2 text-[12px] text-[#555]">
          <input type="checkbox" checked={onlySpend} onChange={(e) => setOnlySpend(e.target.checked)} />
          {k('onlySpend')}
        </label>
        <div className={`${marketingFilterBar} ml-auto`} role="tablist" aria-label={k('groupLabel')}>
          {(['campaign', 'full'] as const).map((g) => (
            <button
              key={g}
              type="button"
              role="tab"
              aria-selected={group === g}
              className={group === g ? marketingChipActive : marketingChipInactive}
              onClick={() => setGroup(g)}
            >
              {k(`group.${g}`)}
            </button>
          ))}
        </div>
        {hasFilters ? (
          <button type="button" className="text-[11.5px] text-[#555] underline underline-offset-2" onClick={resetFilters}>
            {k('reset')}
          </button>
        ) : null}
      </div>

      {error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-800">{error}</div>
      ) : (
        <div className={`${marketingTableWrap} overflow-x-auto min-w-0 relative`}>
          <table className="w-full min-w-[960px] text-left" style={{ opacity: loading && data ? 0.55 : 1, transition: 'opacity .15s' }}>
            <thead className={marketingThead}>
              <tr>
                {cols.map((c) => {
                  const active = c.sortable && sort === c.id;
                  return (
                    <th key={c.id} className={`${marketingTh} ${c.num ? 'text-right' : ''}`} aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                      {c.sortable ? (
                        <button
                          type="button"
                          className={`inline-flex items-center gap-1 uppercase tracking-[0.1em] ${active ? 'text-[#222]' : ''}`}
                          onClick={() => toggleSort(c.id as CampaignsTableSort)}
                        >
                          {c.label}
                          <span aria-hidden className={active ? '' : 'opacity-30'}>
                            {active && dir === 'asc' ? '↑' : '↓'}
                          </span>
                        </button>
                      ) : (
                        c.label
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {(data?.rows ?? []).map((r, i) => (
                <tr key={`${r.dataSource}|${r.campaign}|${r.source}|${r.medium}|${i}`} className={marketingTr}>
                  {cols.map((c) => cell(r, c.id))}
                </tr>
              ))}
              {!loading && data && data.rows.length === 0 ? (
                <tr>
                  <td colSpan={cols.length} className={`${marketingTd} text-center text-[#888] py-8`}>
                    {hasFilters ? k('emptyFiltered') : k('empty')}
                  </td>
                </tr>
              ) : null}
              {loading && !data ? (
                <tr>
                  <td colSpan={cols.length} className={`${marketingTd} text-center text-[#888] py-8`}>
                    …
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#555]">
        <span className="tabular-nums">{total ? k('range', { from: formatNumber(firstRow), to: formatNumber(lastRow), total: formatNumber(total) }) : ''}</span>
        <div className="flex items-center gap-2">
          <select className={marketingSelect} value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))} aria-label={k('pageSize')}>
            {PAGE_SIZES.map((n) => (
              <option key={n} value={n}>
                {k('perPage', { count: n })}
              </option>
            ))}
          </select>
          <button type="button" className="btn-secondary" disabled={page <= 1 || loading} onClick={() => setPage((p) => Math.max(1, p - 1))}>
            ←
          </button>
          <span className="tabular-nums">{k('page', { page, pages })}</span>
          <button type="button" className="btn-secondary" disabled={page >= pages || loading} onClick={() => setPage((p) => Math.min(pages, p + 1))}>
            →
          </button>
        </div>
      </div>
    </section>
  );
};
