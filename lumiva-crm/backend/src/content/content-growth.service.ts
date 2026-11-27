import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ContentService, pgRows, type ContentActor } from './content.service';
import { ContentLibraryService } from './content-library.service';
import { ContentBrandService } from './content-brand.service';
import type { MediaItem } from './content-adapters';
import { HOLIDAYS } from './content-holidays';

export type RubricTarget = { name: string; share: number };
/** Какие события CRM превращаются в черновики постов (SMM → Контент-план → «Автопосты из событий»). */
export type EventSettings = {
  lowOccupancy?: boolean;
  hotelPromos?: boolean;
  products?: boolean;
  priceDrops?: boolean;
  productSales?: boolean;
  holidays?: boolean;
  /** выбранные праздники (content-holidays.ts); пусто — по языку компании */
  holidayKeys?: string[];
  /** за сколько дней до праздника готовить пост */
  holidayLeadDays?: number;
  channelIds?: string[];
};
export const EVENT_KINDS = ['lowOccupancy', 'hotelPromos', 'products', 'priceDrops', 'productSales', 'holidays'] as const;
export type ContentSettings = { rubrics: RubricTarget[]; events: EventSettings };

/**
 * Рост контента: настройки (баланс рубрик, автопосты из событий), баланс рубрик для ИИ и в плане,
 * «повторить лучшее» — успешные посты возвращаются с новой формулировкой и другим фото из той же папки «Медиа».
 */
@Injectable()
export class ContentGrowthService implements OnModuleInit {
  private readonly log = new Logger(ContentGrowthService.name);

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly content: ContentService,
    private readonly library: ContentLibraryService,
    private readonly brand: ContentBrandService,
  ) {}

  onModuleInit(): void {
    this.content.registerGrowth(this);
  }

  private async q<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
    return pgRows<T>(await this.db.query(sql, params));
  }

  // ───────────── настройки ─────────────

  async settings(tenantId: string): Promise<ContentSettings> {
    const [r] = await this.q<{ rubrics: RubricTarget[]; events: EventSettings }>(`SELECT rubrics, events FROM content_settings WHERE "tenantId" = $1`, [tenantId]);
    return { rubrics: r?.rubrics || [], events: r?.events || {} };
  }

  async saveSettings(tenantId: string, body: Partial<ContentSettings>): Promise<ContentSettings> {
    const cur = await this.settings(tenantId);
    const rubrics = body.rubrics !== undefined
      ? (Array.isArray(body.rubrics) ? body.rubrics : [])
          .map((x) => ({ name: String(x?.name || '').trim().slice(0, 120), share: Math.max(0, Math.min(100, Math.round(Number(x?.share) || 0))) }))
          .filter((x) => x.name)
          .filter((x, i, a) => a.findIndex((y) => y.name.toLowerCase() === x.name.toLowerCase()) === i)
          .slice(0, 15)
      : cur.rubrics;
    const ev = body.events !== undefined ? body.events || {} : cur.events;
    const events: EventSettings = {
      ...Object.fromEntries(EVENT_KINDS.map((k) => [k, (ev as any)[k] === true])),
      holidayKeys: Array.isArray(ev.holidayKeys) ? ev.holidayKeys.map(String).filter((k) => HOLIDAYS.some((h) => h.key === k)) : undefined,
      holidayLeadDays: Math.max(1, Math.min(30, Math.round(Number(ev.holidayLeadDays) || 7))),
      channelIds: Array.isArray(ev.channelIds) ? ev.channelIds.map(String).filter((x) => /^[0-9a-f-]{36}$/i.test(x)).slice(0, 20) : [],
    };
    await this.q(
      `INSERT INTO content_settings ("tenantId", rubrics, events, "updatedAt") VALUES ($1, $2::jsonb, $3::jsonb, now())
       ON CONFLICT ("tenantId") DO UPDATE SET rubrics = $2::jsonb, events = $3::jsonb, "updatedAt" = now()`,
      [tenantId, JSON.stringify(rubrics), JSON.stringify(events)],
    );
    return { rubrics, events };
  }

  // ───────────── баланс рубрик ─────────────

  /** Цель владельца против того, что стоит в плане на ближайшие `days` дней (по постам, не по каналам). */
  async rubricStatus(tenantId: string, days = 14) {
    const { rubrics } = await this.settings(tenantId);
    const rows = await this.q<{ rubric: string | null; n: number }>(
      `SELECT p.rubric, count(DISTINCT p.id)::int n FROM content_posts p JOIN content_variants v ON v.post_id = p.id
        WHERE p.tenant_id = $1 AND p.status NOT IN ('rejected') AND v.status NOT IN ('failed','skipped')
          AND v.publish_at BETWEEN now() AND now() + ($2 || ' days')::interval
        GROUP BY 1`,
      [tenantId, String(days)],
    );
    const total = rows.reduce((s, r) => s + r.n, 0);
    const sumShare = rubrics.reduce((s, r) => s + r.share, 0) || 1;
    const byName = new Map(rows.map((r) => [String(r.rubric || '').toLowerCase(), r.n]));
    const items = rubrics.map((r) => {
      const actual = byName.get(r.name.toLowerCase()) || 0;
      const target = r.share / sumShare;
      return { name: r.name, targetPct: Math.round(target * 100), actual, actualPct: total ? Math.round((actual / total) * 100) : 0, need: Math.max(0, Math.round(target * Math.max(total, 7)) - actual) };
    });
    const known = new Set(rubrics.map((r) => r.name.toLowerCase()));
    const other = rows.filter((r) => !known.has(String(r.rubric || '').toLowerCase())).reduce((s, r) => s + r.n, 0);
    return { days, total, items, other };
  }

  /** Строка для промпта ИИ (офис + сотрудник SMM): цели по рубрикам и чего не хватает. */
  async rubricLine(tenantId: string): Promise<string> {
    const st = await this.rubricStatus(tenantId).catch(() => null);
    if (!st?.items.length) return '';
    const under = st.items.filter((i) => i.need > 0).sort((a, b) => b.need - a.need);
    return `RUBRIC MIX — the owner's target share of posts per rubric: ${st.items.map((i) => `"${i.name}" ${i.targetPct}%`).join(', ')}. Already planned for the next ${st.days} days: ${st.total} posts (${st.items.map((i) => `"${i.name}" ${i.actual}`).join(', ')}${st.other ? `, other ${st.other}` : ''}). Set posts[].rubric to EXACTLY one of these names.${under.length ? ` Fill the gaps first: ${under.map((i) => `"${i.name}" +${i.need}`).join(', ')}.` : ''}`;
  }

  // ───────────── повторить лучшее ─────────────

  /** Посты старше 45 дней с вовлечённостью заметно выше обычной, ещё не повторённые за 120 дней. */
  async evergreen(tenantId: string) {
    const rows = await this.q<{ postId: string; title: string; rubric: string | null; thumb: string | null; network: string; publishedAt: string; reach: number; eng: number }>(
      `SELECT DISTINCT ON (p.id) p.id "postId", p.title, p.rubric, p.media->0->>'url' thumb, c.network, v.published_at "publishedAt",
              COALESCE((v.metrics->>'reach')::numeric, 0)::int reach,
              (COALESCE((v.metrics->>'likes')::numeric,0) + COALESCE((v.metrics->>'comments')::numeric,0) + COALESCE((v.metrics->>'shares')::numeric,0) + COALESCE((v.metrics->>'saved')::numeric,0))::int eng
         FROM content_posts p JOIN content_variants v ON v.post_id = p.id JOIN content_channels c ON c.id = v.channel_id
        WHERE p.tenant_id = $1 AND v.status = 'published' AND v.metrics IS NOT NULL
          AND v.published_at BETWEEN now() - interval '365 days' AND now() - interval '45 days'
          AND NOT EXISTS (SELECT 1 FROM content_posts r WHERE r.recycled_from = p.id AND r.created_at > now() - interval '120 days')
        ORDER BY p.id, COALESCE((v.metrics->>'reach')::numeric, 0) DESC`,
      [tenantId],
    );
    const withEr = rows.filter((r) => r.reach >= 50).map((r) => ({ ...r, er: r.eng / r.reach }));
    if (withEr.length < 3) return [];
    const sorted = [...withEr].map((r) => r.er).sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    return withEr
      .filter((r) => r.er >= median * 1.3 && r.eng >= 5)
      .sort((a, b) => b.er - a.er)
      .slice(0, 6)
      .map((r) => ({ ...r, er: Math.round(r.er * 1000) / 10, vsMedian: median ? Math.round((r.er / median) * 10) / 10 : null }));
  }

  /**
   * Повтор поста: черновик с новой формулировкой (те же факты), фото — другое из той же папки «Медиа»
   * (не бывшее в постах 60 дней), бренд-накладка — та же. Каналы — те же, без даты.
   */
  async recycle(tenantId: string, actor: ContentActor, postId: string) {
    const src = await this.content.getPost(tenantId, postId);
    if (!src) throw new NotFoundException('Post not found');
    const raw = await this.content.aiText(
      tenantId,
      actor.userId,
      `You rewrite a social media post that performed well, for a repost a few months later. Keep the same language, facts, offer, call to action and roughly the same length and hashtag style; change the hook, wording and structure so followers do not see a copy. Never add facts, prices, dates or promises. Return JSON {"title": "<short internal title>", "text": "<new post text>"}.`,
      `Title: ${src.title}\n\n${src.text}`.slice(0, 6000),
    );
    let parsed: { title?: string; text?: string } = {};
    try {
      parsed = JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, ''));
    } catch {
      throw new BadRequestException('ИИ не смог переписать пост — попробуйте ещё раз');
    }
    if (!String(parsed.text || '').trim()) throw new BadRequestException('ИИ не смог переписать пост — попробуйте ещё раз');

    // фото: другое из той же папки «Медиа»; нет — исходник бренд-картинки или сама картинка
    const media: MediaItem[] = [];
    const first = (src.media || [])[0] as MediaItem | undefined;
    if (first?.origin?.folderId && first.kind === 'image') {
      const [alt] = await this.q<{ id: string }>(
        `SELECT f.id FROM media_files f WHERE f."tenantId" = $1 AND f."folderId" = $2 AND f.kind = 'image' AND f.id <> $3
            AND NOT EXISTS (SELECT 1 FROM content_posts p CROSS JOIN LATERAL jsonb_array_elements(p.media) m
                             WHERE p.tenant_id = $1 AND p.created_at > now() - interval '60 days' AND m->'origin'->>'mediaFileId' = f.id::text)
          ORDER BY random() LIMIT 1`,
        [tenantId, first.origin.folderId, first.origin.mediaFileId],
      );
      if (alt) media.push(...(await this.library.importFiles(tenantId, [alt.id], null).then((r) => r.items).catch(() => [])));
    }
    if (!media.length && first) media.push(first.brand?.src ? { url: first.brand.src, kind: 'image', approved: null, origin: first.origin } : { ...first, approved: null });
    for (const m of (src.media || []).slice(1) as MediaItem[]) media.push({ ...m, approved: null });

    const saved = await this.content.savePost(tenantId, actor, null, {
      title: String(parsed.title || src.title || '').slice(0, 255),
      rubric: src.rubric || undefined,
      format: src.format,
      text: String(parsed.text).trim(),
      media,
      variants: (src.variants || []).map((v: any) => ({ channelId: v.channelId, text: null, publishAt: null })),
    });
    await this.q(`UPDATE content_posts SET recycled_from = $3 WHERE tenant_id = $1 AND id = $2`, [tenantId, saved.id, postId]);
    // бренд как у оригинала — на новое фото
    if (first?.brand && media[0]?.kind === 'image') {
      const b = first.brand;
      await this.brand
        .applyToPost(tenantId, actor, saved.id, { index: 0, layout: b.layout, headline: b.headline, kicker: b.kicker ?? '', badge: b.badge ?? '', sub: b.sub ?? '', figure: b.figure ?? '', story: b.story })
        .catch((e) => this.log.warn(`recycle brand: ${(e as Error).message}`));
    }
    return this.content.getPost(tenantId, saved.id);
  }
}
