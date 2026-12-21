// src/pages/sequences/sequenceComponents.tsx — общие компоненты цепочек
import React from 'react';
import { useTranslation } from 'react-i18next';
import type { SequenceEnrollment, SequenceStep, SequenceStepType } from '../../api/sequences';
import { fmtDateTime, stepTypeLabel, stopReasonLabel } from './sequenceShared';

const ICONS: Record<SequenceStepType, string> = {
  email: 'M4 6h16v12H4z M4 7l8 6 8-6',
  whatsapp: 'M5 19l1.3-3.6A7.5 7.5 0 1 1 9 18.2L5 19z',
  sms: 'M4 5h16v11H9l-5 4z',
  telegram: 'M21 4L3 11l6 2 2 6 3-4 5 4z M9 13l8-6',
  task: 'M6.6 10.8a15 15 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.6 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.6 3.6a1 1 0 0 1-.25 1z',
};

export const StepIcon: React.FC<{ type: SequenceStepType; size?: number }> = ({ type, size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={ICONS[type] || ICONS.email} />
  </svg>
);


/** История лида в цепочке (таблица лидов и карточка лида) */
export const EnrollmentHistory: React.FC<{ e: SequenceEnrollment; steps: SequenceStep[]; lang: string }> = ({ e, steps, lang }) => {
  const { t } = useTranslation();
  if (!e.history?.length) return <div className="sq-help">{t('crm.sequences.history.empty')}</div>;
  return (
    <ul className="sq-hist">
      {[...e.history].reverse().map((h, i) => {
        const step = steps.find((s) => s.id === h.stepId);
        const what = h.status === 'stopped' ? stopReasonLabel(h.detail, t) : h.detail || '';
        return (
          <li key={i}>
            <span className="dt">{fmtDateTime(h.at, lang)}</span>
            <span className="x" title={what}>
              {h.status !== 'stopped' && `${t('crm.sequences.editor.stepN', { n: h.step + 1 })} · ${step ? stepTypeLabel(step.type, t) : stepTypeLabel(h.type, t)} · `}
              {t(`crm.sequences.history.${h.status}`)}
              {what ? ` — ${what}` : ''}
              {h.by ? ` · ${h.by}` : ''}
            </span>
          </li>
        );
      })}
    </ul>
  );
};

