/**
 * TypeORM на Postgres отдаёт `UPDATE/DELETE … RETURNING` как [rows, rowCount], а SELECT/INSERT — как rows.
 * `const [x] = await q('UPDATE … RETURNING id')` поэтому даёт массив строк (всегда truthy), а `for (const r of res)`
 * обходит [rows, число] — отсюда «… for undefined». Приводим ответ к массиву строк.
 */
export function pgRows<T = any>(res: unknown): T[] {
  if (Array.isArray(res) && res.length === 2 && Array.isArray(res[0]) && typeof res[1] === 'number') return res[0] as T[];
  return Array.isArray(res) ? (res as T[]) : [];
}
