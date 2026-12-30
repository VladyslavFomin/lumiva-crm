import { useSearchParams } from 'react-router-dom';
import { css } from '../lib/css.js';
import { itemPrice } from '../lib/format.js';
import { useSite } from '../lib/content.jsx';
import { Cap, Empty, Kicker, Note, Photo, Row, SERIF, Title } from '../ui/base.jsx';
import { Hero, Page } from '../ui/layout.jsx';
import { BookItem } from '../ui/book-item.jsx';

export default function Services() {
  const { by, site, cur } = useSite();
  const [params, setParams] = useSearchParams();
  const cats = by('service_category');
  const cat = cats.find((c) => c.id === params.get('c')) || cats[0];
  const items = cat ? by('service', cat.id) : [];
  const sel = items.find((i) => i.id === params.get('i')) || items[0];
  const go = (p) => setParams(p, { replace: true, preventScrollReset: true });
  const note = (i) => (i.price > 0 ? i.priceNote || (i.perGuest ? 'за гостя' : '') : i.price === 0 ? i.priceNote : '');
  return (
    <Page title="Услуги" hero={<Hero active="services" kicker="Услуги и впечатления" title={site.servicesPageTitle} label="Фото: spa и бассейн" photo={cats.find((c) => c.photoUrl)?.photoUrl} />}>
      <div className="pad" style={css('max-width:1200px;margin:0 auto;padding:0 32px 100px')}>
        <nav aria-label="Категории услуг" style={css('display:flex;overflow-x:auto;border-bottom:1px solid #d8cfbd')}>{cats.map((c) => { const on = c === cat; return <button key={c.id} type="button" aria-pressed={on} onClick={() => go({ c: c.id })} style={css(`height:60px;padding:0 22px;border:0;border-bottom:2px solid ${on ? '#0e3b30' : 'transparent'};background:none;font:${on ? 700 : 500} 14px Manrope,sans-serif;color:${on ? '#0e3b30' : '#4f5a54'};white-space:nowrap;cursor:pointer`)}>{c.name}</button>; })}</nav>
        {!cat ? <div style={css('margin-top:40px')}><Empty>Список услуг скоро появится.</Empty></div> : (
          <div key={cat.id} className="st">
            <section className="g2" style={css('margin-top:40px;display:grid;grid-template-columns:1fr 1fr;gap:48px;align-items:center')}>
              <div>
                <Kicker>{cat.shortText || cat.name}</Kicker><Title size={48} style="margin-top:12px">{cat.data.title || cat.name}</Title>
                <p style={css('margin:18px 0 0;font-size:15.5px;line-height:1.75;color:#3d4842;white-space:pre-line')}>{cat.description}</p>
                <div style={css('margin-top:22px;display:flex;flex-wrap:wrap;gap:24px;font-size:14px')}>{[['Часы работы', cat.hours], ['Где', cat.place], ['Стоимость', cat.priceNote]].filter((x) => x[1]).map(([t, v]) => <div key={t}><Cap>{t}</Cap><div style={css('margin-top:4px;font-weight:600')}>{v}</div></div>)}</div>
              </div>
              <Photo url={cat.photoUrl} label={`Фото: ${cat.name}`} tint={cats.indexOf(cat)} style="aspect-ratio:4 / 3" />
            </section>
            {sel && (
              <div className="lay" style={css('margin-top:48px;display:grid;grid-template-columns:minmax(0,1fr) 420px;gap:32px;align-items:start')}>
                <div style={css('display:flex;flex-direction:column;gap:12px;min-width:0')}>
                  {items.map((i) => { const on = i === sel; return (
                    <button key={i.id} type="button" className="lift" aria-pressed={on} onClick={() => go({ c: cat.id, i: i.id })} style={css(`display:flex;gap:20px;align-items:flex-start;padding:20px 22px;background:#fff;border:1px solid ${on ? '#0e3b30' : '#e9e2d4'};box-shadow:${on ? 'inset 3px 0 0 #0e3b30' : 'none'};cursor:pointer;color:#1d2622;width:100%;text-align:left`)}>
                      <span style={css('flex:1;min-width:0')}><span style={css(`display:block;font-family:${SERIF};font-size:26px;color:#0e3b30`)}>{i.name}</span><span style={css('display:block;margin-top:4px;font-size:13.5px;color:#4f5a54;line-height:1.5')}>{i.shortText}</span><span style={css('display:flex;gap:16px;margin-top:10px;font-size:12.5px;color:#2b3530;flex-wrap:wrap')}>{i.duration && <span>{i.duration}</span>}{(i.data.when || i.hours) && <span>{i.data.when || i.hours}</span>}</span></span>
                      <span style={css('text-align:right;flex-shrink:0;max-width:40%')}><span style={css(`display:block;font-family:${SERIF};font-size:24px;color:#0e3b30`)}>{itemPrice(i, cur)}</span><span style={css('display:block;font-size:12px;color:#6b6457;margin-top:2px')}>{note(i)}</span></span>
                    </button>
                  ); })}
                </div>
                <aside key={sel.id} className="side box" style={css('position:sticky;top:24px;background:#fff;padding:26px;border-top:3px solid #0e3b30')}>
                  <Kicker style="font-size:11px;letter-spacing:.22em">{cat.shortText || cat.name}</Kicker><Title as="h3" size={32} weight={600} style="margin-top:8px">{sel.name}</Title>
                  <p style={css('margin:12px 0 14px;font-size:14px;line-height:1.65;color:#3d4842;white-space:pre-line')}>{sel.description || sel.shortText}</p>
                  {sel.duration && <Row label="Длительность">{sel.duration}</Row>}{sel.audience && <Row label="Для кого">{sel.audience}</Row>}{sel.place && <Row label="Где">{sel.place}</Row>}<Row label="Стоимость" last><b>{itemPrice(sel, cur)}</b></Row>
                  {sel.bookable ? <BookItem key={sel.id} item={sel} type="service" /> : <Note style="margin-top:16px">{sel.price === 0 ? 'Бесплатно — запись не нужна.' : 'Запись — на ресепшн.'}</Note>}
                </aside>
              </div>
            )}
          </div>
        )}
      </div>
    </Page>
  );
}
