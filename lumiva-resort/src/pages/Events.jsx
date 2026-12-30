import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { css } from '../lib/css.js';
import { post } from '../lib/api.js';
import { addDays, fmtDate, fmtRange, itemPrice, plural, WD, weekday } from '../lib/format.js';
import { useSite } from '../lib/content.jsx';
import { Btn, Chip, Empty, Field, Kicker, Note, Photo, SERIF, Tag, Title } from '../ui/base.jsx';
import { Hero, Page } from '../ui/layout.jsx';
import { BookItem } from '../ui/book-item.jsx';

const AUD = { all: 'Все', adults: 'Взрослым', kids: 'Детям', family: 'Всей семьёй' };
const COLOR = { adults: ['warn', '#b98a3c'], kids: ['plain', '#5b8fbf'], family: ['ok', '#0e3b30'] };

function EventForm() {
  const { site } = useSite();
  const [f, setF] = useState({ kind: site.eventKinds[0] || '', when: '', guests: '', name: '', phone: '', comment: '' });
  const [state, setState] = useState({});
  const put = (k) => (v) => setF({ ...f, [k]: v });
  const send = (e) => { e.preventDefault(); setState({ busy: true }); post('requests', { type: 'event_request', ...f }).then((done) => setState({ done })).catch((err) => setState({ error: err.message })); };
  if (state.done) return <aside className="st box" style={css('background:#fff;padding:28px;border-top:3px solid #0e3b30')}><Title as="h3" size={30} weight={600}>Запрос отправлен</Title><p style={css('margin:8px 0 16px;font-size:14px;color:#4f5a54;line-height:1.6')}>{f.kind}. Номер запроса {state.done.number}. Координатор свяжется с вами по телефону.</p><Btn look="line" small onClick={() => setState({})}>Новый запрос</Btn></aside>;
  return (
    <aside className="box" style={css('background:#fff;padding:28px;border-top:3px solid #0e3b30')}>
      <Title as="h3" size={30} weight={600}>Запрос на мероприятие</Title><p style={css('margin:8px 0 0;font-size:14px;color:#4f5a54;line-height:1.6')}>Координатор подберёт площадку и пришлёт расчёт.</p>
      <form onSubmit={send}>
        <div style={css('margin-top:16px;display:flex;gap:8px;flex-wrap:wrap')}>{site.eventKinds.map((k) => <Chip key={k} on={f.kind === k} onClick={() => put('kind')(k)} style="height:40px;padding:0 14px">{k}</Chip>)}</div>
        <div style={css('margin-top:14px;display:grid;grid-template-columns:1fr 1fr;gap:10px')}>
          <Field label="Когда" required placeholder="сентябрь" value={f.when} onValue={put('when')} /><Field label="Гостей" required type="number" min={1} max={5000} value={f.guests} onValue={put('guests')} />
          <Field label="Имя" required autoComplete="name" value={f.name} onValue={put('name')} /><Field label="Телефон" required type="tel" autoComplete="tel" value={f.phone} onValue={put('phone')} />
          <Field label="Пожелания" as="textarea" placeholder="Церемония на закате, ужин в саду" value={f.comment} onValue={put('comment')} style="grid-column:1 / -1" />
        </div>
        {state.error && <Note kind="bad" style="margin-top:12px">{state.error}</Note>}
        <Btn type="submit" disabled={state.busy} style="margin-top:16px;width:100%">Отправить запрос</Btn>
      </form>
    </aside>
  );
}

export default function Events() {
  const { by, site, hotel, cur } = useSite();
  const [params, setParams] = useSearchParams();
  const [aud, setAud] = useState('all');
  const [open, setOpen] = useState(null);
  const days = Array.from({ length: 7 }, (_, i) => addDays(hotel.today, i));
  const day = days.find((d) => weekday(d) === Number(params.get('d'))) || days[0];
  const all = by('event'), kindOf = (e) => e.data.audience || 'family';
  const on = (d, a = aud) => all.filter((e) => (!e.weekdays.length || e.weekdays.includes(weekday(d))) && (a === 'all' || kindOf(e) === a)).sort((x, y) => (x.times[0] || '').localeCompare(y.times[0] || ''));
  const list = on(day), venues = by('venue');
  return (
    <Page title="Мероприятия" hero={<Hero active="events" kicker="Мероприятия" title={site.eventsPageTitle} label="Фото: вечер в амфитеатре" photo={all.find((e) => e.photoUrl)?.photoUrl} />}>
      <div className="pad" style={css('max-width:1200px;margin:0 auto;padding:48px 32px 0')}>
        <div style={css('display:flex;justify-content:space-between;align-items:flex-end;gap:24px;flex-wrap:wrap')}><div><Kicker>Программа на неделю</Kicker><Title size={46} style="margin-top:10px">{fmtRange(days[0], days[6])}</Title></div><div style={css('display:flex;gap:8px;flex-wrap:wrap')}>{Object.entries(AUD).map(([k, t]) => <Chip key={k} on={aud === k} onClick={() => setAud(k)}>{t}</Chip>)}</div></div>
        <div className="days7" style={css('margin-top:24px;display:grid;grid-template-columns:repeat(7,minmax(0,1fr));border:1px solid #d8cfbd;background:#fff')}>{days.map((d, i) => { const sel = d === day, n = on(d).length; return <button key={d} type="button" aria-pressed={sel} aria-label={`${fmtDate(d)}, событий: ${n}`} onClick={() => { setParams({ d: String(weekday(d)) }, { replace: true, preventScrollReset: true }); setOpen(null); }} style={css(`padding:14px 4px;border:0;border-left:${i ? '1px solid #e9e2d4' : '0'};background:${sel ? '#0e3b30' : 'transparent'};color:${sel ? '#fff' : '#0e3b30'};cursor:pointer;text-align:center`)}><span style={css('display:block;font-size:11px;letter-spacing:.16em;text-transform:uppercase')}>{WD[weekday(d) - 1]}</span><span style={css(`display:block;font-family:${SERIF};font-size:34px;line-height:1.1`)}>{Number(d.slice(8))}</span><span style={css('display:block;font-size:11.5px')}>{n} {plural(n, 'событие', 'события', 'событий')}</span></button>; })}</div>
        <div key={day + aud} className="st" style={css('margin-top:20px;display:flex;flex-direction:column;gap:12px')}>
          {!list.length && <Empty>В этот день событий нет. Посмотрите другой день или фильтр «Все».</Empty>}
          {list.map((e) => { const [kind, bar] = COLOR[kindOf(e)] || COLOR.family; return (
            <article key={e.id} style={css(`background:#fff;border-left:3px solid ${bar}`)}>
              <div className="ev" style={css('display:grid;grid-template-columns:110px minmax(0,1fr) auto;gap:24px;align-items:center;padding:22px 26px')}>
                <div><div style={css(`font-family:${SERIF};font-size:36px;line-height:1;color:#0e3b30`)}>{e.times[0]}</div><div style={css('margin-top:4px;font-size:12px;color:#6b6457')}>{e.duration}</div></div>
                <div style={css('min-width:0')}><div style={css('display:flex;gap:8px;flex-wrap:wrap;align-items:center')}><Tag kind={kind}>{AUD[kindOf(e)]}</Tag><span style={css('font-size:12.5px;color:#6b6457')}>{e.place}</span></div><Title as="h3" size={28} weight={600} style="margin-top:8px">{e.name}</Title><p style={css('margin:6px 0 0;font-size:14px;line-height:1.6;color:#4f5a54')}>{e.description}</p></div>
                <div style={css('display:flex;flex-direction:column;align-items:flex-end;gap:10px')}><span style={css(`font-family:${SERIF};font-size:22px;color:#0e3b30`)}>{itemPrice(e, cur)}</span>{e.bookable ? <Btn look="line" small aria-expanded={open === e.id} onClick={() => setOpen(open === e.id ? null : e.id)}>{open === e.id ? 'Закрыть' : 'Записаться'}</Btn> : <span style={css('font-size:13px;color:#6b6457')}>Без записи</span>}</div>
              </div>
              {open === e.id && <div className="st box" style={css('padding:4px 26px 24px;max-width:560px')}><BookItem item={e} type="event" fixedDate={day} fixedTime={e.times.length === 1 ? e.times[0] : undefined} /></div>}
            </article>
          ); })}
        </div>
      </div>
      <section style={css('margin-top:90px;background:#0e3b30;color:#fff')}>
        <div className="g2 pad" style={css('max-width:1200px;margin:0 auto;padding:80px 32px;display:grid;grid-template-columns:1fr 1fr;gap:56px;align-items:center')}>
          <Photo url={venues.find((v) => v.photoUrl)?.photoUrl} label="Фото: свадьба на пирсе" dark style="aspect-ratio:4 / 3" />
          <div><Kicker light>Праздники под ключ</Kicker><Title size={48} style="margin-top:12px;color:#fff">{site.celebrationsTitle}</Title><p style={css('margin:18px 0 0;font-size:15.5px;line-height:1.75;color:#d9e2dd')}>{site.celebrationsText}</p><div style={css('margin-top:24px;display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:16px;border-top:1px solid rgba(230,211,172,.3);padding-top:16px')}>{site.celebrations.map((c) => <div key={c.title}><Title as="h3" size={26} style="color:#e6d3ac">{c.title}</Title><div style={css('margin-top:4px;font-size:13px;color:#d9e2dd')}>{c.text}</div></div>)}</div></div>
        </div>
      </section>
      <div className="g2 pad" style={css('max-width:1200px;margin:0 auto;padding:80px 32px 100px;display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);gap:40px;align-items:start')}>
        <div><Kicker>Площадки</Kicker><Title size={42} style="margin:10px 0 20px">Где провести событие</Title>{venues.length > 0 && <div style={css('overflow-x:auto')}><table className="t"><thead><tr><th scope="col">Площадка</th><th scope="col">Банкет</th><th scope="col">Театр</th><th scope="col">Площадь</th></tr></thead><tbody>{venues.map((v) => <tr key={v.id}><th scope="row" style={css('font-weight:600')}>{v.name}</th><td>{v.data.banquet || '—'}</td><td>{v.data.theatre || '—'}</td><td>{v.data.area || '—'}</td></tr>)}</tbody></table></div>}</div>
        <EventForm />
      </div>
    </Page>
  );
}
