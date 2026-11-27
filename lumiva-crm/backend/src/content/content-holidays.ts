/**
 * Праздники для автопостов SMM (События → «Особые праздники»). Рынки: intl — международные, tr — Турция,
 * ru — Россия. Даты исламских праздников (Рамазан- и Курбан-байрам) — первый день по календарю Diyanet,
 * заданы на 2026–2028: дальше список нужно продлить. Без зависимостей.
 */
export type HolidayMarket = 'intl' | 'tr' | 'ru';
/** kind: shopping — торговый день (не поздравляем, приглашаем к покупкам без выдуманных скидок) */
export type Holiday = { key: string; market: HolidayMarket; names: { ru: string; en: string; tr: string }; date: (y: number) => string | null; kind?: 'shopping' };

const md = (m: number, d: number) => (y: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const iso = (d: Date) => d.toISOString().slice(0, 10);
/** n-е воскресенье месяца (n=-1 — последнее) */
const nthSunday = (m: number, n: number) => (y: number) => {
  if (n > 0) {
    const d = new Date(Date.UTC(y, m - 1, 1));
    const first = (7 - d.getUTCDay()) % 7;
    return iso(new Date(Date.UTC(y, m - 1, 1 + first + (n - 1) * 7)));
  }
  const last = new Date(Date.UTC(y, m, 0));
  return iso(new Date(Date.UTC(y, m - 1, last.getUTCDate() - last.getUTCDay())));
};
/** Чёрная пятница — день после 4-го четверга ноября */
const blackFriday = (y: number) => {
  const d = new Date(Date.UTC(y, 10, 1));
  const firstThu = (4 - d.getUTCDay() + 7) % 7;
  return iso(new Date(Date.UTC(y, 10, 1 + firstThu + 21 + 1)));
};
const table = (t: Record<number, string>) => (y: number) => t[y] ?? null;

export const HOLIDAYS: Holiday[] = [
  { key: 'new_year', market: 'intl', names: { ru: 'Новый год', en: 'New Year', tr: 'Yılbaşı' }, date: md(12, 31) },
  { key: 'valentines', market: 'intl', names: { ru: 'День святого Валентина', en: "Valentine's Day", tr: 'Sevgililer Günü' }, date: md(2, 14) },
  { key: 'womens_day', market: 'intl', names: { ru: '8 Марта', en: "International Women's Day", tr: 'Dünya Kadınlar Günü' }, date: md(3, 8) },
  { key: 'tourism_day', market: 'intl', names: { ru: 'Всемирный день туризма', en: 'World Tourism Day', tr: 'Dünya Turizm Günü' }, date: md(9, 27) },
  { key: 'black_friday', market: 'intl', names: { ru: 'Чёрная пятница', en: 'Black Friday', tr: 'Efsane Cuma' }, date: blackFriday, kind: 'shopping' },
  { key: 'christmas', market: 'intl', names: { ru: 'Рождество (25 декабря)', en: 'Christmas', tr: 'Noel' }, date: md(12, 25) },
  { key: 'ramazan_bayrami', market: 'tr', names: { ru: 'Рамазан-байрам', en: 'Eid al-Fitr', tr: 'Ramazan Bayramı' }, date: table({ 2026: '2026-03-20', 2027: '2027-03-09', 2028: '2028-02-26' }) },
  { key: 'cocuk_bayrami', market: 'tr', names: { ru: 'День детей (23 апреля)', en: "Children's Day (Apr 23)", tr: '23 Nisan Ulusal Egemenlik ve Çocuk Bayramı' }, date: md(4, 23) },
  { key: 'mothers_day_tr', market: 'tr', names: { ru: 'День матери (Турция)', en: "Mother's Day (Turkey)", tr: 'Anneler Günü' }, date: nthSunday(5, 2) },
  { key: 'genclik_bayrami', market: 'tr', names: { ru: 'День молодёжи (19 мая)', en: 'Youth and Sports Day (May 19)', tr: '19 Mayıs Gençlik ve Spor Bayramı' }, date: md(5, 19) },
  { key: 'kurban_bayrami', market: 'tr', names: { ru: 'Курбан-байрам', en: 'Eid al-Adha', tr: 'Kurban Bayramı' }, date: table({ 2026: '2026-05-27', 2027: '2027-05-16', 2028: '2028-05-05' }) },
  { key: 'zafer_bayrami', market: 'tr', names: { ru: 'День Победы (30 августа)', en: 'Victory Day (Aug 30)', tr: '30 Ağustos Zafer Bayramı' }, date: md(8, 30) },
  { key: 'cumhuriyet_bayrami', market: 'tr', names: { ru: 'День Республики (29 октября)', en: 'Republic Day (Oct 29)', tr: '29 Ekim Cumhuriyet Bayramı' }, date: md(10, 29) },
  { key: 'ogretmenler_gunu', market: 'tr', names: { ru: 'День учителя (Турция)', en: "Teachers' Day (Turkey)", tr: 'Öğretmenler Günü' }, date: md(11, 24) },
  { key: 'defender_day', market: 'ru', names: { ru: '23 Февраля', en: 'Defender of the Fatherland Day', tr: 'Anavatan Savunucuları Günü' }, date: md(2, 23) },
  { key: 'may_day', market: 'ru', names: { ru: '1 Мая', en: 'Spring and Labour Day', tr: 'Bahar ve Emek Bayramı' }, date: md(5, 1) },
  { key: 'victory_day', market: 'ru', names: { ru: 'День Победы (9 мая)', en: 'Victory Day (May 9)', tr: 'Zafer Günü (9 Mayıs)' }, date: md(5, 9) },
  { key: 'russia_day', market: 'ru', names: { ru: 'День России', en: 'Russia Day', tr: 'Rusya Günü' }, date: md(6, 12) },
  { key: 'unity_day', market: 'ru', names: { ru: 'День народного единства', en: 'Unity Day', tr: 'Ulusal Birlik Günü' }, date: md(11, 4) },
  { key: 'mothers_day_ru', market: 'ru', names: { ru: 'День матери (Россия)', en: "Mother's Day (Russia)", tr: 'Anneler Günü (Rusya)' }, date: nthSunday(11, -1) },
];

/** Праздники по умолчанию — по языку компании: Турция + международные, Россия + международные. */
export function defaultHolidayKeys(lang: string): string[] {
  const m: HolidayMarket[] = lang === 'tr' ? ['intl', 'tr'] : lang === 'ru' ? ['intl', 'ru'] : ['intl'];
  return HOLIDAYS.filter((h) => m.includes(h.market)).map((h) => h.key);
}

/** Ближайшая дата праздника начиная с from (yyyy-mm-dd), в этом или следующем году. */
export function nextDate(h: Holiday, from: string): string | null {
  const y = Number(from.slice(0, 4));
  for (const yy of [y, y + 1]) {
    const d = h.date(yy);
    if (d && d >= from) return d;
  }
  return null;
}
