/** Даты — строки ГГГГ-ММ-ДД, как в CRM: без часовых поясов и сдвигов на день */
const at = (d) => new Date(`${d}T00:00:00Z`);
export const addDays = (d, n) => new Date(at(d).getTime() + n * 864e5).toISOString().slice(0, 10);
export const nightsBetween = (a, b) => Math.round((at(b) - at(a)) / 864e5);
export const fmtDate = (d, o = { day: 'numeric', month: 'long' }) => (d ? at(d).toLocaleDateString('ru-RU', { ...o, timeZone: 'UTC' }) : '');
export const fmtFull = (d) => fmtDate(d, { day: 'numeric', month: 'long', year: 'numeric' }).replace(' г.', '');
export const fmtShort = (d) => fmtDate(d, { day: 'numeric', month: 'short' }).replace('.', '');
export const fmtRange = (a, b) => (a.slice(0, 7) === b.slice(0, 7) ? `${Number(a.slice(8))} — ${fmtFull(b)}` : a.slice(0, 4) === b.slice(0, 4) ? `${fmtDate(a)} — ${fmtFull(b)}` : `${fmtFull(a)} — ${fmtFull(b)}`);
export const fmtMoment = (iso) => new Date(iso).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).replace('.', '');
export const WD = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];
/** 1 — понедельник … 7 — воскресенье, как в CRM */
export const weekday = (d) => at(d).getUTCDay() || 7;
export const plural = (n, one, few, many) => { const a = Math.abs(n) % 100, b = a % 10; return a > 10 && a < 20 ? many : b === 1 ? one : b > 1 && b < 5 ? few : many; };
export const nNights = (n) => `${n} ${plural(n, 'ночь', 'ночи', 'ночей')}`;
export const nGuests = (n) => `${n} ${plural(n, 'гость', 'гостя', 'гостей')}`;
export const nAdults = (n) => `${n} ${plural(n, 'взрослый', 'взрослых', 'взрослых')}`;
export const nKids = (n) => `${n} ${plural(n, 'ребёнок', 'ребёнка', 'детей')}`;
export const nPoints = (n) => `${num(n)} ${plural(Math.trunc(n), 'балл', 'балла', 'баллов')}`;
export const nYears = (n) => (n === 0 ? 'до 1 года' : `${n} ${plural(n, 'год', 'года', 'лет')}`);
export const num = (n) => Number(n || 0).toLocaleString('ru-RU', { maximumFractionDigits: 2 });
const SIGN = { EUR: '€', USD: '$', TRY: '₺', RUB: '₽', UAH: '₴', GBP: '£', KZT: '₸' };
export const sign = (cur) => SIGN[cur] || cur;
/** Копейки — либо обе цифры, либо никаких: 1 837,50 € и 1 470 € */
export const money = (n, cur) => `${Number(n || 0).toLocaleString('ru-RU', Number.isInteger(Number(n || 0)) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${sign(cur)}`;
export const guestsText = (adults, ages = []) => nAdults(adults) + (ages.length ? ` · ${nKids(ages.length)} (${ages.map(nYears).join(', ')})` : '');
/** Цена услуги из каталога: число, «бесплатно» или подпись отеля */
export const itemPrice = (i, cur) => (i.price === null ? i.priceNote || 'По запросу' : i.price === 0 ? 'Бесплатно' : money(i.price, cur));
export const upToGuests = (n) => `до ${n} ${n === 1 ? 'гостя' : 'гостей'}`;
