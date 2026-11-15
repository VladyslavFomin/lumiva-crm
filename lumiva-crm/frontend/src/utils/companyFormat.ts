// src/utils/companyFormat.ts
/**
 * Начало недели и формат дат компании (Настройки компании → Основное).
 *
 * - Начало недели: 0 — вс … 6 — сб, по умолчанию понедельник. Календари и выбор дат строят сетку
 *   через weekOffset()/weekdayOrder() и перерисовываются через useWeekStart().
 * - Формат дат: если компания выбрала формат явно, числовые даты (toLocaleDateString без названий
 *   месяцев и дней недели, и дата в toLocaleString) по всему приложению выводятся в нём — так
 *   формат действует сразу во всех ~200 местах, где показываются даты, без правки каждого.
 *   «Автоматически» — прежнее поведение (по языку интерфейса).
 * Значения кэшируются в localStorage, чтобы при следующем входе формат действовал с первого кадра.
 */
import { useEffect, useState } from 'react';
import { getSession } from '../auth/session';

export type CompanyDateFormat = 'DD.MM.YYYY' | 'DD/MM/YYYY' | 'MM/DD/YYYY' | 'YYYY-MM-DD';
export const COMPANY_DATE_FORMATS: CompanyDateFormat[] = ['DD.MM.YYYY', 'DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD'];

interface State {
  weekStart: number;
  dateFormat: CompanyDateFormat | null;
}

const KEY = () => `lumiva.companyFormat.${getSession()?.tenantId ?? 'current'}`;
let state: State = { weekStart: 1, dateFormat: null };
const listeners = new Set<(s: State) => void>();

try {
  const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY()) : null;
  if (raw) {
    const v = JSON.parse(raw);
    state = { weekStart: Number.isInteger(v?.weekStart) ? v.weekStart : 1, dateFormat: COMPANY_DATE_FORMATS.includes(v?.dateFormat) ? v.dateFormat : null };
  }
} catch {
  /* без кэша — значения по умолчанию */
}

/** Вызывается после загрузки настроек компании (MainLayout) и после их сохранения. */
export function setCompanyFormat(s: { weekStart?: number | null; dateFormat?: string | null }) {
  const next: State = {
    weekStart: Number.isInteger(s.weekStart) && (s.weekStart as number) >= 0 && (s.weekStart as number) <= 6 ? (s.weekStart as number) : 1,
    dateFormat: COMPANY_DATE_FORMATS.includes(s.dateFormat as CompanyDateFormat) ? (s.dateFormat as CompanyDateFormat) : null,
  };
  const changed = next.weekStart !== state.weekStart || next.dateFormat !== state.dateFormat;
  state = next;
  try {
    localStorage.setItem(KEY(), JSON.stringify(next));
  } catch {
    /* ignore */
  }
  if (changed) listeners.forEach((fn) => fn(next));
}

export const companyWeekStart = () => state.weekStart;
export const companyDateFormat = () => state.dateFormat;

/** Позиция дня в неделе компании: 0 — первый день недели. */
export const weekOffset = (d: Date, ws: number = state.weekStart) => (d.getDay() - ws + 7) % 7;

/** Дни недели (getDay) в порядке компании: для понедельника — [1,2,3,4,5,6,0]. */
export const weekdayOrder = (ws: number = state.weekStart) => Array.from({ length: 7 }, (_, i) => (ws + i) % 7);

/** Массив из 7 подписей, начинающийся с понедельника, → в порядке недели компании. */
export function rotateMonFirst<T>(monFirst: T[], ws: number = state.weekStart): T[] {
  return weekdayOrder(ws).map((dow) => monFirst[(dow + 6) % 7]);
}

/** Начало недели компании для даты (00:00 местного времени). */
export function startOfCompanyWeek(d: Date, ws: number = state.weekStart): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - weekOffset(x, ws));
  return x;
}

/** Первый день недели компании; компонент перерисуется, когда настройки загрузятся или поменяются. */
export function useWeekStart(): number {
  const [ws, setWs] = useState(state.weekStart);
  useEffect(() => {
    const on = (s: State) => setWs(s.weekStart);
    listeners.add(on);
    setWs(state.weekStart);
    return () => {
      listeners.delete(on);
    };
  }, []);
  return ws;
}

/** Перерисовка при смене формата дат (для страниц, которые хотят обновиться сразу после сохранения). */
export function useCompanyDateFormat(): CompanyDateFormat | null {
  const [f, setF] = useState(state.dateFormat);
  useEffect(() => {
    const on = (s: State) => setF(s.dateFormat);
    listeners.add(on);
    setF(state.dateFormat);
    return () => {
      listeners.delete(on);
    };
  }, []);
  return f;
}

/* ===== формат дат: числовые даты по формату компании ===== */

const pad = (n: number) => String(n).padStart(2, '0');

function ymdParts(d: Date, timeZone?: string): { y: number; m: number; d: number } {
  if (!timeZone) return { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate() };
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return { y: get('year'), m: get('month'), d: get('day') };
}

/** Дата по формату; want — какие части просили (день/месяц/год). */
export function formatByCompany(date: Date, fmt: CompanyDateFormat, want = { d: true, m: true, y: true }, timeZone?: string): string {
  const p = ymdParts(date, timeZone);
  const dd = pad(p.d);
  const mm = pad(p.m);
  const yyyy = String(p.y);
  const sep = fmt === 'DD/MM/YYYY' || fmt === 'MM/DD/YYYY' ? '/' : fmt === 'YYYY-MM-DD' ? '-' : '.';
  const order: Array<'d' | 'm' | 'y'> = fmt === 'MM/DD/YYYY' ? ['m', 'd', 'y'] : fmt === 'YYYY-MM-DD' ? ['y', 'm', 'd'] : ['d', 'm', 'y'];
  const val = { d: dd, m: mm, y: yyyy };
  return order.filter((k) => want[k]).map((k) => val[k]).join(sep);
}

type DTO = Intl.DateTimeFormatOptions | undefined;

/** Можно ли подменить вывод: только числовая дата (без названий месяцев/дней, без dateStyle). */
function numericDateWanted(o: DTO, defaultsToDate: boolean): { d: boolean; m: boolean; y: boolean } | null {
  if (!o) return defaultsToDate ? { d: true, m: true, y: true } : null;
  if (o.dateStyle || o.timeStyle || o.weekday || o.era) return null;
  if (o.month && o.month !== 'numeric' && o.month !== '2-digit') return null;
  const want = { d: !!o.day, m: !!o.month, y: !!o.year };
  if (!want.d && !want.m && !want.y) {
    // только время или ничего про дату — в toLocaleDateString это полная дата
    const hasTime = !!(o.hour || o.minute || o.second);
    return defaultsToDate && !hasTime ? { d: true, m: true, y: true } : null;
  }
  // «месяц + год» и «только год» оставляем как есть — это не дата
  if (!want.d) return null;
  return want;
}

const origDate = Date.prototype.toLocaleDateString;
const origString = Date.prototype.toLocaleString;
let patched = false;

function patchDates() {
  if (patched || typeof Date === 'undefined') return;
  patched = true;
  // eslint-disable-next-line no-extend-native
  Date.prototype.toLocaleDateString = function (this: Date, locales?: Intl.LocalesArgument, options?: DTO): string {
    const fmt = state.dateFormat;
    if (!fmt || Number.isNaN(this.getTime())) return origDate.call(this, locales as any, options);
    const want = numericDateWanted(options, true);
    if (!want) return origDate.call(this, locales as any, options);
    try {
      return formatByCompany(this, fmt, want, options?.timeZone);
    } catch {
      return origDate.call(this, locales as any, options);
    }
  };
  // eslint-disable-next-line no-extend-native
  Date.prototype.toLocaleString = function (this: Date, locales?: Intl.LocalesArgument, options?: DTO): string {
    const fmt = state.dateFormat;
    if (!fmt || Number.isNaN(this.getTime())) return origString.call(this, locales as any, options);
    // без опций toLocaleString — «дата, время»
    const o: DTO = options ?? { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' };
    const want = numericDateWanted(o, false);
    if (!want) return origString.call(this, locales as any, options);
    try {
      const datePart = formatByCompany(this, fmt, want, o.timeZone);
      const hasTime = !!(o.hour || o.minute || o.second);
      if (!hasTime) return datePart;
      const timeOpts: Intl.DateTimeFormatOptions = { hour: o.hour, minute: o.minute, second: o.second, hour12: o.hour12, hourCycle: o.hourCycle, timeZone: o.timeZone };
      return `${datePart}, ${Date.prototype.toLocaleTimeString.call(this, locales as any, timeOpts)}`;
    } catch {
      return origString.call(this, locales as any, options);
    }
  };
}

patchDates();
