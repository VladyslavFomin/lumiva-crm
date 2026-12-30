/** Списки в текстах сайта правятся строками «колонка | колонка» — по одной записи на строку */
export type Row = Record<string, string>;
export const rowsToText = (v: unknown, cols: string[]) =>
  (Array.isArray(v) ? v : []).map((r) => (typeof r === 'string' ? r : cols.map((c) => String((r as Row)?.[c] ?? '')).join(' | ').replace(/( \| )+$/, ''))).join('\n');
export const textToRows = (s: string, cols: string[]): Row[] =>
  s.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
    const p = l.split('|').map((x) => x.trim());
    // последняя колонка забирает остаток строки — «|» в тексте не теряется
    return Object.fromEntries(cols.map((c, i) => [c, i === cols.length - 1 ? p.slice(i).join(' | ') : p[i] || '']));
  });
export const textToList = (s: string) => s.split('\n').map((l) => l.trim()).filter(Boolean);
/** «Название: пункт; пункт» → { title, items } */
export const groupsToText = (v: unknown) => (Array.isArray(v) ? v : []).map((g: { title?: string; items?: string[] }) => `${g.title || ''}: ${(g.items || []).join('; ')}`).join('\n');
export const textToGroups = (s: string) =>
  textToList(s).map((l) => {
    const i = l.indexOf(':');
    return { title: i < 0 ? l : l.slice(0, i).trim(), items: i < 0 ? [] : l.slice(i + 1).split(';').map((x) => x.trim()).filter(Boolean) };
  });
