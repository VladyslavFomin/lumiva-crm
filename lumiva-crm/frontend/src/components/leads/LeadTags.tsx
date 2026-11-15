/**
 * Метки лида: плашки с цветом из настроек компании и выбор из справочника lead_tag.
 * Сами метки (название, цвет, порядок) задаются в Настройки → «Настройка CRM» → Лид → Метки.
 */
import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useLeadTags } from '../../hooks/useCrmDictionary';
import './leadTags.css';

/** Только просмотр — для канбана и списка. */
export const LeadTagChips: React.FC<{ tags?: string[] | null; max?: number; className?: string }> = ({ tags, max, className }) => {
  const lt = useLeadTags();
  const keys = lt.sort(tags);
  if (!keys.length) return null;
  const shown = max ? keys.slice(0, max) : keys;
  return (
    <span className={`lt-chips${className ? ` ${className}` : ''}`}>
      {shown.map((k) => (
        <span key={k} className="lt-chip" style={{ ['--c' as string]: lt.color(k) }} title={lt.label(k)}>
          <i />
          {lt.label(k)}
        </span>
      ))}
      {max && keys.length > max ? <span className="lt-more">+{keys.length - max}</span> : null}
    </span>
  );
};

/** Плашки + выбор меток (карточка лида). */
export const LeadTagsEditor: React.FC<{
  value: string[] | null | undefined;
  onChange: (next: string[]) => void;
  disabled?: boolean;
}> = ({ value, onChange, disabled }) => {
  const { t } = useTranslation();
  const lt = useLeadTags();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const cur = lt.sort(value);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const toggle = (key: string) => {
    const next = cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key];
    onChange(lt.sort(next));
  };
  // предлагаем видимые + уже стоящие скрытые (чтобы их можно было снять)
  const options = lt.all.filter((i) => !i.hidden || cur.includes(i.key));

  return (
    <span className="lt-edit" ref={rootRef}>
      {cur.map((k) => (
        <span key={k} className="lt-chip" style={{ ['--c' as string]: lt.color(k) }}>
          <i />
          {lt.label(k)}
          {!disabled ? (
            <button type="button" className="lt-x" onClick={() => toggle(k)} aria-label={t('crm.leads.tags.remove', { name: lt.label(k) })}>
              ×
            </button>
          ) : null}
        </span>
      ))}
      {!disabled ? (
        <button type="button" className="lt-add" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          + {t('crm.leads.tags.add')}
        </button>
      ) : null}
      {open ? (
        <div className="lt-pop" role="listbox" aria-multiselectable>
          {options.length ? (
            options.map((it) => {
              const on = cur.includes(it.key);
              return (
                <button key={it.key} type="button" role="option" aria-selected={on} className={`lt-opt${on ? ' on' : ''}`} onClick={() => toggle(it.key)}>
                  <span className="lt-check">{on ? '✓' : ''}</span>
                  <span className="lt-dot" style={{ background: it.color }} />
                  <span className="lt-nm">{it.label || it.key}</span>
                </button>
              );
            })
          ) : (
            <div className="lt-empty">{t('crm.leads.tags.none')}</div>
          )}
          <Link className="lt-setup" to="/settings?tab=structure&ent=lead&sub=tags" onClick={() => setOpen(false)}>
            {t('crm.leads.tags.setup')}
          </Link>
        </div>
      ) : null}
    </span>
  );
};
