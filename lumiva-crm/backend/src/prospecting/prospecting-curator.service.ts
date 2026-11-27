import { Inject, Injectable, Logger, forwardRef } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { AiEmployeesService } from '../ai-employees/ai-employees.service';
import { AiOfficeService } from '../ai-office/ai-office.service';
import { ProspectingOutreachService } from './prospecting-outreach.service';

/** Автопауза: от скольких писем за 14 дней считаем доли и какие доли опасны для почтового домена клиента. */
const GUARD_MIN_SENT = 20;
const GUARD_MAX_BOUNCE = 0.08;
const GUARD_MAX_UNSUB = 0.05;
/** Команда отделу «улучшить предложение»: после N писем за 7 дней без единого ответа, не чаще раза в неделю. */
const COMMAND_MIN_SENT = 30;

type Verdict = { decision: 'approve' | 'revise' | 'escalate'; comment: string };

const T = {
  ru: {
    paused_bounces: (seg: string, pct: number) => `Рассылка «${seg}» на паузе: ${pct}% писем не доставлено за 14 дней — это вредит репутации вашей почты. Проверьте адреса и включите снова.`,
    paused_unsubs: (seg: string, pct: number) => `Рассылка «${seg}» на паузе: ${pct}% получателей отписались за 14 дней — предложение не подходит сегменту. Поправьте текст и включите снова.`,
    reportTitle: 'Рассылка: отчёт куратора',
    cmdTitle: (seg: string) => `Рассылка «${seg}»: нет ответов — улучшить предложение`,
    cmdDetails: (seg: string, sent: number, offer: string) => `За 7 дней отправлено ${sent} писем по сегменту «${seg}», ответов нет. Текущее предложение:\n\n${offer}\n\nПредложи 2 варианта предложения (до 600 знаков каждый), конкретнее под этот тип бизнеса: какую проблему решаем, какой результат, почему ответить стоит. Без выдуманных цен и фактов. Владелец выберет и вставит вариант в «Поиск клиентов → Рассылка».`,
    head: '| Сегмент | Отправлено | Не доставлено | Ответили | Лиды | Отписались | На согласовании |',
  },
  en: {
    paused_bounces: (seg: string, pct: number) => `Outreach «${seg}» paused: ${pct}% of emails bounced in 14 days — this hurts your mailbox reputation. Check the addresses and turn it back on.`,
    paused_unsubs: (seg: string, pct: number) => `Outreach «${seg}» paused: ${pct}% of recipients unsubscribed in 14 days — the offer does not fit the segment. Adjust the text and turn it back on.`,
    reportTitle: 'Outreach: curator report',
    cmdTitle: (seg: string) => `Outreach «${seg}»: no replies — improve the offer`,
    cmdDetails: (seg: string, sent: number, offer: string) => `${sent} emails were sent to «${seg}» in 7 days with no replies. Current offer:\n\n${offer}\n\nPropose 2 offer variants (up to 600 characters each), more specific to this business type: what problem we solve, what result, why it is worth replying. No invented prices or facts. The owner will pick one and paste it into Prospecting → Outreach.`,
    head: '| Segment | Sent | Bounced | Replied | Leads | Unsubscribed | Awaiting approval |',
  },
  tr: {
    paused_bounces: (seg: string, pct: number) => `«${seg}» gönderimi duraklatıldı: 14 günde e-postaların %${pct}'i iletilemedi — bu, e-posta itibarınıza zarar verir. Adresleri kontrol edip yeniden açın.`,
    paused_unsubs: (seg: string, pct: number) => `«${seg}» gönderimi duraklatıldı: 14 günde alıcıların %${pct}'i abonelikten çıktı — teklif segmente uymuyor. Metni düzeltip yeniden açın.`,
    reportTitle: 'Gönderim: küratör raporu',
    cmdTitle: (seg: string) => `«${seg}» gönderimi: yanıt yok — teklifi iyileştir`,
    cmdDetails: (seg: string, sent: number, offer: string) => `7 günde «${seg}» segmentine ${sent} e-posta gönderildi, yanıt yok. Mevcut teklif:\n\n${offer}\n\nBu iş türüne daha özel 2 teklif seçeneği öner (her biri en fazla 600 karakter): hangi sorunu çözüyoruz, ne sonuç veriyoruz, neden yanıt vermeye değer. Uydurma fiyat veya bilgi yok. Sahibi birini seçip Müşteri bulma → Gönderim’e ekleyecek.`,
    head: '| Segment | Gönderilen | İletilemeyen | Yanıtlayan | Lead | Çıkan | Onay bekleyen |',
  },
};
const tr = (lang: string) => T[(lang in T ? lang : 'en') as keyof typeof T];

/**
 * Куратор рассылки (md/prospecting_plan.md, этап 4). Куратор отдела ИИ-офиса (ai_departments.curator_agent_id)
 * проверяет черновики писем на согласовании; при «Куратор утверждает» сам утверждает, возвращает на
 * переписку (1 раз) или оставляет владельцу. Автопауза при высокой доле недоставленных/отписок — всегда,
 * даже без куратора. Раз в день куратор пишет отчёт по воронке сегментов и даёт отделу задание, если ответов нет.
 */
@Injectable()
export class ProspectingCuratorService {
  private readonly log = new Logger(ProspectingCuratorService.name);
  private busy = false;

  constructor(
    private readonly ds: DataSource,
    @Inject(forwardRef(() => AiEmployeesService)) private readonly aiEmployees: AiEmployeesService,
    @Inject(forwardRef(() => AiOfficeService)) private readonly office: AiOfficeService,
    private readonly outreach: ProspectingOutreachService,
  ) {}

  private q = (sql: string, params?: unknown[]) => this.ds.query(sql, params);

  @Cron('5,25,45 * * * *')
  async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      await this.guard().catch((e) => this.log.warn(`guard: ${(e as Error).message}`));
      await this.reviewDrafts().catch((e) => this.log.warn(`review: ${(e as Error).message}`));
      await this.daily().catch((e) => this.log.warn(`daily: ${(e as Error).message}`));
    } finally {
      this.busy = false;
    }
  }

  // ───────────────────────── автопауза ─────────────────────────

  async guard() {
    const rows: any[] = await this.q(
      `SELECT o."id", o."tenantId", o."folderId", o."departmentId", f."country", f."city", f."businessType", d."language" AS "deptLang", d."curator_agent_id" AS "curatorId",
              (SELECT count(*)::int FROM prospect_messages m WHERE m."folderId" = o."folderId" AND m."status" = 'sent' AND m."sentAt" > now() - interval '14 days') AS "sent",
              (SELECT count(*)::int FROM prospects p WHERE p."folderId" = o."folderId" AND p."status" = 'bounced' AND p."lastSentAt" > now() - interval '14 days') AS "bounced",
              (SELECT count(*)::int FROM prospects p WHERE p."folderId" = o."folderId" AND p."status" = 'unsubscribed' AND p."lastSentAt" > now() - interval '14 days') AS "unsubs"
         FROM prospect_outreach o JOIN prospect_folders f ON f."id" = o."folderId" LEFT JOIN ai_departments d ON d."id" = o."departmentId"
        WHERE o."enabled" = true`,
    );
    for (const r of rows) {
      if (r.sent < GUARD_MIN_SENT) continue;
      const b = r.bounced / r.sent;
      const u = r.unsubs / r.sent;
      const code = b > GUARD_MAX_BOUNCE ? 'paused_bounces' : u > GUARD_MAX_UNSUB ? 'paused_unsubs' : null;
      if (!code) continue;
      await this.q(`UPDATE prospect_outreach SET "enabled" = false, "lastError" = $2, "updatedAt" = now() WHERE "id" = $1`, [r.id, code]);
      const lang = String(r.deptLang || 'ru').slice(0, 2);
      const seg = `${r.country} / ${r.city} / ${r.businessType}`;
      const L = tr(lang);
      const text = code === 'paused_bounces' ? L.paused_bounces(seg, Math.round(b * 100)) : L.paused_unsubs(seg, Math.round(u * 100));
      if (r.departmentId) await this.office.addEvent({ tenantId: r.tenantId, departmentId: r.departmentId, kind: 'curator', text, level: 'warn' });
      if (r.curatorId) await this.log_(r.tenantId, r.curatorId, 'prospecting.paused', text, 'failed');
    }
  }

  // ───────────────────────── проверка черновиков ─────────────────────────

  async reviewDrafts() {
    const rows: any[] = await this.q(
      `SELECT m."id", m."tenantId", m."prospectId", m."step", m."subject", m."body", m."revision", m."toEmail",
              o."id" AS "outreachId", o."offer", o."segmentOffer", o."curatorApproves", o."departmentId", f."country", f."city", f."businessType",
              d."name" AS "deptName", d."mission", d."curator_agent_id" AS "curatorId", d."language" AS "deptLang",
              p."gName", p."gWebsite"
         FROM prospect_messages m
         JOIN prospect_outreach o ON o."folderId" = m."folderId" AND o."enabled" = true
         JOIN prospect_folders f ON f."id" = m."folderId"
         JOIN ai_departments d ON d."id" = o."departmentId" AND d."status" = 'active' AND d."curator_agent_id" IS NOT NULL
         JOIN prospects p ON p."id" = m."prospectId"
        WHERE m."status" = 'pending_approval' AND m."curatorVerdict" IS NULL
        ORDER BY m."createdAt" LIMIT 15`,
    );
    for (const m of rows) {
      const curator = await this.aiEmployees.agentEntity(m.tenantId, m.curatorId).catch(() => null);
      if (!curator || curator.status !== 'active') continue;
      const v = await this.verdict(m, curator);
      if (!v) continue;
      await this.q(`UPDATE prospect_messages SET "curatorVerdict" = $2, "curatorComment" = $3, "updatedAt" = now() WHERE "id" = $1`, [m.id, v.decision, v.comment]);
      if (!m.curatorApproves) continue; // только подсказка владельцу
      if (v.decision === 'approve') {
        await this.outreach.approve(m.tenantId, m.id, null, {}).catch((e) => this.log.warn(`curator approve ${m.id}: ${(e as Error).message}`));
      } else if (v.decision === 'revise' && m.step === 1 && Number(m.revision) < 1) {
        // переписать один раз с замечанием куратора; дальше — владельцу
        await this.q(`DELETE FROM prospect_messages WHERE "id" = $1 AND "status" = 'pending_approval'`, [m.id]);
        await this.q(
          `UPDATE prospects SET "status" = 'new', "curatorNote" = $2, "draftRevision" = "draftRevision" + 1, "updatedAt" = now() WHERE "id" = $1`,
          [m.prospectId, v.comment],
        );
      }
    }
  }

  private async verdict(m: any, curator: any): Promise<Verdict | null> {
    const lang = String(m.deptLang || 'ru').slice(0, 2);
    const langName = lang === 'ru' ? 'Russian' : lang === 'tr' ? 'Turkish' : 'English';
    const system = `You are ${curator.name}, curator of the AI department "${m.deptName}"${m.mission ? ` (goal: ${String(m.mission).slice(0, 300)})` : ''}. The department drafted a B2B cold email to a company found by prospecting. You check it before it is sent from the owner's mailbox.
Decide:
- "approve" — specific to this company and business type, polite, short, one clear call to action, consistent with the offer, no invented facts/prices/discounts/client names, no links, not spammy (no ALL CAPS, no "100% free", no excessive exclamation marks), correct language.
- "revise" — fixable problems: generic text, too long, wrong language, pushy tone, unclear call to action, claims not in the offer. Say exactly what to change.
- "escalate" — legal/money promises, sensitive topics or anything you are unsure about — the owner decides.
Return strict JSON: {"decision":"approve|revise|escalate","comment":"<one short sentence in ${langName}>"}`;
    const prompt = `VERIFIED PRODUCT FACTS (from the owner):\n${String(m.offer).slice(0, 2000)}\n\nAPPROVED SEGMENT OFFER:\n${String(m.segmentOffer || m.offer).slice(0, 2000)}\n\nSEGMENT: ${m.country} / ${m.city} / ${m.businessType}\nRECIPIENT: ${m.gName || m.toEmail}${m.gWebsite ? ` (${m.gWebsite})` : ''}\nEMAIL #${m.step}\nSubject: ${m.subject}\n\n${String(m.body).slice(0, 4000)}`;
    try {
      const r = await this.aiEmployees.completeForAgent(m.tenantId, curator, system, prompt, { departmentId: m.departmentId }, { json: true });
      const j = JSON.parse(String(r.text).replace(/```[a-z]*\n?/gi, '').replace(/```/g, '').trim()) as Partial<Verdict>;
      const decision = j.decision === 'approve' || j.decision === 'revise' || j.decision === 'escalate' ? j.decision : null;
      return decision ? { decision, comment: String(j.comment ?? '').slice(0, 400) } : null;
    } catch (e) {
      this.log.warn(`verdict ${m.id}: ${(e as Error).message}`);
      return null;
    }
  }

  // ───────────────────────── ежедневный отчёт и команды отделу ─────────────────────────

  private localHour(tz: string | null): number {
    try {
      return Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz || 'UTC', hour: '2-digit', hour12: false }).format(new Date()));
    } catch {
      return new Date().getUTCHours();
    }
  }

  async daily() {
    const depts: any[] = await this.q(
      `SELECT DISTINCT d."id", d."tenant_id" AS "tenantId", d."name", d."timezone", d."language", d."curator_agent_id" AS "curatorId",
              c."settings" -> 'prospectingCurator' ->> 'lastReportDate' AS "lastReportDate"
         FROM prospect_outreach o
         JOIN ai_departments d ON d."id" = o."departmentId" AND d."status" = 'active' AND d."curator_agent_id" IS NOT NULL
         JOIN ai_agents c ON c."id" = d."curator_agent_id" AND c."status" = 'active'
        WHERE o."enabled" = true OR o."updatedAt" > now() - interval '7 days'`,
    );
    const today = new Date().toISOString().slice(0, 10);
    for (const d of depts) {
      if (d.lastReportDate === today || this.localHour(d.timezone) < 9) continue;
      await this.q(
        `UPDATE ai_agents SET "settings" = COALESCE("settings", '{}'::jsonb) || jsonb_build_object('prospectingCurator', jsonb_build_object('lastReportDate', $2::text)) WHERE "id" = $1`,
        [d.curatorId, today],
      );
      await this.report(d).catch((e) => this.log.warn(`report dept=${d.id}: ${(e as Error).message}`));
    }
  }

  private async report(d: any) {
    const lang = String(d.language || 'ru').slice(0, 2);
    const L = tr(lang);
    const segs: any[] = await this.q(
      `SELECT o."id", o."folderId", o."offer", o."segmentOffer", o."enabled", o."lastError", o."lastCommandAt", f."country", f."city", f."businessType",
              (SELECT count(*)::int FROM prospect_messages m WHERE m."folderId" = o."folderId" AND m."status" = 'sent' AND m."sentAt" > now() - interval '7 days') AS "sent",
              (SELECT count(*)::int FROM prospect_messages m WHERE m."folderId" = o."folderId" AND m."status" = 'pending_approval') AS "pending",
              (SELECT count(*)::int FROM prospects p WHERE p."folderId" = o."folderId" AND p."status" = 'bounced' AND p."lastSentAt" > now() - interval '7 days') AS "bounced",
              (SELECT count(*)::int FROM prospects p WHERE p."folderId" = o."folderId" AND p."repliedAt" > now() - interval '7 days') AS "replied",
              (SELECT count(*)::int FROM prospects p WHERE p."folderId" = o."folderId" AND p."leadId" IS NOT NULL AND p."repliedAt" > now() - interval '7 days') AS "leads",
              (SELECT count(*)::int FROM prospects p WHERE p."folderId" = o."folderId" AND p."status" = 'unsubscribed' AND p."updatedAt" > now() - interval '7 days') AS "unsubs"
         FROM prospect_outreach o JOIN prospect_folders f ON f."id" = o."folderId"
        WHERE o."departmentId" = $1`,
      [d.id],
    );
    if (!segs.length) return;
    const facts = segs.map((s) => ({
      segment: `${s.country} / ${s.city} / ${s.businessType}`,
      enabled: s.enabled,
      lastError: s.lastError,
      sent: s.sent,
      bounced: s.bounced,
      replied: s.replied,
      leads: s.leads,
      unsubscribed: s.unsubs,
      pending: s.pending,
    }));
    if (!facts.some((f) => f.sent || f.pending || f.lastError)) return; // нечего докладывать

    const curator = await this.aiEmployees.agentEntity(d.tenantId, d.curatorId).catch(() => null);
    let summary = '';
    if (curator) {
      const langName = lang === 'ru' ? 'Russian' : lang === 'tr' ? 'Turkish' : 'English';
      try {
        const r = await this.aiEmployees.completeForAgent(
          d.tenantId,
          curator,
          `You are ${curator.name}, curator of the AI department "${d.name}" that runs B2B outreach to companies found by prospecting. Write a short report for the owner in ${langName}: 3–6 bullet points — what works (reply rate by segment), what does not, risks (bounces, unsubscribes, emails waiting for approval) and concrete next steps. Use ONLY the numbers given; do not invent anything.`,
          `Last 7 days by segment (JSON):\n${JSON.stringify(facts)}`,
          { departmentId: d.id },
        );
        summary = String(r.text || '').trim();
      } catch (e) {
        this.log.warn(`report summary dept=${d.id}: ${(e as Error).message}`);
      }
    }
    const table = [L.head, '|---|---|---|---|---|---|---|', ...facts.map((f) => `| ${f.segment} | ${f.sent} | ${f.bounced} | ${f.replied} | ${f.leads} | ${f.unsubscribed} | ${f.pending} |`)].join('\n');
    await this.q(
      `INSERT INTO ai_agent_reports ("tenant_id", "agent_id", "report_type", "title", "content_md", "content_json", "period_start", "period_end", "status")
       VALUES ($1, $2, 'prospecting_curator', $3, $4, $5::jsonb, now() - interval '7 days', now(), 'generated')`,
      [d.tenantId, d.curatorId, `${L.reportTitle} · ${new Date().toISOString().slice(0, 10)}`, `${summary ? `${summary}\n\n` : ''}${table}`, JSON.stringify({ departmentId: d.id, segments: facts })],
    );
    await this.log_(d.tenantId, d.curatorId, 'prospecting.report', L.reportTitle, 'success');

    // команда отделу: много писем и ни одного ответа — переписать предложение (не чаще раза в неделю на сегмент)
    for (const s of segs) {
      if (!s.enabled || s.sent < COMMAND_MIN_SENT || s.replied > 0) continue;
      if (s.lastCommandAt && Date.now() - new Date(s.lastCommandAt).getTime() < 7 * 86_400_000) continue;
      const seg = `${s.country} / ${s.city} / ${s.businessType}`;
      await this.office
        .createTask(d.tenantId, {
          departmentId: d.id,
          title: L.cmdTitle(seg).slice(0, 250),
          details: L.cmdDetails(seg, s.sent, String(s.segmentOffer || s.offer).slice(0, 3000)),
          source: 'program',
          sourceRef: `prospecting:offer:${s.folderId}:${new Date().toISOString().slice(0, 10)}`,
          priority: 2,
        })
        .catch((e) => this.log.warn(`command dept=${d.id}: ${(e as Error).message}`));
      await this.q(`UPDATE prospect_outreach SET "lastCommandAt" = now() WHERE "id" = $1`, [s.id]);
    }
  }

  private async log_(tenantId: string, agentId: string, eventType: string, text: string, status: string) {
    await this.q(
      `INSERT INTO ai_agent_logs ("tenant_id", "agent_id", "event_type", "target_type", "output_summary", "status") VALUES ($1, $2, $3, 'prospecting', $4, $5)`,
      [tenantId, agentId, eventType, text.slice(0, 1000), status],
    );
  }
}
