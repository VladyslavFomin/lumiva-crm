import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { MainLayout } from '../../layout/MainLayout';
import { PageHelpButton } from '../../components/help/PageHelpButton';
import { useAlertModal } from '../../contexts/AlertModalContext';
import { HotelsSubnav } from './HotelsSubnav';
import { Ic, HTL_ICON } from './HotelIcons';
import { hotelErrorText } from './ReservationLifecycle';
import { useHotelLive } from './useHotelLive';
import {
  fetchHotels,
  fetchSiteRequests,
  fillSiteDemo,
  updateSiteRequest,
  type Hotel,
  type HotelSiteRequest,
  type HotelSiteRequestStatus,
} from '../../api/hotels';
import { SiteCatalogTab } from './website/SiteCatalogTab';
import { SiteContentTab } from './website/SiteContentTab';
import { SiteKeysTab } from './website/SiteKeysTab';
import './hotels-design.css';

const TABS = ['requests', 'catalog', 'content', 'keys'] as const;
type Tab = (typeof TABS)[number];
const day = (iso: string) => iso.split('-').reverse().join('.');

/** Сайт отеля: заявки с сайта, каталог услуг, тексты и номера, ключ доступа */
export const HotelWebsitePage: React.FC = () => {
  const { t } = useTranslation();
  const k = (key: string, o?: Record<string, unknown>) => t(`crm.hotels.website.${key}`, o);
  const { showAlert, showConfirm } = useAlertModal();
  const [sp, setSp] = useSearchParams();
  const [hotels, setHotels] = useState<Hotel[] | null>(null);
  const [version, setVersion] = useState(0);
  const hotelId = sp.get('hotelId') || hotels?.[0]?.id || '';
  const hotel = hotels?.find((h) => h.id === hotelId);
  const tab: Tab = (TABS as readonly string[]).includes(sp.get('tab') || '') ? (sp.get('tab') as Tab) : 'requests';
  useEffect(() => { fetchHotels().then(setHotels).catch(() => setHotels([])); }, []);

  const demo = async () => {
    if (!(await showConfirm(k('demoBody'), { title: k('demo'), confirmLabel: k('demoOk') }))) return;
    fillSiteDemo(hotelId)
      .then((r) => {
        const n = Object.keys(r.added).length;
        showAlert(n ? k('demoDone') : k('demoNothing'), { variant: 'success' });
        setVersion((v) => v + 1);
      })
      .catch((e) => showAlert(hotelErrorText(t, e, k('error')), { variant: 'error' }));
  };

  return (
    <MainLayout>
      <PageHelpButton topic="hotelWebsite" />
      <div className="px-scope">
        <HotelsSubnav active="website" />
        <div className="htl-hero">
          <div>
            <div className="kicker"><span className="dot" />{k('kicker')}</div>
            <h1>{k('title')}</h1>
            <p className="sub">{k('subtitle')}</p>
          </div>
          <div className="htl-hero-r">
            <button type="button" className="btn" disabled={!hotel} onClick={demo}>{k('demo')}</button>
          </div>
        </div>
        <div className="htl-toolbar">
          <select className="htl-select" value={hotelId} onChange={(e) => setSp({ hotelId: e.target.value, tab })} aria-label={k('hotel')}>
            {(hotels || []).map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
          </select>
          <div className="bk-savedviews" style={{ flex: 'none' }}>
            {TABS.map((x) => <div key={x} className={`bk-sv-tab${tab === x ? ' active' : ''}`} onClick={() => setSp({ hotelId, tab: x })}>{k(`tabs.${x}`)}</div>)}
          </div>
        </div>
        {!hotels ? (
          <div className="htl-rack-skel">{[0, 1, 2].map((i) => <div key={i} />)}</div>
        ) : !hotel ? (
          <div className="htl-empty"><h4>{k('noHotels')}</h4><p>{k('noHotelsHint')}</p></div>
        ) : (
          <React.Fragment key={`${hotel.id}:${version}`}>
            {tab === 'requests' && <RequestsTab hotel={hotel} />}
            {tab === 'catalog' && <SiteCatalogTab hotel={hotel} />}
            {tab === 'content' && <SiteContentTab hotel={hotel} />}
            {tab === 'keys' && <SiteKeysTab hotel={hotel} />}
          </React.Fragment>
        )}
      </div>
    </MainLayout>
  );
};

const RequestsTab: React.FC<{ hotel: Hotel }> = ({ hotel }) => {
  const { t } = useTranslation();
  const k = (key: string, o?: Record<string, unknown>) => t(`crm.hotels.website.${key}`, o);
  const { showAlert, showConfirm } = useAlertModal();
  const [filter, setFilter] = useState<'new' | 'confirmed' | 'all'>('new');
  const [data, setData] = useState<Awaited<ReturnType<typeof fetchSiteRequests>> | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const load = useCallback(
    () => fetchSiteRequests({ hotelId: hotel.id, status: filter === 'all' ? undefined : filter })
      .then((d) => { setData(d); setFailed(null); })
      .catch((e) => setFailed((e as Error).message)),
    [hotel.id, filter],
  );
  useEffect(() => { void load(); }, [load]);
  useHotelLive(['site_request'], () => void load(), 300);

  const act = (r: HotelSiteRequest, dto: Parameters<typeof updateSiteRequest>[1]) =>
    updateSiteRequest(r.id, dto).then(() => load()).catch((e) => showAlert(hotelErrorText(t, e, k('error')), { variant: 'error' }));

  return (
    <>
      <div className="htl-seg" style={{ marginBottom: 14 }}>
        {(['new', 'confirmed', 'all'] as const).map((f) => (
          <button key={f} type="button" className={filter === f ? 'on' : ''} onClick={() => { setData(null); setFilter(f); }}>{k(`filter.${f}`)}{f === 'new' && data?.newCount ? ` · ${data.newCount}` : ''}</button>
        ))}
      </div>
      {failed ? (
        <div className="htl-empty"><h4>{k('loadError')}</h4><p>{failed}</p></div>
      ) : !data ? (
        <div className="htl-rack-skel">{[0, 1, 2].map((i) => <div key={i} />)}</div>
      ) : !data.items.length ? (
        <div className="htl-empty"><h4>{k('empty')}</h4><p>{k('emptyHint')}</p></div>
      ) : (
        <div className="gc-list">
          {data.items.map((r) => (
            <RequestCard
              key={r.id}
              r={r}
              currency={data.currency}
              onAct={(dto) => act(r, dto)}
              onCharge={async () => {
                if (await showConfirm(k('chargeBody', { sum: `${r.amount} ${data.currency}` }), { title: k('charge'), confirmLabel: k('charge') })) void act(r, { charge: true });
              }}
            />
          ))}
        </div>
      )}
    </>
  );
};

const RequestCard: React.FC<{ r: HotelSiteRequest; currency: string; onAct: (dto: { status?: HotelSiteRequestStatus; reply?: string; note?: string }) => void; onCharge: () => void }> = ({ r, currency, onAct, onCharge }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const k = (key: string, o?: Record<string, unknown>) => t(`crm.hotels.website.${key}`, o);
  const [replying, setReplying] = useState(false);
  const [reply, setReply] = useState(r.reply || '');
  const open = r.status === 'new' || r.status === 'confirmed';
  const d = r.data as { dates?: string[]; pickup?: string; childAge?: number; when?: string; room?: string; checkIn?: string; checkOut?: string; guests?: string };
  const facts = [
    r.date && (d.dates?.length ? d.dates.map(day).join(', ') : `${day(r.date)}${r.time ? `, ${r.time}` : ''}`),
    d.when,
    d.checkIn && d.checkOut && `${day(d.checkIn)} — ${day(d.checkOut)}`,
    d.guests,
    r.guests > 1 && k('guestsN', { n: r.guests }),
    d.childAge !== undefined && k('childAge', { n: d.childAge }),
    d.pickup && k('pickup', { who: d.pickup }),
    d.room && k('roomSaid', { room: d.room }),
    r.amount > 0 && `${r.amount.toLocaleString()} ${currency}`,
  ].filter(Boolean);
  return (
    <div className={`gc-card st-${r.status === 'new' ? 'new' : open ? 'in_progress' : 'done'}`}>
      <div className="gc-top">
        <span className="gc-no">№{r.number}</span>
        <b className="gc-room">{r.title}</b>
        <span className="gc-cat">{k(`type.${r.type}`)}</span>
        <span className="gc-src">{k(`status.${r.status}`)}</span>
        <span className="gc-time">{new Date(r.createdAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</span>
      </div>
      {facts.length > 0 && <div className="gc-meta" style={{ color: 'var(--ink)', fontSize: 12.5 }}>{facts.map((f, i) => <span key={i}>{f}</span>)}</div>}
      {r.comment && <div className="gc-text">{r.comment}</div>}
      <div className="gc-meta">
        {r.guestName && <span>{r.guestName}</span>}
        {r.phone && <a href={`tel:${r.phone.replace(/[^\d+]/g, '')}`}>{r.phone}</a>}
        {r.email && <a href={`mailto:${r.email}`}>{r.email}</a>}
        {r.booking && <span>{k('booking', { code: r.booking.code || '—', dates: `${day(r.booking.checkIn)} — ${day(r.booking.checkOut)}` })}</span>}
        {r.leadId && <span>{k('leadCreated')}</span>}
        {r.folioLineId && <span>{k('charged')}</span>}
      </div>
      {r.reply && !replying && <div className="htl-sub">{k('ourReply')}: {r.reply}</div>}
      {replying && (
        <div className="htl-f">
          <label>{k('replyLabel')}</label>
          <textarea rows={2} value={reply} onChange={(e) => setReply(e.target.value)} />
        </div>
      )}
      <div className="gc-actions">
        {replying ? (
          <>
            <button type="button" className="btn btn-sm btn-primary" disabled={!reply.trim()} onClick={() => { setReplying(false); onAct({ reply, ...(r.type === 'message' ? { status: 'done' } : {}) }); }}>{k('send')}</button>
            <button type="button" className="btn btn-sm" onClick={() => setReplying(false)}>{k('cancel')}</button>
          </>
        ) : (
          <>
            {r.status === 'new' && r.type !== 'message' && <button type="button" className="btn btn-sm btn-primary" onClick={() => onAct({ status: 'confirmed' })}>{k('confirm')}</button>}
            {r.booking && <button type="button" className="btn btn-sm" onClick={() => setReplying(true)}>{r.reply ? k('editReply') : k('reply')}</button>}
            {r.booking && r.amount > 0 && !r.folioLineId && open && <button type="button" className="btn btn-sm" onClick={onCharge}>{k('charge')}</button>}
            {open && <button type="button" className="btn btn-sm" onClick={() => onAct({ status: 'done' })}>{k('done')}</button>}
            {open && !r.folioLineId && <button type="button" className="btn btn-sm" onClick={() => onAct({ status: 'declined' })}>{k('decline')}</button>}
            {!open && r.status !== 'cancelled' && <button type="button" className="btn btn-sm" onClick={() => onAct({ status: 'new' })}>{k('reopen')}</button>}
            {r.booking && <button type="button" className="btn btn-sm" onClick={() => navigate(`/hotels/reservations?reservation=${r.booking!.id}`)}>{k('openBooking')}<Ic d={HTL_ICON.chev} size={12} style={{ transform: 'rotate(-90deg)' }} /></button>}
          </>
        )}
      </div>
    </div>
  );
};

export default HotelWebsitePage;
