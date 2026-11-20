/**
 * SMM → Каналы → «Бренд-кит»: логотип, шрифты, цвета для бренд-накладки на картинки постов.
 * По умолчанию всё берётся само: логотип — из настроек компании или файла «logo» в «Мозге»,
 * цвета и шрифты — из брендбука в «Мозге». Здесь можно включить накладку и переопределить что угодно.
 */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAlertModal } from '../../contexts/AlertModalContext';
import { resolvePublicAssetUrl } from '../../api/client';
import { contentApi, type BrandColors, type BrandKit, type BrandLayout } from '../../api/content';
import { sx, useToast } from './smmAura';

const COLOR_KEYS: Array<keyof BrandColors> = ['ink', 'paper', 'accent', 'accent2'];
const PREVIEW_LAYOUTS: BrandLayout[] = ['dark', 'light', 'accent'];

export function BrandKitPanel({ manager }: { manager: boolean }) {
  const { t } = useTranslation();
  const b = (key: string, o?: Record<string, unknown>) => t(`crm.smm2.brand.${key}`, o) as string;
  const { showAlert } = useAlertModal();
  const toast = useToast();
  const [kit, setKit] = useState<BrandKit | null>(null);
  const [form, setForm] = useState({ headingFont: '', textFont: '', kicker: '' });
  const [busy, setBusy] = useState<string | null>(null);
  const [pv, setPv] = useState<Partial<Record<BrandLayout, string>>>({});
  const logoRef = useRef<HTMLInputElement>(null);
  const fontRef = useRef<HTMLInputElement>(null);
  const colorTimer = useRef<number | null>(null);
  const pendingColors = useRef<Partial<BrandColors>>({});

  const take = (k: BrandKit) => {
    setKit(k);
    setForm({ headingFont: k.headingFont, textFont: k.textFont, kicker: k.kicker });
  };
  const loadPreviews = async () => {
    setBusy((x) => x || 'pv');
    try {
      const all = await Promise.all(PREVIEW_LAYOUTS.map((l) => contentApi.brandKitPreview({ layout: l, headline: b(`sample.${l}`), kicker: b(`sampleKicker.${l}`) }).then((r) => [l, r.dataUrl] as const)));
      setPv(Object.fromEntries(all));
    } catch (e: any) {
      showAlert(e?.message || b('error'), { variant: 'error' });
    } finally {
      setBusy((x) => (x === 'pv' ? null : x));
    }
  };
  useEffect(() => {
    contentApi
      .brandKit()
      .then((k) => {
        take(k);
        void loadPreviews();
      })
      .catch(() => setKit(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const act = async (key: string, fn: () => Promise<BrandKit>, ok?: string) => {
    setBusy(key);
    try {
      take(await fn());
      if (ok) toast(ok);
      void loadPreviews();
    } catch (e: any) {
      showAlert(e?.message || b('error'), { variant: 'error' });
    } finally {
      setBusy(null);
    }
  };

  if (!kit) return null;
  const dirty = form.headingFont !== kit.headingFont || form.textFont !== kit.textFont || form.kicker !== kit.kicker;
  const logoFrom = kit.logo ? b(`logoFrom.${kit.logo.from}`) : b('logoNone');

  return (
    <section className="sa-panel" style={{ ['--i' as any]: 7 }}>
      <div className="sa-ph">
        <h3>{b('title')}</h3>
        <span className="sa-hint">{b('hint')}</span>
        <button
          type="button"
          className={sx('sa-sw', kit.enabled && 'on')}
          style={{ marginLeft: 'auto' }}
          disabled={!manager || !!busy}
          aria-pressed={kit.enabled}
          aria-label={b('enable')}
          title={kit.enabled ? b('on') : b('off')}
          onClick={() => void act('en', () => contentApi.brandKitSave({ enabled: !kit.enabled }), kit.enabled ? b('turnedOff') : b('turnedOn'))}
        />
      </div>

      <div className="sa-bk">
        <div className="sa-bk-f">
          {/* логотип */}
          <div className="sa-bk-row">
            <span className="sa-bk-l">{b('logo')}</span>
            <div className="sa-bk-logo">{kit.logo ? <img src={resolvePublicAssetUrl(kit.logo.url) || undefined} alt="" /> : <span className="sa-hint">—</span>}</div>
            <div className="sa-bk-c">
              <span className="sa-hint">{logoFrom}</span>
              <span className="sa-xrow" style={{ margin: 0 }}>
                <button type="button" className="sa-pill sm" disabled={!manager || !!busy} onClick={() => logoRef.current?.click()}>
                  {busy === 'logo' ? b('uploading') : b('logoUpload')}
                </button>
                {kit.logoUrl ? (
                  <button type="button" className="sa-lnk" disabled={!manager || !!busy} onClick={() => void act('logo', () => contentApi.brandKitSave({ logoUrl: null }))}>
                    {b('logoReset')}
                  </button>
                ) : null}
              </span>
            </div>
            <input
              ref={logoRef}
              type="file"
              hidden
              accept="image/png,image/webp,image/jpeg"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void act('logo', () => contentApi.brandKitLogo(f), b('saved'));
              }}
            />
          </div>

          {/* шрифты */}
          <div className="sa-bk-row">
            <span className="sa-bk-l">{b('fonts')}</span>
            <div className="sa-bk-c" style={{ flex: 1 }}>
              <span className="sa-xrow" style={{ margin: 0 }}>
                <input className="sa-in" value={form.headingFont} placeholder={kit.effective.headingFont} aria-label={b('headingFont')} title={b('headingFont')} disabled={!manager || !!kit.fontFile} onChange={(e) => setForm((f) => ({ ...f, headingFont: e.target.value }))} />
                <input className="sa-in" value={form.textFont} placeholder={kit.effective.textFont} aria-label={b('textFont')} title={b('textFont')} disabled={!manager} onChange={(e) => setForm((f) => ({ ...f, textFont: e.target.value }))} />
              </span>
              <span className="sa-hint">
                {kit.fontFile ? b('fontFileUsed', { name: kit.fontFile.name }) : b('fontsHint', { heading: kit.effective.headingFont, text: kit.effective.textFont })}
              </span>
              <span className="sa-xrow" style={{ margin: 0 }}>
                <button type="button" className="sa-lnk" disabled={!manager || !!busy} onClick={() => fontRef.current?.click()}>
                  {busy === 'font' ? b('uploading') : b('fontUpload')}
                </button>
                {kit.fontFile ? (
                  <button type="button" className="sa-lnk" disabled={!manager || !!busy} onClick={() => void act('font', () => contentApi.brandKitSave({ fontFile: null }))}>
                    {b('fontRemove')}
                  </button>
                ) : null}
              </span>
            </div>
            <input
              ref={fontRef}
              type="file"
              hidden
              accept=".ttf,.otf,font/ttf,font/otf"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void act('font', () => contentApi.brandKitFont(f), b('saved'));
              }}
            />
          </div>

          {/* цвета */}
          <div className="sa-bk-row">
            <span className="sa-bk-l">{b('colors')}</span>
            <div className="sa-bk-c" style={{ flex: 1 }}>
              <span className="sa-bk-sw">
                {COLOR_KEYS.map((c) => (
                  <label key={c} title={b(`color.${c}`)}>
                    <input
                      type="color"
                      value={kit.effective.colors[c]}
                      disabled={!manager}
                      onChange={(e) => {
                        const v = e.target.value.toUpperCase();
                        setKit((k) => (k ? { ...k, effective: { ...k.effective, colors: { ...k.effective.colors, [c]: v } } } : k));
                        // палитра шлёт change на каждое движение — сохраняем, когда пользователь остановился
                        pendingColors.current = { ...pendingColors.current, [c]: v };
                        if (colorTimer.current) window.clearTimeout(colorTimer.current);
                        colorTimer.current = window.setTimeout(() => {
                          const next = { ...kit.colors, ...pendingColors.current };
                          pendingColors.current = {};
                          void act('colors', () => contentApi.brandKitSave({ colors: next }));
                        }, 700);
                      }}
                    />
                    <small>{b(`color.${c}`)}</small>
                  </label>
                ))}
              </span>
              <span className="sa-hint">
                {Object.keys(kit.colors).length ? (
                  <button type="button" className="sa-lnk" disabled={!manager || !!busy} onClick={() => void act('colors', () => contentApi.brandKitSave({ colors: {} }))}>
                    {b('colorsReset')}
                  </button>
                ) : Object.keys(kit.fromGuide.colors).some((k) => (kit.fromGuide.colors as any)[k]) ? (
                  b('colorsFromGuide')
                ) : (
                  b('colorsDefault')
                )}
              </span>
            </div>
          </div>

          {/* рубрика и раскладка */}
          <div className="sa-bk-row">
            <span className="sa-bk-l">{b('kicker')}</span>
            <div className="sa-bk-c" style={{ flex: 1 }}>
              <span className="sa-xrow" style={{ margin: 0 }}>
                <input className="sa-in" value={form.kicker} placeholder={kit.kickerDefault} maxLength={60} disabled={!manager} aria-label={b('kicker')} onChange={(e) => setForm((f) => ({ ...f, kicker: e.target.value }))} />
                <select className="sa-sel" value={kit.layout} disabled={!manager || !!busy} aria-label={b('layout')} onChange={(e) => void act('layout', () => contentApi.brandKitSave({ layout: e.target.value }), b('saved'))}>
                  {(['auto', 'photo', 'dark', 'light', 'accent'] as const).map((l) => (
                    <option key={l} value={l}>
                      {b(`layouts.${l}`)}
                    </option>
                  ))}
                </select>
              </span>
              <span className="sa-hint">{b('kickerHint')}</span>
            </div>
          </div>

          {dirty ? (
            <div className="sa-xrow">
              <button type="button" className="sa-pill sm dark" disabled={!manager || !!busy} onClick={() => void act('save', () => contentApi.brandKitSave(form), b('saved'))}>
                {busy === 'save' ? b('saving') : b('save')}
              </button>
            </div>
          ) : null}
        </div>

        <div className="sa-bk-pv" aria-busy={busy === 'pv'}>
          {PREVIEW_LAYOUTS.map((l) => (
            <figure key={l}>
              {pv[l] ? <img src={pv[l]} alt={b(`layouts.${l}`)} /> : <span className="ph" />}
              <figcaption>{b(`layouts.${l}`)}</figcaption>
            </figure>
          ))}
          <p className="sa-hint">{kit.enabled ? b('pvOn') : b('pvOff')}</p>
        </div>
      </div>
    </section>
  );
}
