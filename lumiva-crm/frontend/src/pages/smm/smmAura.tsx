/**
 * Общие примитивы страницы «Контент и публикации» в стиле Aura (Claude Design marketing-smm-aura.html,
 * components/smm-aura.jsx): иконки, значки сетей, статус, сегмент со скользящим индикатором, счётчик,
 * превью поста «как в ленте», миниатюра медиа и тосты. Разметка и классы sa-* — как в макете.
 */
import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import type { ContentPost, MediaItem, Network, PostStatus } from '../../api/content';

export const sx = (...a: Array<string | false | null | undefined | 0>) => a.filter(Boolean).join(' ');

// ── иконки (пути из макета) ──
const SI: Record<string, React.ReactNode> = {
  plus: <path d="M12 5v14M5 12h14" />,
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-3.5-3.5" />
    </>
  ),
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
  left: <path d="M15 6l-6 6 6 6" />,
  right: <path d="M9 6l6 6-6 6" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  x: <path d="M6 6l12 12M18 6L6 18" />,
  edit: (
    <>
      <path d="M4 20h4L19 9l-4-4L4 16z" />
      <path d="M14 6l4 4" />
    </>
  ),
  spark: <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  alert: (
    <>
      <path d="M12 3l9.5 17h-19z" />
      <path d="M12 10v4M12 17.5v.1" />
    </>
  ),
  plug: (
    <>
      <path d="M9 3v5M15 3v5" />
      <rect x="6" y="8" width="12" height="6" rx="2" />
      <path d="M12 14v4a3 3 0 01-3 3" />
    </>
  ),
  share: (
    <>
      <path d="M12 3v12M7 8l5-5 5 5" />
      <path d="M5 13v6a2 2 0 002 2h10a2 2 0 002-2v-6" />
    </>
  ),
  heart: <path d="M12 20s-7-4.4-7-10a4 4 0 017-2.6A4 4 0 0119 10c0 5.6-7 10-7 10z" />,
  chat: <path d="M4 5h16v11H9l-5 4z" />,
  send: <path d="M21 3L3 10.5l7 2.5 2.5 7z" />,
  video: (
    <>
      <rect x="3" y="5" width="13" height="14" rx="3" />
      <path d="m16 10 5-3v10l-5-3" />
    </>
  ),
  img: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <circle cx="9" cy="10" r="2" />
      <path d="M21 16l-5-5-9 9" />
    </>
  ),
  folder: <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />,
  refresh: (
    <>
      <path d="M20 11a8 8 0 10-2.3 6" />
      <path d="M20 4v7h-7" />
    </>
  ),
  ext: (
    <>
      <path d="M14 4h6v6M20 4l-9 9" />
      <path d="M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5" />
    </>
  ),
  bolt: <path d="M13 2L4 14h7l-1 8 9-12h-7z" />,
  up: <path d="M12 19V5M6 11l6-6 6 6" />,
  dn: <path d="M12 5v14M6 13l6 6 6-6" />,
  trash: <path d="M4 7h16M9 7V4h6v3M6 7l1 13a1 1 0 001 1h8a1 1 0 001-1l1-13" />,
  copy: (
    <>
      <rect x="8" y="8" width="12" height="12" rx="2.5" />
      <path d="M16 8V5.5A1.5 1.5 0 0014.5 4h-9A1.5 1.5 0 004 5.5v9A1.5 1.5 0 005.5 16H8" />
    </>
  ),
  upload: <path d="M12 16V4M7 9l5-5 5 5M4 20h16" />,
};
export type IconName = keyof typeof SI;
export const Ic: React.FC<{ n: IconName; s?: number; w?: number }> = ({ n, s = 16, w = 1.7 }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {SI[n]}
  </svg>
);

// ── сети: монохромные значки (из макета) ──
export const NET: Record<Network, { n: string; d: React.ReactNode }> = {
  instagram: {
    n: 'Instagram',
    d: (
      <>
        <rect x="4" y="4" width="16" height="16" rx="5" />
        <circle cx="12" cy="12" r="3.6" />
        <circle cx="16.9" cy="7.1" r=".6" fill="currentColor" />
      </>
    ),
  },
  facebook: { n: 'Facebook', d: <path d="M14 21v-7.5h2.6l.4-3H14V8.6c0-.9.3-1.5 1.6-1.5H17V4.4c-.3 0-1.2-.1-2.2-.1-2.2 0-3.8 1.4-3.8 3.9v2.3H8.5v3H11V21" /> },
  telegram: {
    n: 'Telegram',
    d: (
      <>
        <path d="M21 4L3 11l5.5 2.2L11 20l3-4.3 4.6 3.3z" />
        <path d="M8.5 13.2L20 5" />
      </>
    ),
  },
  linkedin: {
    n: 'LinkedIn',
    d: (
      <>
        <rect x="4" y="4" width="16" height="16" rx="3" />
        <path d="M8 10.5V16M8 7.8v.1M11.5 16v-3.2c0-1.4.9-2.3 2-2.3s2 .8 2 2.3V16M11.5 10.5V16" />
      </>
    ),
  },
  tiktok: { n: 'TikTok', d: <path d="M14 4v10.5a3.5 3.5 0 11-3.5-3.5M14 4c.4 2.2 1.9 3.6 4.5 3.8" /> },
  youtube: {
    n: 'YouTube',
    d: (
      <>
        <rect x="3" y="6" width="18" height="12" rx="4" />
        <path d="M10.5 9.5v5l4-2.5z" fill="currentColor" />
      </>
    ),
  },
  threads: { n: 'Threads', d: <path d="M16.5 11.2c-.5-2.6-2.3-3.7-4.4-3.7-2.6 0-4.4 1.9-4.4 4.6 0 2.9 1.9 4.9 4.6 4.9 2.3 0 3.8-1.4 3.8-3.2 0-2-1.8-2.9-3.9-2.6-1.6.2-2.4 1-2.4 1.9 0 1 .9 1.6 2 1.6 2.1 0 3.4-1.9 3.1-5.4M12 21a9 9 0 119-9" /> },
  vk: { n: 'VK', d: <path d="M3.5 7.5h3c.6 3.6 2.2 5.6 3.5 6V7.5h2.8v3.6c1.4-.2 2.8-1.8 3.3-3.6h2.8c-.4 2.2-2 3.9-3.2 4.6 1.2.6 3 2.1 3.7 4.4h-3.1c-.6-1.6-1.9-2.8-3.5-3v3h-.4C6.8 16.5 3.9 13 3.5 7.5z" /> },
};

export const Net: React.FC<{ k: Network | null | undefined; s?: number; st?: 'ok' | 'err' | 'off' | null; lt?: boolean; cls?: string }> = ({ k, s = 30, st, lt, cls }) => (
  <span className={sx('sa-net', lt && 'lt', cls)} style={{ width: s, height: s }} title={k ? NET[k]?.n : undefined}>
    <svg width={s * 0.56} height={s * 0.56} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {k ? NET[k]?.d : null}
    </svg>
    {st ? <i className={`st ${st}`} /> : null}
  </span>
);

// ── миниатюра: реальная картинка/видео поста, без медиа — монохромный градиент из макета ──
const GR = [
  'linear-gradient(135deg,#e8e8e8,#8d8d8d)',
  'linear-gradient(160deg,#c9c9c9,#3c3c3c)',
  'linear-gradient(120deg,#f2f2f2,#b4b4b4 60%,#6b6b6b)',
  'linear-gradient(200deg,#9a9a9a,#1f1f1f)',
  'linear-gradient(140deg,#dcdcdc,#5a5a5a)',
  'linear-gradient(170deg,#efefef,#cfcfcf 40%,#2a2a2a)',
];
const hash = (s: string) => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
};
export const Thumb: React.FC<{ media?: MediaItem | null; seed?: string; cls?: string; k?: string | null; style?: React.CSSProperties }> = ({ media, seed = '', cls, k, style }) => (
  <div className={sx('sa-ph-img', media && 'real', cls)} style={{ ['--g' as any]: GR[hash(seed) % GR.length], ...style }}>
    {media ? media.kind === 'video' ? <video src={media.url} muted playsInline preload="metadata" /> : <img src={media.url} alt="" loading="lazy" /> : null}
    {k ? <span className="k">{k}</span> : null}
  </div>
);
/** Первая не отклонённая картинка поста — для миниатюр. */
export const coverOf = (p: Pick<ContentPost, 'media'>) => p.media.find((m) => m.approved !== false) || p.media[0] || null;

// ── статус ──
export const TONE: Record<PostStatus, '' | 'warn' | 'info' | 'ok' | 'err'> = {
  draft: '',
  review: 'warn',
  changes: 'warn',
  approved: 'info',
  scheduled: 'info',
  published: 'ok',
  partial: 'warn',
  failed: 'err',
  rejected: '',
};
export const Status: React.FC<{ tone: string; label: string; live?: boolean }> = ({ tone, label, live }) => <span className={sx('sa-st', tone, live && 'live')}>{label}</span>;

// ── хуки макета ──
export const useCount = (v: number, ms = 1100) => {
  const [n, setN] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    const s = from.current;
    const t0 = performance.now();
    let r = 0;
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / ms);
      const e = 1 - Math.pow(1 - p, 4);
      setN(s + (v - s) * e);
      if (p < 1) r = requestAnimationFrame(step);
      else from.current = v;
    };
    r = requestAnimationFrame(step);
    return () => cancelAnimationFrame(r);
  }, [v, ms]);
  return n;
};
export const Count: React.FC<{ v: number; d?: number; suf?: string; locale: string }> = ({ v, d = 0, suf = '', locale }) => {
  const n = useCount(v);
  return (
    <>
      {n.toLocaleString(locale, { minimumFractionDigits: d, maximumFractionDigits: d })}
      {suf}
    </>
  );
};
export const useNow = (ms = 1000) => {
  const [t, setT] = useState(Date.now());
  useEffect(() => {
    const i = setInterval(() => setT(Date.now()), ms);
    return () => clearInterval(i);
  }, [ms]);
  return t;
};
/** скользящий индикатор под активной кнопкой (button.on) */
export const useInd = (dep: unknown) => {
  const box = useRef<HTMLElement | null>(null);
  const [st, setSt] = useState({ w: 0, x: 0 });
  const upd = useCallback(() => {
    const el = box.current?.querySelector('button.on') as HTMLElement | null;
    if (el) setSt({ w: el.offsetWidth, x: el.offsetLeft });
  }, []);
  useLayoutEffect(() => {
    upd();
  }, [dep, upd]);
  // ширина вкладок меняется и после первой отрисовки: догрузился шрифт, появился счётчик «на согласовании»,
  // сменился язык — плашка обязана ехать за ними, иначе белый текст активной вкладки оказывается на светлом фоне
  useEffect(() => {
    window.addEventListener('resize', upd);
    const t = setTimeout(upd, 300);
    let alive = true;
    (document as any).fonts?.ready?.then(() => alive && upd()).catch?.(() => undefined);
    return () => {
      alive = false;
      window.removeEventListener('resize', upd);
      clearTimeout(t);
    };
  }, [upd]);
  // ResizeObserver на контейнер и каждую кнопку (border-box). Контейнер может появиться позже первого рендера
  // (страница сначала показывает загрузку), а кнопки — меняться: переподключаем, когда набор элементов другой.
  const ro = useRef<{ obs: ResizeObserver; els: Element[] } | null>(null);
  useLayoutEffect(() => {
    const el = box.current;
    const els = el ? [el, ...Array.from(el.querySelectorAll('button'))] : [];
    const cur = ro.current;
    if (!cur || cur.els.length !== els.length || cur.els.some((x, i) => x !== els[i])) {
      cur?.obs.disconnect();
      ro.current = null;
      if (els.length && typeof ResizeObserver !== 'undefined') {
        const obs = new ResizeObserver(() => upd());
        els.forEach((x) => obs.observe(x, { box: 'border-box' }));
        ro.current = { obs, els };
      }
    }
    // пересчёт после каждого рендера: setSt только при реальном изменении
    const on = el?.querySelector('button.on') as HTMLElement | null;
    if (on && (on.offsetWidth !== st.w || on.offsetLeft !== st.x)) setSt({ w: on.offsetWidth, x: on.offsetLeft });
  });
  useEffect(() => () => ro.current?.obs.disconnect(), []);
  return [box, { width: st.w, transform: `translateX(${st.x}px)`, opacity: st.w ? 1 : 0 }] as const;
};

export function Seg<T extends string | number>({ items, value, onChange }: { items: Array<[T, string]>; value: T; onChange: (v: T) => void }) {
  const [box, ind] = useInd(value);
  return (
    <div className="sa-seg" ref={box as React.RefObject<HTMLDivElement>}>
      <span className="ind" style={ind} />
      {items.map(([id, n]) => (
        <button key={String(id)} type="button" className={value === id ? 'on' : ''} onClick={() => onChange(id)}>
          {n}
        </button>
      ))}
    </div>
  );
}

// ── форматирование ──
export const kf = (n: number, locale: string) =>
  n >= 10000 ? `${(n / 1000).toLocaleString(locale, { maximumFractionDigits: n >= 100000 ? 0 : 1 })}K` : Math.round(n).toLocaleString(locale);
export const startOfDay = (d: Date | number) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
};
export const dkey = (t: Date | number | string) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const fmtT = (t: number | string | Date, locale: string) => new Date(t).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });

// ── превью «как в ленте» (из макета: телефон с шапкой, картинкой, действиями и текстом) ──
const NCLS: Record<string, string> = { instagram: 'ig', facebook: 'fb', telegram: 'tg', linkedin: 'li', tiktok: 'tt', youtube: 'yt', threads: 'ig', vk: 'fb' };
export function Phone({ net, name, text, media, placeholder, seed, format }: { net: Network; name: string; text: string; media: MediaItem[]; placeholder: string; seed?: string; format?: string }) {
  const { t } = useTranslation();
  const shown = media.filter((m) => m.approved !== false);
  // сторис: вертикальный экран 9:16 без подписи — как её увидит зритель (картинка целиком, не обрезка квадратом)
  if (format === 'story') {
    return (
      <div className="sa-story" key={`${net}-story`}>
        <div className="sa-story-bar">
          <i />
        </div>
        <div className="sa-story-hd">
          <span className="av" />
          <b>{name || '—'}</b>
        </div>
        {shown[0] ? (
          <>
            {shown[0].kind === 'image' ? <img className="bg" src={shown[0].url} alt="" aria-hidden /> : null}
            {shown[0].kind === 'video' ? <video className="fg" src={shown[0].url} muted playsInline preload="metadata" /> : <img className="fg" src={shown[0].url} alt="" loading="lazy" />}
          </>
        ) : (
          <Thumb seed={seed} cls="fg ph" />
        )}
        <div className="sa-story-ft">{t('crm.smm2.aura.storyNoCaption')}</div>
      </div>
    );
  }
  return (
    <div className={`sa-phone ${NCLS[net] || 'ig'}`} key={net}>
      <div className="hd">
        <span className="av" />
        <b>{name || '—'}</b>
        <Net k={net} s={20} lt />
      </div>
      {shown.length ? (
        <div style={{ position: 'relative' }}>
          <Thumb media={shown[0]} seed={seed} cls="im" />
          {shown.length > 1 ? <span className="cnt">1/{shown.length}</span> : null}
        </div>
      ) : null}
      {net === 'instagram' || net === 'tiktok' ? (
        <div className="ac">
          <Ic n="heart" s={18} />
          <Ic n="chat" s={18} />
          <Ic n="send" s={18} />
        </div>
      ) : null}
      <p className="tx">
        {net === 'instagram' ? <b>{name} </b> : null}
        {text || placeholder}
      </p>
    </div>
  );
}

// ── тосты (успешные действия; ошибки — через общий AlertModal) ──
type ToastFn = (m: string) => void;
const ToastCtx = createContext<ToastFn>(() => undefined);
export const useToast = () => useContext(ToastCtx);
export function ToastHost({ children }: { children: React.ReactNode }) {
  const [list, setList] = useState<Array<{ id: number; m: string }>>([]);
  const toast = useCallback<ToastFn>((m) => {
    const id = Math.random();
    setList((t) => [...t, { id, m }]);
    setTimeout(() => setList((t) => t.filter((x) => x.id !== id)), 2800);
  }, []);
  return (
    <ToastCtx.Provider value={toast}>
      {children}
      {createPortal(
        <div className="sa-shell sa-portal">
          <div className="sa-toasts" role="status" aria-live="polite">
            {list.map((t) => (
              <div key={t.id} className="sa-toast">
                <i>
                  <Ic n="check" s={14} w={2.6} />
                </i>
                {t.m}
              </div>
            ))}
          </div>
        </div>,
        document.body,
      )}
    </ToastCtx.Provider>
  );
}

