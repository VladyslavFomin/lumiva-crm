import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { css } from '../lib/css.js';
import { api, post } from '../lib/api.js';
import { addDays, fmtDate, fmtFull, fmtMoment, guestsText, money, nightsBetween, nNights, num, plural } from '../lib/format.js';
import { useApi, useSite } from '../lib/content.jsx';
import { Btn, Cap, Failed, Field, Kicker, Loading, Note, Photo, SERIF, Small, Tag, Title } from '../ui/base.jsx';
import { Page } from '../ui/layout.jsx';
import { DateRange } from '../ui/stay.jsx';
import { PayButtons } from '../ui/pay.jsx';

const STATUS = { pending: ['Ждёт подтверждения', 'warn'], option: ['Ждёт подтверждения', 'warn'], confirmed: ['Подтверждена', 'ok'], checked_in: ['Вы в отеле', 'ok'], checked_out: ['Завершена', 'plain'], cancelled: ['Отменена', 'bad'], no_show: ['Незаезд', 'bad'] };
export const REQ_STATUS = { new: ['Ждёт ответа', 'warn'], confirmed: ['Подтверждено', 'ok'], done: ['Выполнено', 'ok'], declined: ['Отклонено', 'bad'], cancelled: ['Отменено', 'plain'] };
const EXTRA_STATUS = { requested: ['Ждёт подтверждения', 'warn'], approved: ['Подтверждено', 'ok'], charged: ['В счёте', 'ok'], declined: ['Отклонено', 'bad'] };
const BOX = 'background:#fff;padding:26px;min-width:0';
const H = ({ children }) => <Title size={28} weight={600}>{children}</Title>;
const LINE = 'border-top:1px solid #efe9de';

function Lookup({ onFound }) {
  const [f, setF] = useState({ code: '', lastName: '' });
  const [state, setState] = useState({});
  const find = (e) => {
    e.preventDefault();
    setState({ busy: true });
    post('guest/lookup', f).then((r) => onFound(r.booking)).catch((err) => setState({ error: err.message }));
  };
  const cell = (k, label, auto) => <label style={css('padding:14px 20px;border-right:1px solid #e1d9ca;display:flex;flex-direction:column;gap:4px;font-size:11px;letter-spacing:.18em;text-transform:uppercase;color:#6b6457;min-width:0')}>{label}<input required autoComplete={auto} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} placeholder={k === 'code' ? 'LMV-…' : ''} style={css('border:0;background:none;font:600 17px Manrope,sans-serif;letter-spacing:.04em;color:#0e3b30;padding:4px 0;min-width:0')} /></label>;
  return (
    <>
      <form className="look" onSubmit={find} style={css('display:grid;grid-template-columns:1fr 1fr auto;background:#fff;border:1px solid #e1d9ca')}>
        {cell('code', 'Номер брони', 'off')}{cell('lastName', 'Фамилия гостя', 'family-name')}
        <Btn type="submit" disabled={state.busy} style="height:auto;min-height:64px">Найти бронь</Btn>
      </form>
      {state.error && <Note kind="bad" style="margin-top:12px">{state.error}</Note>}
    </>
  );
}

function Extras({ b, set }) {
  const { extras } = useSite();
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const act = (p) => { setBusy(true); setError(null); p.then(set).catch((e) => setError(e.message)).finally(() => setBusy(false)); };
  const offers = extras.filter((x) => !b.extras.some((y) => y.name === x.name && y.status === 'requested'));
  const live = ['pending', 'confirmed', 'checked_in'].includes(b.status);
  return (
    <section className="box" style={css(BOX)}>
      <div style={css('display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap')}><H>Дополнительные услуги</H>{live && extras.length > 0 && <Btn look="line" small aria-expanded={adding} onClick={() => setAdding(!adding)}>{adding ? 'Готово' : '+ Добавить услугу'}</Btn>}</div>
      <div style={css('margin-top:14px')}>
        {!b.extras.length && <Small>Пока ничего не добавлено.</Small>}
        {b.extras.map((x) => { const [t, kind] = EXTRA_STATUS[x.status] || EXTRA_STATUS.requested; return (
          <div key={x.id} style={css(`display:flex;justify-content:space-between;align-items:center;gap:8px 12px;flex-wrap:wrap;padding:14px 0;${LINE}`)}>
            <span style={css('font-weight:600')}>{x.name}{x.quantity > 1 ? ` × ${x.quantity}` : ''}</span>
            <span style={css('display:flex;align-items:center;gap:14px')}><Tag kind={kind}>{t}</Tag><span style={css(`font-family:${SERIF};font-size:22px;color:#0e3b30;min-width:64px;text-align:right`)}>{x.amount ? money(x.amount, b.currency) : 'бесплатно'}</span>{x.status === 'requested' && <button type="button" disabled={busy} aria-label={`Убрать: ${x.name}`} onClick={() => act(api(`guest/extras/${x.id}`, { method: 'DELETE' }))} style={css('width:32px;height:32px;border:0;background:none;color:#6b6457;font-size:20px;cursor:pointer')}>×</button>}</span>
          </div>
        ); })}
      </div>
      {error && <Note kind="bad" style="margin-top:12px">{error}</Note>}
      {adding && <div className="st g2" style={css('margin-top:16px;padding:18px;background:#f4efe5;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px')}>{offers.map((o) => <div key={o.id} style={css('background:#fff;padding:14px;display:flex;justify-content:space-between;align-items:center;gap:10px')}><div><b style={css('font-weight:600;font-size:14px')}>{o.name}</b><Small>{o.price ? money(o.price, b.currency) : 'Бесплатно'}{o.priceMode === 'per_person' ? ' за гостя' : o.priceMode === 'per_night' ? ' за ночь' : ''}</Small></div><Btn small disabled={busy} onClick={() => act(post('guest/extras', { id: o.id }))}>Добавить</Btn></div>)}</div>}
    </section>
  );
}

const EMPTY = { fullName: '', birthDate: '', gender: '', nationalityCode: '', passportNumber: '', passportExpiry: '' };
function Checkin({ b, set }) {
  const c = b.checkin;
  const [open, setOpen] = useState(null);
  const [f, setF] = useState(EMPTY);
  const [trip, setTrip] = useState({ eta: '', flight: '' });
  const [consent, setConsent] = useState(false);
  const [state, setState] = useState({});
  if (!c?.open) return null;
  const rows = Array.from({ length: c.total }, (_, i) => c.guests[i] || { fullName: '', done: false });
  const ready = rows.filter((r) => r.done).length;
  const save = (e) => {
    e.preventDefault();
    setState({ busy: true });
    // по одному гостю за раз: остальные остаются как в брони
    const guests = Array.from({ length: Math.max(open + 1, c.guests.length) }, (_, i) => (i === open ? f : {}));
    post('guest/checkin', { consent, guests, ...trip }).then((r) => { set(r); setOpen(null); setState({}); }).catch((err) => setState({ error: err.message }));
  };
  const put = (k) => (v) => setF({ ...f, [k]: v });
  return (
    <section id="checkin" className="box" style={css(BOX)}>
      <H>Онлайн-регистрация</H>
      <p style={css('margin:6px 0 0;font-size:14px;color:#4f5a54;line-height:1.6')}>Заполните данные гостей заранее — на ресепшн останется только получить ключ.</p>
      <div style={css('margin-top:14px;height:6px;background:#efe9de')}><div style={css(`height:6px;width:${Math.round((ready / c.total) * 100)}%;background:#0e3b30`)} /></div>
      <Small style="margin-top:8px">Заполнено: {ready} из {c.total}</Small>
      <div style={css('margin-top:14px')}>
        {rows.map((r, i) => (
          <div key={i} style={css(LINE)}>
            <div style={css('display:flex;justify-content:space-between;align-items:center;gap:12px;padding:12px 0')}>
              <span>{r.fullName || (i < b.adults ? `Взрослый ${i + 1}` : `Ребёнок ${i - b.adults + 1}`)}{i === 0 ? ' · основной гость' : ''}</span>
              {r.done ? <span style={css('font-size:13px;color:#175c3d;font-weight:700')}>Готово</span> : <Btn look="line" small disabled={i > c.guests.length} aria-expanded={open === i} onClick={() => { setOpen(open === i ? null : i); setF({ ...EMPTY, fullName: r.fullName }); setState({}); }}>{open === i ? 'Закрыть' : 'Заполнить'}</Btn>}
            </div>
            {open === i && (
              <form onSubmit={save} className="st" style={css('padding:4px 0 20px')}>
                <div className="g2" style={css('display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px')}>
                  <Field label="Имя и фамилия, как в документе" required value={f.fullName} onValue={put('fullName')} />
                  <Field label="Дата рождения" required type="date" max={b.checkIn} value={f.birthDate} onValue={put('birthDate')} />
                  <Field label="Пол" as="select" value={f.gender} onValue={put('gender')}><option value="">Не указывать</option><option value="F">Женский</option><option value="M">Мужской</option></Field>
                  <Field label="Гражданство" as="select" value={f.nationalityCode} onValue={put('nationalityCode')}><option value="">Выберите</option>{COUNTRIES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}</Field>
                  <Field label="Номер паспорта" required autoComplete="off" value={f.passportNumber} onValue={put('passportNumber')} />
                  <Field label="Действует до" type="date" min={b.checkOut} value={f.passportExpiry} onValue={put('passportExpiry')} />
                  {i === 0 && <><Field label="Номер рейса" placeholder="Например, PC 1234" value={trip.flight} onValue={(flight) => setTrip({ ...trip, flight })} /><Field label="Во сколько приедете" type="time" value={trip.eta} onValue={(eta) => setTrip({ ...trip, eta })} /></>}
                </div>
                <label style={css('margin-top:14px;display:flex;gap:10px;font-size:13.5px;line-height:1.5')}><input type="checkbox" required checked={consent} onChange={(e) => setConsent(e.target.checked)} style={css('width:20px;height:20px;accent-color:#0e3b30;margin:0;flex-shrink:0')} />Согласен на обработку данных для заселения. Они хранятся в системе отеля, на сайте документ не показывается.</label>
                {state.error && <Note kind="bad" style="margin-top:12px">{state.error}</Note>}
                <Btn type="submit" small disabled={state.busy} style="margin-top:14px">Сохранить</Btn>
              </form>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
const COUNTRIES = (() => {
  const names = new Intl.DisplayNames(['ru'], { type: 'region' });
  const codes = 'TR UA RU KZ BY MD GE AM AZ UZ KG TJ TM EE LV LT PL DE AT CH FR IT ES PT NL BE LU GB IE DK NO SE FI IS CZ SK HU RO BG RS HR SI BA ME MK AL GR CY IL US CA MX BR AR CL AU NZ CN JP KR IN PK AE SA QA KW BH OM JO LB EG MA TN DZ ZA IR IQ TH VN ID MY SG PH'.split(' ');
  return codes.map((c) => [c, names.of(c)]).sort((a, b) => a[1].localeCompare(b[1], 'ru'));
})();

function Chat({ b, reload }) {
  const [draft, setDraft] = useState('');
  const [state, setState] = useState({});
  const list = useRef(null);
  const live = ['pending', 'confirmed', 'checked_in'].includes(b.status);
  const msgs = b.requests.filter((r) => ['message', 'change_dates'].includes(r.type)).flatMap((r) => [
    { id: r.id, me: true, t: r.type === 'message' ? r.comment : `Смена дат: ${fmtFull(r.data.checkIn)} — ${fmtFull(r.data.checkOut)}${r.comment ? `. ${r.comment}` : ''}`, at: r.createdAt },
    ...(r.reply ? [{ id: `${r.id}r`, t: r.reply, at: r.repliedAt || r.createdAt }] : []),
  ]).sort((x, y) => (x.at < y.at ? -1 : 1));
  useEffect(() => { if (list.current) list.current.scrollTop = list.current.scrollHeight; }, [msgs.length]);
  const send = (e) => {
    e.preventDefault();
    setState({ busy: true });
    post('requests', { type: 'message', comment: draft }).then(() => { setDraft(''); setState({}); reload(); }).catch((err) => setState({ error: err.message }));
  };
  if (!live && !msgs.length) return null;
  return (
    <section style={css('background:#fff;padding:22px')}>
      <Title size={24} weight={600}>Связь с отелем</Title>
      {msgs.length ? <div ref={list} role="log" style={css('margin-top:14px;display:flex;flex-direction:column;gap:10px;max-height:320px;overflow-y:auto')}>{msgs.map((m) => <div key={m.id} style={css(`max-width:88%;padding:10px 12px;font-size:13.5px;line-height:1.5;overflow-wrap:anywhere;${m.me ? 'align-self:flex-end;background:#0e3b30;color:#fff' : 'align-self:flex-start;background:#f4efe5'}`)}><div style={css('white-space:pre-line')}>{m.t}</div><div style={css('font-size:11px;opacity:.75;margin-top:4px')}>{m.me ? 'Вы' : 'Отель'} · {fmtMoment(m.at)}</div></div>)}</div> : <Small style="margin-top:10px">Напишите, если нужно что-то подготовить к приезду. Ответ появится здесь.</Small>}
      {live && (
        <>
          <div style={css('margin-top:12px;display:flex;flex-wrap:wrap;gap:6px')}>{['Поздний выезд', 'Трансфер', 'Праздник в номере'].map((t) => <button key={t} type="button" onClick={() => setDraft(`${t}: `)} style={css('height:34px;padding:0 12px;border:1px solid #d8cfbd;background:#fff;font:500 12.5px Manrope,sans-serif;color:#0e3b30;cursor:pointer')}>{t}</button>)}</div>
          <form onSubmit={send} style={css('margin-top:10px;display:flex;border:1px solid #c9bfa9')}><input aria-label="Сообщение отелю" required maxLength={2000} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Напишите отелю" style={css('flex:1;min-width:0;height:46px;border:0;padding:0 12px;font:500 14px Manrope,sans-serif')} /><Btn type="submit" disabled={state.busy} style="height:46px;padding:0 14px;font-size:12px;letter-spacing:.08em">Отправить</Btn></form>
          {state.error && <Note kind="bad" style="margin-top:10px">{state.error}</Note>}
        </>
      )}
    </section>
  );
}

function calendarFile(b, hotel) {
  const d = (x) => x.replace(/-/g, '');
  const text = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Lumiva//Hotel site//RU', 'BEGIN:VEVENT', `UID:${b.id}@lumiva`, `DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d+/g, '')}`, `DTSTART;VALUE=DATE:${d(b.checkIn)}`, `DTEND;VALUE=DATE:${d(addDays(b.checkOut, 1))}`, `SUMMARY:${hotel.name}`, `DESCRIPTION:Бронь ${b.code}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/calendar' }));
  a.download = `${b.code}.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function Manage({ b, set, reload, leave }) {
  const { hotel } = useSite();
  const [mode, setMode] = useState(null);
  const [d, setD] = useState({ checkIn: b.checkIn, checkOut: b.checkOut, comment: '' });
  const [state, setState] = useState({});
  const run = (p, done) => { setState({ busy: true }); p.then((r) => { setState({ ok: done }); setMode(null); return r; }).then((r) => (r?.code ? set(r) : reload())).catch((e) => { setState({ error: e.message }); if (e.code === 'HOTEL_SITE_CANCEL_FEE') reload(); }); };
  const open = ['pending', 'confirmed'].includes(b.status);
  const item = (t, onClick, extra = '→', color = '#1d2622', expanded) => <button type="button" onClick={onClick} aria-expanded={expanded} style={css(`width:100%;display:flex;justify-content:space-between;align-items:center;gap:10px;min-height:50px;border:0;${LINE};background:none;font:600 14px Manrope,sans-serif;color:${color};cursor:pointer;padding:0;text-align:left`)}>{t}<span aria-hidden="true" style={css('font-size:12px;font-weight:500;color:#4f5a54')}>{extra}</span></button>;
  const fee = b.cancel.fee > 0 ? `штраф ${money(b.cancel.fee, b.currency)}` : b.rate?.freeCancelUntil && b.rate.freeCancelUntil >= hotel.today ? `бесплатно до ${fmtDate(b.rate.freeCancelUntil)}` : 'без штрафа';
  return (
    <section className="noprint" style={css('background:#fff;padding:22px')}>
      <Title size={24} weight={600} style="margin-bottom:12px">Управление</Title>
      {open && item('Изменить даты', () => setMode(mode === 'dates' ? null : 'dates'), '→', undefined, mode === 'dates')}
      {mode === 'dates' && (
        <form className="st" style={css('padding:6px 0 16px')} onSubmit={(e) => { e.preventDefault(); run(post('requests', { type: 'change_dates', ...d }), 'Запрос отправлен. Отель проверит даты и ответит в чате.'); }}>
          <DateRange months={1} checkIn={d.checkIn} checkOut={d.checkOut} adults={b.adults} roomId={b.room.id} onPick={(checkIn, checkOut) => setD({ ...d, checkIn, checkOut })} />
          <Field label="Комментарий" as="textarea" value={d.comment} onValue={(comment) => setD({ ...d, comment })} style="margin-top:12px" />
          <Btn type="submit" small disabled={!d.checkOut || state.busy || (d.checkIn === b.checkIn && d.checkOut === b.checkOut)} style="margin-top:12px;width:100%">Отправить запрос</Btn>
        </form>
      )}
      {item('Распечатать или сохранить в PDF', () => window.print())}
      {item('Добавить в календарь', () => calendarFile(b, hotel))}
      {b.cancel.allowed && item('Отменить бронь', () => setMode(mode === 'cancel' ? null : 'cancel'), fee, '#9a2a12', mode === 'cancel')}
      {mode === 'cancel' && <div className="st" style={css('padding:4px 0 16px')}><Note kind="warn">{b.cancel.fee > 0 ? `Отель удержит ${money(b.cancel.fee, b.currency)}. ` : 'Отмена бесплатная. '}Вернуть отменённую бронь на сайте нельзя.</Note><Btn small disabled={state.busy} onClick={() => run(post('guest/cancel', { fee: b.cancel.fee }), 'Бронь отменена.')} style="margin-top:12px;width:100%;background:#9a2a12">Да, отменить бронь</Btn></div>}
      {item('Выйти', leave)}
      {state.ok && <Note kind="ok" style="margin-top:12px">{state.ok}</Note>}
      {state.error && <Note kind="bad" style="margin-top:12px">{state.error}</Note>}
    </section>
  );
}

function Plans({ b, reload }) {
  const [error, setError] = useState(null);
  const list = b.requests.filter((r) => ['service', 'table', 'event', 'kids', 'guest'].includes(r.type)).reverse();
  const cancel = (r) => { setError(null); post(`guest/requests/${r.id}/cancel`).then(reload).catch((e) => setError(e.message)); };
  return (
    <section className="box" style={css(BOX)}>
      <H>Записи и заявки</H>
      <div style={css('margin-top:14px')}>
        {!list.length && <Small>Здесь появятся ваши столы, процедуры и события. <Link to="/services">Услуги</Link> · <Link to="/gastronomy">Рестораны</Link> · <Link to="/events">Афиша</Link></Small>}
        {list.map((r) => { const [t, kind] = REQ_STATUS[r.status]; return (
          <div key={r.id} style={css(`padding:14px 0;${LINE}`)}>
            <div style={css('display:flex;justify-content:space-between;align-items:center;gap:8px 12px;flex-wrap:wrap')}><div><b style={css('font-weight:600')}>{r.title}</b><Small>{[r.date && fmtDate(r.date), r.time, r.type === 'kids' ? `${r.data.childName}, ${(r.data.dates || []).map((d) => fmtDate(d)).join(', ')}` : r.type === 'guest' ? r.comment : '', r.amount ? money(r.amount, b.currency) : ''].filter(Boolean).join(' · ')}</Small></div><span style={css('display:flex;align-items:center;gap:10px')}><Tag kind={kind}>{t}</Tag>{['new', 'confirmed'].includes(r.status) && r.type !== 'guest' && <button type="button" onClick={() => cancel(r)} style={css('border:0;background:none;padding:8px 0;font:600 13px Manrope,sans-serif;color:#6b6457;text-decoration:underline;cursor:pointer')}>Отменить</button>}</span></div>
            {r.reply && <Small style="margin-top:8px;padding:8px 12px;background:#f4efe5">Отель: {r.reply}</Small>}
          </div>
        ); })}
      </div>
      {error && <Note kind="bad" style="margin-top:12px">{error}</Note>}
    </section>
  );
}

function View({ b, set, reload, leave }) {
  const { hotel, club } = useSite();
  const [st, kind] = STATUS[b.status] || STATUS.pending;
  const days = nightsBetween(hotel.today, b.checkIn), m = b.money;
  const off = ['cancelled', 'no_show'].includes(b.status), active = ['pending', 'confirmed'].includes(b.status);
  const first = b.guestName.split(' ')[0];
  const title = off ? `${first}, бронь отменена` : b.status === 'checked_out' ? `${first}, спасибо, что были с нами` : b.status === 'checked_in' ? `${first}, приятного отдыха` : days > 0 ? `${first}, до отдыха ${days} ${plural(days, 'день', 'дня', 'дней')}` : `${first}, ждём вас сегодня`;
  const past = ['checked_in', 'checked_out'].includes(b.status);
  const line = [
    ['Бронь создана', fmtDate(b.createdAt.slice(0, 10)), 1],
    ['Подтверждение отеля', b.status === 'pending' ? 'Проверяем бронь' : 'Подтверждена', b.status !== 'pending'],
    ...(m.prepayment > 0 ? [['Предоплата', m.prepaymentLeft > 0 ? `${money(m.prepaymentLeft, b.currency)}${m.prepaymentDue ? ` до ${fmtDate(m.prepaymentDue)}` : ''}` : 'Получена', !m.prepaymentLeft]] : []),
    ...(b.checkin ? [['Онлайн-регистрация', b.checkin.guests.filter((x) => x.done).length >= b.checkin.total ? 'Готово' : 'Заполните до заезда', past || b.checkin.guests.filter((x) => x.done).length >= b.checkin.total]] : []),
    ['Заезд', `${fmtDate(b.checkIn)}${b.times.checkIn ? `, с ${b.times.checkIn}` : ''}`, past],
  ];
  const cur = line.findIndex((x) => !x[2]);
  const fact = (label, value, note) => <div><Cap>{label}</Cap><div style={css(`font-family:${SERIF};font-size:24px;color:#0e3b30;margin-top:2px`)}>{value}</div>{note && <Small>{note}</Small>}</div>;
  const sum = (label, value, color = '#1d2622') => <div style={css(`display:flex;justify-content:space-between;gap:12px;padding:12px 0;${LINE};color:${color}`)}><span>{label}</span><span style={css('white-space:nowrap')}>{value}</span></div>;
  return (
    <>
      <div style={css('display:flex;justify-content:space-between;align-items:flex-end;gap:20px;flex-wrap:wrap')}>
        <div><Kicker>Моя бронь · {b.code}</Kicker><Title as="h1" size={54} className="h1" style="margin-top:10px">{title}</Title></div><Tag kind={kind}>{st}</Tag>
      </div>
      {!off && <ol className="tl" style={css(`list-style:none;margin:28px 0 0;padding:0;display:grid;grid-template-columns:repeat(${line.length},minmax(0,1fr))`)}>{line.map(([t, d, ok], i) => <li key={t} style={css(`padding:18px 16px 0 0;border-top:3px solid ${ok ? '#0e3b30' : i === cur ? '#b08d57' : '#ddd5c6'}`)}><div style={css(`font-weight:700;font-size:14px;color:${ok || i === cur ? '#0e3b30' : '#6b6457'}`)}>{t}</div><Small style="margin-top:6px;font-size:13px">{d}</Small></li>)}</ol>}
      <div className="lay" style={css('margin-top:40px;display:grid;grid-template-columns:minmax(0,1fr) 380px;gap:32px;align-items:start')}>
        <div style={css('display:flex;flex-direction:column;gap:24px;min-width:0')}>
          <section className="g2" style={css('background:#fff;display:grid;grid-template-columns:260px minmax(0,1fr)')}>
            <Photo url={b.room.coverPhotoUrl} label="Фото номера" style="min-height:220px" />
            <div className="box" style={css('padding:26px')}>
              <Title size={32} weight={600}>{b.room.name}</Title>{b.rate && <Small style="margin-top:4px;font-size:13.5px">{b.rate.name}</Small>}
              <div style={css('margin-top:18px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px 24px')}>{fact('Заезд', fmtFull(b.checkIn), b.times.checkIn && `с ${b.times.checkIn}`)}{fact('Выезд', fmtFull(b.checkOut), b.times.checkOut && `до ${b.times.checkOut}`)}</div>
              <Small style="margin-top:16px;font-size:14px">{nNights(b.nights)} · {guestsText(b.adults, b.childAges)}</Small>
              {b.notes && <Small style="margin-top:8px;white-space:pre-line">Пожелания: {b.notes}</Small>}
            </div>
          </section>
          <Extras b={b} set={set} />
          <Plans b={b} reload={reload} />
          <Checkin b={b} set={set} />
          <section className="box" style={css(BOX)}>
            <H>Оплата</H>
            <div style={css('margin-top:14px;font-size:15px')}>
              {sum(`Проживание, ${nNights(b.nights)}`, money(m.accommodation, b.currency))}
              {m.extras > 0 && sum('Дополнительные услуги', money(m.extras, b.currency))}
              {m.requested > 0 && sum('Услуги, которые ждут подтверждения', money(m.requested, b.currency), '#6b6457')}
              {m.payments.map((p, i) => <div key={i}>{sum(`Оплачено ${fmtDate(p.date)}`, `− ${money(p.amount, b.currency)}`, '#175c3d')}</div>)}
              {!off && <div style={css('display:flex;justify-content:space-between;align-items:baseline;padding:16px 0 0;border-top:1px solid #0e3b30')}><b style={css('letter-spacing:.1em;text-transform:uppercase;font-size:13px')}>К оплате</b><span style={css(`font-family:${SERIF};font-size:36px;color:#0e3b30`)}>{money(m.balance, b.currency)}</span></div>}
            </div>
            {!off && (m.payOnline ? <PayButtons booking={b} /> : m.balance > 0 && <Small style="margin-top:10px">Оплатить можно на ресепшн или по ссылке, которую пришлёт отель.</Small>)}
          </section>
        </div>
        <aside style={css('display:flex;flex-direction:column;gap:20px;min-width:0')}>
          {club && b.points > 0 && !off && <section style={css('background:#0e3b30;color:#f6f3ec;padding:24px')}><Kicker light style="font-size:11px;letter-spacing:.24em">{club.name}</Kicker><div style={css(`margin-top:10px;font-family:${SERIF};font-size:40px;line-height:1`)}>+{num(b.points)}</div><div style={css('font-size:13.5px;color:rgba(246,243,236,.8);margin:4px 0 16px')}>баллов участнику клуба после выезда</div><Link to="/club" style={css('color:#e6d3ac;font-size:13px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;text-decoration:none;border-bottom:1px solid #e6d3ac')}>Мои баллы</Link></section>}
          <Manage key={`${b.id}${b.checkIn}`} b={b} set={set} reload={reload} leave={leave} />
          <Chat b={b} reload={reload} />
        </aside>
      </div>
      {active && b.status === 'pending' && <Small style="margin-top:20px">Сохраните номер брони {b.code}: с ним и фамилией вы войдёте сюда с любого устройства.</Small>}
    </>
  );
}

export default function MyBooking() {
  const { data, error, loading, reload, set } = useApi('guest/booking');
  const [stale, setStale] = useState(null);
  const b = data || (loading ? stale : null);
  useEffect(() => { if (data) setStale(data); }, [data]);
  // ответ отеля и новый статус подтягиваются сами, пока страница открыта
  useEffect(() => { if (!data) return undefined; const t = setInterval(() => { if (!document.hidden) api('guest/booking').then(set).catch(() => {}); }, 30_000); return () => clearInterval(t); }, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  const leave = () => post('logout').then(() => { setStale(null); reload(); });
  const needLogin = error?.status === 401;
  return (
    <Page active="my" title="Моя бронь">
      <div className="pad" style={css('max-width:1200px;margin:0 auto;padding:40px 32px 100px')}>
        {b ? <View b={b} set={set} reload={() => api('guest/booking').then(set).catch(reload)} leave={leave} /> : loading ? <Loading /> : (
          <>
            <Kicker>Моя бронь</Kicker><Title as="h1" size={54} className="h1" style="margin:10px 0 28px">Найдите свою бронь</Title>
            {error && !needLogin ? <Failed error={error} retry={reload} /> : <Lookup onFound={set} />}
            <Small style="margin-top:16px;font-size:14px">Номер брони показан после бронирования на сайте. Не нашли его — <Link to="/#contacts">напишите нам</Link>.</Small>
          </>
        )}
      </div>
    </Page>
  );
}
