import DOMPurify from 'dompurify';

/**
 * Очистка HTML перед вставкой в DOM (innerHTML / dangerouslySetInnerHTML).
 * Убирает <script>, обработчики on*, javascript:-ссылки, <iframe>/<object> и т.п., оставляя
 * обычное форматирование (жирный, списки, ссылки, картинки, таблицы, inline-стили).
 * Токен входа лежит в localStorage, поэтому любой XSS = кража сессии — HTML, пришедший
 * с сервера (описания товаров, подписи писем и т.д.), вставляем только через эту функцию.
 */
export function sanitizeHtml(html: string | null | undefined): string {
  if (!html) return '';
  return DOMPurify.sanitize(String(html), {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['style', 'form', 'input', 'button', 'textarea', 'select'],
    ADD_ATTR: ['target'],
  });
}
