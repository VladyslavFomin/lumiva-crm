import { BadRequestException, Injectable, InternalServerErrorException, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import axios from 'axios';
import * as cheerio from 'cheerio';
import { createHmac, timingSafeEqual } from 'crypto';
import { TenantMailService } from '../mail/tenant-mail.service';
import { AiOpenAiService } from '../ai/ai-openai.service';
import { AiAssistantService } from '../ai/ai-assistant.service';
import { AiQuotaService } from '../ai/ai-quota.service';
import { LeadsService } from '../leads/leads.service';
import { tenantFrontend } from '../common/tenant-branding.util';
import { getTenantAccessState } from '../tenants/tenant-status.util';
import { PROSPECTING_COMPONENT, PROSPECTING_QUOTA } from './prospecting.constants';

const ym = () => new Date().toISOString().slice(0, 7);
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const clean = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);

export type OutreachSettings = {
  enabled: boolean;
  departmentId: string | null;
  /** Базовые проверенные сведения о продукте и условиях, заданные владельцем. */
  offer: string;
  /** Предложение для конкретного сегмента, подготовленное отделом и утверждаемое владельцем. */
  segmentOffer: string;
  language: string;
  steps: number[];
  approveFirst: number;
  dailyLimit: number;
  /** куратор отдела (ИИ-сотрудник) утверждает письма на согласовании вместо владельца */
  curatorApproves: boolean;
};

const LANGS = ['auto', 'ru', 'en', 'tr', 'uk', 'de'] as const;

/** Язык письма по стране папки, если в настройках «авто». */
function langForCountry(country: string): string {
  const c = country.trim().toLowerCase();
  if (/(t[uü]rk|турц|turkey)/.test(c)) return 'tr';
  if (/(росси|russia|рф)/.test(c)) return 'ru';
  if (/(укра|ukrain)/.test(c)) return 'uk';
  if (/(german|deutsch|герман)/.test(c)) return 'de';
  if (/(казах|kazakh|беларус|belarus|кыргыз|kyrgyz|узбек|uzbek)/.test(c)) return 'ru';
  return 'en';
}

const LANG_NAME: Record<string, string> = { ru: 'Russian', en: 'English', tr: 'Turkish', uk: 'Ukrainian', de: 'German' };

const FOOTER: Record<string, { unsub: string; why: string }> = {
  ru: { unsub: 'Отписаться от писем', why: 'Вы получили это письмо, потому что адрес опубликован на сайте вашей компании.' },
  en: { unsub: 'Unsubscribe', why: 'You received this email because this address is published on your company website.' },
  tr: { unsub: 'Abonelikten çık', why: 'Bu e-postayı, adres şirketinizin web sitesinde yayımlandığı için aldınız.' },
  uk: { unsub: 'Відписатися від листів', why: 'Ви отримали цей лист, бо адресу опубліковано на сайті вашої компанії.' },
  de: { unsub: 'Abmelden', why: 'Sie erhalten diese E-Mail, weil diese Adresse auf Ihrer Firmenwebsite veröffentlicht ist.' },
};

const UNSUB_PAGE: Record<string, { title: string; text: string; bad: string }> = {
  ru: { title: 'Вы отписались', text: 'Больше писем с предложениями на этот адрес не будет.', bad: 'Ссылка недействительна.' },
  en: { title: 'You are unsubscribed', text: 'You will not receive any more offers at this address.', bad: 'This link is not valid.' },
  tr: { title: 'Abonelikten çıktınız', text: 'Bu adrese artık teklif e-postası gönderilmeyecek.', bad: 'Bu bağlantı geçerli değil.' },
  uk: { title: 'Ви відписалися', text: 'Більше листів із пропозиціями на цю адресу не буде.', bad: 'Посилання недійсне.' },
  de: { title: 'Sie sind abgemeldet', text: 'Sie erhalten an diese Adresse keine weiteren Angebote.', bad: 'Dieser Link ist ungültig.' },
};

function unsubSecret(): string {
  return `${process.env.JWT_SECRET || 'lumiva'}:prospect-unsubscribe`;
}

/** Токен отписки: base64url(tenantId|email|lang).подпись — без записи в БД, подделать нельзя. */
export function unsubToken(tenantId: string, email: string, lang: string): string {
  const payload = Buffer.from(`${tenantId}|${email.toLowerCase()}|${lang}`).toString('base64url');
  const sig = createHmac('sha256', unsubSecret()).update(payload).digest('base64url').slice(0, 32);
  return `${payload}.${sig}`;
}

export function parseUnsubToken(token: string): { tenantId: string; email: string; lang: string } | null {
  const [payload, sig] = String(token || '').split('.');
  if (!payload || !sig) return null;
  const expect = createHmac('sha256', unsubSecret()).update(payload).digest('base64url').slice(0, 32);
  if (sig.length !== expect.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expect))) return null;
  const [tenantId, email, lang] = Buffer.from(payload, 'base64url').toString('utf8').split('|');
  return tenantId && email ? { tenantId, email, lang: lang || 'en' } : null;
}

/**
 * Рассылка предложений найденным компаниям (md/prospecting_plan.md, этап 3). Владелец — отдел ИИ-офиса,
 * выбранный в настройках рассылки папки: пока отдел не активен, рассылка стоит. Письмо пишет ИИ под
 * конкретную компанию (по тексту её сайта и предложению из настроек), первые N писем сегмента
 * утверждает человек, дальше — автоматически. В каждом письме ссылка на отписку; стоп-лист проверяется
 * перед каждой отправкой. Ответ компании → лид, отказ почтового сервера → «не доставлено».
 */
@Injectable()
export class ProspectingOutreachService {
  private readonly log = new Logger(ProspectingOutreachService.name);
  private ticking = false;

  constructor(
    private readonly ds: DataSource,
    private readonly mail: TenantMailService,
    private readonly openai: AiOpenAiService,
    private readonly assistant: AiAssistantService,
    private readonly quota: AiQuotaService,
    private readonly leads: LeadsService,
  ) {}

  private q = (sql: string, params?: unknown[]) => this.ds.query(sql, params);

  // ───────────────────────── настройки ─────────────────────────

  private async folder(tenantId: string, folderId: string) {
    const [f] = await this.q(`SELECT * FROM prospect_folders WHERE "id" = $1 AND "tenantId" = $2`, [folderId, tenantId]);
    if (!f) throw new NotFoundException('Folder not found');
    return f;
  }

  async getSettings(tenantId: string, folderId: string) {
    const f = await this.folder(tenantId, folderId);
    const [o] = await this.q(`SELECT * FROM prospect_outreach WHERE "folderId" = $1`, [folderId]);
    const departments = await this.q(
      `SELECT d."id", d."name", d."status", d."template_key" AS "templateKey", c."id" AS "curatorId", c."name" AS "curatorName", c."status" AS "curatorStatus"
         FROM ai_departments d LEFT JOIN ai_agents c ON c."id" = d."curator_agent_id"
        WHERE d."tenant_id" = $1 ORDER BY d."sort", d."created_at"`,
      [tenantId],
    );
    const [counts] = await this.q(
      `SELECT count(*) FILTER (WHERE "status" = 'pending_approval')::int AS "pending",
              count(*) FILTER (WHERE "status" = 'sent')::int AS "sent",
              count(*) FILTER (WHERE "status" = 'sent' AND "sentAt" >= date_trunc('day', now()))::int AS "sentToday",
              count(*) FILTER (WHERE "status" = 'failed')::int AS "failed"
         FROM prospect_messages WHERE "folderId" = $1`,
      [folderId],
    );
    const [u] = await this.q(`SELECT "emailsSent" FROM prospect_usage WHERE "tenantId" = $1 AND "periodYm" = $2`, [tenantId, ym()]);
    const sender = await this.mail.status(tenantId).catch(() => null);
    return {
      settings: {
        enabled: !!o?.enabled,
        departmentId: o?.departmentId ?? null,
        offer: o?.offer ?? '',
        segmentOffer: o?.segmentOffer ?? '',
        language: o?.language ?? 'auto',
        steps: (o?.steps as number[]) ?? [0, 4, 9],
        approveFirst: o?.approveFirst ?? 10,
        dailyLimit: o?.dailyLimit ?? 30,
        curatorApproves: !!o?.curatorApproves,
      } as OutreachSettings,
      approvedCount: o?.approvedCount ?? 0,
      lastError: o?.lastError ?? null,
      autoLanguage: langForCountry(f.country),
      departments,
      counts,
      monthSent: Number(u?.emailsSent || 0),
      monthLimit: PROSPECTING_QUOTA.emailsPerMonth,
      sender: sender ? { email: sender.senderEmail, reason: sender.reason } : null,
    };
  }

  async saveSettings(tenantId: string, folderId: string, body: Partial<OutreachSettings>) {
    await this.folder(tenantId, folderId);
    const offer = clean(body.offer, 4000);
    const segmentOffer = clean(body.segmentOffer, 4000);
    const language = (LANGS as readonly string[]).includes(String(body.language)) ? String(body.language) : 'auto';
    const steps = [...new Set((Array.isArray(body.steps) ? body.steps : [0, 4, 9]).map((x) => Math.round(Number(x))).filter((x) => Number.isFinite(x) && x >= 0 && x <= 60))]
      .sort((a, b) => a - b)
      .slice(0, 4);
    if (!steps.length || steps[0] !== 0) steps.unshift(0);
    const approveFirst = Math.max(0, Math.min(100, Math.round(Number(body.approveFirst ?? 10))));
    const dailyLimit = Math.max(1, Math.min(200, Math.round(Number(body.dailyLimit ?? 30))));
    let departmentId: string | null = body.departmentId ? String(body.departmentId) : null;
    if (departmentId) {
      const [d] = await this.q(`SELECT "id" FROM ai_departments WHERE "id" = $1 AND "tenant_id" = $2`, [departmentId, tenantId]);
      if (!d) departmentId = null;
    }
    const enabled = !!body.enabled;
    const curatorApproves = !!body.curatorApproves;
    if (enabled && !departmentId) throw new BadRequestException({ code: 'OUTREACH_DEPARTMENT_REQUIRED', message: 'Choose the AI office department that runs the outreach' });
    if (enabled && offer.length < 30) throw new BadRequestException({ code: 'OUTREACH_OFFER_REQUIRED', message: 'Describe your offer (at least 30 characters)' });
    if (enabled && segmentOffer.length < 30) throw new BadRequestException({ code: 'OUTREACH_SEGMENT_OFFER_REQUIRED', message: 'Generate and approve the segment-specific offer before enabling outreach' });
    await this.q(
      `INSERT INTO prospect_outreach ("tenantId", "folderId", "departmentId", "enabled", "offer", "segmentOffer", "language", "steps", "approveFirst", "dailyLimit", "curatorApproves")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT ("folderId") DO UPDATE SET "departmentId" = $3, "enabled" = $4, "offer" = $5, "segmentOffer" = $6, "language" = $7, "steps" = $8,
              "approveFirst" = $9, "dailyLimit" = $10, "curatorApproves" = $11, "lastError" = NULL, "updatedAt" = now()`,
      [tenantId, folderId, departmentId, enabled, offer, segmentOffer, language, steps, approveFirst, dailyLimit, curatorApproves],
    );
    return this.getSettings(tenantId, folderId);
  }

  async generateSegmentOffer(
    tenantId: string,
    folderId: string,
    input: { offer?: string; departmentId?: string | null; language?: string },
  ) {
    const f = await this.folder(tenantId, folderId);
    const facts = clean(input.offer, 4000);
    if (facts.length < 30) throw new BadRequestException('Describe your product and verified benefits first (at least 30 characters)');
    const departmentId = clean(input.departmentId, 80);
    const [department] = await this.q(
      `SELECT "name", "mission" FROM ai_departments WHERE "id" = $1 AND "tenant_id" = $2`,
      [departmentId, tenantId],
    );
    if (!department) throw new BadRequestException('Choose an AI office department first');
    const requestedLanguage = String(input.language || 'auto');
    const language = requestedLanguage === 'auto' ? langForCountry(f.country) : requestedLanguage;
    if (!(LANGS as readonly string[]).includes(language)) throw new BadRequestException('Unsupported email language');
    const [tenant] = await this.q(`SELECT "name" FROM tenants WHERE "id" = $1`, [tenantId]);
    const system =
      `You are the sales department "${department.name}"${department.mission ? ` (${String(department.mission).slice(0, 400)})` : ''} at "${tenant?.name || 'the company'}". ` +
      `Create a concise, relevant B2B cooperation offer for the specified business segment, in ${LANG_NAME[language] || 'English'}. ` +
      `Use only the supplied product facts. Do not invent capabilities, results, prices, discounts, customers, or guarantees. ` +
      `If the facts do not support a specific benefit, keep the offer general and honest. Return only the offer text, ready to guide personalized emails.`;
    const prompt =
      `Verified product facts and constraints:\n${facts}\n\n` +
      `Target segment: ${f.businessType}, ${f.city}, ${f.country}.\n` +
      `Prepare a short segment-specific cooperation proposition. Explain the relevant value and a natural next step without claiming unverified local-market facts.`;
    const segmentOffer = clean(await this.completeAi(tenantId, system, prompt, 'prospecting_segment_offer'), 4000);
    if (segmentOffer.length < 30) throw new BadRequestException('AI did not produce a usable segment offer. Please try again.');
    return { segmentOffer };
  }

  async sendTest(
    tenantId: string,
    folderId: string,
    input: { offer?: string; segmentOffer?: string; departmentId?: string | null; language?: string },
  ) {
    const f = await this.folder(tenantId, folderId);
    const facts = clean(input.offer, 4000);
    const segmentOffer = clean(input.segmentOffer, 4000);
    if (facts.length < 30 || segmentOffer.length < 30) {
      throw new BadRequestException('Add verified product facts and approve a segment offer before sending a test');
    }
    const [department] = await this.q(
      `SELECT "name", "mission" FROM ai_departments WHERE "id" = $1 AND "tenant_id" = $2`,
      [clean(input.departmentId, 80), tenantId],
    );
    if (!department) throw new BadRequestException('Choose an AI office department first');
    const status = await this.mail.status(tenantId);
    const recipient = status.account?.email;
    if (!recipient || !status.senderEmail) throw new BadRequestException('Connect and select a sending mailbox in Email first');
    const [tenant] = await this.q(`SELECT "name" FROM tenants WHERE "id" = $1`, [tenantId]);
    const [sample] = await this.q(
      `SELECT "gName", "gWebsite", "gAddress", "email" FROM prospects
        WHERE "folderId" = $1 ORDER BY CASE "fit" WHEN 'hot' THEN 0 WHEN 'warm' THEN 1 ELSE 2 END, "createdAt" LIMIT 1`,
      [folderId],
    );
    const requestedLanguage = String(input.language || 'auto');
    const language = requestedLanguage === 'auto' ? langForCountry(f.country) : requestedLanguage;
    if (!(LANGS as readonly string[]).includes(language)) throw new BadRequestException('Unsupported email language');
    const context = {
      tenantId,
      tenantName: tenant?.name || 'Your company',
      departmentId: input.departmentId,
      deptName: department.name,
      deptMission: department.mission,
      offer: facts,
      segmentOffer,
      businessType: f.businessType,
      city: f.city,
      country: f.country,
      folderId,
    };
    const example = {
      gName: sample?.gName || f.businessType,
      gWebsite: sample?.gWebsite || null,
      gAddress: sample?.gAddress || null,
      email: sample?.email || 'example@invalid.local',
    };
    const email = await this.generateEmail(context, example, 1, language);
    const testLabel = language === 'ru' ? 'ТЕСТОВОЕ ПИСЬМО' : language === 'tr' ? 'TEST E-POSTASI' : 'TEST EMAIL';
    const note = language === 'ru'
      ? `Это тестовое письмо, отправленное на ваш подключённый ящик. Оно подготовлено для примера: ${example.gName}. Компания из базы клиентов его не получала.`
      : language === 'tr'
        ? `Bu test e-postası bağlı posta kutunuza gönderildi. Örnek şirket: ${example.gName}. Listedeki şirkete gönderilmedi.`
        : `This test email was sent to your connected mailbox. Sample company: ${example.gName}. The prospect did not receive it.`;
    const paras = email.body.split(/\n{2,}/).map((x) => `<p style="margin:0 0 12px">${esc(x).replace(/\n/g, '<br>')}</p>`).join('');
    const result = await this.mail.send(tenantId, {
      to: recipient,
      subject: `[${testLabel}] ${email.subject}`,
      html: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#222"><p style="padding:10px;background:#fff3cd">${esc(note)}</p>${paras}</div>`,
      text: `${note}\n\n${email.body}`,
    });
    if (!result.ok) throw new InternalServerErrorException(`Test email could not be sent: ${result.error}`);
    return { ok: true, to: recipient, from: result.from, subject: `[${testLabel}] ${email.subject}` };
  }

  private async completeAi(tenantId: string, system: string, prompt: string, source: string, jsonMode = false): Promise<string> {
    const override = await this.assistant.resolveTenantOpenAiOverride(tenantId);
    if (!override) await this.quota.consumeUnit(tenantId, 'office_task');
    const { message } = await this.openai.chatCompletionWithConfig(
      { tenantId, messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }], jsonMode, usageMeta: { source } } as any,
      override,
    );
    return String(message.content || '').trim();
  }

  async listMessages(tenantId: string, folderId: string, status?: string) {
    await this.folder(tenantId, folderId);
    const params: unknown[] = [folderId, tenantId];
    let where = `m."folderId" = $1 AND m."tenantId" = $2`;
    if (status) {
      params.push(status);
      where += ` AND m."status" = $3`;
    }
    return this.q(
      `SELECT m."id", m."prospectId", m."step", m."toEmail", m."subject", m."body", m."status", m."error", m."fromEmail", m."sentAt", m."createdAt",
              m."curatorVerdict", m."curatorComment", m."revision",
              p."gName" AS "company", p."gWebsite" AS "website", p."status" AS "prospectStatus"
         FROM prospect_messages m JOIN prospects p ON p."id" = m."prospectId"
        WHERE ${where} ORDER BY (m."status" = 'pending_approval') DESC, m."createdAt" DESC LIMIT 300`,
      params,
    );
  }

  /** Утвердить (можно с правками) — уходит в очередь отправки; счётчик утверждённых растёт. */
  async approve(tenantId: string, messageId: string, userId: string | null, edit: { subject?: string; body?: string }) {
    const [m] = await this.q(`SELECT * FROM prospect_messages WHERE "id" = $1 AND "tenantId" = $2`, [messageId, tenantId]);
    if (!m) throw new NotFoundException('Message not found');
    if (m.status !== 'pending_approval') throw new BadRequestException('Message is not waiting for approval');
    const subject = edit.subject !== undefined ? clean(edit.subject, 300) : m.subject;
    const body = edit.body !== undefined ? clean(edit.body, 8000) : m.body;
    if (!subject || !body) throw new BadRequestException('Subject and text are required');
    await this.q(
      `UPDATE prospect_messages SET "status" = 'queued', "subject" = $2, "body" = $3, "approvedBy" = $4, "updatedAt" = now() WHERE "id" = $1`,
      [messageId, subject, body, userId],
    );
    await this.q(`UPDATE prospect_outreach SET "approvedCount" = "approvedCount" + 1 WHERE "folderId" = $1`, [m.folderId]);
    return { ok: true };
  }

  /** Отклонить — письмо не уйдёт, компания помечается «пропущена» (цепочка для неё не продолжается). */
  async reject(tenantId: string, messageId: string) {
    const [m] = await this.q(`SELECT * FROM prospect_messages WHERE "id" = $1 AND "tenantId" = $2`, [messageId, tenantId]);
    if (!m) throw new NotFoundException('Message not found');
    if (m.status !== 'pending_approval' && m.status !== 'queued') throw new BadRequestException('Message is already processed');
    await this.q(`UPDATE prospect_messages SET "status" = 'rejected', "updatedAt" = now() WHERE "id" = $1`, [messageId]);
    if (m.step === 1) await this.q(`UPDATE prospects SET "status" = 'skipped', "updatedAt" = now() WHERE "id" = $1 AND "status" IN ('new', 'queued')`, [m.prospectId]);
    return { ok: true };
  }

  // ───────────────────────── отписка ─────────────────────────

  async unsubscribe(token: string): Promise<{ ok: boolean; lang: string }> {
    const t = parseUnsubToken(token);
    if (!t) return { ok: false, lang: 'en' };
    await this.q(
      `INSERT INTO prospect_unsubscribes ("tenantId", "email") VALUES ($1, $2) ON CONFLICT ("tenantId", lower("email")) DO NOTHING`,
      [t.tenantId, t.email],
    );
    await this.q(
      `UPDATE prospects SET "status" = 'unsubscribed', "updatedAt" = now() WHERE "tenantId" = $1 AND lower("email") = $2`,
      [t.tenantId, t.email],
    );
    await this.q(
      `UPDATE prospect_messages SET "status" = 'cancelled', "updatedAt" = now()
        WHERE "tenantId" = $1 AND lower("toEmail") = $2 AND "status" IN ('pending_approval', 'queued')`,
      [t.tenantId, t.email],
    );
    return { ok: true, lang: t.lang };
  }

  unsubscribePage(ok: boolean, lang: string): string {
    const L = UNSUB_PAGE[lang] || UNSUB_PAGE.en;
    const title = ok ? L.title : L.bad;
    return `<!doctype html><html lang="${esc(lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title></head>
<body style="margin:0;font-family:-apple-system,Segoe UI,Inter,Arial,sans-serif;background:#f6f7fb;color:#222;display:flex;min-height:100vh;align-items:center;justify-content:center">
<div style="background:#fff;border:1px solid #e7e7e7;border-radius:14px;padding:32px 36px;max-width:420px;text-align:center">
<h1 style="font-size:22px;margin:0 0 8px">${esc(title)}</h1>${ok ? `<p style="margin:0;color:#555;font-size:14px">${esc(L.text)}</p>` : ''}</div></body></html>`;
  }

  // ───────────────────────── движок ─────────────────────────

  @Cron('*/10 * * * *')
  async tick() {
    if (this.ticking) return;
    this.ticking = true;
    try {
      await this.detectReplies().catch((e) => this.log.warn(`replies: ${(e as Error).message}`));
      const rows: any[] = await this.q(
        `SELECT o.*, f."country", f."city", f."businessType",
                d."status" AS "deptStatus", d."name" AS "deptName", d."mission" AS "deptMission", d."timezone" AS "deptTz", d."language" AS "deptLang",
                t."status" AS "tStatus", t."plan", t."activeUntil", t."trial_ends_at" AS "trialEndsAt", t."name" AS "tenantName", t."enabledComponents" AS "comps"
           FROM prospect_outreach o
           JOIN prospect_folders f ON f."id" = o."folderId"
           JOIN tenants t ON t."id" = o."tenantId"
           LEFT JOIN ai_departments d ON d."id" = o."departmentId"
          WHERE o."enabled" = true`,
      );
      for (const o of rows) {
        if (o.comps?.[PROSPECTING_COMPONENT] !== true) continue;
        const access = getTenantAccessState({ status: o.tStatus, plan: o.plan, activeUntil: o.activeUntil, trialEndsAt: o.trialEndsAt });
        if (access !== 'trial' && access !== 'active' && access !== 'grace') continue;
        if (o.deptStatus !== 'active') continue; // отдел на паузе / удалён — рассылка стоит
        await this.runOutreach(o).catch((e) => this.log.warn(`outreach ${o.id}: ${(e as Error).message}`));
      }
    } finally {
      this.ticking = false;
    }
  }

  /** Рабочее время отдела: пн–пт 9–18 по его часовому поясу (письма в выходные и ночью выглядят как спам). */
  private workingNow(tz: string | null): boolean {
    try {
      const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz || 'UTC', weekday: 'short', hour: '2-digit', hour12: false }).formatToParts(new Date());
      const wd = parts.find((p) => p.type === 'weekday')?.value || '';
      const h = Number(parts.find((p) => p.type === 'hour')?.value || 0);
      return !['Sat', 'Sun'].includes(wd) && h >= 9 && h < 18;
    } catch {
      return true;
    }
  }

  private async runOutreach(o: any) {
    if (!String(o.segmentOffer || '').trim()) {
      await this.setError(o.id, 'segment_offer_required');
      return;
    }
    const steps: number[] = (o.steps as number[])?.length ? (o.steps as number[]) : [0, 4, 9];
    const lang = o.language && o.language !== 'auto' ? o.language : langForCountry(o.country);
    const needApproval = () => Number(o.approvedCount) < Number(o.approveFirst);

    // 1) черновики: сначала следующие шаги цепочки (дожим), потом первые письма новым компаниям
    const [{ pending }] = await this.q(`SELECT count(*)::int AS "pending" FROM prospect_messages WHERE "folderId" = $1 AND "status" IN ('pending_approval', 'queued')`, [o.folderId]);
    const [{ sentToday }] = await this.q(
      `SELECT count(*)::int AS "sentToday" FROM prospect_messages WHERE "folderId" = $1 AND "status" = 'sent' AND "sentAt" >= date_trunc('day', now())`,
      [o.folderId],
    );
    // на согласовании держим не больше, чем осталось утвердить; в автоматическом режиме — не больше дневного остатка
    const room = needApproval()
      ? Math.max(0, Number(o.approveFirst) - Number(o.approvedCount) - Number(pending))
      : Math.max(0, Math.min(5, Number(o.dailyLimit) - Number(sentToday) - Number(pending)));
    let drafted = 0;
    if (room > 0) {
      const followups: any[] = steps.length > 1
        ? await this.q(
            `SELECT p.* FROM prospects p
              WHERE p."folderId" = $1 AND p."status" = 'contacted' AND p."outreachStep" >= 1 AND p."outreachStep" < $2
                AND p."firstSentAt" IS NOT NULL
                AND p."firstSentAt" + make_interval(days => ($3::int[])[p."outreachStep" + 1]) <= now()
                AND NOT EXISTS (SELECT 1 FROM prospect_messages m WHERE m."prospectId" = p."id" AND m."step" = p."outreachStep" + 1)
                AND NOT EXISTS (SELECT 1 FROM prospect_unsubscribes u WHERE u."tenantId" = p."tenantId" AND lower(u."email") = lower(p."email"))
              ORDER BY p."firstSentAt" LIMIT $4`,
            [o.folderId, steps.length, steps, room],
          )
        : [];
      const fresh: any[] = followups.length < room
        ? await this.q(
            `SELECT p.* FROM prospects p
              WHERE p."folderId" = $1 AND p."status" = 'new' AND p."email" IS NOT NULL AND coalesce(p."fit", '') <> 'skip'
                AND NOT EXISTS (SELECT 1 FROM prospect_messages m WHERE m."prospectId" = p."id")
                AND NOT EXISTS (SELECT 1 FROM prospect_unsubscribes u WHERE u."tenantId" = p."tenantId" AND lower(u."email") = lower(p."email"))
                AND NOT EXISTS (SELECT 1 FROM prospects x WHERE x."tenantId" = p."tenantId" AND lower(x."email") = lower(p."email") AND x."id" <> p."id" AND x."outreachStep" > 0)
              ORDER BY CASE p."fit" WHEN 'hot' THEN 0 WHEN 'warm' THEN 1 ELSE 2 END, p."createdAt" LIMIT $2`,
            [o.folderId, room - followups.length],
          )
        : [];
      for (const p of [...followups.map((x) => ({ p: x, step: Number(x.outreachStep) + 1 })), ...fresh.map((x) => ({ p: x, step: 1 }))]) {
        const ok = await this.draft(o, p.p, p.step, lang, needApproval() ? 'pending_approval' : 'queued');
        if (ok === 'stop') break;
        if (ok) drafted++;
      }
    }

    // 2) отправка утверждённых — только в рабочее время отдела и в пределах дневного лимита
    let sent = 0;
    if (this.workingNow(o.deptTz)) {
      const left = Math.max(0, Number(o.dailyLimit) - Number(sentToday));
      const queue: any[] = left
        ? await this.q(`SELECT * FROM prospect_messages WHERE "folderId" = $1 AND "status" = 'queued' ORDER BY "step" DESC, "createdAt" LIMIT $2`, [o.folderId, Math.min(left, 10)])
        : [];
      for (const m of queue) {
        const r = await this.send(o, m, lang);
        if (r === 'stop') break;
        if (r) sent++;
      }
    }
    if (drafted || sent) await this.logToDepartment(o, drafted, sent);
  }

  private async setError(outreachId: string, code: string | null) {
    await this.q(`UPDATE prospect_outreach SET "lastError" = $2 WHERE "id" = $1`, [outreachId, code]);
  }

  /** Текст главной страницы сайта компании (до 2500 символов) — чтобы письмо было про её бизнес. */
  private async siteText(url: string | null): Promise<string> {
    if (!url) return '';
    try {
      const { data } = await axios.get(url, { timeout: 8000, maxContentLength: 2_000_000, responseType: 'text', headers: { 'User-Agent': 'Mozilla/5.0 (compatible; LumivaCRM/1.0)' } });
      const $ = cheerio.load(String(data));
      $('script,style,noscript,svg,nav,footer').remove();
      const title = $('title').first().text().trim();
      const desc = $('meta[name="description"]').attr('content') || '';
      const body = $('body').text().replace(/\s+/g, ' ').trim();
      return `${title}\n${desc}\n${body}`.slice(0, 2500);
    } catch {
      return '';
    }
  }

  /** ИИ пишет письмо шага step. 'stop' — ИИ недоступен (лимит/ключ), дальше в этом проходе не пробуем. */
  private async draft(o: any, p: any, step: number, lang: string, status: 'pending_approval' | 'queued'): Promise<boolean | 'stop'> {
    const tenantId = o.tenantId as string;
    let email: { subject: string; body: string };
    try {
      email = await this.generateEmail(o, p, step, lang);
    } catch (e: any) {
      const code = e?.response?.code || e?.code || '';
      this.log.warn(`draft ${p.id}: ${code || e?.message}`);
      await this.setError(o.id, code === 'AI_LIMIT_REACHED' ? 'ai_limit' : code === 'AI_PLATFORM_DISABLED' ? 'ai_disabled' : 'ai_error');
      return 'stop';
    }
    if (!email.subject || !email.body) return false;
    const ins = await this.q(
      `INSERT INTO prospect_messages ("tenantId", "prospectId", "folderId", "step", "toEmail", "subject", "body", "status", "revision")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT ("prospectId", "step") DO NOTHING RETURNING "id"`,
      [tenantId, p.id, o.folderId, step, String(p.email).toLowerCase(), email.subject, email.body, status, Number(p.draftRevision || 0)],
    );
    if (p.curatorNote && ins?.length) await this.q(`UPDATE prospects SET "curatorNote" = NULL WHERE "id" = $1`, [p.id]);
    if (step === 1 && ins?.length) await this.q(`UPDATE prospects SET "status" = 'queued', "updatedAt" = now() WHERE "id" = $1 AND "status" = 'new'`, [p.id]);
    return !!ins?.length;
  }

  private async generateEmail(o: any, p: any, step: number, lang: string): Promise<{ subject: string; body: string }> {
    const site = step === 1 ? await this.siteText(p.gWebsite) : '';
    const [prev] = step > 1
      ? await this.q(`SELECT "subject", "body" FROM prospect_messages WHERE "prospectId" = $1 AND "step" = $2`, [p.id, step - 1])
      : [null];
    const company = p.gName || String(p.email).split('@')[1] || '';
    const system =
      `You write short B2B cold emails on behalf of the company "${o.tenantName}" (its AI office department "${o.deptName}"${o.deptMission ? `, mission: ${String(o.deptMission).slice(0, 400)}` : ''}). ` +
      `Write in ${LANG_NAME[lang] || 'English'}. Be specific to the recipient's business, polite, plain text, no markdown, no links, no attachments, no fake facts, ` +
      `no invented prices, discounts or client names, no pressure. Sign off with the sender company name "${o.tenantName}". Do NOT add any unsubscribe text — it is appended automatically. ` +
      `Reply ONLY with JSON: {"subject": "...", "body": "..."}.`;
    const segmentOffer = String(o.segmentOffer || o.offer || '');
    const user = step === 1
      ? `Verified product facts and constraints:\n${o.offer}\n\nApproved offer for this segment:\n${segmentOffer}\n\nRecipient: ${company}${p.gAddress ? `, ${p.gAddress}` : ''}. Business type: ${o.businessType}. City: ${o.city}, ${o.country}.\n` +
        `${site ? `Text from their website:\n${site}\n` : ''}` +
        `${p.curatorNote ? `\nYour curator rejected the previous draft for this company. Fix exactly this: ${String(p.curatorNote).slice(0, 600)}\n` : ''}\nWrite the FIRST email: up to 120 words, one clear call to action (a short reply or a 15-minute call). Subject up to 60 characters.`
      : `Verified product facts:\n${o.offer}\n\nApproved segment offer:\n${segmentOffer}\n\nRecipient: ${company}. This is follow-up #${step - 1} to an email they did not answer.\nPrevious email:\nSubject: ${prev?.subject || ''}\n${String(prev?.body || '').slice(0, 1200)}\n\n` +
        `Write a SHORT follow-up (up to 60 words), add one new useful angle, do not repeat the previous email, ${step >= 3 ? 'make it the last, polite "closing the loop" email' : 'gently ask if it is relevant'}. Subject: "Re: " + previous subject.`;
    const content = await this.completeAi(o.tenantId, system, user, 'prospecting_outreach', true);
    const j = JSON.parse(content || '{}');
    return { subject: clean(j.subject, 300), body: clean(j.body, 8000) };
  }

  private async takeEmail(tenantId: string): Promise<boolean> {
    await this.q(`INSERT INTO prospect_usage ("tenantId", "periodYm") VALUES ($1, $2) ON CONFLICT DO NOTHING`, [tenantId, ym()]);
    const rows = await this.q(
      `UPDATE prospect_usage SET "emailsSent" = "emailsSent" + 1 WHERE "tenantId" = $1 AND "periodYm" = $2 AND "emailsSent" < $3 RETURNING "emailsSent"`,
      [tenantId, ym(), PROSPECTING_QUOTA.emailsPerMonth],
    );
    return Array.isArray(rows?.[0]) ? rows[0].length > 0 : (rows?.length ?? 0) > 0;
  }

  /** Отправка с почты клиента. 'stop' — почта не подключена / квота месяца — дальше не шлём. */
  private async send(o: any, m: any, lang: string): Promise<boolean | 'stop'> {
    const tenantId = o.tenantId as string;
    const [p] = await this.q(`SELECT "id", "status", "email" FROM prospects WHERE "id" = $1`, [m.prospectId]);
    const [unsub] = await this.q(`SELECT 1 FROM prospect_unsubscribes WHERE "tenantId" = $1 AND lower("email") = lower($2)`, [tenantId, m.toEmail]);
    if (!p || unsub || ['replied', 'unsubscribed', 'bounced', 'not_interested', 'skipped'].includes(p.status)) {
      await this.q(`UPDATE prospect_messages SET "status" = 'cancelled', "updatedAt" = now() WHERE "id" = $1`, [m.id]);
      return false;
    }
    if (!(await this.takeEmail(tenantId))) {
      await this.setError(o.id, 'quota');
      return 'stop';
    }
    const base = await tenantFrontend((sql, params) => this.q(sql, params), tenantId).catch(() => process.env.PUBLIC_API_URL || 'https://crm.lumiva.agency');
    const link = `${String(base).replace(/\/+$/, '')}/v1/public/prospecting/unsubscribe/${unsubToken(tenantId, m.toEmail, lang)}`;
    const F = FOOTER[lang] || FOOTER.en;
    const paras = String(m.body).split(/\n{2,}/).map((x) => `<p style="margin:0 0 12px">${esc(x).replace(/\n/g, '<br>')}</p>`).join('');
    const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#222">${paras}
<p style="margin:24px 0 0;font-size:11px;color:#888">${esc(F.why)} <a href="${esc(link)}" style="color:#888">${esc(F.unsub)}</a></p></div>`;
    const text = `${m.body}\n\n—\n${F.why}\n${F.unsub}: ${link}`;
    const r = await this.mail.send(tenantId, { to: m.toEmail, subject: m.subject, html, text });
    if (!r.ok) {
      // квоту за неотправленное письмо возвращаем
      await this.q(`UPDATE prospect_usage SET "emailsSent" = GREATEST(0, "emailsSent" - 1) WHERE "tenantId" = $1 AND "periodYm" = $2`, [tenantId, ym()]);
      if (r.code === 'NO_MAILBOX') {
        await this.setError(o.id, 'no_mailbox');
        return 'stop';
      }
      await this.q(`UPDATE prospect_messages SET "status" = 'failed', "error" = $2, "updatedAt" = now() WHERE "id" = $1`, [m.id, String(r.error || '').slice(0, 500)]);
      return false;
    }
    await this.q(`UPDATE prospect_messages SET "status" = 'sent', "fromEmail" = $2, "sentAt" = now(), "error" = NULL, "updatedAt" = now() WHERE "id" = $1`, [m.id, r.from]);
    await this.q(
      `UPDATE prospects SET "status" = 'contacted', "outreachStep" = GREATEST("outreachStep", $2), "firstSentAt" = COALESCE("firstSentAt", now()),
              "lastSentAt" = now(), "updatedAt" = now() WHERE "id" = $1`,
      [m.prospectId, m.step],
    );
    if (o.lastError) await this.setError(o.id, null);
    return true;
  }

  /** Запись в журнал руководителя отдела: сколько писем подготовлено и отправлено за проход. */
  private async logToDepartment(o: any, drafted: number, sent: number) {
    const [lead] = await this.q(
      `SELECT "id" FROM ai_agents WHERE "tenant_id" = $1 AND "department_id" = $2 ORDER BY "is_lead" DESC, "created_at" LIMIT 1`,
      [o.tenantId, o.departmentId],
    );
    if (!lead) return;
    const lang = String(o.deptLang || 'ru').slice(0, 2);
    const seg = `${o.country} / ${o.city} / ${o.businessType}`;
    const text = lang === 'en' ? `Outreach «${seg}»: drafted ${drafted}, sent ${sent}` : lang === 'tr' ? `Teklif gönderimi «${seg}»: hazırlanan ${drafted}, gönderilen ${sent}` : `Рассылка «${seg}»: подготовлено ${drafted}, отправлено ${sent}`;
    await this.q(
      `INSERT INTO ai_agent_logs ("tenant_id", "agent_id", "event_type", "target_type", "target_id", "output_summary", "status")
       VALUES ($1, $2, 'prospecting.outreach', 'prospect_folder', $3, $4, 'success')`,
      [o.tenantId, lead.id, o.folderId, text],
    );
  }

  // ───────────────────────── ответы и недоставленные ─────────────────────────

  /**
   * Входящие письма в CRM (синхронизация почты) за последние 3 дня: от адреса компании, которой писали, —
   * ответ → статус «ответили», лид, остановка цепочки; отказ почтового сервера с её адресом → «не доставлено».
   */
  async detectReplies() {
    const replies: any[] = await this.q(
      `SELECT DISTINCT ON (p."id") p."id", p."tenantId", p."email", p."gName", p."gPhone", p."gWebsite", p."folderId", f."country", f."city", f."businessType",
              e."id" AS "emailId", e."subject" AS "emailSubject"
         FROM prospects p
         JOIN prospect_folders f ON f."id" = p."folderId"
         JOIN email_messages e ON e."tenantId" = p."tenantId" AND e."direction" = 'incoming'
              AND e."createdAt" > now() - interval '3 days' AND e."createdAt" > p."firstSentAt"
              AND position(lower(p."email") in lower(coalesce(e."from", ''))) > 0
              -- автоответы («нет в офисе», «ваше письмо получено») — не ответ человека: лида не создаём, цепочку не останавливаем
              AND NOT EXISTS (
                SELECT 1 FROM jsonb_each_text(CASE WHEN jsonb_typeof(e."headers") = 'object' THEN e."headers" ELSE '{}'::jsonb END) h
                 WHERE (lower(h.key) = 'auto-submitted' AND lower(h.value) NOT LIKE 'no%')
                    OR lower(h.key) IN ('x-autoreply', 'x-autorespond')
                    OR (lower(h.key) = 'precedence' AND lower(h.value) IN ('auto_reply', 'bulk', 'junk'))
              )
              AND coalesce(e."subject", '') !~* '(out of (the )?office|automatic reply|auto[- ]?reply|autoreply|abwesenheit|otomatik yan[ıi]t|ofis d[ıi][şs][ıi]nda|izindeyim|автоответ|автоматический ответ|вне офиса|в отпуске)'
        WHERE p."status" = 'contacted' AND p."email" IS NOT NULL
        ORDER BY p."id", e."createdAt"`,
    );
    for (const r of replies) {
      await this.q(`UPDATE prospects SET "status" = 'replied', "repliedAt" = now(), "updatedAt" = now() WHERE "id" = $1 AND "status" = 'contacted'`, [r.id]);
      await this.q(`UPDATE prospect_messages SET "status" = 'cancelled', "updatedAt" = now() WHERE "prospectId" = $1 AND "status" IN ('pending_approval', 'queued')`, [r.id]);
      try {
        const lead = await this.leads.createForTenant(r.tenantId, {
          name: r.gName || r.email,
          email: r.email,
          phone: r.gPhone || undefined,
          country: r.country || undefined,
          source: 'prospecting',
          meta: { prospecting: { prospectId: r.id, folderId: r.folderId, segment: `${r.country} / ${r.city} / ${r.businessType}`, website: r.gWebsite || null, replySubject: r.emailSubject || null } },
        } as any);
        await this.q(`UPDATE prospects SET "leadId" = $2 WHERE "id" = $1`, [r.id, lead.id]);
        await this.q(`UPDATE email_messages SET "leadId" = $2 WHERE "id" = $1 AND "leadId" IS NULL`, [r.emailId, lead.id]);
      } catch (e) {
        this.log.warn(`lead from prospect ${r.id}: ${(e as Error).message}`);
      }
    }
    const bounces: any[] = await this.q(
      `SELECT DISTINCT p."id"
         FROM prospects p
         JOIN email_messages e ON e."tenantId" = p."tenantId" AND e."direction" = 'incoming'
              AND e."createdAt" > now() - interval '3 days' AND e."createdAt" > p."lastSentAt"
              AND (lower(coalesce(e."from", '')) LIKE '%mailer-daemon%' OR lower(coalesce(e."from", '')) LIKE '%postmaster%')
              AND position(lower(p."email") in lower(coalesce(e."textBody", '') || ' ' || coalesce(e."subject", ''))) > 0
        WHERE p."status" = 'contacted' AND p."email" IS NOT NULL`,
    );
    for (const b of bounces) {
      await this.q(`UPDATE prospects SET "status" = 'bounced', "updatedAt" = now() WHERE "id" = $1`, [b.id]);
      await this.q(`UPDATE prospect_messages SET "status" = 'cancelled', "updatedAt" = now() WHERE "prospectId" = $1 AND "status" IN ('pending_approval', 'queued')`, [b.id]);
    }
  }
}
