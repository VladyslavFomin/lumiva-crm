import { countParagraphs, minParagraphsFromRules } from './content-prompt';

describe('content-prompt', () => {
  it('reads the owner paragraph rule', () => {
    expect(minParagraphsFromRules('Текст должно быть не много, но и не один абзац. 2-3 абзаца. С хэштегами.')).toBe(2);
    expect(minParagraphsFromRules('Write 3 paragraphs')).toBe(3);
    expect(minParagraphsFromRules('2–3 paragraf')).toBe(2);
    expect(minParagraphsFromRules('короткие тексты')).toBeNull();
  });
  it('counts paragraphs without the hashtag line', () => {
    expect(countParagraphs('One.\n\nTwo.\n\n#a #b #c')).toBe(2);
    expect(countParagraphs('How do I measure ROAS? Drop yours in the comments!')).toBe(1);
  });
});

import { hasPriceOrPromo } from './content-prompt';
describe('hasPriceOrPromo', () => {
  it('detects prices and promos', () => {
    expect(hasPriceOrPromo('Скидка 20% на номера до пятницы')).toBe(true);
    expect(hasPriceOrPromo('Всего 150 € за ночь')).toBe(true);
    expect(hasPriceOrPromo('Erken rezervasyon kampanyası başladı')).toBe(true);
    expect(hasPriceOrPromo('Black Friday sale on all rooms')).toBe(true);
    expect(hasPriceOrPromo('Акция: третья ночь в подарок')).toBe(true);
  });
  it('ignores plain content', () => {
    expect(hasPriceOrPromo('Как ИИ-сотрудники экономят 20 часов в неделю')).toBe(false);
    expect(hasPriceOrPromo('Новый пляж уже открыт. Ждём вас!')).toBe(false);
    expect(hasPriceOrPromo('Öğretmenler Günü kutlu olsun')).toBe(false);
  });
});
