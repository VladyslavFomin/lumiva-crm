import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import axios, { AxiosError } from 'axios';
import { ContentService, pgRows, type ContentActor } from './content.service';
import type { MediaItem } from './content-adapters';
import { extractZip } from './zip-extract.util';

const API = () => (process.env.CONTENT_GAMMA_API || 'https://public-api.gamma.app/v1.0').replace(/\/$/, '');
export const GAMMA_DIMENSIONS = ['4x5', '1x1', '9x16'] as const;
export type GammaDimensions = (typeof GAMMA_DIMENSIONS)[number];
export type GammaImages = 'ai' | 'stock' | 'none';
export type GammaRequest = { dimensions?: string; cards?: number; images?: string; themeId?: string | null; prompt?: string | null };

const SYSTEM_ACTOR: ContentActor = { userId: null, name: 'Gamma', role: 'owner' };
/** Генерация дольше — считаем зависшей (Gamma: обычно 1–3 мин, агентные — до 20). */
const JOB_TIMEOUT_MIN = 45;

/**
 * Экспорт PNG у Gamma: несколько карточек — zip (по PNG на карточку), одна карточка — сам PNG
 * (по документации всегда zip, но на деле одиночная картинка приходит файлом). Поддерживаем оба.
 */
export function exportImages(buf: Buffer): Array<{ name: string; data: Buffer; ext: '.png' | '.jpg' }> {
  const kind = (b: Buffer): '.png' | '.jpg' | null =>
    b.length > 8 && b.readUInt32BE(0) === 0x89504e47 ? '.png' : b.length > 3 && b[0] === 0xff && b[1] === 0xd8 ? '.jpg' : null;
  const single = kind(buf);
  if (single) return [{ name: `card-1${single}`, data: buf, ext: single }];
  if (buf.length < 4 || buf.readUInt32LE(0) !== 0x04034b50) throw new Error('Gamma: неизвестный формат экспорта');
  return extractZip(buf, { maxFiles: 20 })
    .map((f) => ({ ...f, ext: kind(f.data) }))
    .filter((f): f is { name: string; data: Buffer; ext: '.png' | '.jpg' } => !!f.ext)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    .slice(0, 10);
}

/** Язык карточек по тексту поста (Gamma по умолчанию пишет по-английски). */
function langOf(text: string): string {
  if (/[ğüşıöçĞÜŞİÖÇ]/.test(text)) return 'tr';
  if (/[а-яё]/i.test(text)) return 'ru';
  return 'en';
}

/**
 * Gamma — источник дизайна для SMM, как Canva: из текста поста делает карусель/картинку в теме
 * бренда (format "social", 1:1 / 4:5 / 9:16), экспорт PNG (zip — по картинке на карточку) кладётся
 * в медиа поста. Ключ API клиента (Gamma → Settings → API Keys) хранится в content_connections
 * (provider 'gamma'), кредиты списываются с аккаунта Gamma клиента. Генерация асинхронная:
 * задание в content_gamma_jobs, cron раз в минуту забирает готовое.
 */
@Injectable()
export class ContentGammaService implements OnModuleInit {
  private readonly log = new Logger(ContentGammaService.name);
  private polling = false;

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly content: ContentService,
  ) {}

  async onModuleInit(): Promise<void> {
    this.content.registerGamma(this);
    await this.db
      .query(
        `CREATE TABLE IF NOT EXISTS "content_gamma_jobs" (
          "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
          "post_id" uuid NOT NULL REFERENCES "content_posts"("id") ON DELETE CASCADE,
          "generation_id" varchar(120),
          "status" varchar(16) NOT NULL DEFAULT 'pending',
          "dimensions" varchar(8),
          "cards" int,
          "gamma_url" text,
          "images" int NOT NULL DEFAULT 0,
          "credits" int,
          "error" text,
          "created_by" uuid,
          "created_at" timestamptz NOT NULL DEFAULT now(),
          "updated_at" timestamptz NOT NULL DEFAULT now()
        )`,
      )
      .catch((e) => this.log.warn(`content_gamma_jobs: ${(e as Error).message}`));
    await this.db
      .query(`CREATE INDEX IF NOT EXISTS "IDX_content_gamma_jobs_pending" ON "content_gamma_jobs" ("status", "created_at")`)
      .catch(() => undefined);
  }

  private async q<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
    return pgRows<T>(await this.db.query(sql, params));
  }

  private async conn(tenantId: string) {
    const [c] = await this.q(`SELECT * FROM content_connections WHERE tenant_id = $1 AND provider = 'gamma' LIMIT 1`, [tenantId]);
    return c ?? null;
  }

  private async call<T = any>(key: string, method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    try {
      const r = await axios.request<T>({ method, url: `${API()}${path}`, data: body, headers: { 'X-API-KEY': key, 'Content-Type': 'application/json' }, timeout: 30_000 });
      return r.data;
    } catch (e) {
      const ax = e as AxiosError<any>;
      const st = ax.response?.status;
      const msg = ax.response?.data?.message || ax.response?.data?.error?.message || ax.message;
      if (st === 401 || st === 403) throw new BadRequestException(`Gamma: ключ не принят (${st}) — проверьте API-ключ в Gamma → Settings → API Keys`);
      if (st === 429) throw new BadRequestException('Gamma: слишком много генераций одновременно — попробуйте через пару минут');
      throw new BadRequestException(`Gamma: ${String(msg).slice(0, 300)}`);
    }
  }

  // ───────────────────────── подключение ─────────────────────────

  async status(tenantId: string) {
    const c = await this.conn(tenantId);
    return {
      connected: !!c,
      name: c?.name ?? null,
      keyTail: c?.access_token ? String(c.access_token).slice(-4) : null,
      themeId: c?.meta?.themeId ?? null,
      themeName: c?.meta?.themeName ?? null,
      dimensions: (c?.meta?.dimensions as GammaDimensions) ?? '4x5',
    };
  }

  async connect(tenantId: string, actor: ContentActor, body: { apiKey?: string; name?: string }) {
    const key = String(body.apiKey || '').trim();
    if (!/^sk-gamma-\S{8,}$/.test(key)) throw new BadRequestException('Gamma: ключ вида sk-gamma-… (Gamma → Settings → API Keys)');
    await this.call(key, 'GET', '/themes?limit=1'); // проверка ключа
    const name = String(body.name || 'Gamma').trim().slice(0, 120) || 'Gamma';
    await this.q(
      `INSERT INTO content_connections (tenant_id, provider, external_id, name, access_token, meta, created_by)
       VALUES ($1, 'gamma', 'api-key', $2, $3, '{}'::jsonb, $4)
       ON CONFLICT (tenant_id, provider, external_id) DO UPDATE SET name = EXCLUDED.name, access_token = EXCLUDED.access_token, updated_at = now()`,
      [tenantId, name, key, actor.userId],
    );
    return this.status(tenantId);
  }

  async disconnect(tenantId: string) {
    await this.q(`DELETE FROM content_connections WHERE tenant_id = $1 AND provider = 'gamma'`, [tenantId]);
    return this.status(tenantId);
  }

  /** Темы оформления аккаунта Gamma (свои — первыми): бренд карточек. */
  async themes(tenantId: string, query?: string) {
    const c = await this.conn(tenantId);
    if (!c) throw new BadRequestException('Gamma не подключена');
    const out: Array<{ id: string; name: string; type: string }> = [];
    let after: string | null = null;
    for (let page = 0; page < 4; page++) {
      const p = new URLSearchParams({ limit: '50' });
      if (query?.trim()) p.set('query', query.trim().slice(0, 100));
      if (after) p.set('after', after);
      const r = await this.call<{ data?: any[]; hasMore?: boolean; nextCursor?: string | null }>(c.access_token, 'GET', `/themes?${p.toString()}`);
      for (const t of r.data || []) out.push({ id: String(t.id), name: String(t.name || t.id), type: String(t.type || 'standard') });
      if (!r.hasMore || !r.nextCursor) break;
      after = r.nextCursor;
    }
    return out.sort((a, b) => Number(b.type === 'custom') - Number(a.type === 'custom'));
  }

  async settings(tenantId: string, body: { themeId?: string | null; themeName?: string | null; dimensions?: string }) {
    const c = await this.conn(tenantId);
    if (!c) throw new BadRequestException('Gamma не подключена');
    const meta = { ...(c.meta || {}) };
    if (body.themeId !== undefined) {
      meta.themeId = body.themeId ? String(body.themeId).slice(0, 120) : null;
      meta.themeName = body.themeId ? String(body.themeName || '').slice(0, 200) || null : null;
    }
    if (body.dimensions && (GAMMA_DIMENSIONS as readonly string[]).includes(body.dimensions)) meta.dimensions = body.dimensions;
    await this.q(`UPDATE content_connections SET meta = $2::jsonb, updated_at = now() WHERE id = $1`, [c.id, JSON.stringify(meta)]);
    return this.status(tenantId);
  }

  // ───────────────────────── генерация ─────────────────────────

  /** Запустить дизайн поста в Gamma. Картинки придут в пост сами (cron), статус — jobFor(). */
  async generateForPost(tenantId: string, userId: string | null, postId: string, req: GammaRequest) {
    const c = await this.conn(tenantId);
    if (!c) throw new BadRequestException('Gamma не подключена — SMM → Каналы → Gamma');
    const post = await this.content.getPost(tenantId, postId);
    const [busy] = await this.q(`SELECT id FROM content_gamma_jobs WHERE tenant_id = $1 AND post_id = $2 AND status = 'pending' LIMIT 1`, [tenantId, postId]);
    if (busy) throw new BadRequestException('Gamma уже делает дизайн этого поста — подождите пару минут');
    const text = `${post.title ? `${post.title}\n\n` : ''}${String(req.prompt || post.text || '').trim()}`.trim();
    if (!text) throw new BadRequestException('В посте нет текста — Gamma нечего оформлять');
    const dimensions = (GAMMA_DIMENSIONS as readonly string[]).includes(String(req.dimensions)) ? String(req.dimensions) : c.meta?.dimensions || '4x5';
    const cards = Math.max(1, Math.min(10, Math.round(Number(req.cards) || (post.format === 'carousel' ? 5 : 1))));
    const images = (['ai', 'stock', 'none'] as GammaImages[]).includes(req.images as GammaImages) ? (req.images as GammaImages) : 'ai';
    const brand = await this.content.brandGuide(tenantId).catch(() => '');
    const body: Record<string, unknown> = {
      inputText: text.slice(0, 20_000),
      textMode: text.length > 700 ? 'condense' : 'generate',
      format: 'social',
      numCards: cards,
      cardSplit: 'auto',
      cardOptions: { dimensions },
      imageOptions: { source: images === 'stock' ? 'pexels' : images === 'none' ? 'noImages' : 'aiGenerated' },
      textOptions: { amount: 'brief', language: langOf(text) },
      exportAs: 'png',
      additionalInstructions: [
        'Social media post for a company. Keep every fact, number and price exactly as in the text — never invent prices, dates, promises or contact details. Short, readable text on each card.',
        brand ? `Brand guide (tone, colours, rules):\n${brand.slice(0, 3500)}` : '',
      ]
        .filter(Boolean)
        .join('\n\n')
        .slice(0, 5000),
    };
    const themeId = req.themeId || c.meta?.themeId;
    if (themeId) body.themeId = String(themeId);
    const r = await this.call<{ generationId?: string; warnings?: string }>(c.access_token, 'POST', '/generations', body);
    if (!r.generationId) throw new BadRequestException('Gamma не вернула id генерации');
    const [job] = await this.q(
      `INSERT INTO content_gamma_jobs (tenant_id, post_id, generation_id, dimensions, cards, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [tenantId, postId, r.generationId, dimensions, cards, userId],
    );
    return this.jobDto(job);
  }

  /** Посты ИИ (контент-план отдела / ИИ-сотрудника): тихо, без исключений наружу. */
  async generateForAi(tenantId: string, postId: string, req: GammaRequest): Promise<boolean> {
    try {
      await this.generateForPost(tenantId, null, postId, req);
      return true;
    } catch (e) {
      this.log.warn(`gamma for ai post ${postId}: ${(e as Error).message}`);
      return false;
    }
  }

  async connected(tenantId: string) {
    return !!(await this.conn(tenantId));
  }

  async jobFor(tenantId: string, postId: string) {
    const [j] = await this.q(`SELECT * FROM content_gamma_jobs WHERE tenant_id = $1 AND post_id = $2 ORDER BY created_at DESC LIMIT 1`, [tenantId, postId]);
    if (!j) throw new NotFoundException('No Gamma design for this post');
    return this.jobDto(j);
  }

  private jobDto(j: any) {
    return { id: j.id, postId: j.post_id, status: j.status as 'pending' | 'done' | 'failed', dimensions: j.dimensions, cards: j.cards, gammaUrl: j.gamma_url, images: j.images, credits: j.credits, error: j.error, createdAt: j.created_at, updatedAt: j.updated_at };
  }

  /** Раз в минуту: готовые генерации → PNG из архива в медиа поста. */
  @Cron('*/1 * * * *')
  async poll(): Promise<number> {
    if (this.polling || process.env.CONTENT_PUBLISHER_OFF === '1') return 0;
    this.polling = true;
    let n = 0;
    try {
      const jobs = await this.q(`SELECT * FROM content_gamma_jobs WHERE status = 'pending' ORDER BY created_at LIMIT 20`);
      for (const j of jobs) {
        try {
          if (await this.check(j)) n++;
        } catch (e) {
          await this.fail(j, (e as Error).message);
        }
      }
    } finally {
      this.polling = false;
    }
    return n;
  }

  private async fail(j: any, error: string) {
    await this.q(`UPDATE content_gamma_jobs SET status = 'failed', error = $2, updated_at = now() WHERE id = $1`, [j.id, error.slice(0, 1000)]);
  }

  private async check(j: any): Promise<boolean> {
    const c = await this.conn(j.tenant_id);
    if (!c) {
      await this.fail(j, 'Gamma отключена');
      return false;
    }
    const s = await this.call<any>(c.access_token, 'GET', `/generations/${encodeURIComponent(j.generation_id)}`);
    if (s.status === 'pending') {
      if (Date.now() - new Date(j.created_at).getTime() > JOB_TIMEOUT_MIN * 60_000) await this.fail(j, 'Gamma не закончила за 45 минут');
      return false;
    }
    if (s.status === 'failed') {
      await this.fail(j, `Gamma: ${s.error?.message || 'генерация не удалась'}`);
      return false;
    }
    const credits = s.credits?.deducted != null ? Math.round(Number(s.credits.deducted)) : null;
    if (!s.exportUrl) {
      await this.q(`UPDATE content_gamma_jobs SET status = 'failed', gamma_url = $2, credits = $3, error = $4, updated_at = now() WHERE id = $1`, [j.id, s.gammaUrl ?? null, credits, 'Gamma не отдала картинки (export) — откройте дизайн по ссылке и выгрузите вручную']);
      return false;
    }
    // ссылку на дизайн и кредиты сохраняем сразу — даже если с картинками что-то пойдёт не так
    await this.q(`UPDATE content_gamma_jobs SET gamma_url = $2, credits = $3, updated_at = now() WHERE id = $1`, [j.id, s.gammaUrl ?? null, credits]);
    const dl = await axios.get(s.exportUrl, { responseType: 'arraybuffer', timeout: 120_000, maxContentLength: 150 * 1024 * 1024 });
    const pngs = exportImages(Buffer.from(dl.data));
    if (!pngs.length) throw new Error('Gamma: в экспорте нет картинок');
    const items: MediaItem[] = [];
    for (const f of pngs) {
      const saved = await this.content.saveImage(j.tenant_id, f.data, f.ext);
      items.push({ url: saved.url, kind: 'image', approved: null, note: 'Gamma' });
    }
    try {
      const post = await this.content.getPost(j.tenant_id, j.post_id);
      const media = [...((post.media || []) as MediaItem[]), ...items].slice(0, 10);
      const format = media.length > 1 && post.format === 'post' ? 'carousel' : post.format;
      await this.content.savePost(j.tenant_id, SYSTEM_ACTOR, j.post_id, { media, format });
    } catch (e) {
      // пост уже опубликован/удалён — дизайн остаётся в Gamma по ссылке
      await this.q(`UPDATE content_gamma_jobs SET status = 'failed', gamma_url = $2, credits = $3, error = $4, updated_at = now() WHERE id = $1`, [j.id, s.gammaUrl ?? null, credits, `Картинки не добавлены: ${(e as Error).message}`.slice(0, 1000)]);
      return false;
    }
    await this.q(`UPDATE content_gamma_jobs SET status = 'done', gamma_url = $2, credits = $3, images = $4, error = NULL, updated_at = now() WHERE id = $1`, [j.id, s.gammaUrl ?? null, credits, items.length]);
    return true;
  }

  /** Строка для промптов ИИ: можно ли заказать дизайн в Gamma. */
  async promptLine(tenantId: string): Promise<string> {
    if (!(await this.connected(tenantId))) return '';
    return 'Gamma is connected: add gamma: { dimensions: "4x5"|"1x1"|"9x16", cards: 1–10, images?: "ai"|"stock"|"none" } to a post and Gamma designs a branded carousel/card from the post text (ready in a few minutes; use it instead of imagePrompt; 1 card = single image post).';
  }
}
