import { useEffect, useRef, useState } from 'react';
import { css } from '../lib/css.js';
import { useSite } from '../lib/content.jsx';
import { Btn, Chip, Empty, Kicker, Photo, Title } from '../ui/base.jsx';
import { Page } from '../ui/layout.jsx';

/** Крупные плитки чередуются с обычными, как в макете */
const SPAN = (i) => (i % 10 === 0 ? 'grid-column:span 2;grid-row:span 2' : i % 10 === 3 ? 'grid-row:span 2' : i % 10 === 5 ? 'grid-column:span 2' : '');

function Viewer({ list, index, onMove, onClose }) {
  const ref = useRef(null);
  useEffect(() => { const d = ref.current; d.showModal(); return () => d.close(); }, []);
  const p = list[index], move = (n) => onMove((index + n + list.length) % list.length);
  const arrow = (n, t, label, side) => <button type="button" aria-label={label} onClick={() => move(n)} style={css(`position:absolute;${side}:12px;top:50%;margin-top:-26px;width:52px;height:52px;border:1px solid rgba(255,255,255,.6);background:rgba(7,30,24,.5);color:#fff;font-size:20px;cursor:pointer`)}>{t}</button>;
  return (
    <dialog ref={ref} onClose={onClose} onClick={(e) => e.target === ref.current && onClose()} onKeyDown={(e) => { if (e.key === 'ArrowLeft') move(-1); if (e.key === 'ArrowRight') move(1); }} aria-label={p.caption || 'Фото'} style={css('border:0;padding:0;width:min(1200px,96vw);max-width:none;background:#0a2a22;color:#fff')}>
      <img src={p.url} alt={p.caption || 'Фото отеля'} style={css('display:block;width:100%;max-height:82vh;object-fit:contain')} />
      {list.length > 1 && <>{arrow(-1, '←', 'Предыдущее фото', 'left')}{arrow(1, '→', 'Следующее фото', 'right')}</>}
      <div style={css('display:flex;justify-content:space-between;align-items:center;gap:16px;padding:12px 16px;font-size:14px')}><span>{p.caption}</span><Btn look="whiteLine" small onClick={onClose}>Закрыть</Btn></div>
    </dialog>
  );
}

export default function Gallery() {
  const { gallery, rooms, site } = useSite();
  const [cat, setCat] = useState('all');
  const [view, setView] = useState(null);
  const roomCat = gallery.categories.find((c) => /номер|room/i.test(c.name))?.id;
  const all = [...gallery.photos, ...rooms.flatMap((r) => r.photos.map((p, i) => ({ id: `${r.id}${i}`, categoryId: roomCat, url: p.url, caption: p.caption || r.name })))].filter((p, i, a) => a.findIndex((x) => x.url === p.url) === i);
  const list = all.filter((p) => cat === 'all' || p.categoryId === cat);
  const cats = [{ id: 'all', name: 'Все' }, ...gallery.categories].map((c) => ({ ...c, n: c.id === 'all' ? all.length : all.filter((p) => p.categoryId === c.id).length })).filter((c) => c.n);
  return (
    <Page active="gallery" title="Галерея">
      <div className="pad" style={css('max-width:1200px;margin:0 auto;padding:56px 32px 0')}>
        <div style={css('display:flex;justify-content:space-between;align-items:flex-end;gap:24px;flex-wrap:wrap')}><div><Kicker>Галерея</Kicker><Title as="h1" size={64} className="h1" style="margin-top:12px;line-height:1">{site.galleryTitle}</Title></div><div style={css('display:flex;gap:8px;flex-wrap:wrap')}>{cats.map((c) => <Chip key={c.id} on={cat === c.id} onClick={() => setCat(c.id)}>{c.name} <span style={css('opacity:.7;font-weight:500')}>{c.n}</span></Chip>)}</div></div>
        {list.length ? <div key={cat} className="g4" style={css('margin-top:32px;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));grid-auto-rows:220px;grid-auto-flow:dense;gap:12px')}>{list.map((p, i) => <button key={p.id} type="button" className="tile st" aria-label={`Открыть фото: ${p.caption || i + 1}`} onClick={() => setView(i)} style={css(`border:0;padding:0;cursor:pointer;min-width:0;${SPAN(i)}`)}><Photo url={p.url} label={p.caption || 'Фото отеля'} tint={i} style="height:100%">{p.caption && <span className="cap" style={css('position:absolute;left:0;right:0;bottom:0;padding:28px 16px 12px;background:linear-gradient(180deg,transparent,rgba(7,30,24,.75));color:#fff;font-size:13.5px;font-weight:600;text-align:left')}>{p.caption}</span>}</Photo></button>)}</div> : <div style={css('margin-top:32px')}><Empty>Фотографии скоро появятся.</Empty></div>}
      </div>
      {(site.videoUrl || site.tourUrl) && (
        <section className="g2 pad" style={css('max-width:1200px;margin:90px auto 0;padding:0 32px;display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);gap:32px')}>
          <Photo url={all[0]?.url} label="Видео: обзор отеля" dark style="min-height:420px" />
          <div className="box" style={css('background:#0e3b30;color:#fff;padding:40px;display:flex;flex-direction:column;justify-content:space-between;gap:24px')}><div><Kicker light>Видео и 3D-тур</Kicker><Title size={42} style="margin-top:12px;color:#fff">{site.tourTitle}</Title><p style={css('margin:14px 0 0;font-size:15px;line-height:1.7;color:#d9e2dd')}>{site.tourText}</p></div><div style={css('display:flex;gap:10px;flex-wrap:wrap')}>{site.videoUrl && <Btn href={site.videoUrl} look="gold">Смотреть видео</Btn>}{site.tourUrl && <Btn href={site.tourUrl} look="whiteLine">Открыть 3D-тур</Btn>}</div></div>
        </section>
      )}
      <section className="pad" style={css('max-width:1200px;margin:0 auto;padding:80px 32px 100px;text-align:center')}><Kicker>Делитесь отдыхом</Kicker>{site.hashtag && <Title size={42} style="margin-top:12px">Отмечайте {site.hashtag}</Title>}<p style={css('margin:12px auto 0;max-width:560px;font-size:15px;line-height:1.7;color:#4f5a54')}>Лучшие фото гостей с их согласия попадут в этот раздел.</p><Btn to="/booking" style="margin-top:22px">Забронировать отдых</Btn></section>
      {view !== null && <Viewer list={list} index={view} onMove={setView} onClose={() => setView(null)} />}
    </Page>
  );
}
