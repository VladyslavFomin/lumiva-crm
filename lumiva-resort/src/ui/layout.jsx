import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { css } from '../lib/css.js';
import { post } from '../lib/api.js';
import { sign } from '../lib/format.js';
import { useSite } from '../lib/content.jsx';
import { Btn, Kicker, Photo, SERIF, Title } from './base.jsx';

const LEFT = [['rooms', '/#rooms', 'Номера'], ['gastro', '/gastronomy', 'Гастрономия'], ['services', '/services', 'Услуги']];
const RIGHT = [['events', '/events', 'Мероприятия'], ['gallery', '/gallery', 'Галерея']];

export function Header({ active, transparent }) {
  const { site, club, cur } = useSite();
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  useEffect(() => setOpen(false), [loc]);
  const fg = transparent ? '#ffffff' : '#0e3b30', line = transparent ? 'rgba(255,255,255,.22)' : '#e1d9ca', sub = transparent ? '#e6d3ac' : '#8a6a3a';
  const link = ([k, to, t]) => <Link key={k} to={to} aria-current={active === k ? 'page' : undefined} style={css(`color:${fg};text-decoration:none;padding-bottom:6px;border-bottom:1px solid ${active === k ? (transparent ? '#e6d3ac' : '#0e3b30') : 'transparent'}`)}>{t}</Link>;
  const top = css(`color:${fg};text-decoration:none`);
  const nav = css('display:flex;gap:26px;font-size:13px;font-weight:600;letter-spacing:.12em;text-transform:uppercase');
  return (
    <header style={css(`color:${fg};background:${transparent ? 'transparent' : '#f6f3ec'};border-bottom:1px solid ${line}`)}>
      <div className="hu" style={css(`max-width:1280px;margin:0 auto;padding:0 32px;height:44px;display:flex;align-items:center;justify-content:space-between;font-size:12.5px;letter-spacing:.04em;border-bottom:1px solid ${line}`)}>
        <div style={css('display:flex;gap:22px;align-items:center')}>{site.phone && <a href={`tel:${site.phone.replace(/[^+\d]/g, '')}`} style={top}>{site.phone}</a>}{site.email && <a href={`mailto:${site.email}`} style={top}>{site.email}</a>}</div>
        <div style={css('display:flex;gap:22px;align-items:center')}><Link to="/my-booking" style={top}>Моя бронь</Link>{club && <Link to="/club" style={top}>{club.name}</Link>}<span>RU</span><span>{cur} {sign(cur)}</span></div>
      </div>
      <div className="hb" style={css('max-width:1280px;margin:0 auto;padding:0 32px;height:84px;display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:24px')}>
        <nav className="hn" aria-label="Разделы" style={nav}>{LEFT.map(link)}</nav>
        <button type="button" className="hm" aria-label={open ? 'Закрыть меню' : 'Меню'} aria-expanded={open} onClick={() => setOpen(!open)} style={css(`width:44px;height:44px;border:0;background:none;color:${fg};align-items:center;justify-content:center;cursor:pointer;padding:0`)}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d={open ? 'M5 5l14 14M19 5L5 19' : 'M3 7h18M3 12h18M3 17h18'} /></svg>
        </button>
        <Link to="/" className="logo" style={css(`text-decoration:none;color:${fg};text-align:center;display:flex;flex-direction:column;align-items:center;line-height:1`)}>
          <span className="logo-t" style={css(`font-family:${SERIF};font-weight:600;font-size:34px;letter-spacing:.32em;padding-left:.32em`)}>{site.brandTop}</span>
          <span style={css(`font-size:10px;letter-spacing:.5em;padding-left:.5em;margin-top:6px;color:${sub}`)}>{site.brandSub}</span>
        </Link>
        <div style={css('display:flex;gap:26px;align-items:center;justify-content:flex-end')}>
          <nav className="hn" aria-label="Ещё разделы" style={nav}>{RIGHT.map(link)}</nav>
          <span className="hk"><Btn to="/booking" look={transparent ? 'gold' : 'main'} style="height:46px;padding:0 22px;font-size:12.5px;white-space:nowrap">Забронировать</Btn></span>
        </div>
      </div>
      {open && (
        <nav className="hm mm" aria-label="Меню" style={css('flex-direction:column;background:#0a2a22;padding:8px 24px 24px')}>
          {[...LEFT, ...RIGHT, ['kids', '/kids', 'Мини-клуб'], ['my', '/my-booking', 'Моя бронь'], ...(club ? [['club', '/club', club.name]] : [])].map(([k, to, t]) => <Link key={k} to={to} style={css(`padding:14px 0;border-bottom:1px solid #1f4a3e;color:#f6f3ec;text-decoration:none;font-family:${SERIF};font-size:24px`)}>{t}</Link>)}
          <Btn to="/booking" look="gold" style="margin-top:20px">Забронировать</Btn>
        </nav>
      )}
    </header>
  );
}

export function Hero({ active, kicker, title, photo, label }) {
  return (
    <section className="hero" style={css('position:relative;min-height:460px;background:#0a2a22;color:#fff')}>
      <Photo url={photo} label={label} dark style="position:absolute;inset:0;align-items:flex-end;justify-content:flex-end;padding:0 32px 28px;box-sizing:border-box;font-size:12px;letter-spacing:.1em;text-transform:uppercase" />
      <div style={css('position:absolute;inset:0;background:linear-gradient(180deg,rgba(7,30,24,.55),rgba(7,30,24,.2) 45%,rgba(7,30,24,.7));pointer-events:none')} />
      <div style={css('position:relative;z-index:2')}><Header active={active} transparent /></div>
      <div className="hero-in" style={css('position:relative;z-index:2;max-width:1200px;margin:0 auto;padding:90px 32px 56px')}>
        <Kicker light style="letter-spacing:.3em">{kicker}</Kicker>
        <Title as="h1" size={56} className="h1" style="margin-top:14px;max-width:820px;line-height:1.03;color:#fff">{title}</Title>
      </div>
    </section>
  );
}

function Subscribe() {
  const [email, setEmail] = useState('');
  const [state, setState] = useState({});
  const send = (e) => {
    e.preventDefault();
    setState({ busy: true });
    post('requests', { type: 'newsletter', email }).then(() => setState({ ok: true })).catch((err) => setState({ error: err.message }));
  };
  if (state.ok) return <p role="status" style={css('margin:16px 0 0;font-size:14px;line-height:1.6;color:#e6d3ac')}>Спасибо! Адрес сохранён.</p>;
  return (
    <form onSubmit={send}>
      <label htmlFor="ftmail" style={css('display:block;margin-top:16px;font-size:13px;color:#b9c7c0')}>Ваш email</label>
      <div style={css('margin-top:8px;display:flex;border-bottom:1px solid #4f6f65')}>
        <input id="ftmail" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@mail.com" style={css('flex:1;min-width:0;height:44px;border:0;background:none;color:#fff;font:500 14px Manrope,sans-serif')} />
        <button disabled={state.busy} style={css('border:0;background:none;color:#e6d3ac;font:700 12px Manrope,sans-serif;letter-spacing:.14em;text-transform:uppercase;cursor:pointer;height:44px')}>Подписаться</button>
      </div>
      {state.error && <p role="alert" style={css('margin:8px 0 0;font-size:13px;color:#f0b9a8')}>{state.error}</p>}
    </form>
  );
}

export function Footer() {
  const { site, hotel, club } = useSite();
  const col = (title, links) => (
    <div><Kicker light style="font-size:11px;letter-spacing:.22em">{title}</Kicker><div style={css('margin-top:16px;display:flex;flex-direction:column;gap:10px;font-size:14px')}>{links.map(([to, t]) => <Link key={t} to={to} style={css('color:#d9e2dd;text-decoration:none')}>{t}</Link>)}</div></div>
  );
  return (
    <footer style={css('background:#0a2a22;color:#d9e2dd')}>
      <div className="fg" style={css('max-width:1200px;margin:0 auto;padding:72px 32px 40px;display:grid;grid-template-columns:1.4fr 1fr 1fr 1.2fr;gap:40px')}>
        <div>
          <div style={css(`font-family:${SERIF};font-weight:600;font-size:32px;letter-spacing:.3em;color:#fff`)}>{site.brandTop}</div>
          <div style={css('font-size:10px;letter-spacing:.5em;color:#e6d3ac;margin-top:6px')}>{site.brandSub}</div>
          <p style={css('margin:20px 0 0;font-size:14px;line-height:1.7;color:#b9c7c0')}>{site.footerText}</p>
        </div>
        {col('Отель', [['/#rooms', 'Номера и виллы'], ['/gastronomy', 'Гастрономия'], ['/services', 'Услуги и spa'], ['/events', 'Мероприятия'], ['/kids', 'Мини-клуб'], ['/gallery', 'Галерея']])}
        {col('Гостям', [['/booking', 'Бронирование'], ['/my-booking', 'Моя бронь'], ...(club ? [['/club', club.name]] : []), ['/#contacts', 'Запрос в отель']])}
        <div><Kicker light style="font-size:11px;letter-spacing:.22em">Новости и предложения</Kicker><Subscribe /></div>
      </div>
      <div style={css('max-width:1200px;margin:0 auto;padding:22px 32px 30px;border-top:1px solid #1f4a3e;display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;font-size:12.5px;color:#9fb2a9')}><span>© {hotel.today.slice(0, 4)} {hotel.name}</span><span>Сайт работает на Lumiva CRM</span></div>
    </footer>
  );
}

/** Обычная страница: шапка, содержимое, подвал */
export const Page = ({ active, title, hero, children }) => {
  const { hotel } = useSite();
  useEffect(() => { document.title = title ? `${title} — ${hotel.name}` : hotel.name; }, [title, hotel.name]);
  return <>{hero || <Header active={active} />}<main>{children}</main><Footer /></>;
};
