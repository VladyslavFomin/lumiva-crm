import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { createSite } from './app.mjs';

const KEY = 'lhs_test_secret';
const ID = '11111111-1111-4111-8111-111111111111';
let crm, site, base, crmReply;
const seen = [];
const listen = (s) => new Promise((ok) => { s.listen(0, '127.0.0.1', () => ok(`http://127.0.0.1:${s.address().port}`)); });
const call = (p, o = {}) => fetch(base + p, { ...o, headers: { ...(o.method && o.method !== 'GET' ? { origin: base, 'content-type': 'application/json' } : {}), ...o.headers }, body: o.body === undefined ? undefined : typeof o.body === 'string' ? o.body : JSON.stringify(o.body) });

before(async () => {
  crm = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    seen.push({ method: req.method, url: req.url, headers: req.headers, body });
    const [status, data, type = 'application/json'] = crmReply?.(req) || [200, { ok: true }];
    res.writeHead(status, { 'content-type': type });
    res.end(type === 'application/json' ? JSON.stringify(data) : data);
  });
  const crmUrl = await listen(crm);
  const dir = await mkdtemp(path.join(os.tmpdir(), 'site-'));
  await mkdir(path.join(dir, 'dist'));
  await writeFile(path.join(dir, 'dist', 'index.html'), '<!doctype html><title>Отель</title>');
  await writeFile(path.join(dir, '.env'), `LUMIVA_SITE_KEY=${KEY}`);
  site = createSite({ apiUrl: `${crmUrl}/v1`, key: KEY, dist: path.join(dir, 'dist'), log: { error() {} } });
  base = await listen(site);
});
after(() => { crm.close(); site.close(); });

test('ключ уходит только в CRM и не попадает в ответ', async () => {
  crmReply = () => [200, { hotel: { name: 'Отель' } }];
  const r = await call('/api/content');
  const text = await r.text();
  assert.equal(r.status, 200);
  assert.equal(seen.at(-1).headers['x-site-key'], KEY);
  assert.equal(seen.at(-1).url, '/v1/hotel-site/content');
  assert.ok(!(text + JSON.stringify([...r.headers])).includes(KEY));
});

test('ошибка ключа не раскрывается гостю', async () => {
  crmReply = () => [401, { code: 'HOTEL_SITE_KEY_INVALID', message: `bad ${KEY}` }];
  const r = await call('/api/offers?checkIn=2030-01-01');
  assert.equal(r.status, 503);
  assert.ok(!(await r.text()).includes('KEY'));
});

test('адреса вне списка закрыты и в CRM не уходят', async () => {
  const n = seen.length;
  for (const [m, p] of [['GET', '/api/../auth/me'], ['GET', '/api/%2e%2e/hotels'], ['GET', '/api/admin'], ['DELETE', '/api/bookings'], ['POST', '/api/guest/extras/1/../../x'], ['GET', '/api/content/../../users']]) {
    const r = await call(p, { method: m });
    assert.ok(r.status >= 400 || (r.headers.get('content-type') || '').startsWith('text/html'), `${m} ${p}: ${r.status}`);
  }
  assert.equal(seen.length, n);
});

test('чужой сайт и форма не могут отправить запрос', async () => {
  const n = seen.length;
  const send = (headers) => fetch(`${base}/api/requests`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: '{}' });
  assert.equal((await send({ origin: 'https://evil.example' })).status, 403);
  assert.equal((await send({ origin: 'null' })).status, 403);
  assert.equal((await send({})).status, 403);
  assert.equal((await send({ origin: base, 'content-type': 'text/plain' })).status, 415);
  assert.equal((await call('/api/requests', { method: 'POST', body: '{' })).status, 400);
  assert.equal((await call('/api/requests', { method: 'POST', body: JSON.stringify({ a: 'x'.repeat(70_000) }) })).status, 413);
  assert.equal(seen.length, n);
});

test('сессия гостя живёт в httpOnly-куке и не видна странице', async () => {
  crmReply = () => [200, { session: 'guest-token', booking: { code: 'LMV-1' } }];
  const r = await call('/api/guest/lookup', { method: 'POST', body: { code: 'LMV-1', lastName: 'Иванов' }, headers: { 'x-forwarded-proto': 'https' } });
  const cookie = r.headers.get('set-cookie');
  assert.deepEqual(await r.json(), { booking: { code: 'LMV-1' } });
  for (const x of ['lh_booking=guest-token', 'HttpOnly', 'SameSite=Strict', 'Secure', 'Path=/api']) assert.ok(cookie.includes(x), x);
  crmReply = null;
  await call('/api/guest/booking', { headers: { cookie: 'lh_booking=guest-token; lh_club=club-token' } });
  assert.equal(seen.at(-1).headers['x-guest-session'], 'guest-token');
  await call('/api/club/me', { headers: { cookie: 'lh_booking=guest-token; lh_club=club-token' } });
  assert.equal(seen.at(-1).headers['x-guest-session'], 'club-token');
  await call('/api/offers', { headers: { cookie: 'lh_booking=guest-token' } });
  assert.equal(seen.at(-1).headers['x-guest-session'], undefined);
  const out = await call('/api/logout', { method: 'POST' });
  assert.ok(out.headers.getSetCookie().every((c) => c.includes('Max-Age=0')) && out.headers.getSetCookie().length === 2);
});

test('подбор номера брони упирается в лимит посетителя', async () => {
  crmReply = () => [401, { code: 'HOTEL_SITE_LOOKUP', message: 'Не нашли' }];
  const go = (ip) => call('/api/guest/lookup', { method: 'POST', body: {}, headers: { 'x-real-ip': ip } });
  const codes = [];
  for (let i = 0; i < 17; i++) codes.push((await go('203.0.113.5')).status);
  assert.deepEqual([codes[0], codes[14], codes[15], codes[16]], [401, 401, 429, 429]);
  assert.equal((await go('203.0.113.6')).status, 401);
});

test('фото: адрес CRM скрыт, отдаются только картинки отелей', async () => {
  crmReply = () => [200, { url: 'https://crm.example/v1/uploads/hotels/a/b.jpg', rel: '/v1/uploads/hotels/a/c.png' }];
  assert.deepEqual(await (await call('/api/slots?itemId=x')).json(), { url: '/media/a/b.jpg', rel: '/media/a/c.png' });
  crmReply = () => [200, 'img', 'image/jpeg'];
  assert.equal((await call('/media/a/b.jpg')).status, 200);
  assert.equal(seen.at(-1).url, '/v1/uploads/hotels/a/b.jpg');
  assert.equal(seen.at(-1).headers['x-site-key'], undefined);
  const n = seen.length;
  for (const p of ['/media/a/b.pdf', '/media/%2e%2e/contracts/x.jpg', '/media/a/b.svg', '/media/a/housekeeping/2030-01/x.jpg']) assert.equal((await call(p)).status, 404);
  assert.equal(seen.length, n);
  crmReply = () => [200, '<script>', 'text/html'];
  assert.equal((await call('/media/a/d.jpg')).status, 404);
});

test('файлы сервера недоступны, страницы сайта открываются', async () => {
  for (const p of ['/.env', '/%2e%2e/.env', '/..%2f.env', '/x.map']) {
    const r = await call(p), t = await r.text();
    assert.equal(r.status, 404, p);
    assert.ok(!t.includes(KEY));
  }
  const r = await call('/room/' + ID);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
});

test('CRM недоступна: понятная ошибка вместо зависания', async () => {
  const s = createSite({ apiUrl: 'http://127.0.0.1:1/v1', key: KEY, dist: '/nope', log: { error() {} } });
  const u = await listen(s);
  assert.equal((await fetch(`${u}/api/content`)).status, 502);
  s.close();
});
