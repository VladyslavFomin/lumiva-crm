import { useState } from 'react';
import { Link } from 'react-router-dom';
import { css } from '../lib/css.js';
import { post, query } from '../lib/api.js';
import { fmtDate, money, nGuests } from '../lib/format.js';
import { useApi, useSite } from '../lib/content.jsx';
import { Btn, Field, Note, Small, Stepper } from './base.jsx';
import { DayPicker, Slots } from './stay.jsx';

/** Запись на услугу, стол или событие. Гостю с найденной бронью имя и телефон вводить не нужно. */
export function BookItem({ item, type, cta = 'Записаться', fixedDate, fixedTime, onDone }) {
  const { cur } = useSite();
  const { data: booking } = useApi('guest/booking');
  const [f, setF] = useState({ date: fixedDate || '', time: fixedTime || '', guests: type === 'table' ? 2 : 1, name: '', phone: '' });
  const [state, setState] = useState({});
  const set = (p) => { setF((x) => ({ ...x, ...p })); setState({}); };
  const live = booking && ['pending', 'confirmed', 'checked_in'].includes(booking.status) ? booking : null;
  const { data: slots } = useApi(fixedDate && fixedTime ? `slots?${query({ itemId: item.id, date: fixedDate })}` : null);
  const closed = !!slots && !slots.slots.some((x) => x.time === fixedTime && x.free);
  const ready = f.date && (!item.times.length || f.time);
  const send = (e) => {
    e.preventDefault();
    setState({ busy: true });
    post('requests', { type, itemId: item.id, date: f.date, time: f.time || undefined, guests: f.guests, ...(live ? {} : { name: f.name, phone: f.phone }) })
      .then((r) => { setState({ done: r }); onDone?.(r); })
      .catch((err) => setState({ error: err.message }));
  };
  if (state.done) {
    const r = state.done;
    return (
      <Note kind="ok" style="margin-top:14px">
        <b>{r.title}</b>: {fmtDate(r.date)}{r.time ? `, ${r.time}` : ''}, {nGuests(r.guests)}. Заявка №{r.number} отправлена, отель её подтвердит. {live ? <Link to="/my-booking">Посмотреть в «Моей брони»</Link> : 'Мы свяжемся с вами по телефону.'}
        <div style={css('margin-top:10px')}><Btn look="line" small onClick={() => { setState({}); setF((x) => ({ ...x, time: fixedTime || '' })); }}>Записаться ещё</Btn></div>
      </Note>
    );
  }
  if (closed) return <Note kind="warn" style="margin-top:14px">Запись на {fmtDate(fixedDate)}, {fixedTime} закрыта: мест нет или событие уже началось. Посмотрите другой день.</Note>;
  const label = css('margin:14px 0 8px;font-size:13px;color:#4f5a54');
  return (
    <form onSubmit={send}>
      {!fixedDate && <><div style={label}>Дата</div><DayPicker item={item} value={f.date} count={5} from={live?.checkIn} to={live?.checkOut} onChange={(date) => set({ date, time: '' })} /></>}
      {!fixedTime && item.times.length > 0 && (f.date ? <><div style={label}>Время</div><Slots item={item} date={f.date} value={f.time} onChange={(time) => set({ time })} /></> : <Small style="margin-top:12px">Выберите дату — покажем свободное время.</Small>)}
      <div style={css('margin-top:16px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap')}>
        <div style={css('display:flex;align-items:center;gap:12px;font-size:14px')}>Гостей <Stepper value={f.guests} min={1} max={12} onChange={(guests) => set({ guests })} less="Меньше гостей" more="Больше гостей" /></div>
        {item.price > 0 && <span style={css('font-size:14px')}>Итого <b>{money(item.price * (item.perGuest ? f.guests : 1), cur)}</b></span>}
      </div>
      {!live && (
        <div className="g2" style={css('margin-top:14px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px')}>
          <Field label="Имя" required autoComplete="name" value={f.name} onValue={(name) => set({ name })} />
          <Field label="Телефон" required type="tel" autoComplete="tel" value={f.phone} onValue={(phone) => set({ phone })} />
        </div>
      )}
      {live && <Small style="margin-top:12px">Запишем на бронь {live.code}, {live.guestName}.</Small>}
      {state.error && <Note kind="bad" style="margin-top:12px">{state.error}</Note>}
      <Btn type="submit" disabled={!ready || state.busy} style="margin-top:16px;width:100%">{state.busy ? 'Отправляем…' : !f.date ? 'Выберите дату' : !ready ? 'Выберите время' : cta}</Btn>
    </form>
  );
}
