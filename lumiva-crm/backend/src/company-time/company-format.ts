// src/company-time/company-format.ts
/**
 * Формат дат компании (Настройки компании → Основное). null — по языку интерфейса:
 * en → MM/DD/YYYY, иначе DD.MM.YYYY. Начало недели: 0 — воскресенье … 6 — суббота, null — понедельник.
 */
export const DATE_FORMATS = ['DD.MM.YYYY', 'DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD'] as const;
export type DateFormat = (typeof DATE_FORMATS)[number];

export const isDateFormat = (v: unknown): v is DateFormat => DATE_FORMATS.includes(v as DateFormat);

export function effectiveDateFormat(t: { dateFormat?: string | null; uiLanguage?: string | null } | null | undefined): DateFormat {
  if (t?.dateFormat && isDateFormat(t.dateFormat)) return t.dateFormat;
  return String(t?.uiLanguage || 'ru').startsWith('en') ? 'MM/DD/YYYY' : 'DD.MM.YYYY';
}

/** Дата по формату компании. y/m/d — числа календарной даты (без часового пояса). */
export function formatYmd(y: number, m: number, d: number, fmt: DateFormat): string {
  const dd = String(d).padStart(2, '0');
  const mm = String(m).padStart(2, '0');
  const yyyy = String(y);
  switch (fmt) {
    case 'DD/MM/YYYY':
      return `${dd}/${mm}/${yyyy}`;
    case 'MM/DD/YYYY':
      return `${mm}/${dd}/${yyyy}`;
    case 'YYYY-MM-DD':
      return `${yyyy}-${mm}-${dd}`;
    default:
      return `${dd}.${mm}.${yyyy}`;
  }
}

/** Сегодняшняя дата в часовом поясе компании, по формату компании. */
export function formatCompanyToday(fmt: DateFormat, timeZone: string, at: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(at);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return formatYmd(get('year'), get('month'), get('day'), fmt);
}

export function normalizeWeekStart(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > 6) throw new Error('Начало недели: 0–6');
  return n;
}
