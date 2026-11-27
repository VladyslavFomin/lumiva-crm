/**
 * Аналитика (Claude Design marketing-smm-aura.html → Analytics): KPI к прошлому периоду, «Динамика» (охват /
 * вовлечённость / подписчики, пунктир — прошлый период), «Лучшее время» (тепловая карта ER по дню недели × 2 часа),
 * «Лучшие посты». Сверх макета: A/B-тесты (когда есть) и статистика профилей Meta/VK (прежняя SMM-страница).
 */
import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { contentApi, type Analytics, type Network } from '../../api/content';
import { SmmPage } from '../marketing/SmmPage';
import { localeOf } from './smmShared';
import { Count, Ic, kf, Net, Seg, sx, Thumb } from './smmAura';

type MetricKey = 'reach' | 'eng' | 'fol';
const engOf = (m: Record<string, number> | null | undefined) => ['likes', 'comments', 'shares', 'saved'].reduce((s, k) => s + Number(m?.[k] || 0), 0);
const pct = (a: number, b: number) => (b ? ((a - b) / Math.abs(b)) * 100 : null);

export function SmmAnalyticsTab({ onOpen }: { onOpen: (postId: string) => void }) {
  const { t, i18n } = useTranslation();
  const a = (key: string, o?: Record<string, unknown>) => t(`crm.smm2.aura.${key}`, o) as string;
  const k = (key: string, o?: Record<string, unknown>) => t(`crm.smm2.analytics.${key}`, o) as string;
  const locale = localeOf(i18n.language);
  const [days, setDays] = useState(30);
  const [m, setM] = useState<MetricKey>('reach');
  const [data, setData] = useState<Analytics | null>(null);
  const [profiles, setProfiles] = useState(false);
  useEffect(() => {
    setData(null);
    contentApi
      .analytics(days)
      .then(setData)
      .catch(() => setData({ days, totals: { posts: 0, measured: 0, reach: 0, likes: 0, comments: 0, shares: 0, saved: 0 }, byNetwork: {}, bestTimes: {}, abTests: [], top: [], posts: [] }));
  }, [days]);

  const tot = data?.totals;
  const prev = data?.prevTotals;
  const eng = tot ? tot.likes + tot.comments + tot.shares + tot.saved : 0;
  const peng = prev ? prev.likes + prev.comments + prev.shares + prev.saved : 0;
  const er = tot?.reach ? (eng / tot.reach) * 100 : null;
  const per = prev?.reach ? (peng / prev.reach) * 100 : null;
  const measured = !!tot?.measured;
  const fol = data?.followers;

  const Delta = ({ v, suf = '%', pp }: { v: number | null; suf?: string; pp?: boolean }) =>
    v === null || !isFinite(v) ? (
      <>{a('an.noPrev')}</>
    ) : (
      <>
        <Ic n={v >= 0 ? 'up' : 'dn'} s={12} w={2.2} />
        {`${v >= 0 ? '+' : '−'}${Math.abs(v).toLocaleString(locale, { maximumFractionDigits: 1 })}${pp ? ` ${a('an.pp')}` : suf}`} {a('an.toPrev')}
      </>
    );

  const kpis: Array<{ n: string; v: number | null; d: number; suf: string; delta: React.ReactNode; up: boolean | null }> = [
    { n: a('an.kReach', { n: days }), v: measured ? (tot!.reach >= 10000 ? tot!.reach / 1000 : tot!.reach) : null, d: measured && tot!.reach >= 10000 ? 1 : 0, suf: measured && tot!.reach >= 10000 ? 'K' : '', delta: <Delta v={measured && prev?.measured ? pct(tot!.reach, prev.reach) : null} />, up: measured && prev?.measured ? tot!.reach >= prev.reach : null },
    { n: a('an.kEng'), v: er, d: 1, suf: '%', delta: <Delta v={er !== null && per !== null ? er - per : null} pp />, up: er !== null && per !== null ? er >= per : null },
    {
      n: a('followersCap'),
      v: fol?.now ?? null,
      d: 0,
      suf: '',
      delta: fol?.delta != null ? (
        <>
          <Ic n={fol.delta >= 0 ? 'up' : 'dn'} s={12} w={2.2} />
          {`${fol.delta >= 0 ? '+' : '−'}${Math.abs(fol.delta).toLocaleString(locale)}`} {a('an.forPeriod')}
        </>
      ) : (
        <>{a('an.folSoon')}</>
      ),
      up: fol?.delta != null ? fol.delta >= 0 : null,
    },
    { n: a('an.kSaves'), v: measured ? tot!.shares + tot!.saved : null, d: 0, suf: '', delta: <Delta v={measured && prev?.measured ? pct(tot!.shares + tot!.saved, prev.shares + prev.saved) : null} />, up: measured && prev?.measured ? tot!.shares + tot!.saved >= prev.shares + prev.saved : null },
  ];

  const best = Object.entries(data?.bestTimes || {})
    .map(([net, xs]) => ({ net: net as Network, x: xs[0] }))
    .filter((b) => b.x);
  const heat = data?.heat;
  const heatMax = Math.max(0.1, ...((heat?.cells || []).flat().filter((v): v is number => v !== null) as number[]));
  const DOW = [1, 2, 3, 4, 5, 6, 7].map((d) => t(`crm.smm2.analytics.dow.${d}`) as string);
  const top = (data?.top || []).filter((r) => r.metrics).slice(0, 5);

  return (
    <div className="sa-view" style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
      <div className="sa-an-top">
        <Seg
          items={[7, 30, 90].map((d) => [d, k('days', { n: d })] as [number, string])}
          value={days}
          onChange={setDays}
        />
        <span className="sa-hint">{tot && tot.posts > tot.measured ? k('noMetricsHint') : k('metricsHint')}</span>
      </div>
      <div className="sa-kpis">
        {kpis.map((x, i) => (
          <div key={x.n} className={sx('sa-kpi', i === 0 && 'dk')} style={{ ['--i' as any]: i, minHeight: 130, gridTemplateColumns: '1fr' }}>
            <div className="l">
              <div className="nm">{x.n}</div>
              <div className="v">{x.v === null ? '—' : <Count v={x.v} d={x.d} suf={x.suf} locale={locale} />}</div>
              <div className="d" style={{ color: i && x.up !== null ? (x.up ? 'var(--ok)' : 'var(--err)') : undefined }}>
                {x.delta}
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="sa-an">
        <section className="sa-panel sa-spot" style={{ ['--i' as any]: 1 }}>
          <div className="sa-ph">
            <h3>{a('an.dyn')}</h3>
            <Seg
              items={[
                ['reach', a('an.mReach')],
                ['eng', a('an.mEng')],
                ['fol', a('followersCap')],
              ]}
              value={m}
              onChange={setM}
            />
          </div>
          {data?.daily ? <Chart data={data} metric={m} days={days} locale={locale} /> : <p className="sa-hint">{a('loading')}</p>}
        </section>
        <section className="sa-panel" style={{ ['--i' as any]: 2 }}>
          <div className="sa-ph">
            <h3>{k('bestTimes')}</h3>
            <span className="sa-mono">{a('an.byMetrics')}</span>
          </div>
          {heat && heat.measured ? (
            <>
              <div className="sa-heat">
                <span />
                {Array.from({ length: 12 }, (_, c) => (
                  <span key={c} className="hx">
                    {c % 2 ? '' : String(c * 2).padStart(2, '0')}
                  </span>
                ))}
                {heat.cells.map((row, r) => (
                  <React.Fragment key={r}>
                    <span className="lb">{DOW[r]}</span>
                    {row.map((v, c) => (
                      <span
                        key={c}
                        className={sx('c', v === null && 'none')}
                        style={{ opacity: v === null ? undefined : Math.max(0.12, v / heatMax), ['--i' as any]: r * 12 + c }}
                        title={`${DOW[r]} ${String(c * 2).padStart(2, '0')}:00–${String(c * 2 + 2).padStart(2, '0')}:00 · ${v === null ? a('an.noPosts') : `ER ${v.toLocaleString(locale)}%`}`}
                      />
                    ))}
                  </React.Fragment>
                ))}
              </div>
              {best.length ? (
                <div className="sa-best">
                  {best.map((b) => (
                    <div key={b.net} style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                      <Net k={b.net} s={30} />
                      <span>
                        <b>{String(b.x.hour).padStart(2, '0')}:00</b>
                        <small>
                          {DOW[b.x.dow - 1]} · ER {b.x.er.toLocaleString(locale)}%
                        </small>
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="sa-hint" style={{ margin: '16px 0 0' }}>
                  {k('bestTimesHint')}
                </p>
              )}
            </>
          ) : (
            <p className="sa-hint">{k('bestTimesEmpty')}</p>
          )}
        </section>
      </div>

      <section className="sa-panel" style={{ ['--i' as any]: 3 }}>
        <div className="sa-ph">
          <h3>{k('top')}</h3>
          <span className="sa-hint">{a('an.topHint', { n: days })}</span>
        </div>
        {top.length ? (
          <div className="sa-top3">
            {top.map((r, i) => {
              const e = engOf(r.metrics);
              const reach = Number(r.metrics?.reach || 0);
              return (
                <button key={r.id} type="button" style={{ ['--i' as any]: i }} onClick={() => onOpen(r.postId)}>
                  <span className="rk">{i + 1}</span>
                  <Thumb media={r.thumb ? { url: r.thumb, kind: /\.(mp4|mov|webm)$/i.test(r.thumb) ? 'video' : 'image' } : null} seed={r.postId} cls="t52" />
                  <span>
                    <b>{r.title || r.excerpt || '—'}</b>
                    <small>
                      <Net k={r.network} s={16} lt /> {r.channelName} · {reach ? a('an.reachN', { n: kf(reach, locale) }) : a('an.engN', { n: e })}
                    </small>
                  </span>
                  <span className="er">
                    {reach ? `${((e / reach) * 100).toLocaleString(locale, { maximumFractionDigits: 1 })}%` : e.toLocaleString(locale)}
                    <span>{reach ? 'ER' : a('an.mEng')}</span>
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <p className="sa-hint">{k('noData')}</p>
        )}
      </section>

      <section className="sa-panel" style={{ ['--i' as any]: 4 }}>
        <div className="sa-ph">
          <h3>{k('leads.title')}</h3>
          <span className="sa-hint">{k('leads.hint')}</span>
        </div>
        {tot?.leads ? (
          <div className="sa-leads">
            <div className="sa-leads-n">
              <b>{tot.leads.toLocaleString(locale)}</b>
              <small>{k('leads.total', { n: days })}</small>
            </div>
            <div className="sa-leads-r">
              {(data?.leadsByRubric || []).map((x) => (
                <div key={x.rubric} className="row">
                  <span>{x.rubric}</span>
                  <i style={{ width: `${Math.max(6, (x.leads / tot.leads!) * 100)}%` }} />
                  <em>{x.leads}</em>
                </div>
              ))}
            </div>
            <div className="sa-leads-p">
              {(data?.posts || [])
                .filter((r) => r.leads)
                .sort((x, y) => (y.leads || 0) - (x.leads || 0))
                .slice(0, 5)
                .map((r) => (
                  <button key={r.id} type="button" onClick={() => onOpen(r.postId)}>
                    <Net k={r.network} s={20} lt />
                    <b>{r.title || r.excerpt || '—'}</b>
                    <em>{k('leads.n', { count: r.leads })}</em>
                  </button>
                ))}
            </div>
          </div>
        ) : (
          <p className="sa-hint">{k('leads.empty')}</p>
        )}
      </section>

      {data?.abTests?.length ? (
        <section className="sa-panel" style={{ ['--i' as any]: 4 }}>
          <div className="sa-ph">
            <h3>{k('abTitle')}</h3>
          </div>
          <div className="sa-ab">
            {data.abTests.map((g) => (
              <div key={g.group} className="sa-ab-g">
                {(['A', 'B'] as const).map((side) => {
                  const x = g[side];
                  return (
                    <button key={side} type="button" className={sx('sa-ab-s', g.winner === side && 'win')} onClick={() => onOpen(x.postId)}>
                      <span className="lb">{side}</span>
                      <span className="tx">
                        <b>{x.title || x.excerpt || '—'}</b>
                        <small>
                          {x.measured ? `${kf(x.reach, locale)} · ${x.engagement.toLocaleString(locale)}` : '—'}
                        </small>
                      </span>
                      <span className="er">{x.er !== null ? `${x.er.toLocaleString(locale)}%` : '—'}</span>
                    </button>
                  );
                })}
                <span className="sa-hint">{g.winner ? k('abWinner', { label: g.winner }) : k('abWaiting')}</span>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section className="sa-panel sa-prof" style={{ ['--i' as any]: 5 }}>
        <div className="sa-ph" style={{ marginBottom: profiles ? 22 : 0 }}>
          <h3>{a('an.profiles')}</h3>
          <button type="button" className="sa-lnk" onClick={() => setProfiles((x) => !x)} aria-expanded={profiles}>
            {profiles ? a('an.hide') : a('an.show')} <Ic n={profiles ? 'up' : 'dn'} s={14} />
          </button>
        </div>
        {profiles ? (
          <div className="sa-embedded">
            <SmmPage embedded />
          </div>
        ) : (
          <p className="sa-hint" style={{ margin: '8px 0 0' }}>
            {a('an.profilesHint')}
          </p>
        )}
      </section>
    </div>
  );
}

/** «Динамика»: линия текущего периода, пунктир — такой же период до него, подсказка по наведению. */
function Chart({ data, metric, days, locale }: { data: Analytics; metric: MetricKey; days: number; locale: string }) {
  const { t } = useTranslation();
  const a = (key: string, o?: Record<string, unknown>) => t(`crm.smm2.aura.${key}`, o) as string;
  const d = data.daily!;
  const pick = (s: typeof d | typeof d.prev): Array<number | null> => (metric === 'reach' ? s.reach : metric === 'eng' ? s.er : s.followers);
  const cur = pick(d);
  const prv = pick(d.prev);
  const [hv, setHv] = useState<number | null>(null);
  const box = useRef<HTMLDivElement | null>(null);
  const vals = [...cur, ...prv].filter((v): v is number => v !== null);
  if (!vals.length || (metric !== 'fol' && !vals.some((v) => v > 0)))
    return (
      <div className="sa-empty" style={{ padding: '48px 20px' }}>
        <b>{a('an.noSeries')}</b>
        {metric === 'fol' ? a('an.folSoon') : a('an.noSeriesText')}
      </div>
    );
  let mx = Math.max(...vals);
  let mn = Math.min(...vals);
  if (metric !== 'fol') mn = Math.min(0, mn);
  const pad = (mx - mn) * 0.08 || Math.max(1, mx * 0.05);
  mx += pad;
  mn = metric === 'fol' ? mn - pad : mn;
  const W = 900;
  const H = 256;
  const n = cur.length;
  const X = (i: number) => (n > 1 ? (i / (n - 1)) * W : W / 2);
  const Y = (v: number) => H - ((v - mn) / (mx - mn || 1)) * H;
  // разрывы в ряду (нет данных) не соединяем
  const path = (arr: Array<number | null>) => {
    let s = '';
    let pen = false;
    arr.forEach((v, i) => {
      if (v === null) {
        pen = false;
        return;
      }
      s += `${pen ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(v).toFixed(1)} `;
      pen = true;
    });
    return s.trim();
  };
  const dCur = path(cur);
  const firstI = cur.findIndex((v) => v !== null);
  const lastI = cur.length - 1 - [...cur].reverse().findIndex((v) => v !== null);
  const area = firstI >= 0 && metric !== 'eng' ? `${dCur} L${X(lastI).toFixed(1)} ${H} L${X(firstI).toFixed(1)} ${H}Z` : '';
  const fv = (v: number | null) =>
    v === null ? '—' : metric === 'eng' ? `${v.toLocaleString(locale, { maximumFractionDigits: 1 })}%` : v >= 10000 ? `${(v / 1000).toLocaleString(locale, { maximumFractionDigits: v < 100000 ? 1 : 0 })}K` : Math.round(v).toLocaleString(locale);
  const ticks = [0, 1, 2, 3, 4].map((i) => mn + (mx - mn) * (1 - i / 4));
  const dt = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(locale, { day: 'numeric', month: 'short' });
  const move = (e: React.MouseEvent) => {
    const r = box.current!.getBoundingClientRect();
    const i = Math.round(((e.clientX - r.left) / r.width) * (n - 1));
    setHv(Math.max(0, Math.min(n - 1, i)));
  };
  const xi = [0, Math.round((n - 1) / 4), Math.round((n - 1) / 2), Math.round(((n - 1) * 3) / 4), n - 1].filter((v, i, arr) => arr.indexOf(v) === i);
  const hvV = hv !== null ? cur[hv] : null;
  const label = metric === 'reach' ? a('an.mReach') : metric === 'eng' ? a('an.mEng') : a('followersCap');
  return (
    <div key={metric + days}>
      <div className="sa-leg">
        <span>
          <i />
          {a('an.lastN', { n: days })}
        </span>
        <span>
          <i className="p" />
          {a('an.prevPeriod')}
        </span>
      </div>
      <div style={{ position: 'relative', paddingLeft: 40 }}>
        <div className="sa-y">
          {ticks.map((tk, i) => (
            <span key={i}>{fv(tk)}</span>
          ))}
        </div>
        <div className="sa-chart" ref={box} onMouseMove={move} onMouseLeave={() => setHv(null)}>
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
            <defs>
              <linearGradient id="saGrad2" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0" style={{ stopColor: 'var(--tx)', stopOpacity: 0.14 }} />
                <stop offset="1" style={{ stopColor: 'var(--tx)', stopOpacity: 0 }} />
              </linearGradient>
            </defs>
            {[0, 1, 2, 3, 4].map((i) => (
              <line key={i} className="gl" x1="0" x2={W} y1={(i * H) / 4} y2={(i * H) / 4} />
            ))}
            {area ? <path className="ar" d={area} fill="url(#saGrad2)" /> : null}
            <path className="pv" d={path(prv)} />
            <path className="ln" d={dCur} pathLength={1} />
            {hv !== null ? <line className="hl" x1={X(hv)} x2={X(hv)} y1="0" y2={H} /> : null}
          </svg>
          {hv !== null && hvV !== null ? (
            <>
              <span className="sa-cdot" style={{ left: `${(X(hv) / W) * 100}%`, top: `${(Y(hvV) / H) * 100}%` }} />
              <span className="sa-tip" style={{ left: `${(X(hv) / W) * 100}%`, top: `${(Y(hvV) / H) * 100}%` }}>
                <b>{dt(d.dates[hv])}</b>
                <span>
                  {label}: {fv(hvV)}
                </span>
                <span>
                  {a('an.was')}: {fv(prv[hv] ?? null)}
                </span>
              </span>
            </>
          ) : null}
        </div>
      </div>
      <div className="sa-x">
        {xi.map((i) => (
          <span key={i}>{dt(d.dates[i])}</span>
        ))}
      </div>
    </div>
  );
}

