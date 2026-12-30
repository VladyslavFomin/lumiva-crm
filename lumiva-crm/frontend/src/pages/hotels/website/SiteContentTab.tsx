import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAlertModal } from '../../../contexts/AlertModalContext';
import { Ic, HTL_ICON } from '../HotelIcons';
import { hotelErrorText } from '../ReservationLifecycle';
import { fetchSiteRooms, fetchSiteSettings, saveSiteRoom, saveSiteSettings, type Hotel, type HotelSiteRoom } from '../../../api/hotels';
import { groupsToText, rowsToText, textToGroups, textToList, textToRows } from './siteForm';

type Kind = 'text' | 'area' | 'rows' | 'list';
const PAIR = ['title', 'text'];
const GROUPS: Array<{ id: string; fields: Array<[string, Kind]> }> = [
  { id: 'brand', fields: [['brandTop', 'text'], ['brandSub', 'text'], ['phone', 'text'], ['email', 'text'], ['transferNote', 'text'], ['mapUrl', 'text'], ['footerText', 'area']] },
  { id: 'home', fields: [['heroKicker', 'text'], ['heroTitle', 'text'], ['heroText', 'area'], ['aboutKicker', 'text'], ['aboutTitle', 'text'], ['aboutText', 'area'], ['features', 'rows'], ['gastroTitle', 'text'], ['gastroText', 'area']] },
  { id: 'pages', fields: [['servicesPageTitle', 'text'], ['gastroPageTitle', 'text'], ['eventsPageTitle', 'text'], ['kidsPageTitle', 'text'], ['kidsSafety', 'rows'], ['celebrationsTitle', 'text'], ['celebrationsText', 'area'], ['celebrations', 'rows'], ['eventKinds', 'list']] },
  { id: 'club', fields: [['clubTitle', 'text'], ['clubText', 'area'], ['galleryTitle', 'text'], ['hashtag', 'text'], ['tourTitle', 'text'], ['tourText', 'area'], ['videoUrl', 'text'], ['tourUrl', 'text']] },
];
const toText = (v: unknown, kind: Kind) => (kind === 'rows' ? rowsToText(v, PAIR) : kind === 'list' ? (Array.isArray(v) ? v.join('\n') : '') : String(v ?? ''));
const fromText = (s: string, kind: Kind) => (kind === 'rows' ? textToRows(s, PAIR) : kind === 'list' ? textToList(s) : s.trim());

/** Тексты и контакты сайта + что показывать о номерах */
export const SiteContentTab: React.FC<{ hotel: Hotel }> = ({ hotel }) => {
  const { t } = useTranslation();
  const k = (key: string, o?: Record<string, unknown>) => t(`crm.hotels.website.${key}`, o);
  const navigate = useNavigate();
  const { showAlert } = useAlertModal();
  const [form, setForm] = useState<Record<string, string> | null>(null);
  const [saved, setSaved] = useState<Record<string, string>>({});
  const [rooms, setRooms] = useState<HotelSiteRoom[]>([]);
  const [room, setRoom] = useState<HotelSiteRoom | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    Promise.all([fetchSiteSettings(hotel.id), fetchSiteRooms(hotel.id)])
      .then(([s, r]) => {
        const f: Record<string, string> = { siteUrl: s.siteUrl || '', bookingPrefix: s.bookingPrefix };
        GROUPS.forEach((g) => g.fields.forEach(([key, kind]) => { f[key] = toText(s.content[key], kind); }));
        setForm(f);
        setSaved(f);
        setRooms(r);
      })
      .catch((e) => setFailed((e as Error).message));
  }, [hotel.id]);

  if (failed) return <div className="htl-empty"><h4>{k('loadError')}</h4><p>{failed}</p></div>;
  if (!form) return <div className="htl-rack-skel">{[0, 1, 2].map((i) => <div key={i} />)}</div>;
  const dirty = Object.keys(form).some((x) => form[x] !== saved[x]);
  const set = (key: string, v: string) => setForm((f) => ({ ...(f as Record<string, string>), [key]: v }));
  const save = () => {
    setBusy(true);
    const content = Object.fromEntries(GROUPS.flatMap((g) => g.fields).filter(([key]) => form[key] !== saved[key]).map(([key, kind]) => [key, fromText(form[key], kind)]));
    saveSiteSettings(hotel.id, { siteUrl: form.siteUrl, bookingPrefix: form.bookingPrefix, content })
      .then(() => { setSaved(form); showAlert(k('saved'), { variant: 'success' }); })
      .catch((e) => showAlert(hotelErrorText(t, e, k('error')), { variant: 'error' }))
      .finally(() => setBusy(false));
  };

  return (
    <>
      <div className="htl-panel">
        <h3 className="htl-h3">{k('roomsTitle')}</h3>
        <p className="htl-sub" style={{ marginBottom: 12 }}>{k('roomsHint')} <button type="button" className="hw-link" onClick={() => navigate(`/hotels/${hotel.id}`)}>{k('roomsLink')}</button></p>
        {rooms.length ? (
          <div className="rtp-chips">
            {rooms.map((r) => <button key={r.id} type="button" className="rtp-chip" onClick={() => setRoom(r)}>{r.name}{r.siteInfo.hidden ? ` · ${k('hidden')}` : ''}</button>)}
          </div>
        ) : <p className="htl-sub">{k('noRooms')}</p>}
      </div>
      <div className="htl-panel">
        <h3 className="htl-h3">{k('group.site')}</h3>
        <div className="htl-form" style={{ gridTemplateColumns: 'repeat(2, minmax(0,1fr))' }}>
          <div className="htl-f"><label>{k('c.siteUrl')}</label><input value={form.siteUrl} onChange={(e) => set('siteUrl', e.target.value)} placeholder="https://" /></div>
          <div className="htl-f"><label>{k('c.bookingPrefix')}</label><input value={form.bookingPrefix} maxLength={6} onChange={(e) => set('bookingPrefix', e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} /></div>
        </div>
      </div>
      {GROUPS.map((g) => (
        <div key={g.id} className="htl-panel">
          <h3 className="htl-h3">{k(`group.${g.id}`)}</h3>
          <div className="htl-form" style={{ gridTemplateColumns: 'repeat(2, minmax(0,1fr))' }}>
            {g.fields.map(([key, kind]) => (
              <div key={key} className="htl-f" style={kind === 'text' ? undefined : { gridColumn: 'span 2' }}>
                <label>{k(`c.${key}`)}{kind === 'rows' ? ` — ${k('rowsHint')}` : kind === 'list' ? ` — ${k('listHint')}` : ''}</label>
                {kind === 'text' ? <input value={form[key]} onChange={(e) => set(key, e.target.value)} /> : <textarea rows={kind === 'area' ? 3 : 4} value={form[key]} onChange={(e) => set(key, e.target.value)} />}
              </div>
            ))}
          </div>
        </div>
      ))}
      <div className="hw-save"><button type="button" className="btn btn-primary" disabled={!dirty || busy} onClick={save}>{k('save')}</button></div>
      {room && <RoomSheet room={room} onClose={() => setRoom(null)} onDone={(r) => { setRooms((l) => l.map((x) => (x.id === r.id ? r : x))); setRoom(null); }} />}
    </>
  );
};

const BEDS = ['name', 'title', 'text', 'size', 'extra'];
const LV = ['label', 'value'];

const RoomSheet: React.FC<{ room: HotelSiteRoom; onClose: () => void; onDone: (r: HotelSiteRoom) => void }> = ({ room, onClose, onDone }) => {
  const { t } = useTranslation();
  const k = (key: string, o?: Record<string, unknown>) => t(`crm.hotels.website.${key}`, o);
  const { showAlert } = useAlertModal();
  const i = room.siteInfo;
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({
    hidden: !!i.hidden, kicker: String(i.kicker || ''), short: String(i.short || ''), headline: String(i.headline || ''), description: String(i.description || ''), maxGuests: i.maxGuests ? String(i.maxGuests) : '',
    chips: Array.isArray(i.chips) ? i.chips.join('\n') : '', facts: rowsToText(i.facts, LV), beds: rowsToText(i.beds, BEDS), groups: groupsToText(i.groups), inclusions: rowsToText(i.inclusions, PAIR), rules: rowsToText(i.rules, LV),
  });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const save = () => {
    setBusy(true);
    saveSiteRoom(room.id, {
      hidden: f.hidden, kicker: f.kicker, short: f.short, headline: f.headline, description: f.description, maxGuests: Number(f.maxGuests) || 0,
      chips: textToList(f.chips), facts: textToRows(f.facts, LV), beds: textToRows(f.beds, BEDS), groups: textToGroups(f.groups), inclusions: textToRows(f.inclusions, PAIR), rules: textToRows(f.rules, LV),
    })
      .then(onDone)
      .catch((e) => showAlert(hotelErrorText(t, e, k('error')), { variant: 'error' }))
      .finally(() => setBusy(false));
  };
  const full = { gridColumn: 'span 2' } as const;
  const area = (key: 'short' | 'description' | 'chips' | 'facts' | 'beds' | 'groups' | 'inclusions' | 'rules', rows: number) => (
    <div className="htl-f" style={full}><label>{k(`r.${key}`)}</label><textarea rows={rows} value={f[key]} onChange={(e) => set({ [key]: e.target.value })} /></div>
  );
  return createPortal(
    <div className="px-scope">
      <div className="lv-backdrop htl-sheet-back" onClick={onClose} />
      <div className="lv-sheet-right htl-sheet" role="dialog" aria-modal="true">
        <div className="htl-sheet-head">
          <div><h3>{room.name}</h3><div className="htl-sub" style={{ marginTop: 4 }}>{k('roomSheetHint')}</div></div>
          <button type="button" onClick={onClose} aria-label={k('cancel')}><Ic d={HTL_ICON.x} size={16} /></button>
        </div>
        <div className="htl-sheet-body">
          <div className="htl-form" style={{ gridTemplateColumns: 'repeat(2, minmax(0,1fr))' }}>
            <label className="hw-check" style={full}><input type="checkbox" checked={!f.hidden} onChange={(e) => set({ hidden: !e.target.checked })} />{k('r.show')}</label>
            <div className="htl-f"><label>{k('r.kicker')}</label><input value={f.kicker} onChange={(e) => set({ kicker: e.target.value })} /></div>
            <div className="htl-f"><label>{k('r.maxGuests')}</label><input inputMode="numeric" value={f.maxGuests} onChange={(e) => set({ maxGuests: e.target.value.replace(/\D/g, '') })} /></div>
            {area('short', 2)}
            <div className="htl-f" style={full}><label>{k('r.headline')}</label><input value={f.headline} onChange={(e) => set({ headline: e.target.value })} /></div>
            {area('description', 6)}
            {area('chips', 2)}
            {area('facts', 3)}
            {area('beds', 3)}
            {area('groups', 6)}
            {area('inclusions', 4)}
            {area('rules', 3)}
          </div>
        </div>
        <div className="htl-sheet-foot">
          <button type="button" className="btn" onClick={onClose}>{k('cancel')}</button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={save}>{k('save')}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
