/**
 * Время компании: часовой пояс и рабочие часы (Настройки компании → Основное).
 * Пока владелец не выбрал пояс — прежнее правило: турецкий интерфейс → Europe/Istanbul, иначе Europe/Moscow.
 */
export type WorkingDay = { on: boolean; from: string; to: string };
/** Пн…Вс (индекс 0 = понедельник). */
export type WorkingHours = { days: WorkingDay[] };

export const DEFAULT_WORKING_HOURS: WorkingHours = {
  days: [0, 1, 2, 3, 4, 5, 6].map((i) => ({ on: i < 5, from: '09:00', to: '18:00' })),
};

export function isValidTimezone(tz: unknown): tz is string {
  if (typeof tz !== 'string' || !tz.trim() || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function fallbackTimezone(uiLanguage: string | null | undefined): string {
  return uiLanguage === 'tr' ? 'Europe/Istanbul' : 'Europe/Moscow';
}

export function companyTimezone(tenant: { timezone?: string | null; uiLanguage?: string | null } | null | undefined): string {
  return tenant?.timezone && isValidTimezone(tenant.timezone) ? tenant.timezone : fallbackTimezone(tenant?.uiLanguage);
}

const HM = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** null — «не задано» (значит действуют часы по умолчанию). Бросает Error с понятным текстом. */
export function sanitizeWorkingHours(raw: unknown): WorkingHours | null {
  if (raw === null) return null;
  const days = (raw as any)?.days;
  if (!Array.isArray(days) || days.length !== 7) throw new Error('Рабочие часы: нужно 7 дней (Пн…Вс)');
  return {
    days: days.map((d: any, i: number) => {
      const on = !!d?.on;
      const from = String(d?.from ?? '');
      const to = String(d?.to ?? '');
      if (on) {
        if (!HM.test(from) || !HM.test(to)) throw new Error(`Рабочие часы: время в формате ЧЧ:ММ (день ${i + 1})`);
        if (from === to) throw new Error(`Рабочие часы: начало и конец совпадают (день ${i + 1})`);
      }
      return { on, from: HM.test(from) ? from : '09:00', to: HM.test(to) ? to : '18:00' };
    }),
  };
}

/** День недели (0 = Пн) и минуты от полуночи в поясе компании. */
export function localDayMinutes(at: Date, tz: string): { day: number; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
  const day = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(get('weekday'));
  return { day: day < 0 ? 0 : day, minutes: Number(get('hour')) * 60 + Number(get('minute')) };
}

const toMin = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));

/** Рабочее ли сейчас время. Смена через полночь (22:00–06:00) учитывается: хвост относится к предыдущему дню. */
export function isWithinWorkingHours(hours: WorkingHours | null | undefined, tz: string, at: Date = new Date()): boolean {
  const h = hours ?? DEFAULT_WORKING_HOURS;
  const { day, minutes } = localDayMinutes(at, tz);
  const today = h.days[day];
  if (today?.on) {
    const f = toMin(today.from);
    const t = toMin(today.to);
    if (f < t ? minutes >= f && minutes < t : minutes >= f) return true;
  }
  const prev = h.days[(day + 6) % 7];
  if (prev?.on) {
    const f = toMin(prev.from);
    const t = toMin(prev.to);
    if (f > t && minutes < t) return true;
  }
  return false;
}
