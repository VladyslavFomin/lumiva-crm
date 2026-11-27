import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Not, Repository } from 'typeorm';
import { AiDepartment } from './ai-department.entity';
import { AiAgent } from '../ai-employees/ai-agent.entity';
import { AiEmployeesService } from '../ai-employees/ai-employees.service';
import { TenantMailService } from '../mail/tenant-mail.service';
import { AiOfficeService } from './ai-office.service';
import { AiOfficeCuratorService } from './ai-office-curator.service';
import { escapeMailHtml } from '../mail/mail-template.util';

type Lang = 'ru' | 'en' | 'tr';
const L: Record<Lang, Record<string, string>> = {
  ru: { title: 'Отчёт куратора', week: 'Неделя', summary: 'Итоги', focus: 'Фокус на следующую неделю', numbers: 'Цифры', tasksDone: 'Задач выполнено', tasksFailed: 'Задач с ошибкой', waiting: 'Ждут решения', approved: 'Одобрено куратором', revised: 'Возвращено на доработку', escalated: 'Передано владельцу', published: 'Постов опубликовано', reach: 'Охват', er: 'Вовлечённость (ER)', leads: 'Заявок с постов', planned: 'Постов в плане на 14 дней', hold: 'Постов с ценами ждут вас', prev: 'прошлая неделя' },
  en: { title: 'Curator report', week: 'Week', summary: 'Summary', focus: 'Focus for next week', numbers: 'Numbers', tasksDone: 'Tasks done', tasksFailed: 'Tasks failed', waiting: 'Waiting for decision', approved: 'Approved by curator', revised: 'Sent back for rework', escalated: 'Escalated to owner', published: 'Posts published', reach: 'Reach', er: 'Engagement (ER)', leads: 'Leads from posts', planned: 'Posts planned for 14 days', hold: 'Posts with prices waiting for you', prev: 'previous week' },
  tr: { title: 'Küratör raporu', week: 'Hafta', summary: 'Özet', focus: 'Gelecek hafta odak', numbers: 'Rakamlar', tasksDone: 'Tamamlanan görev', tasksFailed: 'Hatalı görev', waiting: 'Karar bekleyen', approved: 'Küratör onayladı', revised: 'Düzeltmeye gönderildi', escalated: 'Sahibine iletildi', published: 'Yayınlanan gönderi', reach: 'Erişim', er: 'Etkileşim (ER)', leads: 'Gönderilerden talep', planned: '14 günlük planda gönderi', hold: 'Fiyatlı gönderiler sizi bekliyor', prev: 'geçen hafta' },
};

/**
 * Еженедельный отчёт куратора отдела (решение 2026-11-22: отчёты и автопилот — то, что даёт куратор).
 * Цифры считает сервер (за 7 дней и предыдущие 7), куратор-модель пишет итоги и «фокус на неделю» —
 * фокус потом подаётся в планировщик отдела (AiOfficeEngine.maybePlan). Понедельник, 09:00 по часовому
 * поясу отдела; отчёт — в «Отчёты» ИИ-сотрудников, уведомление владельцу и письмо с почты компании.
 */
@Injectable()
export class AiOfficeCuratorReportService {
  private readonly log = new Logger(AiOfficeCuratorReportService.name);
  private running = false;

  constructor(
    @InjectRepository(AiDepartment) private readonly depts: Repository<AiDepartment>,
    @InjectRepository(AiAgent) private readonly agents: Repository<AiAgent>,
    private readonly office: AiOfficeService,
    private readonly curators: AiOfficeCuratorService,
    private readonly employees: AiEmployeesService,
    private readonly tenantMail: TenantMailService,
  ) {}

  private q<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
    return this.depts.query(sql, params);
  }

  @Cron('23 * * * *')
  async tick(): Promise<void> {
    if (this.running || process.env.AI_CURATOR_REPORTS_OFF === '1') return;
    this.running = true;
    try {
      const list = await this.depts.find({ where: { curatorAgentId: Not(IsNull()) } });
      // «Совет директоров»: отчёты всех руководителей компании за неделю — одним письмом владельцу
      const due = new Map<string, AiDepartment[]>();
      for (const d of list) {
        const local = this.local(d.timezone || 'Europe/Istanbul');
        if (local.wd !== 1 || local.h < 9) continue;
        const [last] = await this.q<{ at: string }>(
          `SELECT created_at AS at FROM ai_agent_reports WHERE tenant_id = $1 AND report_type = 'curator_weekly' AND content_json->>'departmentId' = $2 ORDER BY created_at DESC LIMIT 1`,
          [d.tenantId, d.id],
        );
        if (last && Date.now() - new Date(last.at).getTime() < 6 * 86_400_000) continue;
        due.set(d.tenantId, [...(due.get(d.tenantId) || []), d]);
      }
      for (const [tenantId, ds] of due) {
        const reports: Array<Awaited<ReturnType<AiOfficeCuratorReportService['run']>>> = [];
        for (const d of ds) {
          const r = await this.run(tenantId, d.id, false).catch((e) => (this.log.warn(`curator report dept=${d.id}: ${(e as Error).message}`), null));
          if (r) reports.push(r);
        }
        if (reports.length) await this.sendBoard(tenantId, reports).catch((e) => this.log.warn(`board digest ${tenantId}: ${(e as Error).message}`));
      }
    } finally {
      this.running = false;
    }
  }

  private local(tz: string) {
    try {
      const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', hour: 'numeric', hourCycle: 'h23' }).formatToParts(new Date()).map((x) => [x.type, x.value]));
      return { wd: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(String(p.weekday)), h: Number(p.hour) };
    } catch {
      return { wd: new Date().getUTCDay(), h: new Date().getUTCHours() };
    }
  }

  /** Цифры отдела за 7 дней и предыдущие 7 (только из базы — модель их не придумывает). */
  private async metrics(d: AiDepartment) {
    const t = d.tenantId;
    const week = async (from: number, to: number) => {
      const [tasks] = await this.q<any>(
        `SELECT count(*) FILTER (WHERE status = 'done')::int done, count(*) FILTER (WHERE status = 'failed')::int failed
           FROM ai_office_tasks WHERE tenant_id = $1 AND department_id = $2 AND COALESCE(finished_at, updated_at) >= now() - ($3 || ' days')::interval AND COALESCE(finished_at, updated_at) < now() - ($4 || ' days')::interval`,
        [t, d.id, String(from), String(to)],
      );
      const [cur] = await this.q<any>(
        `SELECT count(*) FILTER (WHERE a.payload ? 'approvedByCurator')::int approved, count(*) FILTER (WHERE a.payload ? 'rejectedByCurator')::int revised,
                count(*) FILTER (WHERE a.payload ? 'curatorNote')::int escalated
           FROM ai_agent_actions a JOIN ai_agents g ON g.id = a.agent_id
          WHERE a.tenant_id = $1 AND g.department_id = $2 AND a.created_at >= now() - ($3 || ' days')::interval AND a.created_at < now() - ($4 || ' days')::interval`,
        [t, d.id, String(from), String(to)],
      );
      return { tasksDone: tasks?.done ?? 0, tasksFailed: tasks?.failed ?? 0, approved: cur?.approved ?? 0, revised: cur?.revised ?? 0, escalated: cur?.escalated ?? 0 };
    };
    const [w, p] = await Promise.all([week(7, 0), week(14, 7)]);
    const [wait] = await this.q<any>(`SELECT count(*)::int n FROM ai_office_tasks WHERE tenant_id = $1 AND department_id = $2 AND status = 'waiting'`, [t, d.id]);
    const out: Record<string, any> = { cur: { ...w, waiting: wait?.n ?? 0 }, prev: p };
    if (d.templateKey === 'content') {
      const content = async (from: number, to: number) => {
        const [r] = await this.q<any>(
          `SELECT count(DISTINCT post_id)::int published, COALESCE(sum((metrics->>'reach')::numeric), 0)::int reach,
                  COALESCE(sum(COALESCE((metrics->>'likes')::numeric,0) + COALESCE((metrics->>'comments')::numeric,0) + COALESCE((metrics->>'shares')::numeric,0) + COALESCE((metrics->>'saved')::numeric,0)), 0)::int eng
             FROM content_variants WHERE tenant_id = $1 AND status = 'published' AND published_at >= now() - ($2 || ' days')::interval AND published_at < now() - ($3 || ' days')::interval`,
          [t, String(from), String(to)],
        );
        const [l] = await this.q<any>(
          `SELECT count(*)::int n FROM leads WHERE "tenantId" = $1 AND deleted_at IS NULL AND "utmMedium" = 'social' AND "utmContent" ~ '^p[0-9a-f]{8}$'
              AND "createdAt" >= now() - ($2 || ' days')::interval AND "createdAt" < now() - ($3 || ' days')::interval`,
          [t, String(from), String(to)],
        );
        return { published: r?.published ?? 0, reach: r?.reach ?? 0, er: r?.reach ? Math.round((r.eng / r.reach) * 1000) / 10 : null, leads: l?.n ?? 0 };
      };
      const [cw, cp] = await Promise.all([content(7, 0), content(14, 7)]);
      const [plan] = await this.q<any>(
        `SELECT count(DISTINCT p.id) FILTER (WHERE v.publish_at BETWEEN now() AND now() + interval '14 days')::int planned,
                count(DISTINCT p.id) FILTER (WHERE p.owner_hold AND p.status = 'review')::int hold
           FROM content_posts p JOIN content_variants v ON v.post_id = p.id WHERE p.tenant_id = $1`,
        [t],
      );
      const top = await this.q<any>(
        `SELECT p.title, c.network, (v.metrics->>'reach')::int AS reach
           FROM content_variants v JOIN content_posts p ON p.id = v.post_id JOIN content_channels c ON c.id = v.channel_id
          WHERE v.tenant_id = $1 AND v.status = 'published' AND v.published_at > now() - interval '7 days' AND v.metrics IS NOT NULL
          ORDER BY (COALESCE((v.metrics->>'likes')::numeric,0) + COALESCE((v.metrics->>'comments')::numeric,0) + COALESCE((v.metrics->>'saved')::numeric,0)) DESC LIMIT 3`,
        [t],
      );
      Object.assign(out.cur, cw, { planned: plan?.planned ?? 0, hold: plan?.hold ?? 0 });
      Object.assign(out.prev, cp);
      out.topPosts = top;
    }
    return out;
  }

  /** Собрать отчёт (и разослать при deliver). Возвращает id отчёта и markdown. */
  async run(tenantId: string, departmentId: string, deliver: boolean) {
    const d = await this.depts.findOne({ where: { tenantId, id: departmentId } });
    if (!d) throw new BadRequestException('Department not found');
    const curator = await this.curators.curatorOf(d);
    if (!curator) throw new BadRequestException({ code: 'CURATOR_REQUIRED', message: 'Отчёты отдела готовит куратор — назначьте ИИ-сотрудника куратором отдела' });
    const lang = (await this.office.langOf(tenantId, d.id)) as Lang;
    const T = L[lang] || L.en;
    const m = await this.metrics(d);
    const langName = { ru: 'Russian', en: 'English', tr: 'Turkish' }[lang] || 'English';
    let summary = '';
    let focus = '';
    try {
      const r = await this.employees.completeForAgent(
        tenantId,
        curator,
        `You are ${curator.name}, the curator (manager) of the AI department "${d.name}". Write the weekly report for the owner in ${langName}. Use ONLY the numbers given; never invent numbers, clients or results. Department goal: ${d.mission || '-'}.
Return strict JSON {"summary": "<3–5 bullet points starting with • : what was done, what worked, what did not, changes vs the previous week>", "focus": "<3–5 bullet points starting with • : concrete priorities for the department next week that follow from these numbers — these become the department's plan>"}.`,
        `THIS WEEK: ${JSON.stringify(m.cur)}\nPREVIOUS WEEK: ${JSON.stringify(m.prev)}${m.topPosts?.length ? `\nTOP POSTS THIS WEEK: ${JSON.stringify(m.topPosts)}` : ''}`,
        { departmentId: d.id },
        { json: true },
      );
      const parsed = JSON.parse(String(r.text).replace(/```[a-z]*\n?/gi, '').replace(/```/g, '').trim());
      summary = String(parsed.summary || '').slice(0, 2500);
      focus = String(parsed.focus || '').slice(0, 2000);
    } catch (e) {
      this.log.warn(`curator report AI dept=${d.id}: ${(e as Error).message}`);
    }
    const day = new Date().toISOString().slice(0, 10);
    const rows: Array<[string, any, any]> = [
      [T.tasksDone, m.cur.tasksDone, m.prev.tasksDone],
      [T.tasksFailed, m.cur.tasksFailed, m.prev.tasksFailed],
      [T.approved, m.cur.approved, m.prev.approved],
      [T.revised, m.cur.revised, m.prev.revised],
      [T.escalated, m.cur.escalated, m.prev.escalated],
      [T.waiting, m.cur.waiting, '—'],
    ];
    if (d.templateKey === 'content') {
      rows.push([T.published, m.cur.published, m.prev.published], [T.reach, m.cur.reach, m.prev.reach], [T.er, m.cur.er != null ? `${m.cur.er}%` : '—', m.prev.er != null ? `${m.prev.er}%` : '—'], [T.leads, m.cur.leads, m.prev.leads], [T.planned, m.cur.planned, '—'], [T.hold, m.cur.hold, '—']);
    }
    const title = `${T.title} · ${d.name} · ${day}`;
    const md = `# ${title}\n\n## ${T.summary}\n${summary || '—'}\n\n## ${T.focus}\n${focus || '—'}\n\n## ${T.numbers}\n| | ${T.week} | ${T.prev} |\n|---|---|---|\n${rows.map((r) => `| ${r[0]} | ${r[1]} | ${r[2]} |`).join('\n')}\n`;
    const [rep] = await this.q<{ id: string }>(
      `INSERT INTO ai_agent_reports (tenant_id, agent_id, report_type, title, content_md, content_json, period_start, period_end, status)
       VALUES ($1, $2, 'curator_weekly', $3, $4, $5::jsonb, now() - interval '7 days', now(), 'generated') RETURNING id`,
      [tenantId, curator.id, title.slice(0, 255), md, JSON.stringify({ departmentId: d.id, focus, summary, metrics: m })],
    );
    if (deliver) {
      const sent: string[] = [];
      await this.employees.notifyOwners(tenantId, title, summary || focus || T.title, { link: '/ai-employees/reports', kind: 'curator_report' }).then(() => sent.push('in_app')).catch(() => undefined);
      const owners = await this.q<{ email: string }>(`SELECT email FROM users WHERE "tenantId" = $1 AND role IN ('owner','admin') AND status = 'active' AND email IS NOT NULL`, [tenantId]);
      const esc = (s: string) => escapeMailHtml(s).replace(/\n/g, '<br>');
      const html = `<h2 style="font-family:sans-serif">${escapeMailHtml(title)}</h2><h3>${T.summary}</h3><p>${esc(summary || '—')}</p><h3>${T.focus}</h3><p>${esc(focus || '—')}</p><table cellpadding="6" style="border-collapse:collapse;font-family:sans-serif;font-size:13px">${rows.map((r) => `<tr><td style="border-bottom:1px solid #eee">${escapeMailHtml(String(r[0]))}</td><td style="border-bottom:1px solid #eee"><b>${escapeMailHtml(String(r[1]))}</b></td><td style="border-bottom:1px solid #eee;color:#888">${escapeMailHtml(String(r[2]))}</td></tr>`).join('')}</table>`;
      for (const o of owners) {
        const r = await this.tenantMail.send(tenantId, { to: o.email, subject: title, html }).catch(() => ({ ok: false }) as any);
        if (r.ok) sent.push(o.email);
        else if (r.code === 'NO_MAILBOX') break;
      }
      if (sent.length) await this.q(`UPDATE ai_agent_reports SET status = 'sent', sent_to = $2::jsonb WHERE id = $1`, [rep.id, JSON.stringify(sent)]);
    }
    await this.office.addEvent({ tenantId, departmentId: d.id, agentId: curator.id, kind: 'curator', text: `${curator.name}: ${title}` });
    return { reportId: rep.id, title, contentMd: md, deptName: d.name, curatorName: curator.name, summary, focus, rows, lang };
  }

  /** Одно письмо и одно уведомление владельцу со сводкой всех руководителей отделов за неделю. */
  private async sendBoard(tenantId: string, reports: Array<Awaited<ReturnType<AiOfficeCuratorReportService['run']>>>) {
    const lang = reports[0].lang;
    const B = { ru: ['Совет директоров', 'Неделя ваших ИИ-отделов: итоги и фокус руководителей'], en: ['Board report', 'Your AI departments this week: results and focus from their heads'], tr: ['Yönetim kurulu raporu', 'YZ departmanlarınızın haftası: yöneticilerin özetleri ve odakları'] }[lang] || ['Board report', ''];
    const T = L[lang] || L.en;
    const day = new Date().toISOString().slice(0, 10);
    const title = `${B[0]} · ${day}`;
    const esc = (x: string) => escapeMailHtml(x).replace(/\n/g, '<br>');
    const html = `<h2 style="font-family:sans-serif;margin:0 0 4px">${escapeMailHtml(title)}</h2><p style="font-family:sans-serif;color:#666;margin:0 0 18px">${escapeMailHtml(B[1])}</p>${reports
      .map(
        (r) => `<div style="font-family:sans-serif;border:1px solid #eee;border-radius:12px;padding:14px 16px;margin:0 0 14px"><h3 style="margin:0 0 2px">${escapeMailHtml(r.deptName)}</h3><div style="color:#7a5af5;font-size:12px;margin:0 0 10px">${escapeMailHtml(r.curatorName)}</div><b>${T.summary}</b><p>${esc(r.summary || '—')}</p><b>${T.focus}</b><p>${esc(r.focus || '—')}</p><table cellpadding="4" style="border-collapse:collapse;font-size:12.5px">${r.rows.map((x) => `<tr><td style="color:#555">${escapeMailHtml(String(x[0]))}</td><td><b>${escapeMailHtml(String(x[1]))}</b></td><td style="color:#999">${escapeMailHtml(String(x[2]))}</td></tr>`).join('')}</table></div>`,
      )
      .join('')}`;
    const sent: string[] = [];
    await this.employees
      .notifyOwners(tenantId, title, reports.map((r) => `${r.deptName}: ${(r.summary || '').split('\n')[0]}`).join('\n').slice(0, 900), { link: '/ai-employees/reports', kind: 'curator_report' })
      .then(() => sent.push('in_app'))
      .catch(() => undefined);
    const owners = await this.q<{ email: string }>(`SELECT email FROM users WHERE "tenantId" = $1 AND role IN ('owner','admin') AND status = 'active' AND email IS NOT NULL`, [tenantId]);
    for (const o of owners) {
      const r = await this.tenantMail.send(tenantId, { to: o.email, subject: title, html }).catch(() => ({ ok: false }) as any);
      if (r.ok) sent.push(o.email);
      else if (r.code === 'NO_MAILBOX') break;
    }
    if (sent.length) await this.q(`UPDATE ai_agent_reports SET status = 'sent', sent_to = $2::jsonb WHERE id = ANY($1::uuid[])`, [reports.map((r) => r.reportId), JSON.stringify(sent)]);
  }
}
