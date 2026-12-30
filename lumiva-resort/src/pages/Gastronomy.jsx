import { useSearchParams } from 'react-router-dom';
import { css } from '../lib/css.js';
import { useSite } from '../lib/content.jsx';
import { Cap, Chip, Empty, Kicker, Note, Photo, SERIF, Tag, Title } from '../ui/base.jsx';
import { Hero, Page } from '../ui/layout.jsx';
import { BookItem } from '../ui/book-item.jsx';

const KINDS = [['all', 'Все'], ['rest', 'Рестораны'], ['alacarte', 'А-ля карт'], ['bar', 'Бары'], ['cafe', 'Кафе']];

export default function Gastronomy() {
  const { by, site } = useSite();
  const [params, setParams] = useSearchParams();
  const all = by('restaurant');
  const kind = params.get('k') || 'all';
  const list = all.filter((v) => kind === 'all' || v.data.kind === kind);
  const v = list.find((x) => x.id === params.get('v')) || list[0];
  const go = (p) => setParams(p, { replace: true, preventScrollReset: true });
  const sub = (x) => [x.data.type, x.data.cuisine].filter(Boolean).join(' · ');
  const tag = (x) => x.data.tag && <Tag kind={x.bookable ? 'warn' : 'ok'}>{x.data.tag}</Tag>;
  return (
    <Page title="Гастрономия" hero={<Hero active="gastro" kicker="Гастрономия" title={site.gastroPageTitle} label="Фото: ужин на террасе" photo={all.find((x) => x.photoUrl)?.photoUrl} />}>
      <div className="pad" style={css('max-width:1200px;margin:0 auto;padding:40px 32px 100px')}>
        <div style={css('display:flex;gap:8px;flex-wrap:wrap')}>{KINDS.map(([k, t]) => { const n = k === 'all' ? all.length : all.filter((x) => x.data.kind === k).length; return n > 0 && <Chip key={k} on={kind === k} onClick={() => go({ k })}>{t} <span style={css('opacity:.7;font-weight:500')}>{n}</span></Chip>; })}</div>
        {!v ? <div style={css('margin-top:28px')}><Empty>Рестораны скоро появятся.</Empty></div> : (
          <div className="lay" style={css('margin-top:28px;display:grid;grid-template-columns:380px minmax(0,1fr);gap:32px;align-items:start')}>
            <div style={css('display:flex;flex-direction:column;border-top:1px solid #d8cfbd')}>
              {list.map((x, i) => { const on = x === v; return (
                <button key={x.id} type="button" aria-pressed={on} onClick={() => go({ k: kind, v: x.id })} style={css(`display:flex;align-items:center;gap:14px;padding:18px 16px;border:0;border-bottom:1px solid #d8cfbd;background:${on ? '#fff' : 'transparent'};box-shadow:${on ? 'inset 3px 0 0 #0e3b30' : 'none'};color:#1d2622;cursor:pointer;width:100%;text-align:left`)}>
                  <span style={css(`font-family:${SERIF};font-size:20px;color:#8a6a3a;width:26px;flex-shrink:0`)}>{String(i + 1).padStart(2, '0')}</span>
                  <span style={css('flex:1;min-width:0')}><span style={css(`display:block;font-family:${SERIF};font-size:26px;color:#0e3b30;line-height:1.1`)}>{x.name}</span><span style={css('display:block;margin-top:3px;font-size:13px;color:#4f5a54')}>{sub(x)}</span></span>{tag(x)}
                </button>
              ); })}
            </div>
            <article key={v.id} className="st" style={css('background:#fff;min-width:0')}>
              <Photo url={v.photoUrl} label={`Фото: ${v.name}`} tint={all.indexOf(v)} style="aspect-ratio:16 / 8" />
              <div className="box" style={css('padding:32px')}>
                <div style={css('display:flex;justify-content:space-between;align-items:flex-start;gap:16px;flex-wrap:wrap')}><div><Kicker style="letter-spacing:.24em">{sub(v)}</Kicker><Title size={52} style="margin-top:8px;line-height:1">{v.name}</Title></div>{tag(v)}</div>
                <p style={css('margin:18px 0 0;font-size:15.5px;line-height:1.75;color:#3d4842;white-space:pre-line')}>{v.description}</p>
                <div className="g2" style={css('margin-top:24px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 20px;border-top:1px solid #efe9de')}>{[['Часы работы', v.hours], ['Где', v.place], ['Дресс-код', v.data.dress], ['Условия', v.priceNote]].filter((x) => x[1]).map(([t, x]) => <div key={t} style={css('padding:14px 0;border-bottom:1px solid #efe9de')}><Cap>{t}</Cap><div style={css('margin-top:6px;font-size:14px;line-height:1.6;white-space:pre-line')}>{x}</div></div>)}</div>
                {v.data.menu?.length > 0 && <><Title as="h3" size={28} weight={600} style="margin:28px 0 10px">{v.data.menuTitle || 'Меню'}</Title>{v.data.menu.map((m) => <div key={m.name} style={css('display:flex;align-items:baseline;gap:10px;padding:10px 0;border-bottom:1px dashed #e1d9ca')}><b style={css('font-weight:600;font-size:15px')}>{m.name}</b><span style={css('flex:1;font-size:13px;color:#4f5a54')}>{m.text}</span><span style={css(`font-family:${SERIF};font-size:20px;color:#0e3b30;white-space:nowrap`)}>{m.price}</span></div>)}</>}
                {v.bookable ? <section className="box" style={css('margin-top:28px;padding:24px;background:#f1f6f3;border:1px solid #cfe0d6')}><Title as="h3" size={28} weight={600}>Забронировать стол</Title><BookItem item={v} type="table" cta="Забронировать стол" /></section> : <Note style="margin-top:24px">Бронь не нужна — приходите в любое время работы.</Note>}
              </div>
            </article>
          </div>
        )}
      </div>
    </Page>
  );
}
