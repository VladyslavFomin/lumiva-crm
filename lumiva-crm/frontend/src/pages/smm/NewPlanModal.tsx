/** «Новый контент-план»: название + необязательный период (с/по). */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { DateInput } from '../../components/ui/DateInput';
import { IC, Ico } from './smmShared';
import './smm-content.css';

export function NewPlanModal({ onClose, onCreate }: { onClose: () => void; onCreate: (v: { title: string; periodFrom?: string; periodTo?: string }) => Promise<void> }) {
  const { t } = useTranslation();
  const k = (key: string) => t(`crm.smm2.plan.${key}`);
  const [title, setTitle] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.focus(), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const invalid = !!(from && to && to < from);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || invalid || busy) return;
    setBusy(true);
    try {
      await onCreate({ title: title.trim(), periodFrom: from || undefined, periodTo: to || undefined });
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div className="sc-back lv-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <form className="sc-cv sc-np lv-dialog" role="dialog" aria-modal="true" onSubmit={submit}>
        <header className="sc-cv-hd">
          <b>{k('newPlan')}</b>
          <button type="button" className="btn-icon" aria-label={k('cancel')} onClick={onClose} disabled={busy}>
            <Ico d={IC.x} size={14} />
          </button>
        </header>
        <div className="sc-cv-body">
          <label className="sc-cv-field">
            <span>{k('planName')}</span>
            <input ref={ref} className="sc-in" value={title} maxLength={255} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <div className="sc-cv-field">
            <span>{k('period')}</span>
            <div className="sc-np-row">
              <DateInput className="sc-in" value={from} max={to || null} onChange={setFrom} placeholder={k('periodFrom')} aria-label={k('periodFrom')} />
              <span className="sc-np-dash">—</span>
              <DateInput className="sc-in" value={to} min={from || null} onChange={setTo} placeholder={k('periodTo')} aria-label={k('periodTo')} />
            </div>
            <p className={invalid ? 'sc-hint sc-err-t' : 'sc-hint'} style={{ margin: 0 }}>
              {invalid ? k('periodInvalid') : k('periodHint')}
            </p>
          </div>
          <div className="sc-cv-ft">
            <button type="button" className="btn-ghost" disabled={busy} onClick={onClose}>
              {k('cancel')}
            </button>
            <button type="submit" className="btn-primary" disabled={busy || !title.trim() || invalid}>
              {k('create')}
            </button>
          </div>
        </div>
      </form>
    </div>,
    document.body,
  );
}
