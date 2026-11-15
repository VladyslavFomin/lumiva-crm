// src/components/leads/LeadSourceSelect.tsx — выбор источника лида из справочника компании.
import React from 'react';
import { useLeadSources } from '../../hooks/useCrmDictionary';

const RAW = '__raw';

/**
 * value — то, что лежит в leads.source (ключ справочника или старое свободное значение).
 * Старое значение не переписывается, пока сотрудник сам не выберет другой источник.
 */
export const LeadSourceSelect: React.FC<{
  value: string | null | undefined;
  onChange: (key: string) => void;
  className?: string;
  disabled?: boolean;
  onClick?: React.MouseEventHandler<HTMLSelectElement>;
  ariaLabel?: string;
}> = ({ value, onChange, className, disabled, onClick, ariaLabel }) => {
  const src = useLeadSources();
  const raw = String(value ?? '').trim();
  const key = src.keyOf(raw);
  const options = src.optionsFor(raw);
  // неопознанное старое значение («Выставка») показываем как есть
  const showRaw = !!raw && key === 'other' && raw.toLowerCase() !== 'other';
  const known = options.some((o) => o.key === key);
  const current = showRaw ? RAW : known ? key : raw ? RAW : key;
  return (
    <select
      className={className}
      value={current}
      disabled={disabled}
      aria-label={ariaLabel}
      onClick={onClick}
      onChange={(e) => e.target.value !== RAW && onChange(e.target.value)}
    >
      {current === RAW ? <option value={RAW}>{raw}</option> : null}
      {options.map((o) => (
        <option key={o.key} value={o.key}>
          {src.labelOfKey(o.key)}
        </option>
      ))}
    </select>
  );
};
