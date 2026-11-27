import { HOLIDAYS, nextDate, defaultHolidayKeys } from './content-holidays';

const h = (k: string) => HOLIDAYS.find((x) => x.key === k)!;
describe('content holidays', () => {
  it('computed dates', () => {
    expect(h('black_friday').date(2026)).toBe('2026-11-27');
    expect(h('black_friday').date(2027)).toBe('2027-11-26');
    expect(h('mothers_day_tr').date(2026)).toBe('2026-05-10');
    expect(h('mothers_day_ru').date(2026)).toBe('2026-11-29');
    expect(h('mothers_day_ru').date(2027)).toBe('2027-11-28');
  });
  it('next date rolls to next year', () => {
    expect(nextDate(h('womens_day'), '2026-11-22')).toBe('2027-03-08');
    expect(nextDate(h('ramazan_bayrami'), '2028-06-01')).toBeNull();
  });
  it('defaults by language', () => {
    expect(defaultHolidayKeys('tr')).toContain('cumhuriyet_bayrami');
    expect(defaultHolidayKeys('tr')).not.toContain('victory_day');
    expect(defaultHolidayKeys('ru')).toContain('victory_day');
  });
});
