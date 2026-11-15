/**
 * Настройки компании → Основное: часовой пояс и рабочие часы. На них опираются напоминания,
 * письма с отчётами и автораспределение лидов (кому раздавать в рабочее время).
 */
import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { WorkingHours } from '../../api/settings';
import './companyTime.css';
import { COMPANY_DATE_FORMATS, formatByCompany, type CompanyDateFormat } from '../../utils/companyFormat';

export const DEFAULT_WORKING_HOURS: WorkingHours = {
  days: [0, 1, 2, 3, 4, 5, 6].map((i) => ({ on: i < 5, from: '09:00', to: '18:00' })),
};

const COMMON_TZ = ['Europe/Istanbul', 'Europe/Moscow', 'Europe/Kaliningrad', 'Europe/Samara', 'Asia/Yekaterinburg', 'Asia/Novosibirsk', 'Asia/Vladivostok', 'Europe/Berlin', 'Europe/London', 'Asia/Dubai', 'UTC'];

function allTimezones(): string[] {
  try {
    const list = (Intl as any).supportedValuesOf?.('timeZone') as string[] | undefined;
    if (list?.length) return list;
  } catch {
    /* старые браузеры */
  }
  return COMMON_TZ;
}

function offsetLabel(tz: string, at = new Date()): string {
  try {
    const p = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'shortOffset' }).formatToParts(at);
    return (p.find((x) => x.type === 'timeZoneName')?.value || '').replace('GMT', 'UTC');
  } catch {
    return '';
  }
}

function nowIn(tz: string, at = new Date()): { label: string; day: number; minutes: number } {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at);
  const g = (t: string) => p.find((x) => x.type === t)?.value || '';
  const day = Math.max(0, ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(g('weekday')));
  return { label: `${g('hour')}:${g('minute')}`, day, minutes: Number(g('hour')) * 60 + Number(g('minute')) };
}

const toMin = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));

/** То же правило, что на сервере (company-time.ts): смена через полночь относится к предыдущему дню. */
export function isWorkingNow(hours: WorkingHours, tz: string, at = new Date()): boolean {
  const { day, minutes } = nowIn(tz, at);
  const d = hours.days[day];
  if (d?.on) {
    const f = toMin(d.from);
    const t = toMin(d.to);
    if (f < t ? minutes >= f && minutes < t : minutes >= f) return true;
  }
  const prev = hours.days[(day + 6) % 7];
  return !!prev?.on && toMin(prev.from) > toMin(prev.to) && minutes < toMin(prev.to);
}

export const CompanyTimeFields: React.FC<{
  timezone: string;
  onTimezone: (tz: string) => void;
  /** Пояс, который действует, пока свой не выбран (по языку интерфейса). */
  autoTimezone: string;
  hours: WorkingHours;
  onHours: (h: WorkingHours) => void;
  disabled: boolean;
}> = ({ timezone, onTimezone, autoTimezone, hours, onHours, disabled }) => {
  const { t, i18n } = useTranslation();
  const k = (key: string, o?: Record<string, unknown>) => t(`crm.settings.company.time.${key}`, o) as string;
  const zones = useMemo(() => {
    const all = allTimezones();
    return [...COMMON_TZ.filter((z) => all.includes(z) || z === 'UTC'), '—', ...all.filter((z) => !COMMON_TZ.includes(z))];
  }, []);
  const [, tick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => tick((x) => x + 1), 30_000);
    return () => window.clearInterval(id);
  }, []);
  const effective = timezone || autoTimezone;
  const now = nowIn(effective);
  const working = isWorkingNow(hours, effective);
  const dayNames = useMemo(() => {
    // 2024-01-01 — понедельник
    const fmt = new Intl.DateTimeFormat(i18n.language || 'ru', { weekday: 'short' });
    return [0, 1, 2, 3, 4, 5, 6].map((i) => fmt.format(new Date(2024, 0, 1 + i)));
  }, [i18n.language]);
  const setDay = (i: number, patch: Partial<WorkingHours['days'][number]>) =>
    onHours({ days: hours.days.map((d, j) => (j === i ? { ...d, ...patch } : d)) });

  return (
    <div className="ct-wrap">
      <div className="ai-field" style={{ margin: 0 }}>
        <label className="ai-label">{k('timezone')}</label>
        <select className="ai-select" value={timezone} onChange={(e) => onTimezone(e.target.value)} disabled={disabled}>
          <option value="">{k('auto', { tz: autoTimezone, off: offsetLabel(autoTimezone) })}</option>
          {zones.map((z, i) =>
            z === '—' ? (
              <option key={`sep${i}`} disabled>
                ──────────
              </option>
            ) : (
              <option key={z} value={z}>
                {z} ({offsetLabel(z)})
              </option>
            ),
          )}
        </select>
        <p className="ai-hint">
          {k('now', { time: now.label, tz: effective })}{' '}
          <span className={`ct-state${working ? ' on' : ''}`}>{working ? k('working') : k('offHours')}</span>
        </p>
      </div>

      <div className="ai-field ct-hours" style={{ margin: 0 }}>
        <label className="ai-label">{k('hours')}</label>
        <div className="ct-days">
          {hours.days.map((d, i) => (
            <div key={i} className={`ct-day${d.on ? '' : ' off'}`}>
              <label className="ct-day-n">
                <input type="checkbox" checked={d.on} disabled={disabled} onChange={(e) => setDay(i, { on: e.target.checked })} />
                <span>{dayNames[i]}</span>
              </label>
              {d.on ? (
                <span className="ct-day-t">
                  <input type="time" value={d.from} disabled={disabled} onChange={(e) => setDay(i, { from: e.target.value })} aria-label={k('from')} />
                  <span>—</span>
                  <input type="time" value={d.to} disabled={disabled} onChange={(e) => setDay(i, { to: e.target.value })} aria-label={k('to')} />
                </span>
              ) : (
                <span className="ct-day-off">{k('dayOff')}</span>
              )}
            </div>
          ))}
        </div>
        <p className="ai-hint">{k('hoursHint')}</p>
      </div>
    </div>
  );
};

/** Начало недели и формат дат компании (Настройки компании → Основное). '' — по умолчанию. */
export const CompanyFormatFields: React.FC<{
  weekStart: string;
  onWeekStart: (v: string) => void;
  dateFormat: string;
  onDateFormat: (v: string) => void;
  /** Формат, который действует, пока свой не выбран (по языку интерфейса). */
  autoDateFormat: string;
  disabled: boolean;
}> = ({ weekStart, onWeekStart, dateFormat, onDateFormat, autoDateFormat, disabled }) => {
  const { t, i18n } = useTranslation();
  const k = (key: string, o?: Record<string, unknown>) => t(`crm.settings.company.time.${key}`, o) as string;
  const longDay = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(i18n.language || 'ru', { weekday: 'long' });
    // 2024-01-07 — воскресенье (getDay 0)
    return (dow: number) => {
      const v = fmt.format(new Date(2024, 0, 7 + dow));
      return v.charAt(0).toUpperCase() + v.slice(1);
    };
  }, [i18n.language]);
  const sample = (f: string) => formatByCompany(new Date(), f as CompanyDateFormat);
  return (
    <div className="ct-wrap ct-format">
      <div className="ai-field" style={{ margin: 0 }}>
        <label className="ai-label">{k('weekStart')}</label>
        <select className="ai-select" value={weekStart} onChange={(e) => onWeekStart(e.target.value)} disabled={disabled}>
          <option value="">{k('weekStartAuto', { day: longDay(1) })}</option>
          {[1, 0, 6].map((d) => (
            <option key={d} value={String(d)}>
              {longDay(d)}
            </option>
          ))}
        </select>
        <p className="ai-hint">{k('weekStartHint')}</p>
      </div>
      <div className="ai-field" style={{ margin: 0 }}>
        <label className="ai-label">{k('dateFormat')}</label>
        <select className="ai-select" value={dateFormat} onChange={(e) => onDateFormat(e.target.value)} disabled={disabled}>
          <option value="">{k('dateFormatAuto', { example: sample(autoDateFormat) })}</option>
          {COMPANY_DATE_FORMATS.map((f) => (
            <option key={f} value={f}>
              {f} — {sample(f)}
            </option>
          ))}
        </select>
        <p className="ai-hint">{k('dateFormatHint')}</p>
      </div>
    </div>
  );
};
