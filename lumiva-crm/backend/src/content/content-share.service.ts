import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { randomBytes } from 'crypto';
import { ContentService, pgRows } from './content.service';

/**
 * Согласование контент-плана клиентом по ссылке (без входа в CRM): клиент видит посты плана «как в ленте»,
 * одобряет или отправляет на правки с комментарием. Решения пишутся в «Обсуждение» поста от «Клиент · <имя>».
 * Ссылка — content_plans.share_token; выключить — удалить токен.
 */
@Injectable()
export class ContentShareService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly content: ContentService,
  ) {}

  private async q<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
    return pgRows<T>(await this.db.query(sql, params));
  }

  async enable(tenantId: string, planId: string) {
    const [p] = await this.q<{ share_token: string | null }>(`SELECT share_token FROM content_plans WHERE tenant_id = $1 AND id = $2`, [tenantId, planId]);
    if (!p) throw new NotFoundException('Plan not found');
    if (p.share_token) return { token: p.share_token };
    const token = randomBytes(18).toString('base64url');
    await this.q(`UPDATE content_plans SET share_token = $3, updated_at = now() WHERE tenant_id = $1 AND id = $2`, [tenantId, planId, token]);
    return { token };
  }

  async disable(tenantId: string, planId: string) {
    await this.q(`UPDATE content_plans SET share_token = NULL, updated_at = now() WHERE tenant_id = $1 AND id = $2`, [tenantId, planId]);
    return { ok: true };
  }

  private async planByToken(token: string) {
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(String(token || ''))) throw new NotFoundException('Ссылка не найдена');
    const [p] = await this.q<{ id: string; tenant_id: string; title: string; period_from: string | null; period_to: string | null; status: string }>(
      `SELECT id, tenant_id, title, to_char(period_from, 'YYYY-MM-DD') period_from, to_char(period_to, 'YYYY-MM-DD') period_to, status FROM content_plans WHERE share_token = $1`,
      [token],
    );
    if (!p) throw new NotFoundException('Ссылка не найдена или выключена');
    return p;
  }

  /** Публичный вид: компания (имя, логотип), план, посты с картинками, каналами и временем. Внутренние комментарии не отдаём. */
  async view(token: string) {
    const plan = await this.planByToken(token);
    const [t] = await this.q<{ name: string; logoUrl: string | null; lang: string | null }>(`SELECT name, "logoUrl", "uiLanguage" lang FROM tenants WHERE id = $1`, [plan.tenant_id]);
    const posts = await this.q<any>(
      `SELECT p.id, p.title, p.rubric, p.format, p.text, p.media, p.status, p.review_note, p.comments,
              COALESCE(json_agg(json_build_object('network', c.network, 'account', c.account_name, 'at', v.publish_at, 'text', v.text) ORDER BY v.publish_at NULLS LAST) FILTER (WHERE v.id IS NOT NULL), '[]') variants
         FROM content_posts p LEFT JOIN content_variants v ON v.post_id = p.id LEFT JOIN content_channels c ON c.id = v.channel_id
        WHERE p.plan_id = $1 AND p.status NOT IN ('rejected')
        GROUP BY p.id ORDER BY min(v.publish_at) NULLS LAST, p.created_at`,
      [plan.id],
    );
    return {
      company: { name: t?.name || '', logoUrl: t?.logoUrl || null, lang: String(t?.lang || 'ru').toLowerCase() },
      plan: { title: plan.title, periodFrom: plan.period_from, periodTo: plan.period_to, status: plan.status },
      posts: posts.map((p) => ({
        id: p.id,
        title: p.title,
        rubric: p.rubric,
        format: p.format,
        text: p.text,
        media: (p.media || []).map((m: any) => ({ url: m.url, kind: m.kind })),
        status: p.status,
        reviewNote: p.status === 'changes' ? p.review_note : null,
        // только то, что писал клиент по ссылке
        clientNotes: (p.comments || []).filter((c: any) => String(c.by || '').startsWith('Клиент · ')).map((c: any) => ({ kind: c.kind, text: c.text, by: String(c.by).replace('Клиент · ', ''), at: c.at })),
        variants: p.variants,
      })),
    };
  }

  private async postOfPlan(token: string, postId: string) {
    const plan = await this.planByToken(token);
    const [p] = await this.q<{ id: string }>(`SELECT id FROM content_posts WHERE id = $1 AND plan_id = $2`, [postId, plan.id]);
    if (!p) throw new NotFoundException('Post not found');
    return plan;
  }

  private actor(name: string) {
    const n = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 80);
    if (n.length < 2) throw new BadRequestException('Представьтесь, пожалуйста');
    return { userId: null, name: `Клиент · ${n}`, role: 'client_link' } as any;
  }

  async decide(token: string, postId: string, body: { name?: string; action?: string; note?: string }) {
    const plan = await this.postOfPlan(token, postId);
    const actor = this.actor(String(body.name || ''));
    if (body.action === 'approve') {
      await this.content.approvePost(plan.tenant_id, actor, postId);
      if (String(body.note || '').trim()) await this.content.comment(plan.tenant_id, actor, postId, String(body.note));
    } else if (body.action === 'changes') {
      await this.content.requestChanges(plan.tenant_id, actor, postId, { note: String(body.note || '') });
    } else if (body.action === 'comment') {
      await this.content.comment(plan.tenant_id, actor, postId, String(body.note || ''));
    } else throw new BadRequestException('Unknown action');
    return this.view(token);
  }
}
