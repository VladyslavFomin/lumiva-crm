import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { css } from '../lib/css.js';
import { post, query } from '../lib/api.js';
import { fmtDate, fmtRange, guestsText, money, nightsBetween, nGuests, nNights, num, upToGuests } from '../lib/format.js';
import { useApi, useSite } from '../lib/content.jsx';
import { readStay, stayQuery } from '../lib/stay.js';
import { problemText } from '../lib/problems.js';
import { Btn, Empty, Failed, Field, Kicker, Loading, Note, Photo, SERIF, Small, Stepper, Title } from '../ui/base.jsx';
import { Page } from '../ui/layout.jsx';
import { DateRange, Guests } from '../ui/stay.jsx';
import { PayButtons } from '../ui/pay.jsx';

const STEPS = ['Даты и гости', 'Номер и тариф', 'Дополнительно', 'Данные гостя'];
const UNIT = { per_stay: 'за бронь', per_person: 'за гостя', per_night: 'за ночь' };

export default function Booking() {
  const { hotel, extras, club, cur } = useSite();
  const [params, setParams] = useSearchParams();
  const [s, setS] = useState(() => readStay(params, hotel.today));
  const [step, setStep] = useState(params.get('room') && s.chosen ? 3 : s.chosen ? 2 : 1);
  const [pick, setPick] = useState({ room: params.get('room'), rate: params.get('rate') || null });
  const [ex, setEx] = useState({});
  const [g, setG] = useState({ firstName: '', lastName: '', email: '', phone: '', comment: '', club: !!club, terms: false });
  const [state, setState] = useState({});
  const nights = s.checkOut ? nightsBetween(s.checkIn, s.checkOut) : 0;
  const people = s.adults + s.ages.length;
  const { data, error, reload } = useApi(s.checkOut && step > 1 ? `offers?${query({ checkIn: s.checkIn, checkOut: s.checkOut, adults: s.adults, childAges: s.ages.join(',') })}` : null);

  const room = data?.rooms.find((r) => r.roomId === pick.room && !r.problem);
  const rate = room?.rates.find((r) => (r.ratePlanId || null) === (pick.rate || null)) || (pick.rate ? null : room?.rates[0]);
  const lines = useMemo(() => extras.filter((x) => ex[x.id]).map((x) => ({ ...x, q: ex[x.id], sum: x.price * ex[x.id] })), [extras, ex]);
  const total = (rate?.total || 0) + lines.reduce((a, x) => a + x.sum, 0);
  const points = club?.pointsEnabled && rate ? Math.floor(rate.total * club.earnPerUnit) : 0;

  // ссылка вела на номер, которого на эти даты уже нет, — возвращаем к выбору
  useEffect(() => { if (data && step > 2 && !rate && !state.done) setStep(2); }, [data, step, rate, state.done]);
  const go = (n) => { setStep(n); window.scrollTo({ top: 0 }); };
  const change = (p) => { const next = { ...s, ...p }; setS(next); if (next.checkOut) setParams(stayQuery(next), { replace: true }); };
  const send = (e) => {
    e.preventDefault();
    setState({ busy: true });
    post('bookings', { roomId: room.roomId, ratePlanId: rate.ratePlanId, checkIn: s.checkIn, checkOut: s.checkOut, adults: s.adults, childAges: s.ages, ...g, expectedTotal: rate.total, extras: lines.map((x) => ({ id: x.id, quantity: x.q })) })
      .then((done) => { setState({ done }); window.scrollTo({ top: 0 }); })
      .catch((err) => { setState({ error: err }); if (['HOTEL_SITE_PRICE_CHANGED', 'HOTEL_SITE_UNAVAILABLE'].includes(err.code)) reload(); });
  };
  const back = (n) => <Btn look="line" onClick={() => go(n)}>Назад</Btn>;
  const foot = css('margin-top:28px;display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap');
  const wrap = (inner) => <Page active="book" title="Бронирование"><div className="pad" style={css('max-width:1200px;margin:0 auto;padding:48px 32px 100px')}>{inner}</div></Page>;

  if (state.done) {
    const b = state.done.booking;
    return wrap(
      <section className="st box" style={css('background:#0e3b30;color:#f6f3ec;padding:56px;text-align:center')}>
        <Title as="h1" size={48} style="color:#f6f3ec">Бронь создана</Title>
        <p style={css('margin:18px auto 0;font-size:15px')}>Номер брони</p>
        <div style={css(`margin-top:4px;font-family:${SERIF};font-size:44px;color:#e6d3ac;letter-spacing:.04em;overflow-wrap:anywhere`)}>{state.done.code}</div>
        <p style={css('margin:14px auto 0;max-width:560px;font-size:15px;line-height:1.7;color:rgba(246,243,236,.85)')}>Сохраните номер: с ним и фамилией вы откроете бронь с любого устройства. Отель проверит её и подтвердит, статус виден в «Моей брони».{b.points > 0 && g.club ? ` За этот отдых — ${num(b.points)} баллов ${club.name}.` : ''}</p>
        <div style={css('margin-top:28px;display:flex;gap:12px;justify-content:center;flex-wrap:wrap')}><Btn to="/my-booking" look="gold">Открыть мою бронь</Btn><Btn look="goldLine" onClick={() => navigator.clipboard?.writeText(state.done.code)}>Скопировать номер</Btn></div>
        <PayButtons booking={b} dark />
      </section>,
    );
  }

  return wrap(
    <>
      <Kicker>Бронирование напрямую</Kicker>
      <Title as="h1" size={56} className="h1" style="margin-top:12px">Спланируйте отдых в {hotel.name.split(' ')[0]}</Title>
      <ol className="g4" style={css('list-style:none;margin:32px 0 0;padding:0;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));border-top:1px solid #d8cfbd')}>
        {STEPS.map((t, i) => { const n = i + 1, cur1 = step === n, locked = n > step; return <li key={t}><button type="button" onClick={() => go(n)} disabled={locked} aria-current={cur1 ? 'step' : undefined} style={css(`width:100%;min-height:64px;border:0;border-top:2px solid ${cur1 ? '#0e3b30' : 'transparent'};margin-top:-1px;background:none;display:flex;align-items:center;gap:12px;font:600 13px Manrope,sans-serif;letter-spacing:.04em;color:${locked ? '#757064' : '#0e3b30'};cursor:${locked ? 'default' : 'pointer'};text-align:left;padding:0`)}><span style={css(`font-family:${SERIF};font-size:22px`)}>0{n}</span><span>{t}</span></button></li>; })}
      </ol>
      <div className="lay" style={css('margin-top:36px;display:grid;grid-template-columns:minmax(0,1fr) 360px;gap:32px;align-items:start')}>
        <div style={css('min-width:0')}>
          {step === 1 && (
            <section className="st box" style={css('background:#fff;padding:32px')}>
              <Title size={32} weight={600} style="margin-bottom:22px">Даты отдыха</Title>
              <DateRange checkIn={s.checkIn} checkOut={s.checkOut} adults={s.adults} onPick={(checkIn, checkOut) => change({ checkIn, checkOut })} />
              <Small style="margin-top:14px">Выберите дату заезда, затем дату выезда. Под числом — самая низкая цена за ночь.</Small>
              <Title size={32} weight={600} style="margin:36px 0 16px">Гости</Title>
              <Guests adults={s.adults} ages={s.ages} onChange={(adults, ages) => change({ adults, ages })} />
              <div style={css('margin-top:32px;display:flex;justify-content:flex-end')}><Btn disabled={!s.checkOut} onClick={() => { change({}); go(2); }}>Выбрать номер</Btn></div>
            </section>
          )}
          {step > 1 && error && <Failed error={error} retry={reload} />}
          {step > 1 && !error && !data && <Loading text="Проверяем свободные номера…" />}
          {step === 2 && data && (
            <section className="st" style={css('display:flex;flex-direction:column;gap:20px')}>
              {state.error && <Note kind="bad">{state.error.message}</Note>}
              {!data.rooms.some((r) => !r.problem) && <Empty>На эти даты свободных номеров нет. Измените даты или число гостей.</Empty>}
              {data.rooms.map((r, i) => (
                <article key={r.roomId} className="room" style={css(`background:#fff;display:grid;grid-template-columns:280px minmax(0,1fr);border:1px solid ${room?.roomId === r.roomId ? '#0e3b30' : '#e1d9ca'}`)}>
                  <Photo url={r.coverPhotoUrl} label={`Фото: ${r.name}`} tint={i} style="min-height:220px" />
                  <div style={css('padding:24px;min-width:0')}>
                    <div style={css('display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap')}><div><Title as="h3" size={30} weight={600}>{r.name}</Title><Small style="margin-top:6px">{[r.sizeM2 && `${r.sizeM2} м²`, upToGuests(r.maxGuests), ...(r.chips || [])].filter(Boolean).join(' · ')}</Small></div>{!r.problem && r.left <= 3 && <span style={css('font-size:12px;color:#5e4a24')}>Осталось: {r.left}</span>}</div>
                    {r.problem ? <Note kind="warn" style="margin-top:16px">{problemText(r.problem)}</Note> : (
                      <div style={css('margin-top:16px;display:flex;flex-direction:column;gap:10px')}>
                        {r.rates.map((t) => { const on = rate === t; return (
                          <button key={t.ratePlanId} type="button" aria-pressed={on} onClick={() => { setPick({ room: r.roomId, rate: t.ratePlanId }); setState({}); }} style={css(`display:flex;justify-content:space-between;align-items:center;gap:12px;padding:14px 16px;border:1px solid ${on ? '#0e3b30' : '#e1d9ca'};background:${on ? '#f1f6f3' : '#fff'};box-shadow:${on ? 'inset 0 0 0 1px #0e3b30' : 'none'};color:#1d2622;cursor:pointer;width:100%;text-align:left`)}>
                            <span><b style={css('display:block;font-weight:600;font-size:14px')}>{t.name}</b><span style={css('display:block;font-size:12.5px;color:#4f5a54;margin-top:2px')}>{t.description}</span>{t.promotions.length > 0 && <span style={css('display:block;font-size:12.5px;color:#175c3d;margin-top:2px')}>{t.promotions.join(', ')}</span>}</span>
                            <span style={css('text-align:right;white-space:nowrap')}>{t.totalBeforePromo && <s style={css('font-size:13px;color:#6b6457')}>{money(t.totalBeforePromo, cur)}</s>}<span style={css(`display:block;font-family:${SERIF};font-size:26px;color:#0e3b30`)}>{money(t.total, cur)}</span><span style={css('display:block;font-size:12px;color:#4f5a54')}>{nNights(nights)} · {nGuests(people)}</span></span>
                          </button>
                        ); })}
                      </div>
                    )}
                  </div>
                </article>
              ))}
              <div style={foot}>{back(1)}<Btn disabled={!rate} onClick={() => go(extras.length ? 3 : 4)}>{rate ? 'Дальше' : 'Выберите тариф'}</Btn></div>
            </section>
          )}
          {step === 3 && rate && (
            <section className="st box" style={css('background:#fff;padding:32px')}>
              <Title size={32} weight={600}>Сделайте отдых особенным</Title>
              <p style={css('margin:8px 0 0;font-size:14px;color:#4f5a54')}>Услуги добавятся в бронь, отель их подтвердит. Добавить новые можно и позже в «Моей брони».</p>
              <div className="g2" style={css('margin-top:22px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px')}>
                {extras.map((x) => { const q = ex[x.id] || 0, set = (v) => setEx({ ...ex, [x.id]: v }); return (
                  <div key={x.id} style={css(`border:1px solid ${q ? '#0e3b30' : '#e1d9ca'};padding:18px;background:${q ? '#f1f6f3' : '#fff'};display:flex;flex-direction:column;justify-content:space-between`)}>
                    <div style={css('display:flex;justify-content:space-between;gap:10px')}><div><b style={css('font-weight:600;font-size:15px')}>{x.name}</b><Small style="margin-top:4px">{x.description}</Small></div><div style={css(`font-family:${SERIF};font-size:22px;color:#0e3b30;white-space:nowrap`)}>{x.price ? money(x.price, cur) : 'Бесплатно'}</div></div>
                    <div style={css('margin-top:14px;display:flex;justify-content:space-between;align-items:center')}><Small>{UNIT[x.priceMode]}</Small>{q ? <Stepper size={40} value={q} max={20} onChange={set} less="Меньше" more="Больше" /> : <Btn look="line" small onClick={() => set(x.priceMode === 'per_person' ? people : x.priceMode === 'per_night' ? nights : 1)}>Добавить</Btn>}</div>
                  </div>
                ); })}
              </div>
              <div style={foot}>{back(2)}<Btn onClick={() => go(4)}>Данные гостя</Btn></div>
            </section>
          )}
          {step === 4 && rate && (
            <form onSubmit={send} className="st box" style={css('background:#fff;padding:32px')}>
              <Title size={32} weight={600}>Данные основного гостя</Title>
              <div className="g2" style={css('margin-top:20px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px')}>
                {[['firstName', 'Имя', 'given-name'], ['lastName', 'Фамилия', 'family-name'], ['email', 'Email', 'email', 'email'], ['phone', 'Телефон', 'tel', 'tel']].map(([k, label, auto, type]) => <Field key={k} label={label} required type={type || 'text'} autoComplete={auto} value={g[k]} onValue={(v) => setG({ ...g, [k]: v })} />)}
              </div>
              <Field label="Пожелания к проживанию" as="textarea" placeholder="Например: высокий этаж, празднуем годовщину" value={g.comment} onValue={(comment) => setG({ ...g, comment })} style="margin-top:16px" />
              {rate.prepayment?.amount > 0 && <Note style="margin-top:20px">Предоплата {money(rate.prepayment.amount, cur)}{rate.prepayment.dueDate ? ` до ${fmtDate(rate.prepayment.dueDate)}` : ''}. Сейчас платить не нужно: после брони покажем способы оплаты.</Note>}
              {[...(club ? [['club', `Вступить в ${club.name}${points ? ` и получить ${num(points)} баллов за эту бронь` : ''}`]] : []), ['terms', `Согласен с условиями тарифа (${rate.description || rate.name}) и обработкой данных для бронирования`]].map(([k, label]) => <label key={k} style={css('margin-top:14px;display:flex;gap:10px;align-items:flex-start;font-size:14px;line-height:1.5;color:#2b3530')}><input type="checkbox" required={k === 'terms'} checked={g[k]} onChange={(e) => setG({ ...g, [k]: e.target.checked })} style={css('width:20px;height:20px;accent-color:#0e3b30;margin:1px 0 0;flex-shrink:0')} />{label}</label>)}
              {state.error && <Note kind="bad" style="margin-top:16px">{state.error.message}</Note>}
              <div style={foot}>{back(extras.length ? 3 : 2)}<Btn type="submit" disabled={state.busy}>{state.busy ? 'Бронируем…' : `Забронировать · ${money(total, cur)}`}</Btn></div>
            </form>
          )}
        </div>
        <aside className="side box" style={css('position:sticky;top:24px;background:#0e3b30;color:#f6f3ec;padding:28px')}>
          <Kicker light style="font-size:11px;letter-spacing:.24em">Ваша бронь</Kicker>
          <div style={css(`margin-top:14px;font-family:${SERIF};font-size:28px;line-height:1.15`)}>{s.checkOut ? fmtRange(s.checkIn, s.checkOut) : `Заезд ${fmtDate(s.checkIn)}`}</div>
          <div style={css('font-size:13.5px;color:rgba(246,243,236,.8);margin-top:4px')}>{nights ? `${nNights(nights)} · ` : ''}{guestsText(s.adults, s.ages)}</div>
          {rate ? (
            <>
              <div style={css('margin-top:18px;padding-top:16px;border-top:1px solid rgba(230,211,172,.25);display:flex;flex-direction:column;gap:10px;font-size:14px')}>
                {[{ id: 'room', name: `${room.name} · ${rate.name}`, q: 1, sum: rate.total }, ...lines].map((x) => <div key={x.id} style={css('display:flex;justify-content:space-between;gap:10px')}><span>{x.name}{x.q > 1 ? ` × ${x.q}` : ''}</span><span style={css('white-space:nowrap')}>{x.sum ? money(x.sum, cur) : 'бесплатно'}</span></div>)}
              </div>
              <div style={css('margin-top:16px;padding-top:16px;border-top:1px solid rgba(230,211,172,.25);display:flex;justify-content:space-between;align-items:baseline')}><span style={css('font-size:13px;letter-spacing:.14em;text-transform:uppercase')}>Итого</span><span style={css(`font-family:${SERIF};font-size:38px;color:#e6d3ac`)}>{money(total, cur)}</span></div>
              <div style={css('margin-top:8px;font-size:12.5px;line-height:1.5;color:rgba(246,243,236,.8)')}>{rate.description}</div>
              {points > 0 && <div style={css('margin-top:16px;padding:12px 14px;background:rgba(230,211,172,.12);font-size:13px;line-height:1.5')}>{club.name}: <b style={css('color:#e6d3ac')}>+{num(points)} баллов</b> за этот отдых</div>}
            </>
          ) : <div style={css('margin-top:18px;padding-top:16px;border-top:1px solid rgba(230,211,172,.25);font-size:14px;color:rgba(246,243,236,.8)')}>Выберите номер и тариф — посчитаем сумму.</div>}
        </aside>
      </div>
    </>,
  );
}
