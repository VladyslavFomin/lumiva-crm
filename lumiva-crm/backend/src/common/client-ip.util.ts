import type { Request } from 'express';

/**
 * IP клиента за нашим nginx.
 *
 * Берём `req.ip`: при `trust proxy = 1` (main.ts) Express отдаёт ПОСЛЕДНИЙ адрес из X-Forwarded-For —
 * тот, что выставил наш nginx ($remote_addr после real_ip от Cloudflare). Первый адрес цепочки
 * присылает сам клиент, ему верить нельзя: раньше так обходился вход «только с офисных IP».
 */
export function getClientIp(req: Request): string | null {
  const ip = req.ip || req.socket?.remoteAddress || null;
  if (!ip) return null;
  // ::ffff:1.2.3.4 → 1.2.3.4, чтобы совпадало с IPv4-записями белого списка
  return ip.startsWith('::ffff:') ? ip.slice(7) : ip;
}
