/**
 * «Бренд-карточка» в редакторе поста: все поля накладки (заголовок, подзаголовок, рубрика, бейдж, стиль,
 * ИИ-сотрудник) + живое превью до применения. Поля берутся из уже наложенного бренда выбранной картинки
 * (media.brand) — после «Применить» и при повторном открытии поста ничего не сбрасывается.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { contentApi, type BrandFrame, type MediaItem, type OverlayLayout } from '../../api/content';
import { Ic, sx } from './smmAura';

export const AI_FIGURE_ROLES = ['smm_manager', 'marketing_manager', 'marketing_analyst', 'lead_manager', 'sales_manager', 'support_manager', 'project_manager', 'email_assistant', 'crm_analyst', 'reservation_assistant', 'seo_manager', 'reviews_manager', 'chat_operator', 'messenger_operator', 'lead_finder'];

export type BrandCardOpts = { index?: number; layout: OverlayLayout; headline: string; sub: string; kicker: string; badge: string; figure: string } & BrandFrame;
const photoLike = (l: string) => l === 'photo' || l === 'logo';

const HEAD_MAX = 60;

export function BrandCardPanel({
  media,
  selIdx,
  title,
  story,
  busy,
  onApply,
  onRegen,
  onPreview,
}: {
  media: MediaItem[];
  selIdx: number;
  title: string;
  story: boolean;
  busy: 'apply' | 'regen' | null;
  onApply: (o: BrandCardOpts) => void;
  onRegen: (o: BrandCardOpts) => void;
  /** живое превью для телефона «как в ленте»: dataUrl, пока карточка настроена/меняется; null — показывать как есть */
  onPreview?: (dataUrl: string | null) => void;
}) {
  const { t } = useTranslation();
  const k = (key: string, o?: Record<string, unknown>) => t(`crm.smm2.editor.bc.${key}`, o) as string;
  const target = media[selIdx]?.kind === 'image' ? media[selIdx] : null;
  const index = target ? selIdx : undefined;
  // исходное фото под карточкой: у бренд-картинки — её исходник, у обычной — она сама
  const photo = target ? target.brand?.src || (target.brand ? null : target.url) : null;

  const [f, setF] = useState<Omit<BrandCardOpts, 'index'>>({ layout: 'dark', headline: '', sub: '', kicker: '', badge: '', figure: '' });
  // фото из «Медиа» — название отеля подставляется в рубрику (если её ещё нет)
  const hotel = target?.origin?.hotelName || '';
  // поля — из бренда выбранной картинки; переинициализируем только при смене картинки (не на каждый рендер)
  const srcKey = `${selIdx}|${target?.brand?.src || target?.url || ''}|${target?.brand?.headline || ''}`;
  useEffect(() => {
    const b = target?.brand;
    setF({
      layout: (b?.layout as OverlayLayout) || (photo ? 'photo' : 'dark'),
      headline: b?.headline ?? title.slice(0, HEAD_MAX),
      sub: b?.sub || '',
      kicker: b ? b.kicker || '' : hotel.slice(0, 40),
      badge: b?.badge || '',
      figure: b?.figure || '',
      fit: b?.fit,
      fx: b?.fx,
      fy: b?.fy,
      pos: b?.pos,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [srcKey]);

  // живое превью (сервер рисует тем же движком, что и «Применить»), с задержкой после ввода
  const [pv, setPv] = useState<string | null>(null);
  const [pvBusy, setPvBusy] = useState(false);
  const seq = useRef(0);
  const layout: OverlayLayout = photoLike(f.layout) && !photo ? 'dark' : f.layout;
  const framed = photoLike(layout) && !!photo;
  const frame: BrandFrame = framed ? { fit: f.fit, fx: f.fx, fy: f.fy, pos: layout === 'photo' ? f.pos : undefined } : {};
  useEffect(() => {
    const my = ++seq.current;
    const h = setTimeout(() => {
      setPvBusy(true);
      contentApi
        .brandKitPreview({ layout, headline: f.headline || title || ' ', kicker: f.kicker || undefined, badge: f.badge || undefined, sub: f.sub || undefined, figure: f.figure || undefined, story, src: photoLike(layout) ? photo || undefined : undefined, ...frame })
        .then((r) => my === seq.current && setPv(r.dataUrl))
        .catch(() => undefined)
        .finally(() => my === seq.current && setPvBusy(false));
    }, 450);
    return () => clearTimeout(h);
  }, [layout, f.headline, f.sub, f.kicker, f.badge, f.figure, story, photo, title, frame.fit, frame.fx, frame.fy, frame.pos]);

  // изменено относительно наложенного бренда (или бренд уже есть) — телефон показывает превью, иначе исходную картинку
  const b0 = target?.brand;
  const dirty = !!b0 || (!!f.headline.trim() && f.headline !== title.slice(0, HEAD_MAX)) || !!f.sub || (!!f.kicker && f.kicker !== hotel.slice(0, 40)) || !!f.badge || !!f.figure || (!!photo && f.layout !== 'photo') || !!f.fit || f.fx != null || f.fy != null || !!f.pos;
  useEffect(() => {
    onPreview?.(dirty && pv ? pv : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dirty, pv]);
  useEffect(() => () => onPreview?.(null), []); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const layouts = useMemo(() => (['photo', 'logo', 'dark', 'light', 'accent'] as OverlayLayout[]).filter((l) => !photoLike(l) || photo), [photo]);
  const opts: BrandCardOpts = { ...f, ...frame, layout, index };
  const long = f.headline.length > HEAD_MAX;
  const textless = layout === 'logo';

  // кадр: тянем превью — фото сдвигается за пальцем/мышью (только «заполнить», когда фото шире/выше кадра)
  const drag = useRef<{ x: number; y: number; fx: number; fy: number; w: number; h: number } | null>(null);
  const canPan = framed && f.fit !== 'contain';
  const onDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!canPan) return;
    const r = e.currentTarget.getBoundingClientRect();
    drag.current = { x: e.clientX, y: e.clientY, fx: f.fx ?? 0.5, fy: f.fy ?? 0.5, w: r.width, h: r.height };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    // тянем вправо — видим левую часть фото (fx уменьшается); масштаб грубый, но предсказуемый
    const c = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000;
    set({ fx: c(d.fx - (e.clientX - d.x) / d.w), fy: c(d.fy - (e.clientY - d.y) / d.h) });
  };
  const onUp = () => {
    drag.current = null;
  };

  return (
    <div className="sa-bc">
      <div className="sa-bc-pv">
        <div
          className={sx('sa-bc-img', story && 'story', pvBusy && 'busy', canPan && 'pan')}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          title={canPan ? k('panHint') : undefined}
        >
          {pv ? <img src={pv} alt="" draggable={false} /> : null}
        </div>
        <span className="sa-hint">{target ? k('target', { n: selIdx + 1 }) : k('targetNew')}</span>
        {target?.origin ? <span className="sa-hint sa-bc-orig">{k('fromMedia', { name: [target.origin.hotelName, target.origin.folderName].filter(Boolean).join(' · ') || target.origin.name || '' })}</span> : null}
        {framed ? (
          <div className="sa-bc-frame">
            <div className="sa-bc-seg sm" role="radiogroup" aria-label={k('fit')}>
              {(['cover', 'contain'] as const).map((x) => (
                <button key={x} type="button" role="radio" aria-checked={(f.fit || 'cover') === x} className={(f.fit || 'cover') === x ? 'on' : ''} onClick={() => set({ fit: x === 'cover' ? undefined : x })}>
                  {k(`fit_${x}`)}
                </button>
              ))}
            </div>
            {layout === 'photo' ? (
              <div className="sa-bc-seg sm" role="radiogroup" aria-label={k('pos')}>
                {(['bottom', 'top'] as const).map((x) => (
                  <button key={x} type="button" role="radio" aria-checked={(f.pos || 'bottom') === x} className={(f.pos || 'bottom') === x ? 'on' : ''} onClick={() => set({ pos: x === 'bottom' ? undefined : x })}>
                    {k(`pos_${x}`)}
                  </button>
                ))}
              </div>
            ) : null}
            {canPan ? <span className="sa-hint">{f.fx != null || f.fy != null ? <button type="button" className="sa-lnk" onClick={() => set({ fx: undefined, fy: undefined })}>{k('panReset')}</button> : k('panHint')}</span> : null}
          </div>
        ) : null}
      </div>
      <div className="sa-bc-f">
        <div className="sa-bc-h">
          <b>{k('title')}</b>
          <span className="sa-hint">{k('hint')}</span>
        </div>
        <div className="sa-bc-seg" role="radiogroup" aria-label={k('style')}>
          {layouts.map((l) => (
            <button key={l} type="button" role="radio" aria-checked={layout === l} className={layout === l ? 'on' : ''} onClick={() => set({ layout: l })}>
              {t(`crm.smm2.brand.layouts.${l}`)}
            </button>
          ))}
        </div>
        {textless ? <p className="sa-hint">{k('logoOnlyHint')}</p> : null}
        {!textless ? (
        <>
        <label className="sa-bc-l">
          <span>
            {k('headline')} <em className={long ? 'over' : ''}>{f.headline.length} / {HEAD_MAX}</em>
          </span>
          <textarea className="sa-in" rows={2} maxLength={160} value={f.headline} placeholder={k('headlinePh')} onChange={(e) => set({ headline: e.target.value })} />
          {long ? <small className="sa-warn-t">{k('tooLong')}</small> : null}
        </label>
        <label className="sa-bc-l">
          <span>{k('sub')}</span>
          <input className="sa-in" maxLength={140} value={f.sub} placeholder={story ? k('subPhStory') : k('subPh')} onChange={(e) => set({ sub: e.target.value })} />
        </label>
        <div className="sa-bc-row">
          <label className="sa-bc-l">
            <span>{k('kicker')}</span>
            <input className="sa-in" maxLength={40} value={f.kicker} placeholder={k('kickerPh')} onChange={(e) => set({ kicker: e.target.value })} />
          </label>
          <label className="sa-bc-l">
            <span>{k('badge')}</span>
            <input className="sa-in" maxLength={30} value={f.badge} placeholder={k('badgePh')} onChange={(e) => set({ badge: e.target.value })} />
          </label>
        </div>
        <label className="sa-bc-l">
          <span>{k('figure')}</span>
          <select className="sa-sel" value={f.figure} onChange={(e) => set({ figure: e.target.value })}>
            <option value="">{k('figureNone')}</option>
            {AI_FIGURE_ROLES.map((r) => (
              <option key={r} value={r}>
                {t(`crm.aiEmployees.roleCatalog.${r}.shortTitle`, { defaultValue: r })}
              </option>
            ))}
          </select>
        </label>
        </>
        ) : null}
        <div className="sa-bc-a">
          <button type="button" className="sa-pill sm dark" disabled={!!busy || (!textless && !f.headline.trim())} onClick={() => onApply(opts)}>
            {busy === 'apply' ? k('applying') : target ? k('apply') : k('applyNew')}
          </button>
          <button type="button" className="sa-pill sm" disabled={!!busy} title={k('regenHint')} onClick={() => onRegen(opts)}>
            <Ic n="spark" s={14} />
            {busy === 'regen' ? k('regenerating') : k('regen')}
          </button>
        </div>
      </div>
    </div>
  );
}
