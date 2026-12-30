import { addDays } from './format.js';

/** Выбранные даты и гости переходят между страницами через адрес: ссылку можно сохранить или переслать */
export function readStay(params, today) {
  const ok = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && !Number.isNaN(Date.parse(d));
  const a = params.get('in'), b = params.get('out');
  const valid = ok(a) && ok(b) && a >= today && b > a;
  return {
    checkIn: valid ? a : addDays(today, 30), checkOut: valid ? b : addDays(today, 37), chosen: valid,
    adults: Math.min(6, Math.max(1, Number(params.get('ad')) || 2)),
    ages: (params.get('ch') || '').split(',').filter((x) => /^\d{1,2}$/.test(x)).map(Number).filter((x) => x < 18).slice(0, 4),
  };
}
export const stayQuery = (s) => new URLSearchParams({ in: s.checkIn, out: s.checkOut, ad: String(s.adults), ...(s.ages.length ? { ch: s.ages.join(',') } : {}) }).toString();
