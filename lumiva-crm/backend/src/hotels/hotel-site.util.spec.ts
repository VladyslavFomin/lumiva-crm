process.env.JWT_SECRET = process.env.JWT_SECRET || 'spec-secret';
import { HotelSiteLimiter, cleanIpList, hashSiteKey, ipAllowed, newSiteKey, readSiteSession, signSiteSession, surnameMatches } from './hotel-site.util';

describe('сайт отеля: ключ, сессия, лимиты', () => {
  it('в базу идёт только хеш ключа', () => {
    const k = newSiteKey();
    expect(k.raw).toMatch(/^lhs_[A-Za-z0-9_-]{43}$/);
    expect(k.keyHash).toBe(hashSiteKey(k.raw));
    expect(JSON.stringify({ ...k, raw: undefined })).not.toContain(k.raw);
  });

  it('список адресов: пусто — отовсюду, иначе только указанные', () => {
    expect(ipAllowed([], '203.0.113.9')).toBe(true);
    const list = cleanIpList(['203.0.113.5']);
    expect(ipAllowed(list, '203.0.113.5')).toBe(true);
    expect(ipAllowed(list, '203.0.113.6')).toBe(false);
    expect(() => cleanIpList(['не адрес'])).toThrow();
  });

  it('сессия гостя: подделка, чужой отель и истёкший срок не принимаются', () => {
    const s = signSiteSession({ kind: 'booking', hotelId: 'h1', sub: 'r1' }, 1);
    expect(readSiteSession(s, 'h1')?.sub).toBe('r1');
    expect(readSiteSession(s, 'h2')).toBeNull();
    expect(readSiteSession(`${s}x`, 'h1')).toBeNull();
    expect(readSiteSession(signSiteSession({ kind: 'booking', hotelId: 'h1', sub: 'r1' }, -1), 'h1')).toBeNull();
  });

  it('фамилия: регистр не важен, часть имени не подходит', () => {
    expect(surnameMatches('Анна Ковальчук', 'КОВАЛЬЧУК')).toBe(true);
    expect(surnameMatches('Анна Ковальчук', 'Коваль')).toBe(false);
    expect(surnameMatches('Анна Ковальчук', '')).toBe(false);
  });

  it('лимит срабатывает после заданного числа попыток', () => {
    const l = new HotelSiteLimiter();
    for (let i = 0; i < 3; i++) l.take('k', 3, 60_000);
    expect(() => l.take('k', 3, 60_000)).toThrow();
  });
});
