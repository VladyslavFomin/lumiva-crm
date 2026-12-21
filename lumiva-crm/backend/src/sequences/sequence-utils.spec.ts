import { computeStepDueAt, isWithinWindow, nextAllowedTime, zonedParts } from './sequence-schedule.util';
import { renderSequenceTemplate } from './sequence-render.util';

const WORK = { timezone: 'Europe/Istanbul', sendDays: [1, 2, 3, 4, 5], sendFrom: '09:00', sendTo: '18:00' };

describe('sequence send window', () => {
  it('reads local weekday and time in the tenant timezone', () => {
    // 2026-12-21 is a Monday; 06:30 UTC = 09:30 in Istanbul (UTC+3)
    const p = zonedParts(new Date('2026-12-21T06:30:00Z'), 'Europe/Istanbul');
    expect(p).toEqual({ weekday: 1, minuteOfDay: 9 * 60 + 30 });
  });

  it('keeps a time that is already inside the window', () => {
    const d = new Date('2026-12-21T10:00:00Z'); // Mon 13:00 local
    expect(isWithinWindow(d, WORK)).toBe(true);
    expect(nextAllowedTime(d, WORK).toISOString()).toBe(d.toISOString());
  });

  it('moves a night-time step to 09:00 the same morning', () => {
    const d = new Date('2026-12-21T02:00:00Z'); // Mon 05:00 local
    expect(nextAllowedTime(d, WORK).toISOString()).toBe('2026-12-21T06:00:00.000Z');
  });

  it('moves an evening step to the next working morning', () => {
    const d = new Date('2026-12-21T16:00:00Z'); // Mon 19:00 local
    expect(nextAllowedTime(d, WORK).toISOString()).toBe('2026-12-22T06:00:00.000Z');
  });

  it('skips the weekend', () => {
    const d = new Date('2026-12-25T16:30:00Z'); // Fri 19:30 local
    expect(nextAllowedTime(d, WORK).toISOString()).toBe('2026-12-28T06:00:00.000Z'); // Mon 09:00
  });

  it('treats the end of the window as exclusive', () => {
    expect(isWithinWindow(new Date('2026-12-21T15:00:00Z'), WORK)).toBe(false); // 18:00 local
  });

  it('handles daylight saving changes', () => {
    // Berlin switches to summer time on 2027-03-28 (Sunday); Monday 09:00 CEST = 07:00 UTC
    const w = { timezone: 'Europe/Berlin', sendDays: [1, 2, 3, 4, 5], sendFrom: '09:00', sendTo: '18:00' };
    expect(nextAllowedTime(new Date('2027-03-27T12:00:00Z'), w).toISOString()).toBe('2027-03-29T07:00:00.000Z');
  });

  it('adds the delay and then snaps to the window', () => {
    const base = new Date('2026-12-24T12:00:00Z'); // Thu 15:00 local
    // +2 days = Sat 15:00 → Monday 09:00
    expect(computeStepDueAt(base, 2, 0, WORK).toISOString()).toBe('2026-12-28T06:00:00.000Z');
  });

  it('falls back to UTC for an unknown timezone and does not block on an empty day list', () => {
    const d = new Date('2026-12-26T12:00:00Z'); // Saturday
    expect(nextAllowedTime(d, { timezone: 'Mars/Base', sendDays: [], sendFrom: '00:00', sendTo: '24:00' }).toISOString()).toBe(
      d.toISOString(),
    );
  });
});

describe('renderSequenceTemplate', () => {
  const data = { first_name: 'Анна', company_name: '', lead: { name: 'Анна Ким', email: 'a@x.io' } };

  it('fills nested and flat tokens', () => {
    expect(renderSequenceTemplate('Привет, {{first_name}} ({{lead.email}})', data)).toBe('Привет, Анна (a@x.io)');
  });

  it('uses the fallback when the value is empty', () => {
    expect(renderSequenceTemplate('Для {{company_name|вашей компании}}', data)).toBe('Для вашей компании');
  });

  it('never leaves raw tokens or dangling punctuation', () => {
    expect(renderSequenceTemplate('Здравствуйте, {{unknown}}!', data)).toBe('Здравствуйте!');
    expect(renderSequenceTemplate('Hi {{nope}}, how are you?', data)).toBe('Hi, how are you?');
  });

  it('keeps line breaks of the body', () => {
    expect(renderSequenceTemplate('A\n\nB {{first_name}}', data)).toBe('A\n\nB Анна');
  });
});
