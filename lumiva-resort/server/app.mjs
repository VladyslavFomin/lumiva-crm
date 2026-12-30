import http from 'node:http';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

/**
 * Сервер сайта отеля. Браузер говорит только с ним, ключ CRM живёт здесь и наружу не уходит:
 *  — в CRM пропускаются только запросы из списка ROUTES;
 *  — вход гостя хранится в httpOnly-куке, скрипты страницы его не видят;
 *  — изменения принимаются только со страниц этого же сайта, с лимитом на посетителя.
 */
const MIN = 60_000;
const ID = '[0-9a-f-]{36}';
/** [метод, путь на сайте, какой вход нужен, лимит: группа/штук/за сколько, кэш] */
export const ROUTES = [
  ['GET', /^content$/, null, ['read', 240, MIN], MIN],
  ['GET', /^calendar$/, null, ['read', 240, MIN], 30_000],
  ['GET', /^offers$/, null, ['read', 240, MIN]],
  ['GET', /^slots$/, null, ['read', 240, MIN]],
  ['POST', /^bookings$/, null, ['book', 10, 60 * MIN]],
  ['POST', /^requests$/, 'booking', ['request', 30, 60 * MIN]],
  ['POST', /^guest\/lookup$/, null, ['lookup', 15, 15 * MIN]],
  ['GET', /^guest\/booking$/, 'booking', ['read', 240, MIN]],
  ['POST', /^guest\/extras$/, 'booking', ['write', 60, 15 * MIN]],
  ['DELETE', new RegExp(`^guest/extras/${ID}$`), 'booking', ['write', 60, 15 * MIN]],
  ['POST', /^guest\/checkin$/, 'booking', ['write', 60, 15 * MIN]],
  ['POST', /^guest\/pay$/, 'booking', ['write', 60, 15 * MIN]],
  ['POST', /^guest\/cancel$/, 'booking', ['write', 60, 15 * MIN]],
  ['POST', new RegExp(`^guest/requests/${ID}/cancel$`), 'booking', ['write', 60, 15 * MIN]],
  ['POST', /^club\/code$/, null, ['code', 6, 15 * MIN]],
  ['POST', /^club\/verify$/, null, ['verify', 20, 15 * MIN]],
  ['GET', /^club\/me$/, 'club', ['read', 240, MIN]],
  ['PATCH', /^club\/me$/, 'club', ['write', 60, 15 * MIN]],
  ['POST', new RegExp(`^club/bookings/${ID}/open$`), 'club', ['write', 60, 15 * MIN]],
];
const COOKIE = { booking: 'lh_booking', club: 'lh_club' };
const COOKIE_AGE = { booking: 24 * 3600, club: 14 * 24 * 3600 };
const BODY_MAX = 64 * 1024;
const MEDIA = /^\/media\/([\w-]+\/)*[\w-]+\.(jpe?g|png|webp|avif|gif)$/i;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.json': 'application/json' };
const SECURITY = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  'content-security-policy': "default-src 'self'; img-src 'self' https: data:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
};

/** Счётчик по посетителю; память ограничена */
class Limiter {
  hits = new Map();
  ok(key, max, ms) {
    const now = Date.now();
    if (this.hits.size > 20_000) for (const [k, v] of this.hits) if (v.until < now) this.hits.delete(k);
    if (this.hits.size > 50_000) this.hits.clear();
    const h = this.hits.get(key);
    if (!h || h.until < now) { this.hits.set(key, { n: 1, until: now + ms }); return true; }
    h.n += 1;
    return h.n <= max;
  }
}
class HttpError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
const cookies = (req) => Object.fromEntries(String(req.headers.cookie || '').split(';').map((c) => c.trim().split('=')).filter((p) => p.length >= 2).map(([k, ...v]) => [k, v.join('=')]));

export function createSite({ apiUrl, key, dist, trustProxy = true, log = console }) {
  const api = new URL(apiUrl.replace(/\/+$/, '') + '/');
  const limiter = new Limiter();
  const cache = new Map();
  /** Фото из CRM → адрес на этом сайте: адрес CRM посетителям не показываем */
  const uploads = new RegExp(`(?:https?://[^"/\\\\]+)?${api.pathname.replace(/\/$/, '')}/uploads/hotels/`, 'g');

  const visitorOf = (req) => (trustProxy && String(req.headers['x-real-ip'] || '').trim()) || req.socket.remoteAddress || '-';
  const secure = (req) => !!req.socket.encrypted || (trustProxy && req.headers['x-forwarded-proto'] === 'https');
  const setCookie = (req, kind, value) => `${COOKIE[kind]}=${value}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${value ? COOKIE_AGE[kind] : 0}${secure(req) ? '; Secure' : ''}`;
  const json = (res, status, body, headers = {}) => {
    res.writeHead(status, { ...SECURITY, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
    res.end(typeof body === 'string' ? body : JSON.stringify(body));
  };

  /** Изменения — только со страниц этого сайта (защита от чужих форм) */
  function sameSite(req) {
    const fetchSite = req.headers['sec-fetch-site'];
    if (fetchSite && fetchSite !== 'same-origin') return false;
    const origin = req.headers.origin;
    if (!origin) return !!fetchSite;
    try { return new URL(origin).host === req.headers.host; } catch { return false; }
  }
  async function readBody(req) {
    if (!String(req.headers['content-type'] || '').startsWith('application/json')) throw new HttpError(415, 'SITE_JSON', 'Ожидается JSON');
    const parts = [];
    let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size > BODY_MAX) throw new HttpError(413, 'SITE_BODY', 'Слишком длинный запрос');
      parts.push(c);
    }
    const text = Buffer.concat(parts).toString('utf8') || '{}';
    try { JSON.parse(text); } catch { throw new HttpError(400, 'SITE_JSON', 'Ожидается JSON'); }
    return text;
  }

  async function crm(method, target, { body, session, visitor }) {
    let r;
    try {
      r = await fetch(new URL(`hotel-site/${target}`, api), {
        method, body, redirect: 'error', signal: AbortSignal.timeout(20_000),
        headers: { 'x-site-key': key, 'x-site-visitor': visitor, ...(body ? { 'content-type': 'application/json' } : {}), ...(session ? { 'x-guest-session': session } : {}) },
      });
    } catch (e) {
      log.error('CRM не отвечает:', e.message);
      throw new HttpError(502, 'SITE_CRM', 'Система отеля сейчас не отвечает. Попробуйте через минуту или позвоните нам.');
    }
    const text = (await r.text()).replace(uploads, '/media/');
    let data = null;
    try { data = JSON.parse(text); } catch { /* не JSON — ниже */ }
    if (!r.ok) {
      const code = data?.code || 'SITE_CRM';
      // беда с ключом или подпиской — дело отеля: подробности в журнал, гостю — общий текст
      if (r.status >= 500 || /^(HOTEL_SITE_KEY|TENANT_INACTIVE)/.test(code)) {
        log.error(`CRM: ${r.status} ${code} ${data?.message || ''} (${method} ${target.split('?')[0]})`);
        throw new HttpError(503, 'SITE_CRM', 'Сервис временно недоступен. Попробуйте позже или позвоните нам.');
      }
      const message = Array.isArray(data?.message) ? data.message.join('. ') : data?.message;
      throw new HttpError(r.status, code, message || 'Не получилось');
    }
    return data;
  }

  async function apiRoute(req, res, url) {
    const target = url.pathname.slice(5);
    const visitor = visitorOf(req);
    const write = req.method !== 'GET';
    if (write && !sameSite(req)) throw new HttpError(403, 'SITE_ORIGIN', 'Запрос не с этого сайта');
    if (target === 'logout' && req.method === 'POST') {
      return json(res, 200, { ok: true }, { 'set-cookie': [setCookie(req, 'booking', ''), setCookie(req, 'club', '')] });
    }
    const route = ROUTES.find(([m, re]) => m === req.method && re.test(target));
    if (!route) throw new HttpError(404, 'SITE_PATH', 'Нет такого адреса');
    const [, , need, [group, max, ms], ttl] = route;
    if (!limiter.ok(`${group}:${visitor}`, max, ms)) throw new HttpError(429, 'SITE_LIMIT', 'Слишком много запросов. Попробуйте чуть позже.');

    const jar = cookies(req);
    const query = url.search.length > 500 ? '' : url.search;
    if (ttl) {
      const k = target + query;
      const hit = cache.get(k);
      if (hit && hit.until > Date.now()) return json(res, 200, hit.body);
      try {
        const body = JSON.stringify(await crm('GET', k, { visitor }));
        if (cache.size > 500) cache.clear();
        cache.set(k, { body, until: Date.now() + ttl });
        return json(res, 200, body);
      } catch (e) {
        // CRM недоступна — показываем последнее известное содержание, а не пустую страницу
        if (hit && e.status >= 500 && target === 'content') return json(res, 200, hit.body);
        throw e;
      }
    }
    const body = write && req.method !== 'DELETE' ? await readBody(req) : undefined;
    const data = await crm(req.method, target + query, { body, session: need ? jar[COOKIE[need]] : undefined, visitor });
    // сессию гостя прячем в куку: в ответ браузеру она не попадает
    const { session, ...rest } = data && typeof data === 'object' && !Array.isArray(data) ? data : { rest: data };
    const kind = target === 'club/verify' ? 'club' : 'booking';
    return json(res, 200, session ? rest : data, session ? { 'set-cookie': setCookie(req, kind, session) } : {});
  }

  async function media(res, pathname) {
    // служебные фото (поломки, находки) лежат рядом, но сайту не нужны
    if (!MEDIA.test(pathname) || /\/housekeeping\//i.test(pathname)) throw new HttpError(404, 'SITE_PATH', 'Нет файла');
    const r = await fetch(new URL(`uploads/hotels/${pathname.slice(7)}`, api), { redirect: 'error', signal: AbortSignal.timeout(20_000) }).catch(() => null);
    if (!r?.ok || !String(r.headers.get('content-type')).startsWith('image/')) throw new HttpError(404, 'SITE_PATH', 'Нет файла');
    res.writeHead(200, { ...SECURITY, 'content-type': r.headers.get('content-type'), 'cache-control': 'public, max-age=604800' });
    for await (const chunk of r.body) if (!res.write(chunk)) await new Promise((ok) => { res.once('drain', ok); res.once('close', ok); });
    res.end();
  }

  async function files(req, res, pathname) {
    const file = path.join(dist, path.normalize(pathname));
    const inside = file.startsWith(dist + path.sep);
    const st = inside && !path.basename(file).startsWith('.') ? await stat(file).catch(() => null) : null;
    if (st?.isFile()) {
      res.writeHead(200, { ...SECURITY, 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'content-length': st.size, 'cache-control': pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' });
      return req.method === 'HEAD' ? res.end() : createReadStream(file).pipe(res);
    }
    if (path.extname(pathname) || path.basename(file).startsWith('.')) throw new HttpError(404, 'SITE_PATH', 'Нет файла');
    const html = await readFile(path.join(dist, 'index.html')).catch(() => null);
    if (!html) throw new HttpError(503, 'SITE_BUILD', 'Сайт не собран: npm run build');
    res.writeHead(200, { ...SECURITY, 'content-type': TYPES['.html'], 'cache-control': 'no-cache' });
    return res.end(req.method === 'HEAD' ? undefined : html);
  }

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://site');
      const pathname = decodeURIComponent(url.pathname);
      if (pathname.startsWith('/api/')) return await apiRoute(req, res, url);
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'SITE_METHOD', 'Метод не поддерживается');
      if (pathname.startsWith('/media/')) return await media(res, pathname);
      return await files(req, res, pathname);
    } catch (e) {
      if (!(e instanceof HttpError) && !(e instanceof URIError)) log.error(e);
      if (res.headersSent) return res.destroy();
      return json(res, e.status || (e instanceof URIError ? 400 : 500), { code: e.code || 'SITE_ERROR', message: e.status ? e.message : 'Что-то пошло не так' });
    }
  });
}
