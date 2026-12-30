import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAlertModal } from '../../../contexts/AlertModalContext';
import { Ic, HTL_ICON } from '../HotelIcons';
import { hotelErrorText } from '../ReservationLifecycle';
import { createSiteItem, fetchSiteItems, removeSiteItem, updateSiteItem, type Hotel, type HotelSiteItem, type HotelSiteSection } from '../../../api/hotels';
import { rowsToText, textToRows } from './siteForm';

const SECTIONS: HotelSiteSection[] = ['service', 'restaurant', 'event', 'kids', 'venue', 'faq'];
const BOOKABLE: HotelSiteSection[] = ['service', 'restaurant', 'event', 'kids'];

/** Каталог сайта: услуги по категориям, рестораны, афиша, мини-клуб, площадки, вопросы */
export const SiteCatalogTab: React.FC<{ hotel: Hotel }> = ({ hotel }) => {
  const { t } = useTranslation();
  const k = (key: string, o?: Record<string, unknown>) => t(`crm.hotels.website.${key}`, o);
  const navigate = useNavigate();
  const [section, setSection] = useState<HotelSiteSection>('service');
  const [items, setItems] = useState<HotelSiteItem[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [edit, setEdit] = useState<{ item: HotelSiteItem | null; section: HotelSiteSection; parentId?: string } | null>(null);
  const load = useCallback(() => fetchSiteItems(hotel.id).then((r) => { setItems(r); setFailed(null); }).catch((e) => setFailed((e as Error).message)), [hotel.id]);
  useEffect(() => { void load(); }, [load]);
  const cats = useMemo(() => (items || []).filter((i) => i.section === 'service_category'), [items]);
  const price = (i: HotelSiteItem) => (i.price === null ? i.priceNote || '—' : i.price === 0 ? k('free') : `${i.price.toLocaleString()} ${hotel.currency}${i.perGuest ? ` / ${k('perGuestShort')}` : ''}`);
  const days = (i: HotelSiteItem) => (i.weekdays.length ? i.weekdays.map((d) => k(`wd.${d}`)).join(', ') : k('everyDay'));

  if (failed) return <div className="htl-empty"><h4>{k('loadError')}</h4><p>{failed}</p></div>;
  if (!items) return <div className="htl-rack-skel">{[0, 1, 2].map((i) => <div key={i} />)}</div>;

  const table = (list: HotelSiteItem[]) => (
    <div className="rtp-table-wrap">
      <table className="rtp-table">
        <thead><tr><th>{k('col.name')}</th><th>{k('col.when')}</th><th>{k('col.price')}</th><th>{k('col.booking')}</th></tr></thead>
        <tbody>
          {list.map((i) => (
            <tr key={i.id} className={i.active ? '' : 'off'} onClick={() => setEdit({ item: i, section: i.section })}>
              <td><div className="rtp-name"><b>{i.name}</b>{!i.active && <span className="rtp-tag">{k('hidden')}</span>}</div><div className="htl-sub">{i.shortText || i.place || ''}</div></td>
              <td>{section === 'faq' || section === 'venue' ? '—' : <>{days(i)}<div className="htl-sub">{i.times.length ? i.times.join(', ') : i.hours || ''}</div></>}</td>
              <td className="mono">{section === 'faq' || section === 'venue' ? '—' : price(i)}</td>
              <td>{i.bookable ? <span className="rtp-pill ok">{i.capacity ? k('seats', { n: i.capacity }) : k('bookable')}</span> : <span className="htl-sub">{k('noBooking')}</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  const own = items.filter((i) => i.section === section);

  return (
    <div className="rtp-wrap" style={{ marginTop: 0 }}>
      <div className="rtp-bar">
        <div className="rtp-chips">
          {SECTIONS.map((s) => <button key={s} type="button" className={`rtp-chip${section === s ? ' on' : ''}`} onClick={() => setSection(s)}>{k(`section.${s}`)} · {items.filter((i) => i.section === s).length}</button>)}
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {section === 'service' && <button type="button" className="btn" onClick={() => setEdit({ item: null, section: 'service_category' })}>{k('addCategory')}</button>}
          <button type="button" className="btn btn-primary" disabled={section === 'service' && !cats.length} onClick={() => setEdit({ item: null, section, parentId: cats[0]?.id })}><Ic d={HTL_ICON.plus} size={13} />{k('addItem')}</button>
        </div>
      </div>
      {section === 'service' && (
        <p className="htl-sub">{k('extrasHint')} <button type="button" className="hw-link" onClick={() => navigate(`/hotels/precheckin?hotelId=${hotel.id}`)}>{k('extrasLink')}</button></p>
      )}
      {section === 'service' ? (
        cats.length ? cats.map((c) => (
          <div key={c.id}>
            <div className="hw-cat">
              <h3 className="htl-h3" style={{ margin: 0 }}>{c.name}</h3>
              {!c.active && <span className="rtp-tag">{k('hidden')}</span>}
              <button type="button" className="hw-link" onClick={() => setEdit({ item: c, section: 'service_category' })}>{k('editCategory')}</button>
              <button type="button" className="hw-link" onClick={() => setEdit({ item: null, section: 'service', parentId: c.id })}>{k('addHere')}</button>
            </div>
            {own.some((i) => i.parentId === c.id) ? table(own.filter((i) => i.parentId === c.id)) : <p className="htl-sub">{k('emptyCategory')}</p>}
          </div>
        )) : <div className="htl-empty"><h4>{k('emptySection')}</h4><p>{k('emptySectionHint')}</p></div>
      ) : own.length ? table(own) : <div className="htl-empty"><h4>{k('emptySection')}</h4><p>{k('emptySectionHint')}</p></div>}
      {edit && <ItemSheet hotel={hotel} {...edit} cats={cats} onClose={() => setEdit(null)} onDone={() => { setEdit(null); void load(); }} />}
    </div>
  );
};

const ItemSheet: React.FC<{ hotel: Hotel; item: HotelSiteItem | null; section: HotelSiteSection; parentId?: string; cats: HotelSiteItem[]; onClose: () => void; onDone: () => void }> = ({ hotel, item, section, parentId, cats, onClose, onDone }) => {
  const { t } = useTranslation();
  const k = (key: string, o?: Record<string, unknown>) => t(`crm.hotels.website.${key}`, o);
  const { showAlert, showConfirm } = useAlertModal();
  const [busy, setBusy] = useState(false);
  const [d, setD] = useState({
    name: item?.name || '', shortText: item?.shortText || '', description: item?.description || '', hours: item?.hours || '', place: item?.place || '', duration: item?.duration || '', audience: item?.audience || '',
    price: item?.price === null || item?.price === undefined ? '' : String(item.price), priceNote: item?.priceNote || '', perGuest: !!item?.perGuest, bookable: item ? item.bookable : BOOKABLE.includes(section), weekdays: item?.weekdays || [],
    times: (item?.times || []).join(', '), capacity: item?.capacity ? String(item.capacity) : '', photoUrl: item?.photoUrl || '', active: item ? item.active : true, sortOrder: String(item?.sortOrder ?? ''), parentId: item?.parentId || parentId || '',
  });
  const [data, setData] = useState<Record<string, unknown>>(item?.data || {});
  const [menu, setMenu] = useState(rowsToText(item?.data?.menu, ['name', 'text', 'price']));
  const [rows, setRows] = useState(rowsToText(item?.data?.rows, ['time', 'text']));
  const set = (p: Partial<typeof d>) => setD((x) => ({ ...x, ...p }));
  const ds = (key: string) => String(data[key] ?? '');
  const setDs = (key: string, v: string) => setData((x) => ({ ...x, [key]: v }));
  const full = { gridColumn: 'span 2' } as const;
  const simple = section === 'faq' || section === 'venue';

  const save = () => {
    setBusy(true);
    const extra = { ...data, ...(section === 'restaurant' ? { menu: textToRows(menu, ['name', 'text', 'price']) } : {}), ...(section === 'kids' ? { rows: textToRows(rows, ['time', 'text']) } : {}) };
    const dto = { ...d, bookable: BOOKABLE.includes(section) && d.bookable, parentId: section === 'service' ? d.parentId : null, price: d.price.trim(), times: d.times.split(/[,\s]+/).filter(Boolean), capacity: d.capacity.trim(), sortOrder: d.sortOrder.trim() === '' ? undefined : Number(d.sortOrder), data: extra };
    (item ? updateSiteItem(item.id, dto) : createSiteItem({ ...dto, hotelId: hotel.id, section }))
      .then(onDone)
      .catch((e) => showAlert(hotelErrorText(t, e, k('error')), { variant: 'error' }))
      .finally(() => setBusy(false));
  };
  const remove = async () => {
    if (!item || !(await showConfirm(k('removeBody', { name: item.name }), { title: k('remove'), confirmLabel: k('remove') }))) return;
    removeSiteItem(item.id).then(onDone).catch((e) => showAlert(hotelErrorText(t, e, k('error')), { variant: 'error' }));
  };
  const text = (key: 'name' | 'shortText' | 'hours' | 'place' | 'duration' | 'audience' | 'priceNote' | 'photoUrl', label: string, wide = false, ph?: string) => (
    <div className="htl-f" style={wide ? full : undefined}><label>{label}</label><input value={d[key]} onChange={(e) => set({ [key]: e.target.value })} placeholder={ph} /></div>
  );

  return createPortal(
    <div className="px-scope">
      <div className="lv-backdrop htl-sheet-back" onClick={onClose} />
      <div className="lv-sheet-right htl-sheet" role="dialog" aria-modal="true">
        <div className="htl-sheet-head">
          <div><h3>{item ? item.name : k(`newItem.${section}`)}</h3><div className="htl-sub" style={{ marginTop: 4 }}>{k('sheetHint')}</div></div>
          <button type="button" onClick={onClose} aria-label={k('cancel')}><Ic d={HTL_ICON.x} size={16} /></button>
        </div>
        <div className="htl-sheet-body">
          <div className="htl-form" style={{ gridTemplateColumns: 'repeat(2, minmax(0,1fr))' }}>
            {text('name', section === 'faq' ? k('f.question') : k('f.name'), true)}
            {section === 'service' && (
              <div className="htl-f" style={full}><label>{k('f.category')}</label><select value={d.parentId} onChange={(e) => set({ parentId: e.target.value })}>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
            )}
            {!simple && text('shortText', section === 'service_category' ? k('f.kicker') : k('f.short'), true)}
            {section === 'service_category' && <div className="htl-f" style={full}><label>{k('f.title')}</label><input value={ds('title')} onChange={(e) => setDs('title', e.target.value)} /></div>}
            {section !== 'venue' && <div className="htl-f" style={full}><label>{section === 'faq' ? k('f.answer') : k('f.description')}</label><textarea rows={4} value={d.description} onChange={(e) => set({ description: e.target.value })} /></div>}
            {section === 'venue' && (['banquet', 'theatre', 'area'] as const).map((x) => <div key={x} className="htl-f"><label>{k(`f.${x}`)}</label><input value={ds(x)} onChange={(e) => setDs(x, e.target.value)} /></div>)}
            {!simple && (
              <>
                {section !== 'event' && text('hours', k('f.hours'))}
                {text('place', k('f.place'))}
                {section !== 'service_category' && section !== 'restaurant' && section !== 'kids' && text('duration', k('f.duration'))}
                {section !== 'service_category' && section !== 'restaurant' && section !== 'event' && text('audience', k('f.audience'))}
                {section === 'event' && (
                  <div className="htl-f"><label>{k('f.audience')}</label><select value={ds('audience') || 'family'} onChange={(e) => setDs('audience', e.target.value)}>{['family', 'adults', 'kids'].map((a) => <option key={a} value={a}>{k(`aud.${a}`)}</option>)}</select></div>
                )}
              </>
            )}
            {section === 'service_category' && text('priceNote', k('f.priceNote'), true)}

            {BOOKABLE.includes(section) && (
              <>
                <div className="htl-form-sec" style={full}>{k('secPrice')}</div>
                <div className="htl-f"><label>{k('f.price', { currency: hotel.currency })}</label><input inputMode="decimal" value={d.price} onChange={(e) => set({ price: e.target.value })} /></div>
                {text('priceNote', k('f.priceNote'))}
                <label className="hw-check" style={full}><input type="checkbox" checked={d.perGuest} onChange={(e) => set({ perGuest: e.target.checked })} />{k('f.perGuest')}</label>
                <div className="htl-hint" style={full}>{k('priceHint')}</div>

                <div className="htl-form-sec" style={full}>{k('secBooking')}</div>
                <label className="hw-check" style={full}><input type="checkbox" checked={d.bookable} onChange={(e) => set({ bookable: e.target.checked })} />{k('f.bookable')}</label>
                <div className="htl-f" style={full}>
                  <label>{k('f.weekdays')}</label>
                  <div className="rtp-chips">
                    <button type="button" className={`rtp-chip${!d.weekdays.length ? ' on' : ''}`} onClick={() => set({ weekdays: [] })}>{k('everyDay')}</button>
                    {[1, 2, 3, 4, 5, 6, 7].map((n) => <button key={n} type="button" className={`rtp-chip${d.weekdays.includes(n) ? ' on' : ''}`} onClick={() => set({ weekdays: d.weekdays.includes(n) ? d.weekdays.filter((x) => x !== n) : [...d.weekdays, n].sort() })}>{k(`wd.${n}`)}</button>)}
                  </div>
                </div>
                {section !== 'kids' && (
                  <>
                    <div className="htl-f"><label>{k('f.times')}</label><input value={d.times} onChange={(e) => set({ times: e.target.value })} placeholder="10:00, 11:30, 14:00" /></div>
                    <div className="htl-f"><label>{k('f.capacity')}</label><input inputMode="numeric" value={d.capacity} onChange={(e) => set({ capacity: e.target.value.replace(/\D/g, '') })} placeholder={k('unlimited')} /></div>
                    <div className="htl-hint" style={full}>{k('capacityHint')}</div>
                  </>
                )}
              </>
            )}

            {section === 'restaurant' && (
              <>
                <div className="htl-form-sec" style={full}>{k('secRestaurant')}</div>
                <div className="htl-f"><label>{k('f.kind')}</label><select value={ds('kind') || 'rest'} onChange={(e) => setDs('kind', e.target.value)}>{['rest', 'alacarte', 'bar', 'cafe'].map((x) => <option key={x} value={x}>{k(`kind.${x}`)}</option>)}</select></div>
                {(['type', 'cuisine', 'tag', 'dress', 'menuTitle'] as const).map((x) => <div key={x} className="htl-f"><label>{k(`f.${x}`)}</label><input value={ds(x)} onChange={(e) => setDs(x, e.target.value)} /></div>)}
                <div className="htl-f" style={full}><label>{k('f.menu')}</label><textarea rows={5} value={menu} onChange={(e) => setMenu(e.target.value)} /></div>
              </>
            )}
            {section === 'kids' && (
              <>
                <div className="htl-form-sec" style={full}>{k('secKids')}</div>
                {(['ageFrom', 'ageTo', 'ratio'] as const).map((x) => <div key={x} className="htl-f"><label>{k(`f.${x}`)}</label><input value={ds(x)} onChange={(e) => setDs(x, e.target.value)} /></div>)}
                <div className="htl-f" style={full}><label>{k('f.rows')}</label><textarea rows={6} value={rows} onChange={(e) => setRows(e.target.value)} /></div>
              </>
            )}

            <div className="htl-form-sec" style={full}>{k('secShow')}</div>
            {section !== 'faq' && section !== 'venue' && text('photoUrl', k('f.photoUrl'), true, 'https://')}
            <div className="htl-f"><label>{k('f.sortOrder')}</label><input inputMode="numeric" value={d.sortOrder} onChange={(e) => set({ sortOrder: e.target.value.replace(/\D/g, '') })} /></div>
            <label className="hw-check"><input type="checkbox" checked={d.active} onChange={(e) => set({ active: e.target.checked })} />{k('f.active')}</label>
          </div>
        </div>
        <div className="htl-sheet-foot">
          {item && <button type="button" className="btn" style={{ marginRight: 'auto' }} onClick={remove}>{k('remove')}</button>}
          <button type="button" className="btn" onClick={onClose}>{k('cancel')}</button>
          <button type="button" className="btn btn-primary" disabled={busy || !d.name.trim()} onClick={save}>{k('save')}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
