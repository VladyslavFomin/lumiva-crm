/** Стили из макета записаны обычным CSS: css('margin-top:14px;font-size:13px') → объект для style */
const cache = new Map();
export function css(text) {
  let o = cache.get(text);
  if (!o) {
    o = {};
    for (const part of text.split(';')) {
      const i = part.indexOf(':');
      if (i < 0) continue;
      o[part.slice(0, i).trim().replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = part.slice(i + 1).trim();
    }
    if (cache.size > 3000) cache.clear();
    cache.set(text, o);
  }
  return o;
}
