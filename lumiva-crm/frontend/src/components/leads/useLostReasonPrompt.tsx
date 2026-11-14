// src/components/leads/useLostReasonPrompt.tsx
// Перевод лида в «проигранный» статус (любой статус компании со смыслом «проигрыш»): спросить
// причину. Обязательна ли она — решает компания (Настройка CRM → Правила). Если причин в
// справочнике нет и правило выключено — окно не показывается вовсе.
import React, { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useCrmRules, useLostReasons } from '../../hooks/useCrmDictionary';
import './lostReason.css';

export type LostReasonAnswer = { lostReason: string | null; lostReasonNote: string | null };

export function useLostReasonPrompt(): [(initial?: Partial<LostReasonAnswer>) => Promise<LostReasonAnswer | null>, React.ReactNode] {
  const { t } = useTranslation();
  const reasons = useLostReasons();
  const rules = useCrmRules();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const resolver = useRef<((v: LostReasonAnswer | null) => void) | null>(null);
  const required = rules.lead.lostReasonRequired && reasons.visible.length > 0;

  const ask = useCallback(
    (initial?: Partial<LostReasonAnswer>) => {
      if (!reasons.visible.length) return Promise.resolve<LostReasonAnswer | null>({ lostReason: null, lostReasonNote: null });
      setReason(initial?.lostReason ?? null);
      setNote(initial?.lostReasonNote ?? '');
      setOpen(true);
      return new Promise<LostReasonAnswer | null>((resolve) => {
        resolver.current = resolve;
      });
    },
    [reasons.visible.length],
  );

  const finish = (v: LostReasonAnswer | null) => {
    setOpen(false);
    resolver.current?.(v);
    resolver.current = null;
  };

  const dialog = open ? (
    <div className="lv-backdrop lr-back" role="dialog" aria-modal onMouseDown={() => finish(null)}>
      <div className="lv-dialog lr-dialog" onMouseDown={(e) => e.stopPropagation()}>
        <h3>{t('crm.lostReason.title')}</h3>
        <p className="lr-sub">{required ? t('crm.lostReason.subRequired') : t('crm.lostReason.subOptional')}</p>
        <div className="lr-list">
          {reasons.visible.map((r) => (
            <button
              key={r.key}
              type="button"
              className={`lr-opt${reason === r.key ? ' on' : ''}`}
              onClick={() => setReason(reason === r.key ? null : r.key)}
            >
              <i style={{ background: r.color }} />
              {r.label}
            </button>
          ))}
        </div>
        <label className="lr-note">
          <span>{t('crm.lostReason.note')}</span>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder={t('crm.lostReason.notePlaceholder')} />
        </label>
        <div className="lr-foot">
          <button type="button" className="btn-secondary" onClick={() => finish(null)}>
            {t('crm.lostReason.cancel')}
          </button>
          {!required ? (
            <button type="button" className="btn-ghost" onClick={() => finish({ lostReason: null, lostReasonNote: note.trim() || null })}>
              {t('crm.lostReason.skip')}
            </button>
          ) : null}
          <button
            type="button"
            className="btn-primary"
            disabled={required && !reason}
            onClick={() => finish({ lostReason: reason, lostReasonNote: note.trim() || null })}
          >
            {t('crm.lostReason.save')}
          </button>
        </div>
      </div>
    </div>
  ) : null;

  return [ask, dialog];
}
