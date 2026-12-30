import { BadRequestException, HttpException, HttpStatus } from '@nestjs/common';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { BlockList, isIP } from 'net';

export const siteBad = (code: string, message: string) => new BadRequestException({ code, message });
export const SITE_ISO = /^\d{4}-\d{2}-\d{2}$/;
export const SITE_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
export const siteNum = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
export const siteRound = (n: number) => Math.round(n * 100) / 100;
export const siteText = (v: unknown, max: number) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, max) : '');
export const isIsoDate = (v: unknown): v is string => typeof v === 'string' && SITE_ISO.test(v) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
export const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
export const siteEmail = (v: unknown) => { const x = siteText(v, 200).toLowerCase(); return /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']{2,}$/.test(x) ? x : ''; };

export const hashSiteKey = (raw: string) => createHash('sha256').update(raw).digest('hex');

/** lhs_ + 32 случайных байта: по приставке ключ находят сканеры утечек, угадать его нельзя */
export function newSiteKey() {
  const raw = `lhs_${randomBytes(32).toString('base64url')}`;
  return { raw, keyHash: hashSiteKey(raw), prefix: raw.slice(0, 10), suffix: raw.slice(-4) };
}

/** Приводим ::ffff:1.2.3.4 к 1.2.3.4 */
export const plainIp = (ip: string | null | undefined) => String(ip || '').replace(/^::ffff:/i, '');

export function cleanIpList(list: unknown): string[] {
  const out: string[] = [];
  for (const raw of Array.isArray(list) ? list.slice(0, 20) : []) {
    const v = siteText(raw, 64);
    if (!v) continue;
    const [ip, mask] = v.split('/');
    const kind = isIP(ip);
    const max = kind === 4 ? 32 : 128;
    if (!kind || (mask !== undefined && !(/^\d{1,3}$/.test(mask) && Number(mask) >= 1 && Number(mask) <= max))) throw siteBad('HOTEL_SITE_IP', `Неверный адрес: ${v}`);
    out.push(v);
  }
  return [...new Set(out)];
}

export function ipAllowed(list: string[], ip: string): boolean {
  if (!list?.length) return true;
  const addr = plainIp(ip);
  const kind = isIP(addr);
  if (!kind) return false;
  const bl = new BlockList();
  for (const x of list) {
    const [net, mask] = x.split('/');
    const type = isIP(net) === 6 ? 'ipv6' : 'ipv4';
    if (mask) bl.addSubnet(net, Number(mask), type);
    else bl.addAddress(net, type);
  }
  return bl.check(addr, kind === 6 ? 'ipv6' : 'ipv4');
}

// ─── сессия гостя на сайте ───

function sessionSecret(): Buffer {
  const base = process.env.SECRETS_ENCRYPTION_KEY || process.env.JWT_SECRET || '';
  if (!base) throw new Error('No key configured (SECRETS_ENCRYPTION_KEY / JWT_SECRET)');
  return createHash('sha256').update(`hotel-site-session:${base}`).digest();
}

/** booking — вошли по коду брони и фамилии (видна только эта бронь); club — по коду из письма (весь профиль) */
export interface HotelSiteSession {
  kind: 'booking' | 'club';
  hotelId: string;
  /** бронь или профиль гостя */
  sub: string;
  exp: number;
}

export function signSiteSession(s: Omit<HotelSiteSession, 'exp'>, hours: number): string {
  const body = Buffer.from(JSON.stringify({ ...s, exp: Date.now() + hours * 3600_000 })).toString('base64url');
  return `${body}.${createHmac('sha256', sessionSecret()).update(body).digest('base64url')}`;
}

export function readSiteSession(token: unknown, hotelId: string): HotelSiteSession | null {
  const [body, sig] = String(token || '').split('.');
  if (!body || !sig) return null;
  const want = createHmac('sha256', sessionSecret()).update(body).digest();
  const got = Buffer.from(sig, 'base64url');
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const s = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as HotelSiteSession;
    return s.exp > Date.now() && s.hotelId === hotelId ? s : null;
  } catch {
    return null;
  }
}

// ─── лимиты ───

/** Счётчик событий в скользящем окне (один процесс API). Ограничивает ущерб, если ключ сайта украли, и перебор кодов брони. */
export class HotelSiteLimiter {
  private readonly hits = new Map<string, number[]>();

  count(key: string, windowMs: number): number {
    const from = Date.now() - windowMs;
    const list = (this.hits.get(key) || []).filter((t) => t > from);
    if (list.length) this.hits.set(key, list);
    else this.hits.delete(key);
    return list.length;
  }

  hit(key: string) {
    if (this.hits.size > 20_000) this.hits.clear();
    this.hits.set(key, [...(this.hits.get(key) || []), Date.now()]);
  }

  /** Записать событие или отказать, если окно уже заполнено */
  take(key: string, limit: number, windowMs: number) {
    if (this.count(key, windowMs) >= limit) throw new HttpException({ code: 'HOTEL_SITE_LIMIT', message: 'Слишком много запросов — попробуйте позже' }, HttpStatus.TOO_MANY_REQUESTS);
    this.hit(key);
  }
}

// ─── фамилия ───

const FOLD: Record<string, string> = { ё: 'е', ı: 'i', ß: 'ss', ø: 'o', ł: 'l', đ: 'd', æ: 'ae' };
export const nameParts = (v: string | null | undefined) =>
  String(v || '')
    .toLowerCase()
    .normalize('NFD')
    // й после разложения — «и» + знак: возвращаем, остальные знаки (ü, ş, é) снимаем
    .replace(/и\u0306/g, 'й')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[ёıßøłđæ]/g, (c) => FOLD[c])
    .split(/[^\p{L}]+/u)
    .filter((x) => x.length > 1);

/** Фамилия из формы есть в имени брони (в любом порядке: «Анна Петрова» и «PETROVA ANNA») */
export function surnameMatches(guestName: string | null | undefined, surname: string): boolean {
  const have = nameParts(guestName);
  const want = nameParts(surname);
  return want.length > 0 && want.every((w) => have.includes(w));
}

const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
/** 7 знаков без похожих (0/O, 1/I): 34 млрд вариантов — подобрать код брони перебором нельзя */
export const newBookingCode = (prefix: string) => `${prefix}-${Array.from(randomBytes(7), (b) => CODE_ALPHABET[b % 32]).join('')}`;
