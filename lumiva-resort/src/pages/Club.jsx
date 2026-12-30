import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { css } from '../lib/css.js';
import { api, post } from '../lib/api.js';
import { fmtFull, fmtMoment, fmtRange, money, nAdults, nKids, nNights, nPoints, num, sign } from '../lib/format.js';
import { useApi, useSite } from '../lib/content.jsx';
import { Btn, Chip, Empty, Failed, Field, Kicker, Loading, Note, SERIF, Small, Tag, Title } from '../ui/base.jsx';
import { Page } from '../ui/layout.jsx';
import { REQ_STATUS } from './MyBooking.jsx';

const BOOKING = { pending: 'Ждёт подтверждения', option: 'Ждёт подтверждения', confirmed: 'Предстоящая', checked_in: 'Сейчас в отеле', checked_out: 'Завершена', cancelled: 'Отменена', no_show: 'Незаезд' };
const TX = { earn: 'Начисление за отдых', redeem: 'Оплата баллами', expire: 'Срок баллов истёк', adjust: 'Изменение отелем', reverse: 'Отмена операции' };
const TOPICS = [['cleaning', 'Уборка'], ['towels', 'Полотенца и бельё'], ['maintenance', 'Ремонт'], ['restaurant', 'Ресторан'], ['transfer', 'Трансфер'], ['other', 'Другое']];
const PREFS = { high_floor: 'Высокий этаж', low_floor: 'Низкий этаж', quiet_room: 'Тихий номер', sea_view: 'Вид на море', twin_beds: 'Две кровати', double_bed: 'Двуспальная кровать', extra_pillow: 'Ещё одна подушка', baby_cot: 'Детская кроватка' };
const LANGS = { ru: 'Русский', uk: 'Українська', en: 'English', tr: 'Türkçe', de: 'Deutsch' };
const isLive = (b) => ['pending', 'option', 'confirmed', 'checked_in'].includes(b.status);

function Login({ onDone }) {
  const { club, site } = useSite();
  const [f, setF] = useState({ email: '', code: '' });
  const [step, setStep] = useState(1);
  const [state, setState] = useState({});
  const run = (p, next) => (e) => { e.preventDefault(); setState({ busy: true }); p().then((r) => { setState({}); next(r); }).catch((err) => setState({ error: err.message })); };
  return (
    <div className="g2" style={css('display:grid;grid-template-columns:1fr 1fr;background:#fff')}>
      <div className="box" style={css('padding:48px')}>
        <Kicker>{club.name}</Kicker><Title as="h1" size={44} style="margin-top:12px">Вход в клуб</Title>
        {step === 1 ? (
          <form onSubmit={run(() => post('club/code', { email: f.email }), () => setStep(2))} style={css('margin-top:24px;display:grid;gap:16px')}>
            <Field label="Email" required type="email" autoComplete="email" value={f.email} onValue={(email) => setF({ ...f, email })} hint="Пришлём код из 6 цифр. Пароль не нужен." />
            {state.error && <Note kind="bad">{state.error}</Note>}
            <Btn type="submit" disabled={state.busy}>Получить код</Btn>
          </form>
        ) : (
          <form onSubmit={run(() => post('club/verify', f), onDone)} style={css('margin-top:24px;display:grid;gap:16px')}>
            <Field label={`Код из письма на ${f.email}`} required inputMode="numeric" pattern="\d{6}" maxLength={6} autoComplete="one-time-code" value={f.code} onValue={(code) => setF({ ...f, code: code.replace(/\D/g, '') })} hint="Код действует 10 минут." />
            {state.error && <Note kind="bad">{state.error}</Note>}
            <Btn type="submit" disabled={state.busy}>Войти</Btn><Btn look="line" onClick={() => { setStep(1); setState({}); setF({ ...f, code: '' }); }}>Другой email или новый код</Btn>
          </form>
        )}
        <Small style="margin-top:20px;font-size:14px">Есть номер брони? <Link to="/my-booking">Откройте бронь без входа</Link></Small>
      </div>
      <div className="box" style={css('padding:48px;background:#0e3b30;color:#f6f3ec;display:flex;flex-direction:column;justify-content:center')}><Title size={34} style="color:#f6f3ec">{site.clubTitle}</Title><p style={css('font-size:15px;line-height:1.7;color:#d9e2dd')}>{site.clubText}</p>{club.tiers.map((t) => <div key={t.key} style={css('padding:14px 0;border-top:1px solid rgba(230,211,172,.25)')}><b style={css(`font-family:${SERIF};font-weight:500;font-size:26px;color:#e6d3ac`)}>{t.name}</b><div style={css('font-size:13.5px;line-height:1.5;margin-top:4px')}>{t.benefits.join('. ')}</div></div>)}</div>
    </div>
  );
}

function Requests({ me, set }) {
  const live = me.bookings.filter(isLive);
  const target = live.find((b) => b.status === 'checked_in') || live[live.length - 1];
  const [f, setF] = useState({ topic: 'cleaning', room: '', when: 'Как можно скорее', comment: '' });
  const [state, setState] = useState({});
  const send = (e) => {
    e.preventDefault();
    setState({ busy: true });
    post(`club/bookings/${target.id}/open`).then(() => post('requests', { type: 'guest', ...f })).then(() => api('club/me')).then((r) => { set(r); setF({ ...f, comment: '' }); setState({ ok: true }); }).catch((err) => setState({ error: err.message }));
  };
  return (
    <div className="st g2" style={css('display:grid;grid-template-columns:1fr 1fr;gap:24px;align-items:start')}>
      {target ? (
        <form onSubmit={send} className="box" style={css('background:#fff;padding:28px')}>
          <Title size={30} weight={600}>Новый запрос</Title><Small style="margin-top:6px">К брони {target.code}. {target.status === 'checked_in' ? 'Запрос сразу попадёт к нужной службе.' : 'Отель увидит запрос до вашего приезда.'}</Small>
          <div style={css('margin-top:16px;display:flex;flex-wrap:wrap;gap:8px')}>{TOPICS.map(([k, t]) => <Chip key={k} on={f.topic === k} onClick={() => setF({ ...f, topic: k })} style="height:38px;padding:0 14px">{t}</Chip>)}</div>
          <div className="g2" style={css('margin-top:16px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px')}><Field label="Номер комнаты" value={f.room} onValue={(room) => setF({ ...f, room })} /><Field label="Когда" as="select" value={f.when} onValue={(when) => setF({ ...f, when })}>{['Как можно скорее', 'Сегодня вечером', 'Завтра утром', 'К заезду'].map((x) => <option key={x}>{x}</option>)}</Field></div>
          <Field label="Сообщение" as="textarea" required value={f.comment} onValue={(comment) => setF({ ...f, comment })} placeholder="Например: принесите, пожалуйста, ещё два полотенца" style="margin-top:12px" />
          {state.ok && <Note kind="ok" style="margin-top:12px">Запрос отправлен.</Note>}{state.error && <Note kind="bad" style="margin-top:12px">{state.error}</Note>}
          <Btn type="submit" disabled={state.busy} style="margin-top:16px;width:100%">Отправить запрос</Btn>
        </form>
      ) : <Empty>Запрос можно отправить, когда есть предстоящая или текущая бронь.</Empty>}
      <section style={css('display:flex;flex-direction:column;gap:12px')}>
        <Title size={30} weight={600}>Мои запросы</Title>{!me.requests.length && <Small>Запросов пока нет.</Small>}
        {me.requests.map((r) => <div key={r.id} style={css('background:#fff;padding:18px')}><div style={css('display:flex;justify-content:space-between;gap:10px;align-items:center')}><b>{r.title || 'Запрос'}</b><Tag kind={REQ_STATUS[r.status][1]}>{REQ_STATUS[r.status][0]}</Tag></div>{r.comment && <div style={css('margin-top:6px;font-size:14px;line-height:1.5')}>{r.comment}</div>}{r.reply && <Small style="margin-top:8px;padding:8px 12px;background:#f4efe5">Отель: {r.reply}</Small>}<Small style="margin-top:6px">{fmtMoment(r.createdAt)}</Small></div>)}
      </section>
    </div>
  );
}

function Profile({ me, set }) {
  const p = me.profile;
  const [f, setF] = useState({ fullName: p.fullName || '', phone: p.phone || '', language: LANGS[p.language] ? p.language : 'ru', preferences: p.preferences });
  const [state, setState] = useState({});
  const save = (e) => { e.preventDefault(); setState({ busy: true }); api('club/me', { method: 'PATCH', body: f }).then((r) => { set(r); setState({ ok: true }); }).catch((err) => setState({ error: err.message })); };
  const put = (x) => { setF({ ...f, ...x }); setState({}); };
  return (
    <form className="st box" onSubmit={save} style={css('background:#fff;padding:28px')}>
      <Title size={30} weight={600}>Профиль и предпочтения</Title>
      <div className="g2" style={css('margin-top:18px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px')}>
        <Field label="Имя и фамилия" required value={f.fullName} onValue={(fullName) => put({ fullName })} /><Field label="Email" value={p.email || ''} readOnly onValue={() => {}} hint="Это ваш вход. Изменить его может отель." />
        <Field label="Телефон" type="tel" value={f.phone} onValue={(phone) => put({ phone })} /><Field label="Язык общения" as="select" value={f.language} onValue={(language) => put({ language })}>{Object.entries(LANGS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</Field>
      </div>
      <Small style="margin-top:20px">Предпочтения в номере</Small>
      <div style={css('margin-top:8px;display:flex;flex-wrap:wrap;gap:8px')}>{p.preferenceOptions.filter((x) => PREFS[x]).map((x) => <Chip key={x} on={f.preferences.includes(x)} onClick={() => put({ preferences: f.preferences.includes(x) ? f.preferences.filter((y) => y !== x) : [...f.preferences, x] })} style="font-weight:600">{PREFS[x]}</Chip>)}</div>
      {state.ok && <Note kind="ok" style="margin-top:16px">Сохранено.</Note>}{state.error && <Note kind="bad" style="margin-top:16px">{state.error}</Note>}
      <Btn type="submit" disabled={state.busy} style="margin-top:22px">Сохранить</Btn>
    </form>
  );
}

const TILE = 'text-align:left;background:#fff;border:0;padding:24px;cursor:pointer;color:#1d2622;text-decoration:none';
function Cabinet({ me, set, leave }) {
  const { club, cur } = useSite();
  const navigate = useNavigate();
  const [tab, setTab] = useState(0);
  const [error, setError] = useState(null);
  const c = me.card, live = me.bookings.filter(isLive), next = live[live.length - 1];
  const open = (b) => { setError(null); post(`club/bookings/${b.id}/open`).then(() => navigate('/my-booking')).catch((e) => setError(e.message)); };
  const rule = (t) => [t.minNights && nNights(t.minNights), t.minStays && `${t.minStays} пр.`, t.minSpend && `${num(t.minSpend)} ${sign(cur)} за год`].filter(Boolean);
  const openReq = me.requests.filter((r) => ['new', 'confirmed'].includes(r.status)).length;
  const progress = c?.next?.minSpend ? Math.min(100, Math.round(((c.stats?.spend || 0) / c.next.minSpend) * 100)) : null;
  const card = (t, x) => <><Title as="h3" size={26}>{t}</Title><Small style="margin-top:6px;font-size:13.5px">{x}</Small></>;
  return (
    <>
      <div style={css('display:flex;justify-content:space-between;align-items:flex-end;gap:20px;flex-wrap:wrap')}><div><Kicker>Личный кабинет · {club.name}</Kicker><Title as="h1" size={54} className="h1" style="margin-top:10px">Добрый день{me.profile.fullName ? `, ${me.profile.fullName.split(' ')[0]}` : ''}</Title></div>{c && <div style={css('text-align:right')}>{c.tier && <b style={css('color:#8a6a3a')}>Уровень {c.tier.name}</b>}<Small>Карта {c.number}</Small></div>}</div>
      <div className="lay" style={css('margin-top:32px;display:grid;grid-template-columns:240px minmax(0,1fr);gap:32px;align-items:start')}>
        <nav aria-label="Разделы кабинета" style={css('display:flex;flex-direction:column;border-top:1px solid #d8cfbd')}>
          {[['Обзор'], ['Баллы', c && num(c.points)], ['Мои брони', me.bookings.length || ''], ['Запросы в отель', openReq || ''], ['Профиль']].map(([t, n], i) => <button key={t} type="button" aria-current={tab === i ? 'page' : undefined} onClick={() => setTab(i)} style={css(`height:52px;border:0;border-bottom:1px solid #d8cfbd;background:none;display:flex;justify-content:space-between;align-items:center;font:${tab === i ? 700 : 500} 15px Manrope,sans-serif;color:${tab === i ? '#0e3b30' : '#2b3530'};cursor:pointer;padding:0 0 0 ${tab === i ? 14 : 0}px;box-shadow:${tab === i ? 'inset 3px 0 0 #0e3b30' : 'none'};transition:padding .25s`)}><span>{t}</span><span style={css('font-size:12px;color:#8a6a3a')}>{n}</span></button>)}
          <button type="button" onClick={leave} style={css('height:52px;border:0;background:none;text-align:left;font:600 14px Manrope,sans-serif;color:#6b6457;cursor:pointer;padding:0')}>Выйти</button>
        </nav>
        <div style={css('min-width:0')}>
          {error && <Note kind="bad" style="margin-bottom:16px">{error}</Note>}
          {tab === 0 && (
            <div className="st" style={css('display:flex;flex-direction:column;gap:24px')}>
              <section className="g2" style={css('display:grid;grid-template-columns:1.2fr 1fr')}>
                <div style={css('background:#0e3b30;color:#f6f3ec;padding:32px')}>
                  <Kicker light style="font-size:11px;letter-spacing:.24em">Ваши баллы</Kicker><div style={css(`margin-top:10px;font-family:${SERIF};font-size:72px;line-height:1`)}>{num(c?.points)}</div>
                  <div style={css('margin-top:6px;font-size:14px;color:rgba(246,243,236,.8)')}>≈ {money((c?.points || 0) * club.pointValue, cur)}{c?.pendingPoints ? ` · ещё ${num(c.pendingPoints)} ждут выезда` : ''}</div>
                  {c?.next && <><div style={css('margin-top:24px;display:flex;justify-content:space-between;gap:12px;font-size:13px')}><span>{c.tier?.name}</span><span style={css('color:#e6d3ac;text-align:right')}>{c.next.name} — {rule(c.next).join(' или ')}</span></div>{progress !== null && <div style={css('margin-top:8px;height:6px;background:rgba(230,211,172,.2)')}><div style={css(`height:6px;width:${progress}%;background:#e6d3ac`)} /></div>}</>}
                </div>
                <div style={css('background:#fff;padding:32px;display:flex;flex-direction:column;justify-content:space-between;gap:16px')}>{next ? <><div><Kicker style="font-size:11px;letter-spacing:.24em">Ближайший отдых</Kicker><Title size={30} style="margin-top:10px">{fmtRange(next.checkIn, next.checkOut)}</Title><Small style="margin-top:6px;font-size:14px">{next.roomName} · {nAdults(next.adults)}{next.children ? `, ${nKids(next.children)}` : ''}</Small></div><Btn onClick={() => open(next)}>Открыть бронь</Btn></> : <><div><Title size={30}>Куда бы вернуться?</Title><Small style="margin-top:6px;font-size:14px">Предстоящих броней пока нет.</Small></div><Btn to="/booking">Выбрать даты</Btn></>}</div>
              </section>
              <section className="g3" style={css('display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px')}><button type="button" onClick={() => setTab(3)} style={css(TILE)}>{card('Запрос в отель', 'Уборка, полотенца, ремонт, трансфер')}</button><Link to="/services" style={css(TILE)}>{card('Услуги и spa', 'Ритуалы, массаж, экскурсии')}</Link><Link to="/gastronomy" style={css(TILE)}>{card('Стол в ресторане', 'Бронь на любой вечер отдыха')}</Link></section>
            </div>
          )}
          {tab === 1 && (
            <div className="st" style={css('display:flex;flex-direction:column;gap:24px')}>
              <section className="box" style={css('background:#fff;padding:28px')}><Title size={32} weight={600}>Уровни {club.name}</Title><div className="g3" style={css('margin-top:18px;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px')}>{club.tiers.map((t) => { const mine = c?.tier?.name === t.name; return <div key={t.key} style={css(`padding:20px;border:${mine ? '2px solid #0e3b30' : '1px solid #e1d9ca'};background:${mine ? '#f1f6f3' : '#fff'}`)}><div style={css('display:flex;justify-content:space-between;align-items:baseline')}><Title as="h3" size={26}>{t.name}</Title>{mine && <b style={css('font-size:11px;letter-spacing:.12em;text-transform:uppercase')}>Ваш</b>}</div><Small style="margin-top:6px;font-size:13px">{[...(rule(t).length ? [`От ${rule(t).join(' или ')}`] : []), ...t.benefits].join('. ')}</Small></div>; })}</div></section>
              <section><Title size={32} weight={600} style="margin-bottom:12px">История баллов</Title>{c?.history.length ? <div style={css('overflow-x:auto')}><table className="t"><thead><tr><th scope="col">Дата</th><th scope="col">Операция</th><th scope="col">Баллы</th></tr></thead><tbody>{c.history.map((x, i) => <tr key={i}><td>{fmtFull(x.date.slice(0, 10))}</td><td>{TX[x.type] || x.type}{x.status === 'pending' ? ' · начислим после выезда' : ''}</td><td style={css(`color:${x.status === 'pending' ? '#8a6a3a' : x.points < 0 ? '#9a2a12' : '#175c3d'}`)}>{x.points > 0 ? '+' : ''}{num(x.points)}</td></tr>)}</tbody></table></div> : <Empty>Операций пока нет. Баллы появятся после первого отдыха.</Empty>}<Small style="margin-top:8px">100 баллов = {money(100 * club.pointValue, cur)} к оплате на ресепшн. За 1 {sign(cur)} проживания — {nPoints(club.earnPerUnit)}.</Small></section>
            </div>
          )}
          {tab === 2 && <div className="st" style={css('display:flex;flex-direction:column;gap:14px')}>{!me.bookings.length && <Empty>Броней с этим email пока нет.</Empty>}{me.bookings.map((b) => <div key={b.id} style={css('background:#fff;padding:22px;display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap')}><div><b style={css(`font-size:12px;letter-spacing:.12em;text-transform:uppercase;color:${isLive(b) ? '#175c3d' : '#6b6457'}`)}>{BOOKING[b.status]} · {b.code}</b><Title as="h3" size={28} style="margin-top:4px">{fmtRange(b.checkIn, b.checkOut)} · {b.roomName}</Title></div><Btn look="line" small onClick={() => open(b)}>Открыть</Btn></div>)}</div>}
          {tab === 3 && <Requests me={me} set={set} />}
          {tab === 4 && <Profile me={me} set={set} />}
        </div>
      </div>
    </>
  );
}

export default function Club() {
  const { club } = useSite();
  const { data, error, loading, reload, set } = useApi(club ? 'club/me' : null);
  const wrap = (x) => <Page active="club" title={club?.name || 'Клуб'}><div className="pad" style={css('max-width:1200px;margin:0 auto;padding:40px 32px 100px')}>{x}</div></Page>;
  if (!club) return wrap(<Empty>Клуб гостей пока не открыт.</Empty>);
  if (loading) return wrap(<Loading />);
  if (error && error.status !== 401) return wrap(<Failed error={error} retry={reload} />);
  return wrap(data ? <Cabinet me={data} set={set} leave={() => post('logout').then(reload)} /> : <Login onDone={set} />);
}
