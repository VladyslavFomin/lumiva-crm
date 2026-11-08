#!/usr/bin/env node
/*
 * Медиа → облако (Backblaze B2, S3-совместимое). Запуск внутри контейнера api:
 *   docker exec -w /app lumiva_crm_api node scripts/media-cloud.cjs check
 *   docker exec -w /app lumiva_crm_api node scripts/media-cloud.cjs cors https://crm.lumiva.agency
 *   docker exec -w /app lumiva_crm_api node scripts/media-cloud.cjs migrate [--batch 50] [--limit 0] [--dry]
 *
 * check   — ключ видит bucket: тестовый объект записать → прочитать → удалить.
 * cors    — правило CORS bucket для просмотра PDF-журнала и видео из браузера (GET/HEAD + Range).
 * migrate — каждый файл Медиа с диска: залить (файл + превью) → сверить размер → storageBackend='s3' → удалить с диска.
 *           Идемпотентно: уже перенесённые пропускаются, сбой одного файла не останавливает остальные (файл остаётся
 *           на диске и продолжает работать). Пишет итог в конце.
 *
 * Не поднимает приложение Nest (кроны, боты) — только pg + S3. Переменные: DB_*, UPLOADS_ROOT, MEDIA_S3_*.
 */
const { createReadStream } = require('fs');
const { stat, unlink } = require('fs/promises');
const { join } = require('path');
const { Client } = require('pg');
const { S3Client, PutObjectCommand, HeadObjectCommand, DeleteObjectCommand, GetObjectCommand, PutBucketCorsCommand, GetBucketCorsCommand } = require('@aws-sdk/client-s3');
const { Upload } = require('@aws-sdk/lib-storage');

const env = process.env;
const need = ['MEDIA_S3_ENDPOINT', 'MEDIA_S3_BUCKET', 'MEDIA_S3_KEY_ID', 'MEDIA_S3_SECRET'].filter((k) => !env[k]);
if (need.length) {
  console.error(`Не заданы: ${need.join(', ')}`);
  process.exit(2);
}
const Bucket = env.MEDIA_S3_BUCKET;
const s3 = new S3Client({
  endpoint: env.MEDIA_S3_ENDPOINT,
  region: env.MEDIA_S3_REGION || 'us-east-1',
  credentials: { accessKeyId: env.MEDIA_S3_KEY_ID, secretAccessKey: env.MEDIA_S3_SECRET },
  forcePathStyle: env.MEDIA_S3_PATH_STYLE === '1',
  requestChecksumCalculation: 'WHEN_REQUIRED',
  responseChecksumValidation: 'WHEN_REQUIRED',
  maxAttempts: 4,
});
const uploadsRoot = (() => {
  const e = (env.UPLOADS_ROOT || '').trim().replace(/[/\\]+$/, '');
  if (e) return e === '/app' ? '/app/uploads' : e;
  return join(process.cwd(), 'uploads');
})();
const abs = (rel) => join(uploadsRoot, rel.replace(/^\/+/, ''));
const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : def;
};
const flag = (name) => process.argv.includes(`--${name}`);

async function head(Key) {
  try {
    const r = await s3.send(new HeadObjectCommand({ Bucket, Key }));
    return Number(r.ContentLength || 0);
  } catch (e) {
    if (e?.name === 'NotFound' || e?.$metadata?.httpStatusCode === 404) return null;
    throw e;
  }
}

async function put(Key, file, ContentType) {
  const size = (await stat(file)).size;
  await new Upload({ client: s3, params: { Bucket, Key, Body: createReadStream(file), ContentType, ContentLength: size }, partSize: 16 * 1024 * 1024, queueSize: 3 }).done();
  const got = await head(Key);
  if (got !== size) throw new Error(`размер в облаке ${got}, на диске ${size}`);
  return size;
}

async function check() {
  const Key = `media/.healthcheck/${Date.now()}.txt`;
  const body = `lumiva ${new Date().toISOString()}`;
  await s3.send(new PutObjectCommand({ Bucket, Key, Body: body, ContentType: 'text/plain', ContentLength: Buffer.byteLength(body) }));
  const r = await s3.send(new GetObjectCommand({ Bucket, Key }));
  const text = await r.Body.transformToString();
  await s3.send(new DeleteObjectCommand({ Bucket, Key }));
  if (text !== body) throw new Error('прочитано не то, что записано');
  console.log(`OK: bucket ${Bucket} — запись, чтение и удаление работают`);
  try {
    const c = await s3.send(new GetBucketCorsCommand({ Bucket }));
    console.log('CORS:', JSON.stringify(c.CORSRules || []));
  } catch (e) {
    console.log(`CORS не задан или не читается через S3 API (${e?.name || e?.message}) — выполните «cors» или задайте в кабинете B2`);
  }
}

async function cors(origins) {
  if (!origins.length) throw new Error('Укажите домены, например https://crm.lumiva.agency');
  await s3.send(new PutBucketCorsCommand({
    Bucket,
    CORSConfiguration: {
      CORSRules: [{
        AllowedOrigins: origins,
        AllowedMethods: ['GET', 'HEAD'],
        AllowedHeaders: ['range', 'if-range', 'if-none-match', 'if-modified-since'],
        ExposeHeaders: ['Accept-Ranges', 'Content-Range', 'Content-Length', 'Content-Encoding', 'ETag'],
        MaxAgeSeconds: 3600,
      }],
    },
  }));
  console.log(`CORS для ${origins.join(', ')} задан`);
}

async function migrate() {
  const batch = Math.max(1, Number(arg('batch', 50)) || 50);
  const limit = Math.max(0, Number(arg('limit', 0)) || 0);
  const dry = flag('dry');
  const db = new Client({ host: env.DB_HOST, port: Number(env.DB_PORT || 5432), user: env.DB_USER, password: env.DB_PASS || env.DB_PASSWORD, database: env.DB_NAME });
  await db.connect();
  const total = await db.query(`SELECT count(*)::int AS n, COALESCE(sum("sizeBytes"),0)::bigint AS b FROM media_files WHERE "storageBackend" = 'local'`);
  console.log(`На диске: ${total.rows[0].n} файлов, ${(Number(total.rows[0].b) / 1024 ** 3).toFixed(2)} ГБ${dry ? ' (проверка, без переноса)' : ''}`);
  let moved = 0, bytes = 0, failed = 0, missing = 0, lastId = '00000000-0000-0000-0000-000000000000';
  const started = Date.now();
  for (;;) {
    const { rows } = await db.query(
      `SELECT id, "storagePath", "thumbPath", mime FROM media_files WHERE "storageBackend" = 'local' AND id > $1 ORDER BY id LIMIT $2`,
      [lastId, batch],
    );
    if (!rows.length) break;
    for (const f of rows) {
      lastId = f.id;
      if (limit && moved + failed >= limit) break;
      const file = abs(f.storagePath);
      const st = await stat(file).catch(() => null);
      if (!st) {
        missing++;
        console.log(`нет на диске: ${f.storagePath} (${f.id}) — пропущен`);
        continue;
      }
      if (dry) {
        moved++;
        bytes += st.size;
        continue;
      }
      try {
        await put(f.storagePath, file, f.mime || 'application/octet-stream');
        let thumb = f.thumbPath;
        if (thumb) {
          const t = abs(thumb);
          if (await stat(t).catch(() => null)) await put(thumb, t, 'image/jpeg');
          else thumb = null;
        }
        await db.query(`UPDATE media_files SET "storageBackend" = 's3', "thumbPath" = $2 WHERE id = $1`, [f.id, thumb]);
        await unlink(file).catch(() => undefined);
        if (thumb) await unlink(abs(thumb)).catch(() => undefined);
        moved++;
        bytes += st.size;
        if (moved % 20 === 0) console.log(`перенесено ${moved}, ${(bytes / 1024 ** 2).toFixed(0)} МБ…`);
      } catch (e) {
        failed++;
        console.log(`ошибка ${f.storagePath} (${f.id}): ${e?.message || e} — файл остался на диске`);
      }
    }
    if (limit && moved + failed >= limit) break;
  }
  await db.end();
  console.log(`Итог: ${dry ? 'можно перенести' : 'перенесено'} ${moved} (${(bytes / 1024 ** 3).toFixed(2)} ГБ), ошибок ${failed}, нет на диске ${missing}, ${Math.round((Date.now() - started) / 1000)} с`);
  if (failed) process.exitCode = 1;
}

(async () => {
  const cmd = process.argv[2];
  if (cmd === 'check') return check();
  if (cmd === 'cors') return cors(process.argv.slice(3).filter((x) => /^https?:\/\//.test(x)));
  if (cmd === 'migrate') return migrate();
  console.log('Команды: check | cors <https://домен> … | migrate [--batch 50] [--limit N] [--dry]');
})().catch((e) => {
  console.error(e?.message || e);
  process.exit(1);
});
