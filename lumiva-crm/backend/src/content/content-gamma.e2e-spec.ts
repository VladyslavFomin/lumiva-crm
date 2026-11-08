/**
 * Стенд Gamma: одноразовый Postgres (GAMMA_TEST_PG) + имитация public-api.gamma.app на локальном порту.
 * Запуск: GAMMA_TEST_PG=postgres://... npx jest src/content/content-gamma.e2e-spec.ts
 */
import http from 'http';
import archiver from 'archiver';
import { PassThrough } from 'stream';
import { DataSource } from 'typeorm';
import { ContentGammaService } from './content-gamma.service';

const PG = process.env.GAMMA_TEST_PG;
const d = PG ? describe : describe.skip;

async function zipOf(files: Record<string, Buffer>): Promise<Buffer> {
  const a = archiver('zip');
  const out = new PassThrough();
  const chunks: Buffer[] = [];
  out.on('data', (c) => chunks.push(c));
  const end = new Promise((r) => out.on('end', r));
  a.pipe(out);
  for (const [n, b] of Object.entries(files)) a.append(b, { name: n });
  await a.finalize();
  await end;
  return Buffer.concat(chunks);
}

d('ContentGammaService (stand)', () => {
  let db: DataSource;
  let server: http.Server;
  const seen: any[] = [];
  let polls = 0;
  const T = '11111111-1111-4111-8111-111111111111';
  const P = '22222222-2222-4222-8222-222222222222';
  const saved: Buffer[] = [];
  let postMedia: any[] = [];

  beforeAll(async () => {
    const png = (t: string) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(t)]);
    const zip = await zipOf({ 'card-2.png': png('PNG2'), 'card-10.png': png('PNG10'), 'card-1.png': png('PNG1'), 'readme.txt': Buffer.from('x') });
    server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        seen.push({ m: req.method, u: req.url, key: req.headers['x-api-key'], body: body ? JSON.parse(body) : null });
        const json = (o: any, st = 200) => { res.statusCode = st; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(o)); };
        if (req.url === '/export.zip') { res.setHeader('content-type', 'application/zip'); return res.end(zip); }
        if (req.headers['x-api-key'] !== 'sk-gamma-goodkey123') return json({ message: 'bad key' }, 401);
        if (req.url?.startsWith('/v1.0/themes')) return json({ data: [{ id: 'th1', name: 'Stock', type: 'standard' }, { id: 'brand', name: 'Lumiva', type: 'custom' }], hasMore: false, nextCursor: null });
        if (req.url === '/v1.0/generations' && req.method === 'POST') return json({ generationId: 'gen-1' });
        if (req.url === '/v1.0/generations/gen-1') {
          polls++;
          if (polls < 2) return json({ generationId: 'gen-1', status: 'pending' });
          return json({ generationId: 'gen-1', status: 'completed', gammaUrl: 'https://gamma.app/docs/x', exportUrl: `http://127.0.0.1:${(server.address() as any).port}/export.zip`, credits: { deducted: 12, remaining: 388 } });
        }
        if (req.url === '/export.zip') { res.setHeader('content-type', 'application/zip'); return res.end(zip); }
        json({ message: 'nf' }, 404);
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    process.env.CONTENT_GAMMA_API = `http://127.0.0.1:${(server.address() as any).port}/v1.0`;
    db = new DataSource({ type: 'postgres', url: PG });
    await db.initialize();
    await db.query(`CREATE TABLE IF NOT EXISTS tenants (id uuid primary key)`);
    await db.query(`CREATE TABLE IF NOT EXISTS content_posts (id uuid primary key, tenant_id uuid)`);
    await db.query(`CREATE TABLE IF NOT EXISTS content_connections (id uuid primary key default gen_random_uuid(), tenant_id uuid not null, provider varchar not null, external_id varchar not null, name varchar, access_token text, meta jsonb not null default '{}', created_by uuid, updated_at timestamptz default now(), unique (tenant_id, provider, external_id))`);
    await db.query(`INSERT INTO tenants VALUES ($1) ON CONFLICT DO NOTHING`, [T]);
    await db.query(`INSERT INTO content_posts VALUES ($1, $2) ON CONFLICT DO NOTHING`, [P, T]);
  });
  afterAll(async () => {
    await db?.destroy();
    server?.close();
  });

  it('connects, generates, polls and puts the PNGs into the post in card order', async () => {
    const content: any = {
      registerGamma: () => undefined,
      brandGuide: async () => '### Brand\nNavy and gold, calm tone.',
      getPost: async () => ({ id: P, title: 'Скидки на SEO', text: 'Только в ноябре — аудит сайта за 0 ₺. Пишите нам!', format: 'post', media: postMedia }),
      saveImage: async (_t: string, buf: Buffer) => { saved.push(buf); return { url: `/uploads/content/${saved.length}.png`, path: '' }; },
      savePost: async (_t: string, _a: any, _id: string, patch: any) => { postMedia = patch.media; return { ...patch }; },
    };
    const svc = new ContentGammaService(db, content);
    await svc.onModuleInit();

    await expect(svc.connect(T, { userId: null }, { apiKey: 'sk-gamma-badkey999' })).rejects.toThrow(/ключ не принят/);
    const st = await svc.connect(T, { userId: null }, { apiKey: 'sk-gamma-goodkey123', name: 'Agency' });
    expect(st).toMatchObject({ connected: true, keyTail: 'y123', dimensions: '4x5' });
    const themes = await svc.themes(T);
    expect(themes[0]).toMatchObject({ id: 'brand', type: 'custom' }); // свои темы — первыми
    await svc.settings(T, { themeId: 'brand', themeName: 'Lumiva', dimensions: '1x1' });

    const job = await svc.generateForPost(T, null, P, { cards: 3, images: 'stock' });
    expect(job.status).toBe('pending');
    const req = seen.find((x) => x.u === '/v1.0/generations').body;
    expect(req).toMatchObject({ format: 'social', numCards: 3, exportAs: 'png', themeId: 'brand', cardOptions: { dimensions: '1x1' }, imageOptions: { source: 'pexels' }, textOptions: { language: 'ru' } });
    expect(req.inputText).toContain('Скидки на SEO');
    expect(req.additionalInstructions).toContain('Navy and gold');
    await expect(svc.generateForPost(T, null, P, {})).rejects.toThrow(/уже делает/);

    expect(await svc.poll()).toBe(0); // pending
    const n2 = await svc.poll();
    if (n2 !== 1) throw new Error('job: ' + JSON.stringify(await svc.jobFor(T, P)) + ' calls: ' + JSON.stringify(seen.map((x) => x.u)));
    expect(saved.map((b) => b.subarray(8).toString())).toEqual(['PNG1', 'PNG2', 'PNG10']);
    expect(postMedia.map((m: any) => m.url)).toHaveLength(3);
    const done = await svc.jobFor(T, P);
    expect(done).toMatchObject({ status: 'done', images: 3, credits: 12, gammaUrl: 'https://gamma.app/docs/x' });
  });
});
