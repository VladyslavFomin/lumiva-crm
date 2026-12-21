// src/sequences/sequence-render.util.ts

/**
 * Подстановка {{токенов}} в тексты цепочки. В отличие от автоматизаций (там неизвестный токен
 * остаётся как есть), клиенту никогда не уходит «Здравствуйте, {{first_name}}»:
 *  - {{token|запасной текст}} — если значения нет, подставится запасной текст;
 *  - неизвестный/пустой токен без запасного → пустая строка, лишние пробелы перед знаками препинания убираются.
 */
export function renderSequenceTemplate(template: string, data: Record<string, any>): string {
  const out = String(template ?? '').replace(/\{\{\s*([^}|]+?)\s*(?:\|([^}]*))?\}\}/g, (_m, path: string, fallback?: string) => {
    let v: any = data;
    for (const part of path.split('.')) {
      if (v === null || v === undefined) break;
      v = v[part.trim()];
    }
    const s = v === null || v === undefined || typeof v === 'object' ? '' : String(v).trim();
    return s || (fallback ?? '').trim();
  });
  // «Здравствуйте, !» → «Здравствуйте!»; двойные пробелы внутри строки
  return out.replace(/[ \t]+([,.!?;:])/g, '$1').replace(/,(\s*[!?.])/g, '$1').replace(/[ \t]{2,}/g, ' ');
}
