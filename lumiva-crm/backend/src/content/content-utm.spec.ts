import { postUtmContent, tagLinks, utmSlug } from './content-utm';

describe('content utm', () => {
  const o = { network: 'instagram', campaign: 'otzyvy', content: 'pabcdef12' };
  it('tags plain links and keeps punctuation outside', () => {
    expect(tagLinks('Бронь: https://hotel.com/rooms. Ждём!', o)).toBe(
      'Бронь: https://hotel.com/rooms?utm_source=instagram&utm_medium=social&utm_campaign=otzyvy&utm_content=pabcdef12. Ждём!',
    );
  });
  it('keeps existing query and bare domain', () => {
    expect(tagLinks('https://hotel.com?a=1', o)).toBe('https://hotel.com?a=1&utm_source=instagram&utm_medium=social&utm_campaign=otzyvy&utm_content=pabcdef12');
  });
  it('skips socials and already tagged', () => {
    expect(tagLinks('https://t.me/x https://site.com/?utm_source=a', o)).toBe('https://t.me/x https://site.com/?utm_source=a');
  });
  it('helpers', () => {
    expect(postUtmContent('abcdef12-3456-4789-8abc-def012345678')).toBe('pabcdef12');
    expect(utmSlug('Отзывы гостей!')).toBe('otzyvy-gostey');
  });
});
