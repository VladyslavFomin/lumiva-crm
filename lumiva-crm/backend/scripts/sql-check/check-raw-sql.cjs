#!/usr/bin/env node
/**
 * Проверяет сырой SQL против живой схемы БД через PREPARE (ничего не выполняет, каждая проверка в ROLLBACK).
 * Ловит «column/relation does not exist» — например tenant_id vs "tenantId" (в БД оба стиля, см. CLAUDE.md).
 * Запуск внутри образа API (там pg и DB_* env): node check-raw-sql.cjs /tmp/sql.json → exit 1 при ошибках.
 * Динамические запросы (с ${...}) проверяются «по возможности»: ошибкой считается только отсутствующая колонка/таблица.
 * Статические — ещё и синтаксис (42601): так 2026-11-23 нашлись псевдонимы `at` без AS (зарезервированное слово) — 500 на /content/comments.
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
      // DDL (CREATE/ALTER/DO…) через PREPARE не проверить — только SELECT/INSERT/UPDATE/DELETE/WITH
      const syntax = !q.dyn && e.code === '42601' && /^\s*(SELECT|INSERT|UPDATE|DELETE|WITH)\b/i.test(q.sql);
      if ((missing && !dynFalse) || syntax) bad.push(`${q.file}:${q.line}${q.dyn ? ' [dyn]' : ''} — ${m}`);
    }
    await c.query('ROLLBACK');
  }
  await c.end();
  console.log(`raw SQL: ${list.length} queries, ${ok} prepared, ${bad.length} broken (missing columns/tables or syntax)`);
  if (bad.length) {
    console.log(bad.join('\n'));
    process.exit(1);
  }
})().catch((e) => {
  console.error('check-raw-sql failed:', e.message);
  process.exit(2);
});
