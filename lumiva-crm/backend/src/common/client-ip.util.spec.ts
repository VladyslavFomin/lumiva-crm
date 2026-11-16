import express from 'express';
import type { AddressInfo } from 'net';
import { getClientIp } from './client-ip.util';

/** Как в main.ts: перед API ровно один доверенный прокси — наш nginx. */
async function ipFor(xff?: string): Promise<string | null> {
  const app = express();
  app.set('trust proxy', 1);
  app.get('/', (req, res) => res.json({ ip: getClientIp(req) }));
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  try {
    const { port } = srv.address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}/`, { headers: xff ? { 'x-forwarded-for': xff } : {} });
    return ((await res.json()) as { ip: string | null }).ip;
  } finally {
    srv.close();
  }
}

describe('getClientIp', () => {
  it('takes the address set by our nginx, not the client-supplied first hop', async () => {
    // клиент прислал «офисный» IP, nginx дописал реальный
    expect(await ipFor('10.6.6.6, 203.0.113.7')).toBe('203.0.113.7');
  });

  it('uses the single forwarded address', async () => {
    expect(await ipFor('203.0.113.7')).toBe('203.0.113.7');
  });

  it('falls back to the socket address without a proxy header', async () => {
    expect(await ipFor()).toBe('127.0.0.1');
  });
});
