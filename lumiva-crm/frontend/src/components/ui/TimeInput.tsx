/**
 * Единое поле времени — замена нативного <input type="time"> (системный попап разный в каждом браузере).
 * Поповер того же вида, что DateInput / DateRangePicker: рендер в body, две колонки — часы и минуты (шаг 5 мин).
 * Значение — строка HH:MM ('' = пусто). Время можно и напечатать: 9:30, 0930, 21.15.
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import './DateRangePicker.css';
import './DateInput.css';

const pad = (n: number) => String(n).padStart(2, '0');
const parseTyped = (s: string): string | null => {
  const v = s.trim();
  const m = /^(\d{1,2})[:.\s-]?(\d{2})$/.exec(v) || /^(\d{1,2})$/.exec(v);
  if (!m) return null;
  const h = Number(m[1]);
  const mi = m[2] !== undefined ? Number(m[2]) : 0;
  return h <= 23 && mi <= 59 ? `${pad(h)}:${pad(mi)}` : null;
};
const HOURS = Array.from({ length: 24 }, (_, i) => i);
const MINS = Array.from({ length: 12 }, (_, i) => i * 5);

export const TimeInput: React.FC<{
  value: string | null | undefined;
  onChange: (hhmm: string) => void;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
  style?: React.CSSProperties;
  inline?: boolean;
  'aria-label'?: string;
}> = ({ value, onChange, disabled, placeholder, className, style, inline, ...rest }) => {
  const { t } = useTranslation();
  const cur = value || '';
  const [text, setText] = useState(cur);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<React.CSSProperties | null>(null);
  const ref = useRef<HTMLSpanElement | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);
  const hRef = useRef<HTMLDivElement | null>(null);
  const mRef = useRef<HTMLDivElement | null>(null);
  const [hh, mm] = cur ? cur.split(':').map(Number) : [null, null];

  useEffect(() => setText(cur), [cur]);

  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => {
      const tg = e.target as Node;
      if (ref.current?.contains(tg) || popRef.current?.contains(tg)) return;
      setOpen(false);
    };
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', h);
    document.addEventListener('keydown', k, true);
    return () => {
      document.removeEventListener('mousedown', h);
      document.removeEventListener('keydown', k, true);
    };
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return setPos(null);
    const place = () => {
      const tr = ref.current?.getBoundingClientRect();
      const pop = popRef.current;
      if (!tr || !pop) return;
      if (window.innerWidth <= 767) return setPos({});
      const w = pop.offsetWidth;
      const h = pop.offsetHeight;
      const left = Math.max(8, Math.min(tr.left, window.innerWidth - w - 8));
      const below = tr.bottom + 6;
      const top = below + h > window.innerHeight - 8 && tr.top - 6 - h >= 8 ? tr.top - 6 - h : Math.max(8, Math.min(below, window.innerHeight - h - 8));
      setPos({ top, left });
    };
    place();
    // выбранные часы/минуты — в видимую часть колонок
    for (const col of [hRef.current, mRef.current]) {
      const on = col?.querySelector('button.on') as HTMLElement | null;
      if (col && on) col.scrollTop = on.offsetTop - col.clientHeight / 2 + on.offsetHeight / 2;
    }
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open]);

  const set = (h: number | null, m: number | null) => onChange(`${pad(h ?? 10)}:${pad(m ?? 0)}`);
  const onBlurText = () => {
    if (!text.trim()) {
      if (cur) onChange('');
      return;
    }
    const p = parseTyped(text);
    if (p) {
      if (p !== cur) onChange(p);
      setText(p);
    } else setText(cur);
  };

  return (
    <span className={['lv-di', inline ? 'inline' : '', disabled ? 'dis' : ''].filter(Boolean).join(' ')} ref={ref}>
      <input
        type="text"
        inputMode="numeric"
        autoComplete="off"
        className={className}
        style={style}
        disabled={disabled}
        value={text}
        placeholder={placeholder ?? t('crm.dateField.timePlaceholder', { defaultValue: 'чч:мм' })}
        aria-label={rest['aria-label']}
        aria-haspopup="dialog"
        aria-expanded={open}
        onChange={(e) => setText(e.target.value)}
        onClick={() => !open && !disabled && setOpen(true)}
        onBlur={onBlurText}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            onBlurText();
            setOpen(false);
          }
        }}
      />
      <button type="button" className="lv-di-ico" tabIndex={-1} disabled={disabled} onClick={() => setOpen((o) => !o)} aria-label={t('crm.dateField.openTime', { defaultValue: 'Выбрать время' })}>
        <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="8.5" />
          <path d="M12 7.5V12l3 2" />
        </svg>
      </button>
      {open &&
        createPortal(
          <div className="lv-dr-pop lv-di-pop lv-ti-pop" ref={popRef} role="dialog" style={pos ?? { top: 0, left: 0, visibility: 'hidden' }} onMouseDown={(e) => e.preventDefault()}>
            <div className="lv-ti-cols">
              <div className="lv-ti-col" ref={hRef}>
                {HOURS.map((h) => (
                  <button key={h} type="button" className={hh === h ? 'on' : ''} onClick={() => set(h, mm)}>
                    {pad(h)}
                  </button>
                ))}
              </div>
              <div className="lv-ti-col" ref={mRef}>
                {MINS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={mm === m ? 'on' : ''}
                    onClick={() => {
                      set(hh, m);
                      setOpen(false);
                    }}
                  >
                    {pad(m)}
                  </button>
                ))}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </span>
  );
};

export default TimeInput;
