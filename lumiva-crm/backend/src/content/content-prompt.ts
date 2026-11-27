/**
 * Общие куски промпта для ИИ, который готовит посты в движок контента (ИИ-офис: content_plan,
 * ИИ-сотрудник SMM: content_post). Без зависимостей — импортируется из обоих модулей без цикла DI.
 */

/**
 * Форматы, которые ИИ может предложить сам. Reels — только с готовым видео из «Медиа» (mediaIds с id видео):
 * ролик ИИ не снимает; без видео createFromAi превращает reel в обычный пост.
 */
export const AI_POST_FORMATS = ['post', 'carousel', 'story'] as const;

export const CONTENT_FORMAT_RULES = `Formats (field "format"): "post" (default — feed post with caption), "carousel" (several images), "story" (Instagram Stories, vertical 9:16, lives 24h). A story has NO caption on Instagram — everything the viewer sees is ON the image, so for a story put the message into brand.headline (≤ 8 words) and brand.sub (one short line, ≤ 90 chars: the key fact or call to action), keep "text" as 1–2 sentences for the team, and give imagePrompt for a VERTICAL scene with calm empty space in the middle. Stories are published only to Instagram channels (other channels of the same post are skipped). Mix formats like a real brand: a weekly plan for Instagram normally has stories next to feed posts (announce/tease each feed post, a tip, a poll-style question, behind the scenes) — unless the owner's rules say otherwise.
"reel" (Instagram Reels, short vertical video) — ONLY with a real video from MEDIA LIBRARY: format "reel" + mediaIds: ["<video id>"]; the caption is short (hook in the first line). A video can also be a story (format "story" + one video id). When MEDIA LIBRARY lists videos, a plan for Instagram should include Reels (roughly 1–2 per week, each video at most once per 30 days) and some video stories; feed posts and carousels use the library photos. Without videos in MEDIA LIBRARY never use "reel".
Text: the owner's rules (department goal, instructions and the owner's files) set length, language, structure and hashtags — follow them for EVERY post text; if they ask for 2–3 paragraphs, every feed post text has 2–3 real paragraphs separated by a blank line (plus a hashtag line). Old drafts in agents' notes are not a template.`;

/**
 * Требуемое число абзацев из правил владельца («2-3 абзаца», «3 paragraphs», «2–3 paragraf») или null.
 * Берём минимум диапазона: меньше — нарушение, больше — допустимо.
 */
export function minParagraphsFromRules(rules: string): number | null {
  const m = String(rules || '').match(/(\d{1,2})(?:\s*[-–—]\s*(\d{1,2}))?\s*(?:абзац|параграф|paragraph|paragraf)/i);
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 1 && n <= 10 ? n : null;
}

/** Абзацы текста поста — без строк из одних хэштегов/упоминаний. */
export function countParagraphs(text: string): number {
  return String(text || '')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p && !/^([#@][\p{L}\p{N}_]+[\s,.]*)+$/u.test(p)).length;
}

/**
 * Пост с ценами, скидками или акциями — их одобряет только владелец (решение 2026-11-22): куратор-автопилот
 * одобряет всё остальное. Цены/валюты/оплата — те же признаки, что SENSITIVE_SEND_RE ИИ-офиса, плюс слова акций.
 */
const PRICE_PROMO_RE =
  /цен[аыуеой](?![а-яё])|стоимост|скидк|прайс|акци[яиюей]|распродаж|спецпредложен|промокод|бесплатн[а-яё]* ноч|price|pricing|discount|sale\b|promo|special offer|coupon|fiyat|indirim|kampanya|fırsat|\d+\s?%|\d[\d\s.,]*\s?(€|\$|₺|руб(?![а-яё])|р\.|eur\b|usd\b|tl\b)|(€|\$|₺)\s?\d/i;
export function hasPriceOrPromo(...parts: Array<string | null | undefined>): boolean {
  return PRICE_PROMO_RE.test(parts.filter(Boolean).join(' \n '));
}
