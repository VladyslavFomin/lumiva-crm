#!/usr/bin/env node
/**
 * Проверяет сырой SQL против живой схемы БД через PREPARE (ничего не выполняет, каждая проверка в ROLLBACK).
 * Ловит «column/relation does not exist» — например tenant_id vs "tenantId" (в БД оба стиля, см. CLAUDE.md).
 * Запуск внутри образа API (там pg и DB_* env): node check-raw-sql.cjs /tmp/sql.json → exit 1 при ошибках.
 * Динамические запросы (с ${...}) проверяются «по возможности»: ошибкой считается только отсутствующая колонка/таблица.
 */
const { Client } = require('pg');
const list = require(process.argv[2] || '/tmp/sql.json');
(async () => {
  const c = new Client({ host: process.env.DB_HOST, port: +process.env.DB_PORT || 5432, user: process.env.DB_USER, password: process.env.DB_PASS, database: process.env.DB_NAME });
  await c.connect();
  const bad = [];
  let ok = 0;
  for (const [i, q] of list.entries()) {
    await c.query('BEGIN');
    try {
      await c.query(`PREPARE p${i} AS ${q.sql}`);
      ok++;
    } catch (e) {
      const m = e.message;
      const missing = /(column|relation) .* does not exist/.test(m) && !/relation "\s*" does not exist/.test(m);
      // в динамическом SQL часть текста подставляется в рантайме — без неё колонка может «не найтись» ложно
      const dynFalse = q.dyn && /column "[^"]+" does not exist/.test(m) && !/\bFROM\b/i.test(q.sql.split(/\bWHERE\b/i)[0]);
      if (missing && !dynFalse) bad.push(`${q.file}:${q.line}${q.dyn ? ' [dyn]' : ''} — ${m}`);
    }
    await c.query('ROLLBACK');
  }
  await c.end();
  console.log(`raw SQL: ${list.length} queries, ${ok} prepared, ${bad.length} referencing missing columns/tables`);
  if (bad.length) {
    console.log(bad.join('\n'));
    process.exit(1);
  }
})().catch((e) => {
  console.error('check-raw-sql failed:', e.message);
  process.exit(2);
});
