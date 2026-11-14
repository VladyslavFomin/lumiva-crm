// src/components/leads/LeadStatusPill.tsx — бейдж статуса лида: название и цвет из настроек компании.
import React from 'react';
import { useLeadStatuses } from '../../hooks/useCrmDictionary';
import { pillStyleFromHex } from '../../pages/projects/useProjectStatuses';

export const leadStatusPillStyle = (hex: string): React.CSSProperties => {
  const p = pillStyleFromHex(hex);
  return { background: p.background, color: p.color, borderColor: p.borderColor };
};

export const LeadStatusPill: React.FC<{
  status: string;
  className?: string;
  style?: React.CSSProperties;
  children?: React.ReactNode;
}> = ({ status, className = 'lv-st', style, children }) => {
  const ls = useLeadStatuses();
  const hex = ls.color(status);
  return (
    <span className={className} style={{ ...leadStatusPillStyle(hex), ...style }}>
      <span className="dot" style={{ background: hex }} />
      {ls.label(status)}
      {children}
    </span>
  );
};

/** Тон пилюли в карточках контакта/компании: '' новый, 'wait' в работе, 'mute' ожидание, 'ok' выигрыш, 'bad' проигрыш. */
export const leadStatusTone = (ls: ReturnType<typeof useLeadStatuses>, status: string): [string, string] => [
  status === 'new' ? '' : ls.isWon(status) ? 'ok' : ls.isLost(status) ? 'bad' : status === 'waiting' ? 'mute' : 'wait',
  ls.label(status),
];
