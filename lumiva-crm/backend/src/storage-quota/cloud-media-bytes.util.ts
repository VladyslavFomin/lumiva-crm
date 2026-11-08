/** Байты Медиа в облаке (B2) — их нет на диске, размер берём из media_files. Любой репозиторий с .query подходит. */
export async function cloudMediaBytes(repo: { query: (sql: string, params?: unknown[]) => Promise<any> }, tenantId: string): Promise<number> {
  const rows: Array<{ s: string | null }> = await repo
    .query(`SELECT COALESCE(SUM("sizeBytes"), 0)::text AS s FROM media_files WHERE "tenantId" = $1 AND "storageBackend" = 's3'`, [tenantId])
    .catch(() => [{ s: '0' }]);
  return Number(rows?.[0]?.s) || 0;
}
