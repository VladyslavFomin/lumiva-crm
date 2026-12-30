import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { css } from '../lib/css.js';
import { query } from '../lib/api.js';
import { fmtRange, guestsText, money, nNights, nightsBetween, num, upToGuests } from '../lib/format.js';
import { useApi, useSite } from '../lib/content.jsx';
import { readStay, stayQuery } from '../lib/stay.js';
import { problemText } from '../lib/problems.js';
import { Btn, Cap, Chip, Empty, Kicker, More, Note, Photo, Row, SERIF, Small, Title } from '../ui/base.jsx';
import { Page } from '../ui/layout.jsx';
import { DateRange, Guests } from '../ui/stay.jsx';

const LINE = 'border-right:1px solid #efe9de;border-bottom:1px solid #efe9de';

function Aside({ room }) {
  const { hotel, cur, club } = useSite();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [s, setS] = useState(() => readStay(params, hotel.today));
  const [rate, setRate] = useState(null);
  const change = (p) => { const next = { ...s, ...p }; setS(next); if (next.checkOut) setParams(stayQuery(next), { replace: true, preventScrollReset: true }); };
  const { data, error, loading } = useApi(s.checkOut ? `offers?${query({ checkIn: s.checkIn, checkOut: s.checkOut, adults: s.adults, childAges: s.ages.join(',') })}` : null);
  const offer = data?.rooms.find((r) => r.roomId === room.id);
  const rates = offer?.rates || [];
  const cur1 = rates.find((r) => r.ratePlanId === rate) || rates[0];
  return (
    <aside className="side" style={css('position:sticky;top:24px;background:#fff;border-top:3px solid #0e3b30;padding:26px')}>
      {room.priceFrom && <div style={css('display:flex;justify-content:space-between;align-items:baseline')}><span style={css('font-size:13px;color:#4f5a54')}>от</span><span><span style={css(`font-family:${SERIF};font-size:38px;color:#0e3b30`)}>{money(room.priceFrom, cur)}</span><span style={css('font-size:13px;color:#6b6457')}> / ночь</span></span></div>}
      <div style={css('margin-top:16px')}><DateRange months={1} roomId={room.id} checkIn={s.checkIn} checkOut={s.checkOut} adults={s.adults} onPick={(checkIn, checkOut) => change({ checkIn, checkOut })} /></div>
      <div className="one" style={css('margin-top:14px')}><Guests adults={s.adults} ages={s.ages} onChange={(adults, ages) => change({ adults, ages })} /></div>
      <Small style="margin-top:12px">{s.checkOut ? `${fmtRange(s.checkIn, s.checkOut)} · ${nNights(nightsBetween(s.checkIn, s.checkOut))} · ${guestsText(s.adults, s.ages)}` : 'Выберите дату выезда'}</Small>
      {error && <Note kind="bad" style="margin-top:12px">{error.message}</Note>}
      {loading && <Small style="margin-top:14px">Считаем цену…</Small>}
      {offer && (offer.problem || !cur1 ? <Note kind="warn" style="margin-top:14px">{problemText(offer.problem)}</Note> : (
        <>
          <div role="radiogroup" aria-label="Тариф" style={css('margin-top:14px;display:flex;flex-direction:column;gap:8px')}>
            {rates.map((r) => { const on = r === cur1; return <button key={r.ratePlanId} type="button" role="radio" aria-checked={on} onClick={() => setRate(r.ratePlanId)} style={css(`display:flex;justify-content:space-between;align-items:center;gap:12px;padding:12px 14px;border:1px solid ${on ? '#0e3b30' : '#e1d9ca'};background:${on ? '#f1f6f3' : '#fff'};box-shadow:${on ? 'inset 3px 0 0 #0e3b30' : 'none'};color:#1d2622;cursor:pointer;width:100%;text-align:left`)}><span><span style={css('display:block;font-weight:700;font-size:14px')}>{r.name}</span><span style={css('display:block;margin-top:2px;font-size:12px;color:#4f5a54')}>{r.description}</span></span><span style={css(`font-family:${SERIF};font-size:22px;color:#0e3b30;white-space:nowrap`)}>{money(r.total, cur)}</span></button>; })}
          </div>
          <div style={css('margin-top:16px;padding-top:14px;border-top:1px solid #efe9de;display:flex;justify-content:space-between;align-items:baseline')}><b style={css('font-size:12px;letter-spacing:.16em;text-transform:uppercase')}>Итого</b><span style={css(`font-family:${SERIF};font-size:36px;color:#0e3b30`)}>{money(cur1.total, cur)}</span></div>
          {club?.pointsEnabled && <div style={css('margin-top:4px;font-size:12.5px;color:#8a6a3a')}>+{num(Math.floor(cur1.total * club.earnPerUnit))} баллов {club.name}</div>}
          <Btn onClick={() => navigate(`/booking?${stayQuery(s)}&room=${room.id}&rate=${cur1.ratePlanId || ''}`)} style="margin-top:16px;width:100%">Забронировать номер</Btn>
        </>
      ))}
    </aside>
  );
}

export default function Room() {
  const { id } = useParams();
  const { rooms, hotel, cur } = useSite();
  const room = rooms.find((r) => r.id === id);
  const [bed, setBed] = useState(0);
  if (!room) return <Page active="rooms" title="Номер"><div style={css('max-width:700px;margin:0 auto;padding:80px 32px')}><Empty>Этого номера нет на сайте.<br /><br /><More to="/#rooms">Все номера →</More></Empty></div></Page>;
  const i = room.info, b = i.beds?.[Math.min(bed, i.beds.length - 1)];
  const photos = [...(room.coverPhotoUrl ? [{ url: room.coverPhotoUrl, caption: room.name }] : []), ...room.photos.filter((p) => p.url !== room.coverPhotoUrl)];
  const facts = [...(room.sizeM2 ? [{ label: 'Площадь', value: `${room.sizeM2} м²` }] : []), { label: 'Гостей', value: `до ${room.maxGuests}` }, ...(i.facts || [])];
  const rules = [...(hotel.checkInTime ? [{ label: 'Заезд и выезд', value: `заезд с ${hotel.checkInTime}, выезд до ${hotel.checkOutTime}` }] : []), ...(i.rules || [])];
  const h3 = (t) => <Title as="h2" size={30} weight={600}>{t}</Title>;
  return (
    <Page active="rooms" title={room.name}>
      <div className="pad" style={css('max-width:1200px;margin:0 auto;padding:28px 32px 0')}>
        <nav aria-label="Навигация" style={css('font-size:13px;color:#6b6457')}><Link to="/" style={css('color:#6b6457;text-decoration:none')}>Главная</Link> / <Link to="/#rooms" style={css('color:#6b6457;text-decoration:none')}>Номера и виллы</Link> / <span style={css('color:#0e3b30;font-weight:600')}>{room.name}</span></nav>
        <div style={css('margin-top:18px;display:flex;justify-content:space-between;align-items:flex-end;gap:24px;flex-wrap:wrap')}>
          <div><Kicker>{i.kicker}</Kicker><Title as="h1" size={68} className="h1" style="margin-top:10px;line-height:1">{room.name}</Title></div>
          <div style={css('display:flex;gap:28px;flex-wrap:wrap')}>{facts.map((f) => <div key={f.label}><Cap>{f.label}</Cap><div style={css(`margin-top:4px;font-family:${SERIF};font-size:26px;color:#0e3b30`)}>{f.value}</div></div>)}</div>
        </div>
        <div className="gal" style={css('margin-top:28px;display:grid;grid-template-columns:2fr 1fr 1fr;grid-template-rows:260px 260px;gap:10px')}>
          {['номер', 'балкон', 'ванная', 'кровать', 'вид из номера'].map((x, n) => <Photo key={x} url={photos[n]?.url} label={photos[n]?.caption || `Фото: ${x}`} tint={n} style={n ? '' : 'grid-row:1 / span 2'}>{n === 4 && photos.length > 5 && <Btn to="/gallery" small style="position:absolute;right:14px;bottom:14px;background:#fff;color:#0e3b30">Все фото</Btn>}</Photo>)}
        </div>
      </div>
      <div className="lay pad" style={css('max-width:1200px;margin:0 auto;padding:48px 32px 0;display:grid;grid-template-columns:minmax(0,1fr) 400px;gap:48px;align-items:start')}>
        <div style={css('min-width:0;display:flex;flex-direction:column;gap:40px')}>
          {(i.headline || i.description) && <section><Title size={40}>{i.headline}</Title><p style={css('margin:16px 0 0;font-size:16px;line-height:1.8;color:#3d4842;white-space:pre-line')}>{i.description}</p></section>}
          {b && (
            <section>
              {h3('Кровати и планировка')}
              {i.beds.length > 1 && <div style={css('margin-top:14px;display:flex;gap:8px;flex-wrap:wrap')}>{i.beds.map((x, n) => <Chip key={x.name} on={bed === n} onClick={() => setBed(n)}>{x.name}</Chip>)}</div>}
              <div key={bed} className="st" style={css('margin-top:16px;background:#fff;padding:24px')}>
                <Title as="h3" size={26}>{b.title || b.name}</Title><p style={css('margin:8px 0 14px;font-size:14px;line-height:1.65;color:#4f5a54')}>{b.text}</p>
                {b.size && <Row label="Кровать" last={!b.extra}>{b.size}</Row>}{b.extra && <Row label="Доп. место" last>{b.extra}</Row>}
              </div>
            </section>
          )}
          {(i.groups?.length > 0 || room.amenities.length > 0) && (
            <section>
              {h3('В номере')}
              <div className="g3" style={css('margin-top:16px;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));background:#fff')}>
                {(i.groups?.length ? i.groups : [{ title: 'Удобства', items: room.amenities }]).map((g) => <div key={g.title} style={css(`padding:22px;${LINE}`)}><b style={css('font-size:14.5px;color:#0e3b30')}>{g.title}</b><ul style={css('margin:12px 0 0;padding:0 0 0 16px;font-size:13.5px;line-height:1.8;color:#3d4842')}>{g.items.map((x) => <li key={x}>{x}</li>)}</ul></div>)}
              </div>
            </section>
          )}
          {i.inclusions?.length > 0 && <section>{h3('Включено в проживание')}<div className="g2" style={css('margin-top:16px;display:grid;grid-template-columns:1fr 1fr;gap:12px')}>{i.inclusions.map((x) => <div key={x.title} style={css('padding:18px 20px;background:#0e3b30')}><Title as="h3" size={24} style="color:#e6d3ac">{x.title}</Title><div style={css('margin-top:6px;font-size:13.5px;line-height:1.6;color:#d9e2dd')}>{x.text}</div></div>)}</div></section>}
          {rules.length > 0 && <section>{h3('Правила')}<div style={css('margin-top:12px;background:#fff;padding:4px 22px')}>{rules.map((x, n) => <div key={x.label} className="rule" style={css(`display:grid;grid-template-columns:minmax(110px,200px) 1fr;gap:16px;padding:14px 0;font-size:14px;${n ? 'border-top:1px solid #efe9de' : ''}`)}><span style={css('color:#6b6457')}>{x.label}</span><span>{x.value}</span></div>)}</div></section>}
        </div>
        <Aside key={room.id} room={room} />
      </div>
      <section className="pad" style={css('max-width:1200px;margin:0 auto;padding:80px 32px 100px')}>
        <div style={css('display:flex;justify-content:space-between;align-items:flex-end;gap:24px;flex-wrap:wrap')}><Title size={44}>Другие номера</Title><More to="/#rooms">Все номера →</More></div>
        <div className="g3" style={css('margin-top:24px;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:20px')}>
          {rooms.filter((r) => r.id !== id).slice(0, 3).map((r, n) => <Link key={r.id} to={`/room/${r.id}`} className="lift" style={css('display:block;background:#fff;text-decoration:none;color:#1d2622')}><Photo url={r.coverPhotoUrl || r.photos[0]?.url} label={`Фото: ${r.name}`} tint={n} style="aspect-ratio:4 / 3" /><div style={css('padding:20px')}><Title as="h3" size={26}>{r.name}</Title><Small style="margin-top:4px">{[r.sizeM2 && `${r.sizeM2} м²`, upToGuests(r.maxGuests), ...(r.info.chips || [])].filter(Boolean).join(' · ')}</Small>{r.priceFrom && <div style={css('margin-top:12px;font-size:13.5px')}>от <b>{money(r.priceFrom, cur)}</b> / ночь</div>}</div></Link>)}
        </div>
      </section>
    </Page>
  );
}
