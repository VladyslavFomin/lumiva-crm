/**
 * Рост контента: баланс рубрик (Контент-план), «Повторить лучшее» (Обзор).
 * Данные — content-growth.service.ts.
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { contentApi, type ContentChannel, type ContentPlan, type ContentSettings, type EvergreenItem, type RubricStatus, type RubricTarget } from '../../api/content';
import { Ic, Net, NET, sx, Thumb, useToast } from './smmAura';
import { useAlertModal } from '../../contexts/AlertModalContext';

const useG = () => {
  const { t } = useTranslation();
  return (key: string, o?: Record<string, unknown>) => t(`crm.smm2.growth.${key}`, o) as string;
};

/** Баланс рубрик: цель владельца и что стоит в плане на 14 дней; менеджер правит цели. */
export function RubricPanel({ manager, reloadKey }: { manager: boolean; reloadKey?: unknown }) {
  const g = useG();
  const toast = useToast();
  const { showAlert } = useAlertModal();
  const [st, setSt] = useState<RubricStatus | null>(null);
  const [edit, setEdit] = useState<RubricTarget[] | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () =>
    contentApi
      .rubricStatus(14)
      .then(setSt)
      .catch(() => setSt(null));
  useEffect(() => {
    void load();
  }, [reloadKey]);

  const startEdit = async () => {
    const s = await contentApi.settings().catch(() => null);
    setEdit(s?.rubrics?.length ? s.rubrics : [{ name: '', share: 50 }]);
  };
  const save = async () => {
    if (!edit) return;
    setBusy(true);
    try {
      await contentApi.saveSettings({ rubrics: edit.filter((r) => r.name.trim()) });
      setEdit(null);
      toast(g('saved'));
      await load();
    } catch (e: any) {
      showAlert(e?.message || g('error'), { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };
  const sum = (edit || []).reduce((s, r) => s + (Number(r.share) || 0), 0);

  return (
    <section className="sa-panel" style={{ ['--i' as any]: 2, padding: 24 }}>
      <div className="sa-ph" style={{ marginBottom: 8 }}>
        <h3 style={{ fontSize: 19 }}>{g('rubrics')}</h3>
        {manager && !edit ? (
          <button type="button" className="sa-lnk" onClick={() => void startEdit()}>
            {st?.items.length ? g('edit') : g('setup')}
          </button>
        ) : null}
      </div>
      {edit ? (
        <div className="sa-rbx-ed">
          {edit.map((r, i) => (
            <div key={i} className="row">
              <input className="sa-in" value={r.name} maxLength={120} placeholder={g('rubricName')} onChange={(e) => setEdit((x) => x!.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)))} />
              <input className="sa-in pct" type="number" min={0} max={100} value={r.share} onChange={(e) => setEdit((x) => x!.map((y, j) => (j === i ? { ...y, share: Number(e.target.value) } : y)))} aria-label="%" />
              <span className="sa-hint">%</span>
              <button type="button" className="sa-rb sm" aria-label={g('remove')} onClick={() => setEdit((x) => x!.filter((_, j) => j !== i))}>
                <Ic n="x" s={14} />
              </button>
            </div>
          ))}
          {edit.length < 15 ? (
            <button type="button" className="sa-lnk" style={{ alignSelf: 'flex-start' }} onClick={() => setEdit((x) => [...x!, { name: '', share: 10 }])}>
              + {g('addRubric')}
            </button>
          ) : null}
          <p className={sx('sa-hint', sum !== 100 && 'sa-warn-t')}>{g('sum', { n: sum })}</p>
          <div className="sa-rbx-a">
            <button type="button" className="sa-pill sm" disabled={busy} onClick={() => setEdit(null)}>
              {g('cancel')}
            </button>
            <button type="button" className="sa-pill sm dark" disabled={busy} onClick={() => void save()}>
              {busy ? g('saving') : g('save')}
            </button>
          </div>
        </div>
      ) : st?.items.length ? (
        <div className="sa-rbx">
          <p className="sa-hint" style={{ margin: '0 0 6px' }}>
            {g('planned', { n: st.total })}
          </p>
          {st.items.map((x) => (
            <div key={x.name} className="row">
              <div className="h">
                <b>{x.name}</b>
                <span>
                  {x.actualPct}% <em>/ {x.targetPct}%</em>
                </span>
              </div>
              <div className="bar">
                <i className="tg" style={{ left: `${Math.min(100, x.targetPct)}%` }} />
                <i className={sx('ac', x.need > 0 && 'low')} style={{ width: `${Math.min(100, x.actualPct)}%` }} />
              </div>
              {x.need > 0 ? <small className="sa-warn-t">{g('need', { count: x.need })}</small> : null}
            </div>
          ))}
          {st.other ? <p className="sa-hint">{g('other', { count: st.other })}</p> : null}
        </div>
      ) : (
        <p className="sa-hint">{g('rubricsEmpty')}</p>
      )}
    </section>
  );
}

/** «Повторить лучшее»: посты с высокой вовлечённостью старше 45 дней → свежая версия-черновик. */
export function EvergreenPanel({ locale, onOpen }: { locale: string; onOpen: (id: string) => void }) {
  const g = useG();
  const toast = useToast();
  const { showAlert } = useAlertModal();
  const [items, setItems] = useState<EvergreenItem[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    contentApi
      .evergreen()
      .then(setItems)
      .catch(() => setItems([]));
  }, []);
  if (!items.length) return null;
  const go = async (id: string) => {
    setBusy(id);
    try {
      const p = await contentApi.recycle(id);
      toast(g('recycled'));
      setItems((x) => x.filter((y) => y.postId !== id));
      onOpen(p.id);
    } catch (e: any) {
      showAlert(e?.message || g('error'), { variant: 'error' });
    } finally {
      setBusy(null);
    }
  };
  return (
    <section className="sa-panel" style={{ ['--i' as any]: 3 }}>
      <div className="sa-ph">
        <h3>{g('evTitle')}</h3>
        <span className="sa-hint">{g('evHint')}</span>
      </div>
      <div className="sa-evg">
        {items.map((x, i) => (
          <div key={x.postId} className="it" style={{ ['--i' as any]: i }}>
            <Thumb media={x.thumb ? { url: x.thumb, kind: /\.(mp4|mov|webm)$/i.test(x.thumb) ? 'video' : 'image' } : null} seed={x.postId} cls="im" />
            <div className="b">
              <b>{x.title || '—'}</b>
              <small>
                <Net k={x.network} s={16} lt /> {new Date(x.publishedAt).toLocaleDateString(locale, { day: 'numeric', month: 'short' })} · ER {x.er.toLocaleString(locale)}%
                {x.vsMedian ? ` · ${g('vsMedian', { n: x.vsMedian.toLocaleString(locale) })}` : ''}
              </small>
            </div>
            <button type="button" className="sa-pill sm" disabled={!!busy} onClick={() => void go(x.postId)}>
              <Ic n="refresh" s={14} />
              {busy === x.postId ? g('recycling') : g('recycle')}
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}

/** «Автопосты из событий»: тумблеры событий CRM → черновики в плане «События» (праздники и скидки — сразу с датой). */
const EV_KINDS = ['lowOccupancy', 'hotelPromos', 'products', 'priceDrops', 'productSales', 'holidays'] as const;
type EvKind = (typeof EV_KINDS)[number];
export function EventsPanel({ manager, channels, onDone }: { manager: boolean; channels: ContentChannel[]; onDone?: () => void }) {
  const g = useG();
  const { i18n } = useTranslation();
  const toast = useToast();
  const { showAlert } = useAlertModal();
  const [ev, setEv] = useState<ContentSettings['events'] | null>(null);
  const [hol, setHol] = useState<{ items: Array<{ key: string; market: string; name: string; date: string | null }>; defaults: string[] } | null>(null);
  const [openHol, setOpenHol] = useState(false);
  const [busy, setBusy] = useState(false);
  const lang = ['ru', 'en', 'tr'].includes(i18n.language?.slice(0, 2)) ? i18n.language.slice(0, 2) : 'ru';
  useEffect(() => {
    contentApi
      .settings()
      .then((s) => setEv(s.events || {}))
      .catch(() => setEv({}));
    contentApi
      .holidays(lang)
      .then(setHol)
      .catch(() => setHol(null));
  }, [lang]);
  const save = async (next: ContentSettings['events']) => {
    const prev = ev;
    setEv(next);
    try {
      await contentApi.saveSettings({ events: next });
    } catch (e: any) {
      setEv(prev);
      showAlert(e?.message || g('error'), { variant: 'error' });
    }
  };
  const keys = ev?.holidayKeys?.length ? ev.holidayKeys : hol?.defaults || [];
  const run = async () => {
    setBusy(true);
    try {
      const r = await contentApi.runEvents();
      toast(r.created ? g('evCreated', { count: r.created }) : g('evNone'));
      if (r.created) onDone?.();
    } catch (e: any) {
      showAlert(e?.message || g('error'), { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };
  const any = !!ev && EV_KINDS.some((k) => ev[k]);
  const fmt = (d: string | null) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString(i18n.language, { day: 'numeric', month: 'short' }) : '—');
  const chans = channels.filter((c) => c.enabled && !['youtube', 'tiktok'].includes(c.network));
  const chosen = ev?.channelIds || [];
  return (
    <section className="sa-panel sa-evp" style={{ ['--i' as any]: 3, padding: 24 }}>
      <div className="sa-ph" style={{ marginBottom: 6 }}>
        <h3 style={{ fontSize: 19 }}>{g('evpTitle')}</h3>
      </div>
      <p className="sa-hint" style={{ margin: '0 0 12px' }}>
        {g('evpText')}
      </p>
      <div className="sa-evp-l">
        {EV_KINDS.map((k: EvKind) => (
          <div key={k} className="sa-evp-it">
            <span>
              <b>{g(`ev.${k}`)}</b>
              <small>{g(`ev.${k}Hint`)}</small>
            </span>
            <button type="button" className={sx('sa-sw', ev?.[k] && 'on')} disabled={!manager || !ev} aria-pressed={!!ev?.[k]} aria-label={g(`ev.${k}`)} onClick={() => ev && void save({ ...ev, [k]: !ev[k] })} />
          </div>
        ))}
      </div>
      {ev?.holidays && hol ? (
        <div className="sa-evp-hol">
          <button type="button" className="sa-lnk" onClick={() => setOpenHol((x) => !x)} aria-expanded={openHol}>
            {g('holChoose', { n: keys.length })} <Ic n={openHol ? 'up' : 'dn'} s={14} />
          </button>
          {openHol ? (
            <>
              <label className="sa-evp-lead">
                <span>{g('holLead')}</span>
                <select className="sa-sel" value={ev.holidayLeadDays || 7} disabled={!manager} onChange={(e) => void save({ ...ev, holidayLeadDays: Number(e.target.value) })}>
                  {[3, 5, 7, 10, 14].map((n) => (
                    <option key={n} value={n}>
                      {g('holLeadN', { count: n })}
                    </option>
                  ))}
                </select>
              </label>
              <div className="sa-evp-hl">
                {hol.items.map((h) => (
                  <label key={h.key} className="sa-chk">
                    <input
                      type="checkbox"
                      checked={keys.includes(h.key)}
                      disabled={!manager}
                      onChange={() => void save({ ...ev, holidayKeys: keys.includes(h.key) ? keys.filter((x) => x !== h.key) : [...keys, h.key] })}
                    />
                    <span>
                      {h.name} <em className="sa-hint">· {fmt(h.date)} · {g(`market.${h.market}`)}</em>
                    </span>
                  </label>
                ))}
              </div>
            </>
          ) : null}
        </div>
      ) : null}
      {chans.length > 1 ? (
        <div className="sa-evp-ch">
          <span className="sa-hint">{g('evChannels')}</span>
          <div className="sa-chips">
            {chans.map((c) => {
              const on = !chosen.length || chosen.includes(c.id);
              return (
                <button
                  key={c.id}
                  type="button"
                  className={on ? 'on' : ''}
                  disabled={!manager || !ev}
                  onClick={() => {
                    if (!ev) return;
                    const base = chosen.length ? chosen : chans.map((x) => x.id);
                    const next = on ? base.filter((x) => x !== c.id) : [...base, c.id];
                    void save({ ...ev, channelIds: next.length === chans.length ? [] : next });
                  }}
                >
                  {NET[c.network]?.n || c.network} · {c.accountName}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
      {manager ? (
        <button type="button" className="sa-pill sm" style={{ marginTop: 14 }} disabled={!any || busy} onClick={() => void run()}>
          <Ic n="refresh" s={14} />
          {busy ? g('evRunning') : g('evRun')}
        </button>
      ) : null}
    </section>
  );
}

/** «Согласование клиентом»: ссылка на план без входа в CRM (/cp/:token) — выбрать план, скопировать, выключить. */
export function ClientLinkBar({ plans, onChanged }: { plans: ContentPlan[]; onChanged: () => void }) {
  const { t } = useTranslation();
  const p = (key: string, o?: Record<string, unknown>) => t(`crm.smm2.plan.${key}`, o) as string;
  const toast = useToast();
  const { showAlert, showConfirm, showPrompt } = useAlertModal();
  const list = plans.filter((x) => x.posts > 0);
  const [id, setId] = useState<string>('');
  const cur = list.find((x) => x.id === id) || list.find((x) => x.status !== 'approved') || list[0];
  const [busy, setBusy] = useState(false);
  if (!cur) return null;
  const copy = async () => {
    setBusy(true);
    try {
      const tk = cur.shareToken || (await contentApi.sharePlan(cur.id)).token;
      const url = `${window.location.origin}/cp/${tk}`;
      try {
        await navigator.clipboard.writeText(url);
        toast(p('shareCopied'));
      } catch {
        await showPrompt({ title: p('shareCopyManual'), defaultValue: url });
      }
      if (!cur.shareToken) onChanged();
    } catch (e: any) {
      showAlert(e?.message || 'Error', { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };
  const off = async () => {
    if (!(await showConfirm(p('shareOffConfirm'), { confirmLabel: p('shareOff') }))) return;
    await contentApi.unsharePlan(cur.id).catch(() => undefined);
    onChanged();
  };
  return (
    <section className="sa-panel sa-clb" style={{ ['--i' as any]: 0 }}>
      <div className="t">
        <b>{p('clientTitle')}</b>
        <span className="sa-hint">{p('clientText')}</span>
      </div>
      <div className="c">
        {list.length > 1 ? (
          <select className="sa-sel" value={cur.id} onChange={(e) => setId(e.target.value)} aria-label={p('clientPlan')}>
            {list.map((x) => (
              <option key={x.id} value={x.id}>
                {x.title}
              </option>
            ))}
          </select>
        ) : (
          <span className="nm">{cur.title}</span>
        )}
        <button type="button" className="sa-pill sm dark" disabled={busy} onClick={() => void copy()}>
          <Ic n="copy" s={14} />
          {cur.shareToken ? p('shareCopy') : p('share')}
        </button>
        {cur.shareToken ? (
          <>
            <span className="sa-hint">{p('shareOn', { n: cur.approvedPosts ?? 0, total: cur.posts })}</span>
            <button type="button" className="sa-lnk" onClick={() => void off()}>
              {p('shareOff')}
            </button>
          </>
        ) : null}
      </div>
    </section>
  );
}
