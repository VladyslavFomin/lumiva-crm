import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { css } from '../lib/css.js';
import { post } from '../lib/api.js';
import { fmtShort, money, nAdults, nKids, upToGuests, WD } from '../lib/format.js';
import { useSite } from '../lib/content.jsx';
import { readStay, stayQuery } from '../lib/stay.js';
import { Btn, Cap, Chip, Field, Kicker, More, Note, Photo, SERIF, Small, Title } from '../ui/base.jsx';
import { Header, Page } from '../ui/layout.jsx';
import { DateRange, Guests } from '../ui/stay.jsx';

const WRAP = 'max-width:1200px;margin:0 auto;padding-left:32px;padding-right:32px;';

function StayBar() {
  const { hotel, club } = useSite();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [s, setS] = useState(() => readStay(params, hotel.today));
  const [open, setOpen] = useState(null);
  const cell = (k, label, value) => (
    <button type="button" aria-expanded={open === k} onClick={() => setOpen(open === k ? null : k)} style={css('padding:22px 24px;border:0;border-right:1px solid #e6e0d4;background:none;text-align:left;display:flex;flex-direction:column;gap:6px;cursor:pointer;min-width:0')}>
      <Cap>{label}</Cap><span style={css(`font-family:${SERIF};font-size:26px;color:#0e3b30`)}>{value}</span>
    </button>
  );
  return (
    <section className="pad" style={css(`${WRAP}position:relative;z-index:3;margin-top:-72px`)}>
      <div style={css('background:#fff;box-shadow:0 30px 60px -30px rgba(10,42,34,.35)')}>
        <div className="bar" style={css('display:grid;grid-template-columns:1fr 1fr 1.4fr auto')}>
          {cell('dates', 'Заезд', fmtShort(s.checkIn))}
          {cell('dates', 'Выезд', s.checkOut ? fmtShort(s.checkOut) : 'выберите')}
          {cell('guests', 'Гости', nAdults(s.adults) + (s.ages.length ? ` · ${nKids(s.ages.length)}` : ''))}
          <Btn disabled={!s.checkOut} onClick={() => navigate(`/booking?${stayQuery(s)}`)} style="height:auto;min-height:92px;padding:0 34px">Проверить наличие</Btn>
        </div>
        {open === 'dates' && <div className="st box" style={css('padding:28px;border-top:1px solid #e6e0d4')}><DateRange checkIn={s.checkIn} checkOut={s.checkOut} adults={s.adults} onPick={(checkIn, checkOut) => { setS({ ...s, checkIn, checkOut }); if (checkOut) setOpen(null); }} /><Small style="margin-top:12px">Выберите дату заезда, затем дату выезда. Под числом — самая низкая цена за ночь.</Small></div>}
        {open === 'guests' && <div className="st box" style={css('padding:28px;border-top:1px solid #e6e0d4')}><Guests adults={s.adults} ages={s.ages} onChange={(adults, ages) => setS({ ...s, adults, ages })} /></div>}
      </div>
      <div style={css('margin-top:14px;display:flex;gap:8px 24px;justify-content:center;flex-wrap:wrap;font-size:13px;color:#4f5a54')}><span>Цены и свободные номера — в реальном времени</span>{club?.pointsEnabled && <span>Баллы {club.name} за проживание</span>}</div>
    </section>
  );
}

function Contact() {
  const [f, setF] = useState({ name: '', phone: '', comment: '' });
  const [state, setState] = useState({});
  const set = (p) => setF({ ...f, ...p });
  const send = (e) => {
    e.preventDefault();
    setState({ busy: true });
    post('requests', { type: 'contact', ...f }).then((done) => setState({ done })).catch((err) => setState({ error: err.message }));
  };
  if (state.done) return <div className="box" style={css('background:#fff;padding:36px')}><Title as="h3" size={30} weight={600}>Запрос отправлен</Title><p style={css('font-size:15px;line-height:1.7;color:#3d4842')}>Номер запроса {state.done.number}. Мы свяжемся с вами по телефону.</p><Btn look="line" small onClick={() => { setF({ ...f, comment: '' }); setState({}); }}>Новый запрос</Btn></div>;
  return (
    <form onSubmit={send} className="box" style={css('background:#fff;padding:36px;display:grid;gap:14px')}>
      <Title as="h3" size={30} weight={600}>Запрос в отель</Title>
      <div className="g2" style={css('display:grid;grid-template-columns:1fr 1fr;gap:14px')}><Field label="Имя" required autoComplete="name" value={f.name} onValue={(name) => set({ name })} /><Field label="Телефон" required type="tel" autoComplete="tel" value={f.phone} onValue={(phone) => set({ phone })} /></div>
      <Field label="Вопрос" as="textarea" required value={f.comment} onValue={(comment) => set({ comment })} />
      {state.error && <Note kind="bad">{state.error}</Note>}
      <Btn type="submit" disabled={state.busy}>Отправить запрос</Btn>
    </form>
  );
}

export default function Home() {
  const { site, hotel, rooms, by, gallery, club, cur } = useSite();
  const restaurants = by('restaurant'), cats = by('service_category'), kids = by('kids');
  const events = by('event').filter((e, i, a) => e.weekdays.length === 1 && e.times.length && a.findIndex((x) => x.weekdays.length === 1 && x.weekdays[0] === e.weekdays[0] && x.times.length) === i).sort((a, b) => a.weekdays[0] - b.weekdays[0]).slice(0, 3);
  const [tab, setTab] = useState('all');
  const photos = gallery.photos.filter((p) => tab === 'all' || p.categoryId === tab).slice(0, 4);
  const tabs = [{ id: 'all', name: 'Все' }, ...gallery.categories.filter((c) => gallery.photos.some((p) => p.categoryId === c.id))];
  const head = (kicker, title, more) => <div style={css('display:flex;justify-content:space-between;align-items:flex-end;gap:24px;flex-wrap:wrap')}><div><Kicker>{kicker}</Kicker><Title size={52} className="h1" style="margin-top:14px">{title}</Title></div>{more}</div>;

  return (
    <Page hero={(
      <section style={css('position:relative;min-height:860px;overflow:hidden;background:#0a2a22;color:#fff')}>
        <Photo url={hotel.coverPhotoUrl} label="" dark style="position:absolute;inset:0" />
        <div style={css('position:absolute;inset:0;background:linear-gradient(180deg,rgba(7,30,24,.55) 0%,rgba(7,30,24,.1) 35%,rgba(7,30,24,.65) 100%);pointer-events:none')} />
        <div style={css('position:relative;z-index:2')}><Header active="home" transparent /></div>
        <div className="pad" style={css(`${WRAP}position:relative;z-index:2;padding-top:130px;padding-bottom:150px;text-align:center;display:flex;flex-direction:column;align-items:center`)}>
          <Kicker light style="font-size:13px;letter-spacing:.32em">{site.heroKicker}</Kicker>
          <Title as="h1" size={84} className="rise h1" style="margin-top:22px;max-width:900px;line-height:1.02;letter-spacing:-.01em;color:#fff">{site.heroTitle}</Title>
          <p className="rise" style={css('margin:22px 0 0;max-width:560px;font-size:17px;line-height:1.6;color:rgba(255,255,255,.86)')}>{site.heroText}</p>
          <div style={css('margin-top:34px;display:flex;gap:12px;flex-wrap:wrap;justify-content:center')}><Btn to="/booking" look="gold">Забронировать</Btn>{site.videoUrl && <Btn href={site.videoUrl} look="whiteLine">Смотреть видео</Btn>}</div>
        </div>
      </section>
    )}>
      <StayBar />

      <section className="pad" style={css(`${WRAP}padding-top:120px;padding-bottom:40px`)}>
        <div className="g2" style={css('display:grid;grid-template-columns:1fr 1fr;gap:80px;align-items:center')}>
          <div>
            <Kicker>{site.aboutKicker}</Kicker>
            <Title size={56} className="h1" style="margin-top:16px;line-height:1.05">{site.aboutTitle}</Title>
            <p style={css('margin:24px 0 0;font-size:16px;line-height:1.75;color:#3d4842;white-space:pre-line')}>{site.aboutText}</p>
            <div style={css('margin-top:34px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:22px 28px')}>{site.features.map((f) => <div key={f.title} style={css('border-top:1px solid #d8cfbd;padding-top:14px')}><Title as="h3" size={24}>{f.title}</Title><Small style="font-size:14px;margin-top:4px">{f.text}</Small></div>)}</div>
          </div>
          <div style={css('position:relative;padding:0 0 60px 60px')}>
            <Photo url={gallery.photos[0]?.url} label="Фото: отель и сад" style="aspect-ratio:4 / 5" />
            <Photo url={gallery.photos[1]?.url} label="Фото: детали" tint={2} style="position:absolute;left:0;bottom:0;width:46%;aspect-ratio:1 / 1;border:10px solid #f6f3ec;box-sizing:border-box" />
          </div>
        </div>
      </section>

      <section id="rooms" className="pad" style={css(`${WRAP}padding-top:80px;padding-bottom:80px`)}>
        {head('Размещение', 'Номера и виллы', <More to="/booking">Цены на ваши даты →</More>)}
        <div className="g3" style={css(`margin-top:40px;display:grid;grid-template-columns:repeat(${rooms.length % 3 === 1 ? 2 : 3},minmax(0,1fr));gap:28px`)}>
          {rooms.map((r, i) => (
            <article key={r.id} className="lift" style={css('background:#fff')}>
              <Photo url={r.coverPhotoUrl || r.photos[0]?.url} label={`Фото: ${r.name}`} tint={i} style={`aspect-ratio:${rooms.length % 3 === 1 ? '16 / 9' : '4 / 3'}`} />
              <div style={css('padding:24px')}>
                <Kicker style="letter-spacing:.16em">{r.info.kicker}</Kicker>
                <Title as="h3" size={30} weight={600} style="margin-top:8px"><Link to={`/room/${r.id}`} style={css('color:inherit;text-decoration:none')}>{r.name}</Link></Title>
                <p style={css('margin:10px 0 0;font-size:14px;line-height:1.6;color:#4f5a54')}>{r.info.short}</p>
                <div style={css('margin-top:18px;display:flex;gap:16px;font-size:13px;color:#3d4842;flex-wrap:wrap')}>{r.sizeM2 && <span>{r.sizeM2} м²</span>}<span>{upToGuests(r.maxGuests)}</span>{(r.info.chips || []).map((c) => <span key={c}>{c}</span>)}</div>
                <div style={css('margin-top:20px;padding-top:18px;border-top:1px solid #ece6da;display:flex;justify-content:space-between;align-items:center')}><span style={css('font-size:14px')}>{r.priceFrom ? <>от <b>{money(r.priceFrom, cur)}</b> / ночь</> : 'Цена на ваши даты'}</span><Link to={`/room/${r.id}`} style={css('font-size:13px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;text-decoration:none')}>Подробнее</Link></div>
              </div>
            </article>
          ))}
        </div>
      </section>

      {restaurants.length > 0 && (
        <section style={css('background:#0e3b30;color:#f6f3ec;margin-top:40px')}>
          <div className="g2 pad" style={css(`${WRAP}display:grid;grid-template-columns:1.1fr 1fr;gap:72px;align-items:center`)}>
            <Photo url={restaurants.find((r) => r.photoUrl)?.photoUrl} label="Фото: ресторан у моря" dark style="aspect-ratio:1 / 1;margin:-40px 0" />
            <div style={css('padding:100px 0')}>
              <Kicker light>Гастрономия</Kicker>
              <Title size={54} className="h1" style="margin-top:16px;color:#f6f3ec">{site.gastroTitle}</Title>
              <p style={css('margin:22px 0 0;font-size:16px;line-height:1.75;color:rgba(246,243,236,.85)')}>{site.gastroText}</p>
              <div style={css('margin-top:30px;border-bottom:1px solid rgba(230,211,172,.3)')}>{restaurants.slice(0, 4).map((r) => <Link key={r.id} to={`/gastronomy?v=${r.id}`} style={css(`display:flex;justify-content:space-between;align-items:baseline;gap:16px;padding:16px 0;border-top:1px solid rgba(230,211,172,.3);color:#f6f3ec;text-decoration:none;font-family:${SERIF};font-size:24px`)}><span>{r.name}</span><span style={css('font-family:Manrope;font-size:13px;color:#e6d3ac;text-align:right')}>{r.data.type}</span></Link>)}</div>
              <Btn to="/gastronomy" look="goldLine" style="margin-top:30px">Все рестораны и бары</Btn>
            </div>
          </div>
        </section>
      )}

      {cats.length > 0 && (
        <section className="pad" style={css(`${WRAP}padding-top:140px;padding-bottom:80px`)}>
          <div style={css('text-align:center')}><Kicker>Услуги</Kicker><Title size={52} className="h1" style="margin-top:14px">Чем заняться в отеле</Title></div>
          <div className="g4" style={css('margin-top:44px;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:20px')}>
            {cats.slice(0, 4).map((c, i) => <Link key={c.id} to={kids.length && /клуб|kids|дет/i.test(c.name) ? '/kids' : `/services?c=${c.id}`} className="lift" style={css('text-decoration:none;color:#1d2622')}><Photo url={c.photoUrl} label={`Фото: ${c.name}`} tint={i} style="aspect-ratio:3 / 4" /><Title as="h3" size={26} style="margin-top:14px">{c.name}</Title><Small style="font-size:13px;margin-top:2px">{c.hours || c.shortText}</Small></Link>)}
          </div>
        </section>
      )}

      {club && (
        <section className="pad" style={css(`${WRAP}padding-top:40px;padding-bottom:100px`)}>
          <div className="g2" style={css('display:grid;grid-template-columns:1fr 1fr;background:#e9e2d4')}>
            <div className="box" style={css('padding:56px')}>
              <Kicker>{club.name}</Kicker><Title size={46} style="margin-top:14px">{site.clubTitle}</Title>
              <p style={css('margin:18px 0 0;font-size:15px;line-height:1.7;color:#3d4842')}>{site.clubText}</p>
              <div style={css('margin-top:28px;display:flex;gap:12px;flex-wrap:wrap')}><Btn to="/club">Войти в клуб</Btn><Btn to="/my-booking" look="line">Моя бронь</Btn></div>
            </div>
            <div className="box" style={css('padding:56px;display:flex;flex-direction:column;justify-content:center;background:#0e3b30;color:#f6f3ec')}>{club.tiers.map((t, i) => <div key={t.key} style={css(`display:flex;justify-content:space-between;align-items:baseline;gap:20px;padding:18px 0;${i ? 'border-top:1px solid rgba(230,211,172,.25)' : ''}`)}><span style={css(`font-family:${SERIF};font-size:28px`)}>{t.name}</span><span style={css('font-size:14px;color:#e6d3ac;text-align:right')}>{t.benefits[t.benefits.length > 1 ? 1 : 0]}</span></div>)}</div>
          </div>
        </section>
      )}

      {events.length > 0 && (
        <section className="pad" style={css(`${WRAP}padding-top:40px;padding-bottom:100px`)}>
          {head('Мероприятия', 'Афиша недели', <More to="/events">Вся программа →</More>)}
          <div style={css('margin-top:32px;border-top:1px solid #d8cfbd')}>
            {events.map((e) => (
              <div key={e.id} className="ev" style={css('display:grid;grid-template-columns:120px 1fr auto;gap:24px;align-items:center;padding:24px 0;border-bottom:1px solid #d8cfbd')}>
                <div style={css(`font-family:${SERIF};font-size:40px;line-height:1;color:#0e3b30;text-transform:capitalize`)}>{WD[e.weekdays[0] - 1]}<span style={css('display:block;font-family:Manrope;font-size:12px;letter-spacing:.14em;color:#6b6457;margin-top:4px')}>{e.times[0]}</span></div>
                <div><Title as="h3" size={28}>{e.name}</Title><Small style="font-size:14px;margin-top:4px">{e.place}</Small></div>
                <Link to={`/events?d=${e.weekdays[0]}`} style={css('font-size:13px;font-weight:700;text-decoration:none')}>Подробнее</Link>
              </div>
            ))}
          </div>
        </section>
      )}

      {gallery.photos.length > 0 && (
        <section className="pad" style={css(`${WRAP}padding-top:20px;padding-bottom:120px`)}>
          {head('Галерея', site.galleryTitle, <div style={css('display:flex;gap:6px;flex-wrap:wrap')}>{tabs.map((c) => <Chip key={c.id} on={tab === c.id} onClick={() => setTab(c.id)}>{c.name}</Chip>)}</div>)}
          <div className="g4" style={css('margin-top:32px;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));grid-auto-rows:220px;gap:12px')}>{photos.map((p, i) => <Photo key={p.id} url={p.url} label={p.caption || 'Фото отеля'} tint={i} style={i === 0 ? 'grid-column:span 2;grid-row:span 2' : i === 3 ? 'grid-column:span 2' : ''} />)}</div>
          <div style={css('margin-top:20px')}><More to="/gallery">Все фото →</More></div>
        </section>
      )}

      <section id="contacts" style={css('background:#e9e2d4')}>
        <div className="g2 pad" style={css(`${WRAP}padding-top:100px;padding-bottom:100px;display:grid;grid-template-columns:1fr 1.1fr;gap:64px;align-items:start`)}>
          <div>
            <Kicker>Контакты</Kicker><Title size={48} style="margin-top:14px">Мы на связи до, во время и после отдыха</Title>
            <div style={css('margin-top:28px;display:flex;flex-direction:column;gap:14px;font-size:15px;color:#2b3530')}>
              <div>{hotel.address || [hotel.city, hotel.country].filter(Boolean).join(', ')}</div>
              {(site.phone || site.email) && <div>{[site.phone, site.email].filter(Boolean).join(' · ')}</div>}
              {site.transferNote && <div>{site.transferNote}</div>}
            </div>
            <div style={css('margin-top:30px;display:flex;gap:12px;flex-wrap:wrap')}><Btn to="/my-booking" look="line">Найти бронь</Btn>{site.mapUrl && <Btn href={site.mapUrl} look="line">Открыть карту</Btn>}</div>
          </div>
          <Contact />
        </div>
      </section>
    </Page>
  );
}
