import { useState } from 'react';
import { Link } from 'react-router-dom';
import { css } from '../lib/css.js';
import { post } from '../lib/api.js';
import { addDays, fmtDate, itemPrice, plural, WD, weekday } from '../lib/format.js';
import { useApi, useSite } from '../lib/content.jsx';
import { Btn, Empty, Field, Kicker, Loading, Note, Photo, Row, SERIF, Small, Title } from '../ui/base.jsx';
import { Hero, Page } from '../ui/layout.jsx';

function Signup({ groups }) {
  const { hotel } = useSite();
  const { data: b, loading } = useApi('guest/booking');
  const [f, setF] = useState({ childName: '', childAge: '', dates: [], pickup: '', comment: '' });
  const [state, setState] = useState({});
  const put = (k) => (v) => setF({ ...f, [k]: v });
  const box = (x) => <aside className="box" style={css('background:#fff;padding:28px;border-top:3px solid #0e3b30')}>{x}</aside>;
  if (loading) return box(<Loading />);
  if (!b || !['pending', 'confirmed', 'checked_in'].includes(b.status)) return box(<><Title as="h3" size={30} weight={600}>Записать ребёнка</Title><p style={css('margin:8px 0 16px;font-size:14px;color:#4f5a54;line-height:1.6')}>Запись привязана к брони: так вожатые знают даты отдыха и родителей. Найдите свою бронь и вернитесь сюда.</p><Btn to="/my-booking" style="width:100%">Найти бронь</Btn></>);
  if (state.done) return box(<div className="st"><Title as="h3" size={30} weight={600}>Заявка отправлена</Title><p style={css('margin:8px 0 16px;font-size:14px;color:#4f5a54;line-height:1.6')}>{f.childName}: {f.dates.map((d) => fmtDate(d)).join(', ')}. Клуб подтвердит запись, статус — в «Моей брони».</p><div style={css('display:flex;gap:10px;flex-wrap:wrap')}><Btn to="/my-booking" look="line" small>Открыть бронь</Btn><Btn look="line" small onClick={() => { setState({}); setF({ ...f, childName: '', childAge: '', dates: [] }); }}>Записать ещё</Btn></div></div>);
  const days = [];
  for (let d = b.checkIn > hotel.today ? b.checkIn : hotel.today; d <= b.checkOut && days.length < 31; d = addDays(d, 1)) days.push(d);
  const age = Number(f.childAge);
  const group = f.childAge === '' ? null : groups.find((g) => g.bookable && age >= (g.data.ageFrom ?? 0) && age <= (g.data.ageTo ?? 17));
  const send = (e) => { e.preventDefault(); setState({ busy: true }); post('requests', { type: 'kids', itemId: group.id, ...f, childAge: age }).then(() => setState({ done: true })).catch((err) => setState({ error: err.message })); };
  return box(
    <form onSubmit={send}>
      <Title as="h3" size={30} weight={600}>Записать ребёнка</Title><p style={css('margin:8px 0 0;font-size:14px;color:#4f5a54;line-height:1.6')}>Запись к брони {b.code}.</p>
      <div style={css('margin-top:16px;display:grid;grid-template-columns:1fr 110px;gap:10px')}><Field label="Имя ребёнка" required value={f.childName} onValue={put('childName')} /><Field label="Возраст" required type="number" min={0} max={17} value={f.childAge} onValue={put('childAge')} /></div>
      {f.childAge !== '' && <Small style="margin-top:8px">{group ? `Группа ${group.name}, ${group.audience || ''}` : 'Для этого возраста группы нет.'}</Small>}
      <Small style="margin-top:14px">Дни</Small>
      <div style={css('margin-top:6px;display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px')}>{days.map((d) => { const on = f.dates.includes(d), off = !!group?.weekdays.length && !group.weekdays.includes(weekday(d)); return <button key={d} type="button" disabled={off} aria-pressed={on} aria-label={fmtDate(d)} onClick={() => put('dates')(on ? f.dates.filter((x) => x !== d) : [...f.dates, d].sort())} style={css(`height:54px;border:1px solid ${on ? '#0e3b30' : '#d8cfbd'};background:${on ? '#0e3b30' : '#fff'};color:${on ? '#fff' : off ? '#b9b1a0' : '#0e3b30'};cursor:pointer;padding:0`)}><span style={css('display:block;font-size:10.5px;text-transform:uppercase')}>{WD[weekday(d) - 1]}</span><span style={css(`display:block;font-family:${SERIF};font-size:20px`)}>{Number(d.slice(8))}</span></button>; })}</div>
      <Field label="Кто забирает ребёнка" required placeholder="Имена и фамилии" value={f.pickup} onValue={put('pickup')} style="margin-top:14px" />
      <Field label="Что важно знать вожатым" as="textarea" placeholder="Питание, привычки, сон" value={f.comment} onValue={put('comment')} style="margin-top:10px" />
      {state.error && <Note kind="bad" style="margin-top:12px">{state.error}</Note>}
      <Btn type="submit" disabled={!f.dates.length || !group || state.busy} style="margin-top:16px;width:100%">{!f.dates.length ? 'Выберите дни' : `Записать на ${f.dates.length} ${plural(f.dates.length, 'день', 'дня', 'дней')}`}</Btn>
    </form>,
  );
}

export default function Kids() {
  const { by, site, cur } = useSite();
  const groups = by('kids'), faq = by('faq').filter((q) => (q.data.page || 'kids') === 'kids');
  const [i, setI] = useState(Math.min(1, Math.max(0, groups.length - 1)));
  const [open, setOpen] = useState(0);
  const g = groups[i];
  return (
    <Page title="Мини-клуб" hero={<Hero active="services" kicker="Lumiva Kids · мини-клуб" title={site.kidsPageTitle} label="Фото: дети в мини-клубе" photo={groups.find((x) => x.photoUrl)?.photoUrl} />}>
      <div className="pad" style={css('max-width:1200px;margin:0 auto;padding:56px 32px 0')}>
        <Kicker>Возрастные группы</Kicker><Title size={46} style="margin-top:10px">Программа для каждого возраста</Title>
        {!g ? <div style={css('margin-top:24px')}><Empty>Программа скоро появится.</Empty></div> : (
          <>
            <div className="g4" style={css('margin-top:24px;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px')}>{groups.map((x, n) => { const on = n === i, k = on ? '#e6d3ac' : '#8a6a3a'; return <button key={x.id} type="button" className="lift" aria-pressed={on} onClick={() => setI(n)} style={css(`text-align:left;padding:24px 22px;border:1px solid ${on ? '#0e3b30' : '#e1d9ca'};background:${on ? '#0e3b30' : '#fff'};color:${on ? '#fff' : '#0e3b30'};cursor:pointer`)}><b style={css(`display:block;font-size:11px;letter-spacing:.16em;text-transform:uppercase;color:${k}`)}>{x.audience}</b><span style={css(`display:block;margin-top:8px;font-family:${SERIF};font-size:32px;line-height:1`)}>{x.name}</span><span style={css(`display:block;margin-top:10px;font-size:13.5px;line-height:1.55;color:${on ? '#d9e2dd' : '#4f5a54'}`)}>{x.shortText}</span><span style={css(`display:block;margin-top:14px;font-size:12.5px;font-weight:600;color:${k}`)}>{x.hours}</span></button>; })}</div>
            <div key={g.id} className="st g2" style={css('margin-top:32px;display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);gap:32px;align-items:start')}>
              {g.data.rows?.length > 0 ? <div><Title as="h3" size={30} weight={600} style="margin-bottom:14px">Обычный день · {g.name}</Title><table className="t"><thead><tr><th scope="col">Время</th><th scope="col">Что делаем</th></tr></thead><tbody>{g.data.rows.map((r) => <tr key={r.time + r.text}><td>{r.time}</td><td>{r.text}</td></tr>)}</tbody></table></div> : <Photo url={g.photoUrl} label={`Фото: ${g.name}`} style="aspect-ratio:4 / 3" />}
              <div className="box" style={css('background:#fff;padding:26px;border-top:3px solid #0e3b30')}><Kicker style="font-size:11px;letter-spacing:.22em">{g.audience}</Kicker><Title as="h3" size={32} weight={600} style="margin-top:8px">{g.name}</Title><p style={css('margin:10px 0 14px;font-size:14.5px;line-height:1.7;color:#3d4842;white-space:pre-line')}>{g.description}</p>{g.hours && <Row label="Часы">{g.hours}</Row>}{g.data.ratio && <Row label="Вожатых">{g.data.ratio}</Row>}<Row label="Стоимость" last><b>{itemPrice(g, cur)}</b></Row></div>
            </div>
          </>
        )}
      </div>
      <section style={css('margin-top:90px;background:#e9e2d4')}>
        <div className="g2 pad" style={css('max-width:1200px;margin:0 auto;padding:72px 32px;display:grid;grid-template-columns:1fr 1fr;gap:48px;align-items:center')}>
          <div><Kicker>Безопасность</Kicker><Title size={44} style="margin-top:12px">Вы всегда знаете, где ребёнок</Title><div style={css('margin-top:22px;border-bottom:1px solid #d8cfbd')}>{site.kidsSafety.map((x, n) => <div key={x.title} style={css('display:grid;grid-template-columns:48px 1fr;gap:14px;padding:16px 0;border-top:1px solid #d8cfbd')}><span style={css(`font-family:${SERIF};font-size:28px;color:#8a6a3a`)}>0{n + 1}</span><div><b style={css('font-size:15px')}>{x.title}</b><div style={css('margin-top:4px;font-size:14px;color:#4f5a54;line-height:1.55')}>{x.text}</div></div></div>)}</div></div>
          <Photo url={groups.filter((x) => x.photoUrl)[1]?.photoUrl} label="Фото: детская площадка" style="aspect-ratio:1 / 1" />
        </div>
      </section>
      <div className="g2 pad" style={css('max-width:1200px;margin:0 auto;padding:80px 32px 100px;display:grid;grid-template-columns:minmax(0,1fr) 440px;gap:48px;align-items:start')}>
        <div>{faq.length > 0 && <><Kicker>Вопросы родителей</Kicker><Title size={42} style="margin:10px 0 18px">Что важно знать</Title>{faq.map((q, n) => <div key={q.id} style={css('border-top:1px solid #d8cfbd')}><button type="button" aria-expanded={open === n} onClick={() => setOpen(open === n ? -1 : n)} style={css('width:100%;min-height:60px;display:flex;justify-content:space-between;align-items:center;gap:16px;border:0;background:none;padding:14px 0;font:600 16px Manrope,sans-serif;color:#0e3b30;text-align:left;cursor:pointer')}><span>{q.name}</span><span aria-hidden="true" style={css('font-size:22px;font-weight:400')}>{open === n ? '−' : '+'}</span></button>{open === n && <p className="st" style={css('margin:0 0 16px;font-size:14.5px;line-height:1.7;color:#3d4842')}>{q.description}</p>}</div>)}</>}<Small style="margin-top:16px;font-size:14px">Другой вопрос? <Link to="/#contacts">Напишите нам</Link></Small></div>
        <Signup groups={groups} />
      </div>
    </Page>
  );
}
