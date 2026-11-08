import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { MainLayout } from '../../../layout/MainLayout';
import { PageHelpButton } from '../../../components/help/PageHelpButton';
import { useAlertModal } from '../../../contexts/AlertModalContext';
import { HotelsSubnav } from '../HotelsSubnav';
import { Ic, HTL_ICON } from '../HotelIcons';
import { hotelErrorText } from '../ReservationLifecycle';
import { fmtDate } from '../partners/partnerUtils';
import {
  fetchHotels,
  fetchRoomTypes,
  fetchPartners,
  fetchOccupancyTypes,
  HOTEL_BOARD_TYPES,
  type Hotel,
  type HotelRoomType,
  type HotelRoomOccupancyType,
} from '../../../api/hotels';
import {
  acceptManyToInbox,
  acceptToInbox,
  createToConnection,
  deleteToConnection,
  fetchToConnections,
  fetchToInbox,
  fetchToMappings,
  ignoreToInbox,
  importToSheet,
  linkToInbox,
  parseToMail,
  previewToSheet,
  pullToConnection,
  retryToInbox,
  saveToMapping,
  testToConnection,
  updateToConnection,
  type HotelToConnection,
  type HotelToInboxList,
  type HotelToInboxRow,
  type HotelToInboxState,
  type HotelToMapping,
  type HotelToProvider,
  type HotelToSheetPreview,
} from '../../../api/hotelTourOperators';
import '../hotels-design.css';
import './tour-operators.css';

type Tab = 'inbox' | 'connections' | 'mapping';
const STATES: Array<HotelToInboxState | 'waiting'> = ['waiting', 'pending', 'needs_mapping', 'needs_decision', 'failed', 'applied', 'ignored'];
const WAITING = 'pending,needs_mapping,needs_decision,failed';

const useK = () => {
  const { t, i18n } = useTranslation();
  const k = (key: string, o?: Record<string, unknown>) => t(`crm.hotels.to.${key}`, o);
  const lang = i18n.language?.startsWith('tr') ? 'tr-TR' : i18n.language?.startsWith('en') ? 'en-US' : 'ru-RU';
  return { t, k, lang };
};

const Dialog: React.FC<{ title: string; onClose: () => void; foot: React.ReactNode; children: React.ReactNode; wide?: boolean }> = ({ title, onClose, foot, children, wide }) => {
  const { t } = useTranslation();
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', h);
    return () => document.removeEventListener('keydown', h);
  }, [onClose]);
  return createPortal(
    <div className="px-scope">
      <div className="lv-backdrop bk-modal-back" onClick={onClose} />
      <div className={`bk-modal${wide ? ' to-wide' : ' narrow'}`} role="dialog" aria-modal="true">
        <div className="bk-modal-head">
          <h3>{title}</h3>
          <button type="button" onClick={onClose} aria-label={t('crm.hotels.common.cancel')}><Ic d={HTL_ICON.x} size={16} /></button>
        </div>
        <div className="bk-modal-body">{children}</div>
        <div className="bk-modal-foot">{foot}</div>
      </div>
    </div>,
    document.body,
  );
};

/** Брони туроператоров: «Входящие» (главный экран), подключения (Sejour / Excel / письма), сопоставление кодов */
export const HotelTourOperatorsPage: React.FC = () => {
  const { k } = useK();
  const [sp, setSp] = useSearchParams();
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const hotelId = sp.get('hotelId') || hotels[0]?.id || '';
  const tab = (sp.get('tab') as Tab) || 'inbox';
  const [conns, setConns] = useState<HotelToConnection[] | null>(null);
  const [editing, setEditing] = useState<HotelToConnection | 'new' | null>(null);
  const setParam = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(sp);
    for (const [key, v] of Object.entries(patch)) if (v === null) next.delete(key); else next.set(key, v);
    setSp(next, { replace: true });
  };

  useEffect(() => { void fetchHotels().then(setHotels).catch(() => setHotels([])); }, []);
  const loadConns = useCallback(() => {
    if (!hotelId) return;
    void fetchToConnections(hotelId).then(setConns).catch(() => setConns([]));
  }, [hotelId]);
  useEffect(() => { setConns(null); loadConns(); }, [loadConns]);

  const waitingTotal = (conns || []).reduce((s, c) => s + Object.values(c.waiting || {}).reduce((a, b) => a + (b || 0), 0), 0);
  const unmappedTotal = (conns || []).reduce((s, c) => s + c.unmapped, 0);

  return (
    <MainLayout>
      <PageHelpButton topic="hotels" />
      <div className="px-scope">
        <HotelsSubnav active="tourOperators" />
        <div className="htl-hero">
          <div>
            <div className="kicker"><span className="dot" />{k('kicker')}</div>
            <h1>{k('title')}</h1>
            <p className="sub">{k('subtitle')}</p>
          </div>
          <div className="htl-hero-r">
            <button type="button" className="btn btn-primary" disabled={!hotelId} onClick={() => setEditing('new')}><Ic d={HTL_ICON.plus} size={13} />{k('addConnection')}</button>
          </div>
        </div>
        <div className="htl-toolbar">
          <div className="bk-savedviews" style={{ flex: 'none' }}>
            {(['inbox', 'connections', 'mapping'] as Tab[]).map((x) => (
              <div key={x} className={`bk-sv-tab${tab === x ? ' active' : ''}`} onClick={() => setParam({ tab: x })}>
                {k(`tab.${x}`)}
                {x === 'inbox' && waitingTotal > 0 && <span className="to-count">{waitingTotal}</span>}
                {x === 'mapping' && unmappedTotal > 0 && <span className="to-count warn">{unmappedTotal}</span>}
              </div>
            ))}
          </div>
          {hotels.length > 1 && (
            <select className="htl-select" style={{ marginLeft: 'auto' }} value={hotelId} onChange={(e) => setParam({ hotelId: e.target.value, connectionId: null })}>
              {hotels.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
            </select>
          )}
        </div>

        {!hotelId || conns === null ? (
          <div className="htl-rack-skel">{[0, 1].map((i) => <div key={i} />)}</div>
        ) : !conns.length ? (
          <div className="htl-empty">
            <h4>{k('emptyTitle')}</h4>
            <p>{k('emptyText')}</p>
            <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}><Ic d={HTL_ICON.plus} size={13} />{k('addConnection')}</button>
          </div>
        ) : tab === 'inbox' ? (
          <InboxTab hotelId={hotelId} conns={conns} onChanged={loadConns} />
        ) : tab === 'connections' ? (
          <ConnectionsTab conns={conns} onEdit={setEditing} onChanged={loadConns} />
        ) : (
          <MappingTab hotelId={hotelId} conns={conns} connectionId={sp.get('connectionId') || conns[0].id} onPick={(id) => setParam({ connectionId: id })} onChanged={loadConns} />
        )}
      </div>
      {editing && <ConnectionSheet hotelId={hotelId} conn={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); loadConns(); }} />}
    </MainLayout>
  );
};

/* ============================== Входящие ============================== */

const KindBadge: React.FC<{ kind: string }> = ({ kind }) => {
  const { k } = useK();
  return <span className={`to-kind k-${kind}`}>{k(`kind.${kind}`)}</span>;
};

const StateBadge: React.FC<{ state: string }> = ({ state }) => {
  const { k } = useK();
  return <span className={`to-state s-${state}`}>{k(`state.${state}`)}</span>;
};

const InboxTab: React.FC<{ hotelId: string; conns: HotelToConnection[]; onChanged: () => void }> = ({ hotelId, conns, onChanged }) => {
  const { t, k, lang } = useK();
  const { showAlert } = useAlertModal();
  const [state, setState] = useState<HotelToInboxState | 'waiting'>('waiting');
  const [search, setSearch] = useState('');
  const [data, setData] = useState<HotelToInboxList | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<HotelToInboxRow | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    void fetchToInbox({ hotelId, state: state === 'waiting' ? WAITING : state, search: search.trim() || undefined })
      .then((d) => { setData(d); setSelected(new Set()); })
      .catch((e) => { setData({ total: 0, page: 1, counts: {}, rows: [] }); showAlert(hotelErrorText(t, e, k('loadError')), { variant: 'error' }); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hotelId, state, search]);
  useEffect(() => { const h = setTimeout(load, search ? 300 : 0); return () => clearTimeout(h); }, [load, search]);
  const refresh = () => { load(); onChanged(); };
  const counts = data?.counts || {};
  const waiting = (counts.pending || 0) + (counts.needs_mapping || 0) + (counts.needs_decision || 0) + (counts.failed || 0);
  const connName = (id: string) => conns.find((c) => c.id === id)?.name || '—';
  const pendingRows = (data?.rows || []).filter((r) => r.state === 'pending');

  const acceptSelected = () => {
    setBusy(true);
    acceptManyToInbox([...selected])
      .then((r) => { showAlert(k('acceptedMany', r), { variant: 'success' }); refresh(); })
      .catch((e) => showAlert(hotelErrorText(t, e, k('actionError')), { variant: 'error' }))
      .finally(() => setBusy(false));
  };

  return (
    <>
      <div className="to-filters">
        <div className="to-chips">
          {STATES.map((s) => {
            const n = s === 'waiting' ? waiting : counts[s] || 0;
            return (
              <button key={s} type="button" className={state === s ? 'on' : ''} onClick={() => setState(s)}>
                {k(`filter.${s}`)}{n > 0 && <span>{n}</span>}
              </button>
            );
          })}
        </div>
        <input className="to-search" placeholder={k('search')} value={search} onChange={(e) => setSearch(e.target.value)} />
        {selected.size > 0 && (
          <button type="button" className="btn btn-sm" disabled={busy} onClick={acceptSelected}>{k('acceptSelected', { count: selected.size })}</button>
        )}
      </div>
      {!data ? (
        <div className="htl-rack-skel">{[0, 1].map((i) => <div key={i} />)}</div>
      ) : !data.rows.length ? (
        <div className="htl-empty"><h4>{state === 'waiting' ? k('inboxEmptyWaiting') : k('inboxEmpty')}</h4><p>{k('inboxEmptyHint')}</p></div>
      ) : (
        <div className="bk-table-wrap">
          <table className="bk-table to-table lv-stagger">
            <thead>
              <tr>
                <th style={{ width: 28 }}>
                  {pendingRows.length > 0 && (
                    <input type="checkbox" aria-label={k('selectAll')} checked={pendingRows.every((r) => selected.has(r.id))} onChange={(e) => setSelected(e.target.checked ? new Set(pendingRows.map((r) => r.id)) : new Set())} />
                  )}
                </th>
                <th>{k('col.received')}</th>
                <th>{k('col.voucher')}</th>
                <th>{k('col.what')}</th>
                <th>{k('col.partner')}</th>
                <th>{k('col.stay')}</th>
                <th>{k('col.room')}</th>
                <th>{k('col.guests')}</th>
                <th className="num">{k('col.price')}</th>
                <th>{k('col.status')}</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => {
                const n = r.normalized;
                const diff = r.ourAmount && n.price ? Math.round(((n.price - Number(r.ourAmount)) / Number(r.ourAmount)) * 1000) / 10 : null;
                return (
                  <tr key={r.id} className="link" onClick={() => setOpen(r)}>
                    <td onClick={(e) => e.stopPropagation()}>
                      {r.state === 'pending' && (
                        <input type="checkbox" aria-label={k('select')} checked={selected.has(r.id)} onChange={(e) => { const s = new Set(selected); if (e.target.checked) s.add(r.id); else s.delete(r.id); setSelected(s); }} />
                      )}
                    </td>
                    <td className="mono">{new Date(r.receivedAt).toLocaleString(lang, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}<div className="htl-sub">{connName(r.connectionId)}</div></td>
                    <td className="mono">{r.voucherNo || '—'}</td>
                    <td><KindBadge kind={r.kind} /></td>
                    <td>{n.agencyName || r.externalAgency || '—'}{n.operatorName && n.operatorName !== n.agencyName && <div className="htl-sub">{n.operatorName}</div>}</td>
                    <td className="mono">{fmtDate(n.checkIn, lang)} — {fmtDate(n.checkOut, lang)}</td>
                    <td>{n.roomName || n.roomCode}{n.boardCode && <div className="htl-sub">{n.boardName || n.boardCode}</div>}</td>
                    <td>{n.guests[0]?.fullName || '—'}<div className="htl-sub">{k('pax', { adults: n.adults, children: n.childAges.length })}</div></td>
                    <td className="num mono">
                      {n.price ? `${n.price.toLocaleString(lang)} ${n.currency || ''}` : '—'}
                      {diff !== null && Math.abs(diff) >= 0.1 && <div className={`htl-sub${r.flags.some((f) => f.code === 'price_diff') ? ' to-neg' : ''}`}>{k('ours', { amount: Number(r.ourAmount).toLocaleString(lang) })}</div>}
                    </td>
                    <td>
                      <StateBadge state={r.state} />
                      {r.blockers.length > 0 && <div className="to-reasons">{r.blockers.slice(0, 2).map((b, i) => <span key={i}>{k(`blocker.${b.code}`, { value: b.value || '' })}</span>)}</div>}
                      {r.state === 'failed' && r.error && <div className="to-reasons"><span>{r.error}</span></div>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {open && <InboxDrawer row={open} connName={connName(open.connectionId)} onClose={() => setOpen(null)} onDone={() => { setOpen(null); refresh(); }} />}
    </>
  );
};

const FIELD_ORDER = ['status', 'checkIn', 'checkOut', 'roomTypeId', 'boardType', 'adults', 'childAges', 'guests', 'operatorNote', 'externalAmount'];

const InboxDrawer: React.FC<{ row: HotelToInboxRow; connName: string; onClose: () => void; onDone: () => void }> = ({ row, connName, onClose, onDone }) => {
  const { t, k, lang } = useK();
  const { showAlert, showConfirm } = useAlertModal();
  const [busy, setBusy] = useState(false);
  const [roomTypes, setRoomTypes] = useState<HotelRoomType[]>([]);
  useEffect(() => { void fetchRoomTypes(row.hotelId).then(setRoomTypes).catch(() => setRoomTypes([])); }, [row.hotelId]);
  const n = row.normalized;
  const run = (p: () => Promise<HotelToInboxRow>, ok: string) => {
    setBusy(true);
    p()
      .then((r) => {
        if (r.state === 'applied' || r.state === 'ignored') { showAlert(ok, { variant: 'success' }); onDone(); }
        else { showAlert(k('stillWaiting', { state: k(`state.${r.state}`) }), { variant: 'info' }); onDone(); }
      })
      .catch((e) => showAlert(hotelErrorText(t, e, k('actionError')), { variant: 'error' }))
      .finally(() => setBusy(false));
  };
  const open = row.state !== 'applied' && row.state !== 'ignored';
  const forceable = row.state === 'needs_decision' && row.blockers.every((b) => ['closed_days', 'no_availability', 'in_house_change', 'resurrect', 'missing_in_file', 'ai_check', 'manual_match'].includes(b.code));
  const candidates = row.blockers.find((b) => b.code === 'manual_match')?.candidates || [];
  const val = (field: string, v: unknown) => {
    if (v === null || v === undefined || v === '') return '—';
    if (field === 'checkIn' || field === 'checkOut') return fmtDate(String(v), lang);
    if (field === 'roomTypeId') return roomTypes.find((r) => r.id === v)?.name || '—';
    if (field === 'status') return t(`crm.hotels.reservations.status.${v}`, { defaultValue: String(v) });
    if (Array.isArray(v)) return v.length ? v.join(', ') : '—';
    return String(v);
  };
  const diffRows = row.diff ? FIELD_ORDER.filter((f) => row.diff![f]).concat(Object.keys(row.diff).filter((f) => !FIELD_ORDER.includes(f))) : [];

  return createPortal(
    <div className="px-scope">
      <div className="lv-backdrop htl-sheet-back" onClick={onClose} />
      <div className="lv-sheet-right htl-sheet" role="dialog" aria-modal="true">
        <div className="htl-sheet-head">
          <div>
            <h3>{k('voucherTitle', { voucher: row.voucherNo || '—' })}</h3>
            <div className="htl-sub" style={{ marginTop: 4, display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
              <KindBadge kind={row.kind} /><StateBadge state={row.state} />
              <span>{connName} · {new Date(row.receivedAt).toLocaleString(lang)}</span>
            </div>
          </div>
          <button onClick={onClose} aria-label={t('crm.hotels.common.cancel')}><Ic d={HTL_ICON.x} size={16} /></button>
        </div>
        <div className="htl-sheet-body">
          {row.blockers.length > 0 && (
            <div className="pe-box warn to-box">
              {row.blockers.map((b, i) => <div key={i}><b>{k(`blocker.${b.code}`, { value: b.value || '' })}</b> — {k(`blockerHint.${b.code}`)}</div>)}
            </div>
          )}
          {row.state === 'failed' && row.error && <div className="pe-box warn to-box"><b>{k('failed')}</b> — {row.error}</div>}
          {row.flags.filter((f) => f.code !== 'from_ai').length > 0 && (
            <div className="to-flags">{row.flags.filter((f) => f.code !== 'from_ai').map((f, i) => <span key={i}>{k(`flag.${f.code}`, { value: f.value ?? '' })}</span>)}</div>
          )}
          {row.flags.some((f) => f.code === 'from_ai') && <div className="htl-hint">{k('fromAi')}</div>}

          <div className="to-facts">
            <div><span>{k('col.partner')}</span><b>{n.agencyName || row.externalAgency || '—'}</b>{n.operatorName && <em>{n.operatorName}</em>}</div>
            <div><span>{k('col.stay')}</span><b>{fmtDate(n.checkIn, lang)} — {fmtDate(n.checkOut, lang)}</b><em>{k('nights', { count: Math.round((Date.parse(n.checkOut) - Date.parse(n.checkIn)) / 86400000) })}</em></div>
            <div><span>{k('col.room')}</span><b>{n.roomName || n.roomCode}</b><em>{n.boardName || n.boardCode || '—'}</em></div>
            <div><span>{k('col.guests')}</span><b>{k('pax', { adults: n.adults, children: n.childAges.length })}</b><em>{n.childAges.length ? k('ages', { list: n.childAges.join(', ') }) : '—'}</em></div>
            <div><span>{k('col.price')}</span><b>{n.price ? `${n.price.toLocaleString(lang)} ${n.currency || ''}` : '—'}</b><em>{row.ourAmount ? k('ours', { amount: Number(row.ourAmount).toLocaleString(lang) }) : k('oursNone')}</em></div>
            <div><span>{k('quota')}</span><b>{n.quotaType ? k(`quotaType.${n.quotaType}`) : '—'}</b><em>{k(`resStatus.${n.status}`)}</em></div>
          </div>

          {n.guests.length > 0 && (
            <>
              <h4 className="to-h4">{k('guestList')}</h4>
              <div className="to-guests">
                {n.guests.map((g, i) => (
                  <div key={i}><b>{g.fullName}</b><span>{[g.birthDate && fmtDate(g.birthDate, lang), g.nationality, g.arrivalFlight && `✈ ${g.arrivalFlight}`].filter(Boolean).join(' · ')}</span></div>
                ))}
              </div>
            </>
          )}
          {n.note && <><h4 className="to-h4">{k('toNote')}</h4><p className="htl-sub" style={{ whiteSpace: 'pre-wrap' }}>{n.note}</p></>}

          {diffRows.length > 0 && (
            <>
              <h4 className="to-h4">{row.state === 'applied' ? k('changed') : k('willChange')}</h4>
              <div className="bk-table-wrap">
                <table className="bk-table to-diff">
                  <thead><tr><th>{k('field')}</th><th>{k('was')}</th><th>{k('becomes')}</th></tr></thead>
                  <tbody>
                    {diffRows.map((f) => (
                      <tr key={f}><td>{k(`fieldName.${f}`, { defaultValue: f })}</td><td className="was">{val(f, row.diff![f][0])}</td><td className="now">{val(f, row.diff![f][1])}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {candidates.length > 0 && open && (
            <>
              <h4 className="to-h4">{k('candidates')}</h4>
              <div className="to-cands">
                {candidates.map((c) => (
                  <div key={c.id}>
                    <div><b>{c.guestName}</b><span>{fmtDate(c.checkIn, lang)} — {fmtDate(c.checkOut, lang)} · {t(`crm.hotels.reservations.status.${c.status}`, { defaultValue: c.status })}</span></div>
                    <button type="button" className="btn btn-sm" disabled={busy} onClick={() => run(() => linkToInbox(row.id, c.id), k('linked'))}>{k('link')}</button>
                  </div>
                ))}
              </div>
            </>
          )}
          {row.reservation && <div className="htl-hint" style={{ marginTop: 12 }}>{k('reservationLink', { guest: row.reservation.guestName, status: t(`crm.hotels.reservations.status.${row.reservation.status}`, { defaultValue: row.reservation.status }) })} · <a href={`/hotels/reservations?reservation=${row.reservation.id}`}>{k('openReservation')}</a></div>}
        </div>
        {open && (
          <div className="htl-sheet-foot">
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => run(() => ignoreToInbox(row.id), k('ignored'))}>{k('ignore')}</button>
            {(row.state === 'failed' || row.state === 'needs_mapping') && <button type="button" className="btn" disabled={busy} onClick={() => run(() => retryToInbox(row.id), k('applied'))}>{k('retry')}</button>}
            {row.state === 'pending' && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => run(() => acceptToInbox(row.id), k('applied'))}>{k('accept')}</button>}
            {forceable && (
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={async () => {
                  if (await showConfirm(k('forceConfirm'), { title: k('forceTitle'), confirmLabel: k('force') })) run(() => acceptToInbox(row.id, true), k('applied'));
                }}
              >
                {candidates.length ? k('createSeparate') : k('force')}
              </button>
            )}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
};

/* ============================== Подключения ============================== */

const ConnectionsTab: React.FC<{ conns: HotelToConnection[]; onEdit: (c: HotelToConnection) => void; onChanged: () => void }> = ({ conns, onEdit, onChanged }) => {
  const { t, k, lang } = useK();
  const { showAlert, showConfirm } = useAlertModal();
  const [busy, setBusy] = useState<string | null>(null);
  const [sheetFor, setSheetFor] = useState<HotelToConnection | null>(null);
  const [mailFor, setMailFor] = useState<HotelToConnection | null>(null);
  const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString(lang, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
  const run = async (key: string, p: () => Promise<unknown>, ok?: (r: any) => string) => {
    setBusy(key);
    try {
      const r = await p();
      if (ok) showAlert(ok(r), { variant: 'success' });
      onChanged();
    } catch (e) {
      showAlert(hotelErrorText(t, e, k('actionError')), { variant: 'error' });
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="to-conns lv-stagger">
      {conns.map((c) => {
        const waiting = Object.values(c.waiting || {}).reduce((a, b) => a + (b || 0), 0);
        const paused = c.backoffUntil && new Date(c.backoffUntil) > new Date();
        return (
          <div key={c.id} className="htl-panel to-conn">
            <div className="to-conn-head">
              <div>
                <div className="to-conn-name">{c.name}<span className={`to-status st-${c.status}`}>{k(`connStatus.${c.status}`)}</span></div>
                <div className="htl-sub">{k(`provider.${c.provider}`)} · {k(`mode.${c.mode}`)}{c.provider === 'sejour' && c.externalHotelId ? ` · paximumId ${c.externalHotelId}` : ''}</div>
              </div>
              <div className="to-conn-actions">
                {c.provider === 'sejour' && (
                  <>
                    <button type="button" className="btn btn-sm" disabled={!!busy} onClick={() => run(`t${c.id}`, () => testToConnection(c.id), (r) => (r.ok ? k('testOk', { count: r.agencies?.length || 0 }) : k('testFail', { error: r.error })))}>{k('test')}</button>
                    <button type="button" className="btn btn-sm" disabled={!!busy || c.status === 'paused'} onClick={() => run(`p${c.id}`, () => pullToConnection(c.id), (r) => k('pulled', r))}>{k('pullNow')}</button>
                  </>
                )}
                {c.provider === 'excel' && <button type="button" className="btn btn-sm" onClick={() => setSheetFor(c)}><Ic d={HTL_ICON.download} size={12} />{k('uploadFile')}</button>}
                {c.provider === 'email' && <button type="button" className="btn btn-sm" onClick={() => setMailFor(c)}>{k('parseMail')}</button>}
                <button type="button" className="btn btn-sm" onClick={() => onEdit(c)}>{k('settings')}</button>
                <button type="button" className="btn btn-sm" disabled={!!busy} onClick={() => run(`s${c.id}`, () => updateToConnection(c.id, { status: c.status === 'paused' ? 'active' : 'paused' }))}>{c.status === 'paused' ? k('resume') : k('pause')}</button>
                <button
                  type="button"
                  className="btn-icon btn-icon-danger"
                  aria-label={k('remove')}
                  onClick={async () => { if (await showConfirm(k('removeConfirm', { name: c.name }), { title: k('remove'), confirmLabel: k('remove'), danger: true })) void run(`d${c.id}`, () => deleteToConnection(c.id)); }}
                >
                  <Ic d={HTL_ICON.x} size={14} />
                </button>
              </div>
            </div>
            <div className="ch-kpis">
              <div><span>{k('lastPull')}</span><b>{fmt(c.lastPullAt)}</b><em>{k('lastOk', { at: fmt(c.lastSuccessAt) })}</em></div>
              <div><span>{k('waitingLbl')}</span><b>{waiting}</b><em>{k('waitingHint', { mapping: c.waiting.needs_mapping || 0, decision: c.waiting.needs_decision || 0 })}</em></div>
              <div><span>{k('unmappedLbl')}</span><b>{c.unmapped}</b><em>{k('unmappedHint')}</em></div>
              <div><span>{k('priceDiffLbl')}</span><b>{c.settings.priceDiffPct ?? 2}%</b><em>{c.settings.autoConfirm ? k('autoConfirmOn') : k('autoConfirmOff')}</em></div>
            </div>
            {c.lastError && <div className="pe-box warn">{c.lastError}{paused ? ` · ${k('pausedUntil', { at: fmt(c.backoffUntil) })}` : ''}</div>}
            {c.provider === 'sejour' && <div className="htl-hint">{k('sejourHint')}</div>}
            {c.provider === 'email' && <div className="htl-hint">{(c.settings.senders || []).length ? k('mailHintSenders', { list: (c.settings.senders || []).join(', ') }) : k('mailHintManual')}</div>}
          </div>
        );
      })}
      {sheetFor && <SheetDialog conn={sheetFor} onClose={() => setSheetFor(null)} onDone={() => { setSheetFor(null); onChanged(); }} />}
      {mailFor && <MailDialog conn={mailFor} onClose={() => setMailFor(null)} onDone={() => { setMailFor(null); onChanged(); }} />}
    </div>
  );
};

const ConnectionSheet: React.FC<{ hotelId: string; conn: HotelToConnection | null; onClose: () => void; onSaved: () => void }> = ({ hotelId, conn, onClose, onSaved }) => {
  const { t, k } = useK();
  const { showAlert } = useAlertModal();
  const [partners, setPartners] = useState<Array<{ id: string; name: string }>>([]);
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({
    provider: (conn?.provider || 'sejour') as HotelToProvider,
    name: conn?.name || '',
    mode: conn?.mode || 'manual',
    login: conn?.login || '',
    password: '',
    externalHotelId: conn?.externalHotelId || '',
    externalHotelName: conn?.externalHotelName || '',
    baseUrl: conn?.settings.baseUrl || '',
    environment: conn?.environment || 'production',
    defaultAgencyId: conn?.settings.defaultAgencyId || '',
    priceDiffPct: String(conn?.settings.priceDiffPct ?? 2),
    autoConfirm: !!conn?.settings.autoConfirm,
    aheadDays: String(conn?.settings.aheadDays ?? 400),
    senders: (conn?.settings.senders || []).join(', '),
  });
  useEffect(() => { void fetchPartners().then((p) => setPartners(p.map((x: any) => ({ id: x.id, name: x.name })))).catch(() => setPartners([])); }, []);
  const sejour = f.provider === 'sejour';
  const valid = sejour ? !!f.login.trim() && (!!conn?.hasPassword || !!f.password) && !!f.externalHotelId.trim() : true;
  const save = () => {
    setBusy(true);
    const dto: any = {
      name: f.name.trim(),
      mode: f.provider === 'email' ? 'manual' : f.mode,
      settings: {
        defaultAgencyId: f.defaultAgencyId || null,
        priceDiffPct: Number(f.priceDiffPct.replace(',', '.')) || 0,
        autoConfirm: f.autoConfirm,
        ...(sejour ? { baseUrl: f.baseUrl.trim() || null, aheadDays: Number(f.aheadDays) || 400 } : {}),
        ...(f.provider === 'email' ? { senders: f.senders } : {}),
      },
    };
    if (sejour) {
      dto.login = f.login.trim();
      if (f.password) dto.password = f.password;
      dto.externalHotelId = f.externalHotelId.trim();
      dto.externalHotelName = f.externalHotelName.trim() || null;
      dto.environment = f.environment;
    }
    const p = conn ? updateToConnection(conn.id, dto) : createToConnection({ ...dto, hotelId, provider: f.provider });
    p.then(() => { showAlert(k('saved'), { variant: 'success' }); onSaved(); })
      .catch((e) => showAlert(hotelErrorText(t, e, k('actionError')), { variant: 'error' }))
      .finally(() => setBusy(false));
  };
  return createPortal(
    <div className="px-scope">
      <div className="lv-backdrop htl-sheet-back" onClick={onClose} />
      <div className="lv-sheet-right htl-sheet" role="dialog" aria-modal="true">
        <div className="htl-sheet-head">
          <div><h3>{conn ? k('editConnection') : k('addConnection')}</h3><div className="htl-sub" style={{ marginTop: 4 }}>{k('connectionHint')}</div></div>
          <button onClick={onClose} aria-label={t('crm.hotels.common.cancel')}><Ic d={HTL_ICON.x} size={16} /></button>
        </div>
        <div className="htl-sheet-body">
          {!conn && (
            <div className="to-providers">
              {(['sejour', 'excel', 'email'] as HotelToProvider[]).map((p) => (
                <button key={p} type="button" className={f.provider === p ? 'on' : ''} onClick={() => setF({ ...f, provider: p })}>
                  <b>{k(`provider.${p}`)}</b><span>{k(`providerHint.${p}`)}</span>
                </button>
              ))}
            </div>
          )}
          <div className="htl-form" style={{ gridTemplateColumns: 'repeat(2, minmax(0,1fr))' }}>
            <div className="htl-f" style={{ gridColumn: 'span 2' }}><label>{k('f.name')}</label><input value={f.name} placeholder={k(`provider.${f.provider}`)} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
            {sejour && (
              <>
                <div className="htl-f"><label>{k('f.login')} *</label><input autoComplete="off" value={f.login} onChange={(e) => setF({ ...f, login: e.target.value })} /></div>
                <div className="htl-f"><label>{k('f.password')}{conn?.hasPassword ? '' : ' *'}</label><input type="password" autoComplete="new-password" value={f.password} placeholder={conn?.passwordMask || ''} onChange={(e) => setF({ ...f, password: e.target.value })} /></div>
                <div className="htl-f"><label>{k('f.paximumId')} *</label><input value={f.externalHotelId} onChange={(e) => setF({ ...f, externalHotelId: e.target.value })} /></div>
                <div className="htl-f"><label>{k('f.hotelName2')}</label><input value={f.externalHotelName} onChange={(e) => setF({ ...f, externalHotelName: e.target.value })} /></div>
                <div className="htl-f" style={{ gridColumn: 'span 2' }}><label>{k('f.baseUrl')}</label><input value={f.baseUrl} placeholder="https://admin.stage.hotel2sejour.com" onChange={(e) => setF({ ...f, baseUrl: e.target.value })} /><div className="htl-hint">{k('f.baseUrlHint')}</div></div>
                <div className="htl-f"><label>{k('f.aheadDays')}</label><input inputMode="numeric" value={f.aheadDays} onChange={(e) => setF({ ...f, aheadDays: e.target.value })} /></div>
                <div className="htl-f"><label>{k('f.environment')}</label>
                  <select value={f.environment} onChange={(e) => setF({ ...f, environment: e.target.value })}><option value="production">{k('env.production')}</option><option value="test">{k('env.test')}</option></select>
                </div>
              </>
            )}
            {f.provider === 'email' && (
              <div className="htl-f" style={{ gridColumn: 'span 2' }}><label>{k('f.senders')}</label><input value={f.senders} placeholder="reservations@anex.com, pegas.com" onChange={(e) => setF({ ...f, senders: e.target.value })} /><div className="htl-hint">{k('f.sendersHint')}</div></div>
            )}
            <div className="htl-f" style={{ gridColumn: 'span 2' }}><label>{k('f.defaultAgency')}</label>
              <select value={f.defaultAgencyId} onChange={(e) => setF({ ...f, defaultAgencyId: e.target.value })}>
                <option value="">{k('f.noDefaultAgency')}</option>
                {partners.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <div className="htl-hint">{k('f.defaultAgencyHint')}</div>
            </div>
            <div className="htl-f"><label>{k('f.mode')}</label>
              <select value={f.provider === 'email' ? 'manual' : f.mode} disabled={f.provider === 'email'} onChange={(e) => setF({ ...f, mode: e.target.value as 'manual' | 'auto' })}>
                <option value="manual">{k('mode.manual')}</option>
                <option value="auto">{k('mode.auto')}</option>
              </select>
            </div>
            <div className="htl-f"><label>{k('f.priceDiff')}</label><input inputMode="decimal" value={f.priceDiffPct} onChange={(e) => setF({ ...f, priceDiffPct: e.target.value })} /></div>
            <label className="rtp-check" style={{ gridColumn: 'span 2' }}><input type="checkbox" checked={f.autoConfirm} onChange={(e) => setF({ ...f, autoConfirm: e.target.checked })} />{k('f.autoConfirm')}</label>
          </div>
          <div className="htl-hint" style={{ marginTop: 10 }}>{f.provider === 'email' ? k('mode.emailOnlyManual') : k(`modeHint.${f.mode}`)}</div>
        </div>
        <div className="htl-sheet-foot">
          <button type="button" className="btn" onClick={onClose}>{t('crm.hotels.common.cancel')}</button>
          <button type="button" className="btn btn-primary" disabled={!valid || busy} onClick={save}>{k('save')}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
};

const FILE_FIELDS = ['voucher', 'checkIn', 'checkOut', 'nights', 'room', 'board', 'adults', 'children', 'childAges', 'guest', 'birthDate', 'nationality', 'agency', 'operator', 'price', 'currency', 'status', 'note', 'flight'];

const SheetDialog: React.FC<{ conn: HotelToConnection; onClose: () => void; onDone: () => void }> = ({ conn, onClose, onDone }) => {
  const { t, k, lang } = useK();
  const { showAlert } = useAlertModal();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [pv, setPv] = useState<HotelToSheetPreview | null>(null);
  const [cols, setCols] = useState<Record<string, string>>({});
  const [missing, setMissing] = useState(true);
  const [busy, setBusy] = useState(false);
  const preview = (f: File, c?: Record<string, string>) => {
    setBusy(true);
    previewToSheet(conn.id, f, c)
      .then((r) => { setPv(r); setCols(r.detected); })
      .catch((e) => showAlert(hotelErrorText(t, e, k('fileError')), { variant: 'error' }))
      .finally(() => setBusy(false));
  };
  const apply = () => {
    if (!file) return;
    setBusy(true);
    importToSheet(conn.id, file, cols, missing)
      .then((r) => { showAlert(k('imported', { created: r.created, duplicates: r.duplicates, applied: r.applied, waiting: r.waiting, missing: r.missing || 0 }), { variant: 'success' }); onDone(); })
      .catch((e) => showAlert(hotelErrorText(t, e, k('fileError')), { variant: 'error' }))
      .finally(() => setBusy(false));
  };
  return (
    <Dialog
      wide
      title={k('sheetTitle', { name: conn.name })}
      onClose={onClose}
      foot={<><button type="button" className="btn" onClick={onClose}>{t('crm.hotels.common.cancel')}</button><button type="button" className="btn btn-primary" disabled={!pv || !pv.total || busy} onClick={apply}>{k('sheetImport', { count: pv?.total || 0 })}</button></>}
    >
      <input ref={input} type="file" hidden accept=".xlsx,.csv" onChange={(e) => { const f = e.target.files?.[0] || null; setFile(f); setPv(null); if (f) preview(f); }} />
      <div className="to-file">
        <button type="button" className="btn" onClick={() => input.current?.click()}>{k('chooseFile')}</button>
        <span className="htl-sub">{file ? file.name : k('sheetHint')}</span>
      </div>
      {pv && (
        <>
          <div className="htl-hint" style={{ margin: '10px 0' }}>{k('sheetFound', { rows: pv.rows, total: pv.total })}</div>
          <div className="to-colmap">
            {FILE_FIELDS.map((fld) => (
              <label key={fld} className={cols[fld] ? 'on' : ''}>
                <span>{k(`sheetField.${fld}`)}{['voucher', 'checkIn', 'room'].includes(fld) ? ' *' : ''}</span>
                <select value={cols[fld] || ''} onChange={(e) => { const next = { ...cols }; if (e.target.value) next[fld] = e.target.value; else delete next[fld]; setCols(next); if (file) preview(file, next); }}>
                  <option value="">—</option>
                  {pv.columns.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
            ))}
          </div>
          {pv.revisions.length > 0 && (
            <div className="bk-table-wrap" style={{ marginTop: 12 }}>
              <table className="bk-table">
                <thead><tr><th>{k('col.voucher')}</th><th>{k('col.stay')}</th><th>{k('col.room')}</th><th>{k('col.guests')}</th><th className="num">{k('col.price')}</th></tr></thead>
                <tbody>
                  {pv.revisions.slice(0, 8).map((r) => (
                    <tr key={r.externalKey}><td className="mono">{r.externalKey}</td><td className="mono">{fmtDate(r.checkIn, lang)} — {fmtDate(r.checkOut, lang)}</td><td>{r.roomName || r.roomCode}</td><td>{r.guests.map((g) => g.fullName).join(', ') || k('pax', { adults: r.adults, children: r.childAges.length })}</td><td className="num mono">{r.price ?? '—'}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {pv.errors.length > 0 && <div className="pe-box warn" style={{ marginTop: 10 }}>{pv.errors.slice(0, 6).map((e) => <div key={e.row}>{k('rowError', e)}</div>)}</div>}
          <label className="rtp-check" style={{ marginTop: 12 }}><input type="checkbox" checked={missing} onChange={(e) => setMissing(e.target.checked)} />{k('detectMissing')}</label>
        </>
      )}
    </Dialog>
  );
};

const MailDialog: React.FC<{ conn: HotelToConnection; onClose: () => void; onDone: () => void }> = ({ conn, onClose, onDone }) => {
  const { t, k } = useK();
  const { showAlert } = useAlertModal();
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [subject, setSubject] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const go = () => {
    setBusy(true);
    parseToMail(conn.id, { text, subject, file })
      .then((r) => { showAlert(r.created ? k('mailParsed', { count: r.created }) : k('mailNothing'), { variant: r.created ? 'success' : 'info' }); onDone(); })
      .catch((e) => showAlert(hotelErrorText(t, e, k('mailError')), { variant: 'error' }))
      .finally(() => setBusy(false));
  };
  return (
    <Dialog
      title={k('mailTitle')}
      onClose={onClose}
      foot={<><button type="button" className="btn" onClick={onClose}>{t('crm.hotels.common.cancel')}</button><button type="button" className="btn btn-primary" disabled={busy || (text.trim().length < 20 && !file)} onClick={go}>{busy ? k('mailBusy') : k('mailGo')}</button></>}
    >
      <div className="htl-hint" style={{ marginBottom: 10 }}>{k('mailHint')}</div>
      <div className="htl-form" style={{ gridTemplateColumns: '1fr' }}>
        <div className="htl-f"><label>{k('mailSubject')}</label><input value={subject} onChange={(e) => setSubject(e.target.value)} /></div>
        <div className="htl-f"><label>{k('mailText')}</label><textarea rows={9} value={text} onChange={(e) => setText(e.target.value)} /></div>
      </div>
      <input ref={input} type="file" hidden accept="application/pdf,.pdf" onChange={(e) => setFile(e.target.files?.[0] || null)} />
      <div className="to-file" style={{ marginTop: 10 }}>
        <button type="button" className="btn btn-sm" onClick={() => input.current?.click()}>{k('mailPdf')}</button>
        <span className="htl-sub">{file ? file.name : k('mailPdfHint')}</span>
      </div>
    </Dialog>
  );
};

/* ============================== Сопоставление ============================== */

const MappingTab: React.FC<{ hotelId: string; conns: HotelToConnection[]; connectionId: string; onPick: (id: string) => void; onChanged: () => void }> = ({ hotelId, conns, connectionId, onPick, onChanged }) => {
  const { t, k } = useK();
  const { showAlert } = useAlertModal();
  const [rows, setRows] = useState<HotelToMapping[] | null>(null);
  const [roomTypes, setRoomTypes] = useState<HotelRoomType[]>([]);
  const [occs, setOccs] = useState<Record<string, HotelRoomOccupancyType[]>>({});
  const [partners, setPartners] = useState<Array<{ id: string; name: string }>>([]);
  const load = useCallback(() => { void fetchToMappings(connectionId).then(setRows).catch(() => setRows([])); }, [connectionId]);
  useEffect(() => { setRows(null); load(); }, [load]);
  useEffect(() => {
    void fetchRoomTypes(hotelId).then(async (list) => {
      setRoomTypes(list);
      const pairs = await Promise.all(list.map(async (rt) => [rt.id, await fetchOccupancyTypes(rt.id).catch(() => [])] as const));
      setOccs(Object.fromEntries(pairs));
    }).catch(() => setRoomTypes([]));
    void fetchPartners().then((p) => setPartners(p.map((x: any) => ({ id: x.id, name: x.name })))).catch(() => setPartners([]));
  }, [hotelId]);
  const save = (m: HotelToMapping, patch: Partial<HotelToMapping>) => {
    setRows((prev) => (prev || []).map((r) => (r.id === m.id ? { ...r, ...patch } : r)));
    saveToMapping(m.id, patch)
      .then(() => { onChanged(); })
      .catch((e) => { showAlert(hotelErrorText(t, e, k('actionError')), { variant: 'error' }); load(); });
  };
  const mapped = (m: HotelToMapping) => m.ignored || (m.kind === 'room' ? !!m.roomTypeId : m.kind === 'board' ? !!m.boardType : m.kind === 'agency' ? !!m.agencyId : true);
  const sorted = useMemo(() => [...(rows || [])].sort((a, b) => Number(mapped(a)) - Number(mapped(b)) || a.kind.localeCompare(b.kind) || a.externalCode.localeCompare(b.externalCode)), [rows]);

  return (
    <>
      <div className="to-filters">
        <div className="to-chips">
          {conns.map((c) => (
            <button key={c.id} type="button" className={c.id === connectionId ? 'on' : ''} onClick={() => onPick(c.id)}>{c.name}{c.unmapped > 0 && <span>{c.unmapped}</span>}</button>
          ))}
        </div>
      </div>
      <p className="htl-sub" style={{ margin: '0 0 12px' }}>{k('mappingHint')}</p>
      {!rows ? (
        <div className="htl-rack-skel">{[0, 1].map((i) => <div key={i} />)}</div>
      ) : !rows.length ? (
        <div className="htl-empty"><h4>{k('mappingEmpty')}</h4><p>{k('mappingEmptyHint')}</p></div>
      ) : (
        <div className="bk-table-wrap">
          <table className="bk-table to-map">
            <thead><tr><th>{k('map.kind')}</th><th>{k('map.code')}</th><th>{k('map.name')}</th><th className="num">{k('map.seen')}</th><th>{k('map.ours')}</th><th>{k('map.ignore')}</th></tr></thead>
            <tbody>
              {sorted.map((m) => (
                <tr key={m.id} className={mapped(m) ? '' : 'unmapped'}>
                  <td>{k(`map.kinds.${m.kind}`)}</td>
                  <td className="mono">{m.externalCode}</td>
                  <td>{m.externalName || '—'}</td>
                  <td className="num mono">{m.seenCount}</td>
                  <td>
                    {m.kind === 'room' && (
                      <div className="to-map-room">
                        <select value={m.roomTypeId || ''} disabled={m.ignored} onChange={(e) => save(m, { roomTypeId: e.target.value || null, occupancyTypeId: null })}>
                          <option value="">{k('map.notMapped')}</option>
                          {roomTypes.map((rt) => <option key={rt.id} value={rt.id}>{rt.name}</option>)}
                        </select>
                        {m.roomTypeId && (occs[m.roomTypeId] || []).length > 0 && (
                          <select value={m.occupancyTypeId || ''} onChange={(e) => save(m, { occupancyTypeId: e.target.value || null })}>
                            <option value="">{k('map.occAuto')}</option>
                            {(occs[m.roomTypeId] || []).map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                          </select>
                        )}
                      </div>
                    )}
                    {m.kind === 'board' && (
                      <select value={m.boardType || ''} disabled={m.ignored} onChange={(e) => save(m, { boardType: e.target.value || null })}>
                        <option value="">{k('map.notMapped')}</option>
                        {HOTEL_BOARD_TYPES.map((b) => <option key={b} value={b}>{b} · {t(`crm.hotels.board.${b}`)}</option>)}
                      </select>
                    )}
                    {m.kind === 'agency' && (
                      <select value={m.agencyId || ''} disabled={m.ignored} onChange={(e) => save(m, { agencyId: e.target.value || null })}>
                        <option value="">{k('map.notMapped')}</option>
                        {partners.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                      </select>
                    )}
                    {m.kind === 'operator' && (
                      <input
                        key={`${m.id}-${m.label}`}
                        defaultValue={m.label || ''}
                        placeholder={m.externalName || m.externalCode}
                        onBlur={(e) => e.target.value.trim() !== (m.label || '') && save(m, { label: e.target.value.trim() || null })}
                      />
                    )}
                  </td>
                  <td><input type="checkbox" aria-label={k('map.ignore')} checked={m.ignored} onChange={(e) => save(m, { ignored: e.target.checked })} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
};

export default HotelTourOperatorsPage;
