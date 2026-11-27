import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import axios from 'axios';
import { GRAPH } from './content-adapters';
import { ContentService, pgRows, type ContentActor } from './content.service';

type RawComment = { externalId: string; parent: string | null; author: string; authorId: string | null; text: string; at: string | null };

/**
 * Комментарии под постами (SMM → Комментарии): Instagram и Facebook. Раз в 15 минут собираем новые под
 * опубликованными за 30 дней постами, ИИ помечает тон (pos/neu/neg) и пишет черновик ответа на языке автора,
 * человек отправляет одной кнопкой. Нужны права Meta instagram_manage_comments + pages_manage_engagement
 * (после их добавления — переподключить Meta).
 */
@Injectable()
export class ContentCommentsService {
  private readonly log = new Logger(ContentCommentsService.name);
  private running = false;

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly content: ContentService,
  ) {}

  private async q<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
    return pgRows<T>(await this.db.query(sql, params));
  }

  // ───────────── сбор ─────────────

  @Cron('*/15 * * * *')
  async poll(): Promise<void> {
    if (this.running || process.env.CONTENT_COMMENTS_OFF === '1') return;
    this.running = true;
    try {
      const tenants = await this.q<{ tenant_id: string }>(
        `SELECT DISTINCT v.tenant_id FROM content_variants v JOIN content_channels c ON c.id = v.channel_id
          WHERE v.status = 'published' AND v.external_id IS NOT NULL AND c.enabled AND c.network IN ('instagram','facebook')
            AND v.published_at > now() - interval '30 days'`,
      );
      for (const t of tenants) await this.syncTenant(t.tenant_id).catch((e) => this.log.warn(`comments ${t.tenant_id}: ${(e as Error).message}`));
    } finally {
      this.running = false;
    }
  }

  async syncTenant(tenantId: string): Promise<{ added: number; errors: string[] }> {
    const vs = await this.q<{ id: string; post_id: string; external_id: string; channel_id: string }>(
      `SELECT v.id, v.post_id, v.external_id, v.channel_id FROM content_variants v JOIN content_channels c ON c.id = v.channel_id
        WHERE v.tenant_id = $1 AND v.status = 'published' AND v.external_id IS NOT NULL AND c.enabled AND c.network IN ('instagram','facebook')
          AND v.published_at > now() - interval '30 days'
        ORDER BY v.published_at DESC LIMIT 60`,
      [tenantId],
    );
    let added = 0;
    const errors = new Set<string>();
    const chCache = new Map<string, any>();
    for (const v of vs) {
      let ch = chCache.get(v.channel_id);
      if (!ch) {
        [ch] = await this.q(`SELECT * FROM content_channels WHERE id = $1`, [v.channel_id]);
        chCache.set(v.channel_id, ch);
      }
      if (!ch) continue;
      let list: RawComment[] = [];
      try {
        const creds: any = await this.content.credentialsFor(ch);
        list = ch.network === 'instagram' ? await this.fetchIg(v.external_id, creds.pageToken) : await this.fetchFb(v.external_id, creds.pageToken);
      } catch (e: any) {
        errors.add(this.metaErr(e));
        continue;
      }
      const ownIds = new Set([String(ch.account_id || ''), String(ch.rules?.pageId || '')]);
      const ownName = String(ch.account_handle || ch.account_name || '').replace(/^@/, '').toLowerCase();
      for (const c of list) {
        // свои ответы (страница/аккаунт) не считаем входящими
        if ((c.authorId && ownIds.has(c.authorId)) || (ch.network === 'instagram' && ownName && c.author.toLowerCase() === ownName)) continue;
        const r = await this.q(
          `INSERT INTO content_comments ("tenantId", "channelId", "variantId", "postId", network, "externalId", "parentExternalId", author, text, "commentedAt")
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT ("channelId", "externalId") DO NOTHING RETURNING id`,
          [tenantId, ch.id, v.id, v.post_id, ch.network, c.externalId, c.parent, c.author.slice(0, 200), c.text.slice(0, 5000), c.at],
        );
        if (r.length) added++;
      }
    }
    if (added) await this.suggest(tenantId).catch((e) => this.log.warn(`comments ai: ${(e as Error).message}`));
    // ошибка доступа — показываем во вкладке (скорее всего нужно переподключить Meta с правами на комментарии)
    await this.q(
      `INSERT INTO content_settings ("tenantId", events) VALUES ($1, '{}'::jsonb)
       ON CONFLICT ("tenantId") DO UPDATE SET events = content_settings.events || jsonb_build_object('commentsError', $2::text, 'commentsCheckedAt', now()::text)`,
      [tenantId, errors.size ? [...errors][0].slice(0, 300) : ''],
    ).catch(() => undefined);
    return { added, errors: [...errors] };
  }

  private metaErr(e: any): string {
    const m = e?.response?.data?.error;
    if (m?.code === 10 || m?.code === 200 || /permission/i.test(String(m?.message || ''))) return 'PERMISSION';
    return String(m?.message || e?.message || 'request failed').slice(0, 300);
  }

  private async fetchIg(mediaId: string, token: string): Promise<RawComment[]> {
    const out: RawComment[] = [];
    let url: string | null = `${GRAPH}/${mediaId}/comments`;
    let params: any = { fields: 'id,text,username,timestamp,from{id,username},replies{id,text,username,timestamp,from{id,username}}', limit: 50, access_token: token };
    for (let page = 0; url && page < 4; page++) {
      const r: any = await axios.get(url, { params, timeout: 20_000 });
      for (const c of r.data?.data || []) {
        out.push({ externalId: c.id, parent: null, author: c.username || c.from?.username || '', authorId: c.from?.id || null, text: c.text || '', at: c.timestamp || null });
        for (const x of c.replies?.data || []) out.push({ externalId: x.id, parent: c.id, author: x.username || x.from?.username || '', authorId: x.from?.id || null, text: x.text || '', at: x.timestamp || null });
      }
      url = r.data?.paging?.next || null;
      params = undefined;
    }
    return out;
  }

  private async fetchFb(postId: string, token: string): Promise<RawComment[]> {
    const out: RawComment[] = [];
    let url: string | null = `${GRAPH}/${postId}/comments`;
    let params: any = { fields: 'id,message,from{id,name},created_time,comments{id,message,from{id,name},created_time}', limit: 50, filter: 'toplevel', access_token: token };
    for (let page = 0; url && page < 4; page++) {
      const r: any = await axios.get(url, { params, timeout: 20_000 });
      for (const c of r.data?.data || []) {
        out.push({ externalId: c.id, parent: null, author: c.from?.name || '', authorId: c.from?.id || null, text: c.message || '', at: c.created_time || null });
        for (const x of c.comments?.data || []) out.push({ externalId: x.id, parent: c.id, author: x.from?.name || '', authorId: x.from?.id || null, text: x.message || '', at: x.created_time || null });
      }
      url = r.data?.paging?.next || null;
      params = undefined;
    }
    return out;
  }

  // ───────────── ИИ: тон и черновик ответа ─────────────

  /** Новые комментарии без разметки — пачками по 15: тон + черновик ответа на языке автора. */
  async suggest(tenantId: string): Promise<number> {
    const rows = await this.q<{ id: string; author: string | null; text: string; title: string | null; post: string | null }>(
      `SELECT c.id, c.author, c.text, p.title, left(p.text, 600) post FROM content_comments c LEFT JOIN content_posts p ON p.id = c."postId"
        WHERE c."tenantId" = $1 AND c.sentiment IS NULL AND c.status = 'new' ORDER BY c."commentedAt" DESC NULLS LAST LIMIT 45`,
      [tenantId],
    );
    let n = 0;
    for (let i = 0; i < rows.length; i += 15) {
      const batch = rows.slice(i, i + 15);
      const rules = await this.content.ownerContentRules(tenantId, null).catch(() => '');
      const raw = await this.content.aiText(
        tenantId,
        null,
        `You are the social media manager of a company and answer comments under its posts. For EACH comment return sentiment ("pos" | "neu" | "neg") and a short reply draft IN THE LANGUAGE OF THE COMMENT: warm, human, 1–2 sentences, address the person by name if natural; answer questions only with facts from the post; never invent prices, availability or promises — for those invite to direct messages; for complaints apologise and invite to DM; spam or abuse → reply "" (empty). Return JSON {"items": [{"id": "<id>", "sentiment": "...", "reply": "..."}]}.${rules ? `\nCompany tone and rules:\n${rules.slice(0, 3000)}` : ''}`,
        JSON.stringify(batch.map((c) => ({ id: c.id, author: c.author, comment: c.text.slice(0, 800), post: `${c.title || ''}: ${String(c.post || '').slice(0, 400)}` }))),
      );
      let items: Array<{ id: string; sentiment: string; reply: string }> = [];
      try {
        items = JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, '')).items || [];
      } catch {
        items = [];
      }
      for (const it of items) {
        if (!batch.some((b) => b.id === it.id)) continue;
        const s = ['pos', 'neu', 'neg'].includes(it.sentiment) ? it.sentiment : 'neu';
        await this.q(`UPDATE content_comments SET sentiment = $2, "aiReply" = $3 WHERE id = $1`, [it.id, s, String(it.reply || '').slice(0, 2000) || null]);
        n++;
      }
    }
    return n;
  }

  // ───────────── API вкладки ─────────────

  async list(tenantId: string, filter: string) {
    const where = filter === 'neg' ? `AND c.sentiment = 'neg' AND c.status = 'new'` : filter === 'all' ? '' : `AND c.status = 'new'`;
    const rows = await this.q(
      `SELECT c.id, c.network, c.author, c.text, c."commentedAt", c.sentiment, c."aiReply", c."replyText", c."repliedAt", c."repliedBy", c.status, c.error,
              c."postId", p.title "postTitle", p.media->0->>'url' thumb, ch.account_name "channelName", v.url "postUrl", c."parentExternalId" IS NOT NULL "isReply"
         FROM content_comments c LEFT JOIN content_posts p ON p.id = c."postId" LEFT JOIN content_channels ch ON ch.id = c."channelId" LEFT JOIN content_variants v ON v.id = c."variantId"
        WHERE c."tenantId" = $1 ${where}
        ORDER BY (c.sentiment = 'neg' AND c.status = 'new') DESC, c."commentedAt" DESC NULLS LAST LIMIT 200`,
      [tenantId],
    );
    const [cnt] = await this.q<{ n: number; neg: number }>(
      `SELECT count(*) FILTER (WHERE status = 'new')::int n, count(*) FILTER (WHERE status = 'new' AND sentiment = 'neg')::int neg FROM content_comments WHERE "tenantId" = $1`,
      [tenantId],
    );
    const [st] = await this.q<{ e: string | null; at: string | null }>(`SELECT events->>'commentsError' e, events->>'commentsCheckedAt' AS "at" FROM content_settings WHERE "tenantId" = $1`, [tenantId]);
    return { items: rows, counts: { new: cnt?.n || 0, neg: cnt?.neg || 0 }, error: st?.e || null, checkedAt: st?.at || null };
  }

  async reply(tenantId: string, actor: ContentActor, id: string, text: string) {
    const t = String(text || '').trim().slice(0, 2000);
    if (!t) throw new BadRequestException('Напишите ответ');
    const [c] = await this.q<any>(`SELECT * FROM content_comments WHERE "tenantId" = $1 AND id = $2`, [tenantId, id]);
    if (!c) throw new NotFoundException('Comment not found');
    const [ch] = await this.q(`SELECT * FROM content_channels WHERE id = $1`, [c.channelId]);
    if (!ch) throw new NotFoundException('Channel not found');
    const creds: any = await this.content.credentialsFor(ch);
    try {
      // Instagram: ответ на комментарий — /replies (ответ на ответ уходит в ту же ветку); Facebook — /comments
      const target = c.network === 'instagram' ? `${GRAPH}/${c.parentExternalId || c.externalId}/replies` : `${GRAPH}/${c.externalId}/comments`;
      await axios.post(target, null, { params: { message: t, access_token: creds.pageToken }, timeout: 20_000 });
    } catch (e: any) {
      const m = this.metaErr(e);
      await this.q(`UPDATE content_comments SET error = $2 WHERE id = $1`, [id, m]);
      throw new BadRequestException(m === 'PERMISSION' ? 'Нет права отвечать на комментарии — переподключите Meta в «Каналах» (добавились права на комментарии)' : `Не отправилось: ${m}`);
    }
    await this.q(`UPDATE content_comments SET "replyText" = $2, "repliedAt" = now(), "repliedBy" = $3, status = 'replied', error = NULL WHERE id = $1`, [id, t, actor.name || null]);
    return { ok: true };
  }

  async setStatus(tenantId: string, id: string, status: string) {
    if (!['new', 'done'].includes(status)) throw new BadRequestException('Bad status');
    await this.q(`UPDATE content_comments SET status = $3 WHERE "tenantId" = $1 AND id = $2`, [tenantId, id, status]);
    return { ok: true };
  }
}
