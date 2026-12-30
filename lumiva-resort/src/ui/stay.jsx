import { useState } from 'react';
import { css } from '../lib/css.js';
import { addDays, fmtDate, nightsBetween, nYears, num, sign, WD, weekday } from '../lib/format.js';
import { useApi, useSite } from '../lib/content.jsx';
import { query } from '../lib/api.js';
import { Field, SERIF, Small, Stepper } from './base.jsx';

const monthStart = (d) => `${d.slice(0, 7)}-01`;
const nextMonth = (d, n = 1) => { const t = new Date(`${monthStart(d)}T00:00:00Z`); t.setUTCMonth(t.getUTCMonth() + n); return t.toISOString().slice(0, 10); };

/** Два месяца с ценами и свободными датами из CRM. onPick(заезд, выезд | null) */
export function DateRange({ checkIn, checkOut, onPick, adults = 2, roomId, months = 2 }) {
  const { hotel, cur } = useSite();
  const today = hotel.today;
  const [first, setFirst] = useState(monthStart(checkIn || today));
  const end = nextMonth(first, months);
  const from = first < today ? today : first;
  const { data, error, loading } = useApi(`calendar?${query({ from, days: Math.min(62, Math.max(1, nightsBetween(from, end))), adults, roomId })}`);
  const days = Object.fromEntries((data?.days || []).map((d) => [d.date, d]));
  const last = addDays(today, 540);
  const pick = (d) => (checkIn && !checkOut && d > checkIn ? onPick(checkIn, d) : onPick(d, null));

  const month = (start) => {
    const list = [];
    for (let d = start; d < nextMonth(start); d = addDays(d, 1)) list.push(d);
    return (
      <div key={start}>
        <div style={css(`font-family:${SERIF};font-size:24px;color:#0e3b30;margin-bottom:12px;text-align:center`)}>{fmtDate(start, { month: 'long', year: 'numeric' }).replace(' г.', '').replace(/^./, (c) => c.toUpperCase())}</div>
        <div style={css('display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:2px;font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:#6b6457;text-align:center;margin-bottom:6px')}>{WD.map((w) => <span key={w}>{w}</span>)}</div>
        <div style={css('display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:2px')}>
          {list.map((d, i) => {
            const x = days[d], edge = d === checkIn || d === checkOut, inside = checkOut && d > checkIn && d < checkOut;
            // выезжать можно и в день, когда ночь уже продана
            const out = checkIn && !checkOut && d > checkIn;
            const off = d < today || (!!x && (out ? !x.canDepart : !x.available || !x.canArrive));
            return (
              <button key={d} type="button" onClick={() => pick(d)} disabled={off} aria-pressed={edge} aria-label={`${fmtDate(d)}${x?.price ? `, ${num(x.price)} ${cur}` : ''}${off ? ', нельзя выбрать' : ''}`}
                style={css(`${i ? '' : `grid-column-start:${weekday(d)};`}height:56px;padding:0;border:1px solid ${edge ? '#0e3b30' : '#efe9de'};background:${edge ? '#0e3b30' : inside ? '#e6efe9' : '#fff'};color:${edge ? '#fff' : off ? '#a29a8b' : '#1d2622'};display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;font:600 14px Manrope,sans-serif;cursor:${off ? 'default' : 'pointer'};text-decoration:${off ? 'line-through' : 'none'}`)}>
                <span>{Number(d.slice(8))}</span><span style={css('font-size:10px;opacity:.75;min-height:13px')}>{!off && x?.price ? `${num(Math.round(x.price))}${sign(cur)}` : ''}</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  };
  const nav = (n, label, t, off) => <button type="button" aria-label={label} disabled={off} onClick={() => setFirst(nextMonth(first, n))} style={css(`width:44px;height:40px;border:1px solid #c9bfa9;background:#fff;color:${off ? '#b9b1a0' : '#0e3b30'};font-size:18px;cursor:${off ? 'default' : 'pointer'}`)}>{t}</button>;
  return (
    <div aria-busy={loading}>
      <div style={css('display:flex;justify-content:space-between;margin-bottom:-34px')}>{nav(-1, 'Предыдущий месяц', '←', first <= monthStart(today))}{nav(1, 'Следующий месяц', '→', end > last)}</div>
      <div className="cal" style={css(`display:grid;grid-template-columns:repeat(${months},minmax(0,1fr));gap:32px`)}>{Array.from({ length: months }, (_, i) => month(nextMonth(first, i)))}</div>
      {error && <Small style="margin-top:12px;color:#9a2a12">{error.message}</Small>}
    </div>
  );
}

export function Guests({ adults, ages, onChange }) {
  const box = css('border:1px solid #e1d9ca;padding:16px 18px;display:flex;justify-content:space-between;align-items:center;gap:12px');
  return (
    <>
      <div className="g2" style={css('display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px')}>
        <div style={box}><div><div style={css('font-weight:600')}>Взрослые</div><Small>от 18 лет</Small></div><Stepper value={adults} min={1} max={6} onChange={(v) => onChange(v, ages)} less="Меньше взрослых" more="Больше взрослых" /></div>
        <div style={box}><div><div style={css('font-weight:600')}>Дети</div><Small>0–17 лет</Small></div><Stepper value={ages.length} max={4} onChange={(v) => onChange(adults, v > ages.length ? [...ages, 5] : ages.slice(0, -1))} less="Меньше детей" more="Больше детей" /></div>
      </div>
      {ages.length > 0 && (
        <>
          <div style={css('margin-top:16px;display:flex;flex-wrap:wrap;gap:12px')}>
            {ages.map((a, i) => <Field key={i} label={`Возраст ребёнка ${i + 1}`} as="select" value={a} onValue={(v) => onChange(adults, ages.map((x, j) => (j === i ? Number(v) : x)))} style="min-width:150px">{Array.from({ length: 18 }, (_, y) => <option key={y} value={y}>{nYears(y)}</option>)}</Field>)}
          </div>
          <Small style="margin-top:10px">Возраст на дату выезда: от него зависят цена и место в номере.</Small>
        </>
      )}
    </>
  );
}

/** Ближайшие дни, когда услуга работает */
export function DayPicker({ item, value, onChange, from, to, count = 7 }) {
  const { hotel } = useSite();
  const start = from && from > hotel.today ? from : hotel.today;
  const [shift, setShift] = useState(0);
  const all = [];
  for (let d = start, i = 0; i < 90 && (!to || d <= to); d = addDays(d, 1), i++) if (!item.weekdays.length || item.weekdays.includes(weekday(d))) all.push(d);
  const list = all.slice(shift, shift + count);
  const arrow = (n, t, label, off) => <button type="button" aria-label={label} disabled={off} onClick={() => setShift(shift + n)} style={css(`height:62px;padding:0;border:1px solid #d8cfbd;background:none;color:${off ? '#c9c1b0' : '#0e3b30'};cursor:${off ? 'default' : 'pointer'}`)}>{t}</button>;
  return (
    <div style={css(`display:grid;grid-template-columns:32px repeat(${count},minmax(0,60px)) 32px;gap:6px`)}>
      {arrow(-count, '←', 'Раньше', shift <= 0)}
      {list.map((d) => {
        const on = d === value;
        return <button key={d} type="button" aria-pressed={on} aria-label={fmtDate(d)} onClick={() => onChange(d)} style={css(`height:62px;padding:0;border:1px solid ${on ? '#0e3b30' : '#c9bfa9'};background:${on ? '#0e3b30' : '#fff'};color:${on ? '#fff' : '#0e3b30'};font-family:Manrope,sans-serif;cursor:pointer`)}><span style={css('display:block;font-size:10.5px;letter-spacing:.06em')}>{WD[weekday(d) - 1]}, {fmtDate(d, { month: 'short' }).replace('.', '')}</span><span style={css(`display:block;font-family:${SERIF};font-size:22px`)}>{Number(d.slice(8))}</span></button>;
      })}
      {/* стрелка всегда справа, даже если дней меньше */}
      {Array.from({ length: count - list.length }, (_, i) => <span key={i} />)}
      {arrow(count, '→', 'Позже', shift + count >= all.length)}
    </div>
  );
}

/** Время со свободными местами из CRM */
export function Slots({ item, date, value, onChange }) {
  const { data, error } = useApi(date && item.times.length ? `slots?${query({ itemId: item.id, date })}` : null);
  if (!item.times.length) return null;
  const list = data?.slots || item.times.map((time) => ({ time, free: !error && !!data }));
  return (
    <>
      <div style={css('display:flex;gap:8px;flex-wrap:wrap')}>
        {list.map((s) => {
          const on = s.time === value, off = !s.free;
          return <button key={s.time} type="button" disabled={off} aria-pressed={on} onClick={() => onChange(s.time)} style={css(`height:44px;padding:0 14px;border:1px solid ${on ? '#0e3b30' : '#c9bfa9'};background:${on ? '#0e3b30' : off ? '#eeeae1' : '#fff'};color:${on ? '#fff' : off ? '#8a8273' : '#0e3b30'};font:600 14px Manrope,sans-serif;cursor:${off ? 'default' : 'pointer'};text-decoration:${off && data ? 'line-through' : 'none'}`)}>{s.time}</button>;
        })}
      </div>
      {error && <Small style="margin-top:8px;color:#9a2a12">{error.message}</Small>}
    </>
  );
}
