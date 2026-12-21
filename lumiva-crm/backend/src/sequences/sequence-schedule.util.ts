// src/sequences/sequence-schedule.util.ts
/**
 * Окно отправки цепочки: дни недели + часы в часовом поясе клиента (тенанта).
 * Шаги цепочки никогда не уходят ночью или в выходные, если окно это запрещает:
 * срок шага «подтягивается» к ближайшему разрешённому моменту.
 */

export interface SendWindow {
  /** IANA-зона, напр. 'Europe/Istanbul'. Неизвестная зона → UTC. */
  timezone?: string | null;
  /** Разрешённые дни, ISO: 1 = понедельник … 7 = воскресенье. Пусто → все дни. */
  sendDays?: number[] | null;
  /** 'HH:MM' начала окна (включительно). Пусто → 00:00. */
  sendFrom?: string | null;
  /** 'HH:MM' конца окна (не включительно). Пусто → 24:00. */
  sendTo?: string | null;
}

const WEEKDAY: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(tz?: string | null): Intl.DateTimeFormat {
  const z = String(tz || '').trim() || 'UTC';
  let f = formatters.get(z);
  if (f) return f;
  const opts: Intl.DateTimeFormatOptions = { weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };
  try {
    f = new Intl.DateTimeFormat('en-US', { ...opts, timeZone: z });
  } catch {
    f = new Intl.DateTimeFormat('en-US', { ...opts, timeZone: 'UTC' });
  }
  formatters.set(z, f);
  return f;
}

/** Проверка IANA-зоны (для валидации настроек цепочки). */
export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function parseHm(v: string | null | undefined, fallback: number): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(v || '').trim());
  if (!m) return fallback;
  const h = Math.min(24, Number(m[1]));
  const min = Math.min(59, Number(m[2]));
  return Math.min(24 * 60, h * 60 + min);
}

/** День недели (1–7) и минута суток в заданной зоне. */
export function zonedParts(date: Date, timezone?: string | null): { weekday: number; minuteOfDay: number } {
  const parts = formatterFor(timezone).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
  const hour = Number(get('hour')) % 24;
  return { weekday: WEEKDAY[get('weekday')] || 1, minuteOfDay: hour * 60 + Number(get('minute')) };
}

function normalizedDays(days?: number[] | null): Set<number> {
  const set = new Set((days || []).map(Number).filter((d) => d >= 1 && d <= 7));
  return set.size ? set : new Set([1, 2, 3, 4, 5, 6, 7]);
}

export function isWithinWindow(date: Date, w: SendWindow): boolean {
  const days = normalizedDays(w.sendDays);
  const from = parseHm(w.sendFrom, 0);
  const to = parseHm(w.sendTo, 24 * 60);
  const { weekday, minuteOfDay } = zonedParts(date, w.timezone);
  if (!days.has(weekday)) return false;
  if (from >= to) return true; // некорректное окно не блокирует отправку навсегда
  return minuteOfDay >= from && minuteOfDay < to;
}

/**
 * Ближайший момент ≥ date, попадающий в окно. Прыгает от границы к границе (до начала окна
 * или до местной полуночи) и каждый раз заново смотрит местное время — поэтому переход на
 * летнее/зимнее время не ломает расчёт. Без библиотек дат.
 */
export function nextAllowedTime(date: Date, w: SendWindow): Date {
  if (isWithinWindow(date, w)) return date;
  const days = normalizedDays(w.sendDays);
  const from = parseHm(w.sendFrom, 0);
  let t = new Date(Math.ceil(date.getTime() / 60_000) * 60_000);
  for (let i = 0; i < 64; i++) {
    if (isWithinWindow(t, w)) return t;
    const { weekday, minuteOfDay } = zonedParts(t, w.timezone);
    const jumpMin = days.has(weekday) && minuteOfDay < from ? from - minuteOfDay : 24 * 60 - minuteOfDay;
    t = new Date(t.getTime() + Math.max(1, jumpMin) * 60_000);
  }
  return date; // окно невозможно (напр. sendFrom ≥ 24:00) — не блокируем отправку навсегда
}

/** Срок шага: «через N дней и M часов после предыдущего», подогнанный под окно отправки. */
export function computeStepDueAt(base: Date, delayDays: number, delayHours: number, w: SendWindow): Date {
  const d = Math.max(0, Number(delayDays) || 0);
  const h = Math.max(0, Number(delayHours) || 0);
  const raw = new Date(base.getTime() + (d * 24 + h) * 3600_000);
  return nextAllowedTime(raw, w);
}
