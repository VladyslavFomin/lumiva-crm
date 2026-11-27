import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { getTenantAccessState } from '../tenants/tenant-status.util';
import { PROSPECTING_COMPONENT } from './prospecting.constants';
import { ProspectingService, type ProspectFilter, type SearchResult } from './prospecting.service';

/** Целевой профиль агента поиска лидов — ai_agents.settings.prospecting (меняет владелец во вкладке «Профиль поиска»). */
export type LeadFinderProfile = {
  targets: Array<{ country: string; cities: string[]; types: string[] }>;
  minRating: number | null;
  minReviews: number | null;
  requireEmail: boolean;
  excludeWords: string[];
  /** сколько компаний (платных запросов Google) в день */
  dailyLimit: number;
  /** час запуска по UTC */
  runHourUtc: number;
};

/** Служебное состояние — ai_agents.settings.prospectingState (фронт его не присылает). */
type LeadFinderState = { date?: string; spent?: number; cursor?: number; autoDate?: string; lastRunAt?: string; last?: RunSummary | null };
type RunSummary = { added: number; withEmail: number; skipped: number; spent: number; folders: Array<{ id: string; label: string; added: number }>; error: string | null };

const DEFAULT_PROFILE: LeadFinderProfile = { targets: [], minRating: null, minReviews: null, requireEmail: true, excludeWords: [], dailyLimit: 20, runHourUtc: 7 };

const str = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const list = (v: unknown, maxItems: number, maxLen: number): string[] => {
  const arr = Array.isArray(v) ? v : String(v ?? '').split(/[,;\n]/);
  const out: string[] = [];
  for (const x of arr) {
    const s = str(x, maxLen);
    if (s && !out.some((o) => o.toLowerCase() === s.toLowerCase())) out.push(s);
    if (out.length >= maxItems) break;
  }
  return out;
};
const numOrNull = (v: unknown, min: number, max: number) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : null;
};

export function sanitizeLeadFinderProfile(v: unknown): LeadFinderProfile {
  const o = v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  const targets = (Array.isArray(o.targets) ? o.targets : [])
    .slice(0, 10)
    .map((t: any) => ({ country: str(t?.country, 120), cities: list(t?.cities, 20, 160), types: list(t?.types, 10, 160) }))
    .filter((t) => t.country && t.cities.length && t.types.length);
  return {
    targets,
    minRating: numOrNull(o.minRating, 1, 5),
    minReviews: numOrNull(o.minReviews, 0, 100000),
    requireEmail: o.requireEmail === undefined ? DEFAULT_PROFILE.requireEmail : !!o.requireEmail,
    excludeWords: list(o.excludeWords, 30, 60),
    dailyLimit: Math.round(numOrNull(o.dailyLimit, 5, 100) ?? DEFAULT_PROFILE.dailyLimit),
    runHourUtc: Math.round(numOrNull(o.runHourUtc, 0, 23) ?? DEFAULT_PROFILE.runHourUtc),
  };
}

const today = () => new Date().toISOString().slice(0, 10);

const COPY = {
  ru: { title: 'Поиск компаний', found: 'Найдено новых компаний', withEmail: 'с email', skipped: 'пропущено (нет email)', spent: 'запросов к Google', none: 'Новых компаний по профилю сегодня не нашлось — все подходящие уже в базе. Добавьте города или типы бизнеса в профиль.', quota: 'Квота месяца исчерпана — поиск продолжится в следующем месяце или после увеличения квоты.', cap: 'Дневной лимит поиска платформы исчерпан — продолжу завтра.', noProfile: 'Профиль поиска не заполнен: укажите страну, города и типы бизнеса.' },
  en: { title: 'Company search', found: 'New companies found', withEmail: 'with email', skipped: 'skipped (no email)', spent: 'Google requests', none: 'No new companies for the profile today — all matching ones are already in the base. Add cities or business types to the profile.', quota: 'Monthly quota is used up — search continues next month or after the quota is raised.', cap: 'Platform daily search limit reached — continuing tomorrow.', noProfile: 'Search profile is empty: set a country, cities and business types.' },
  tr: { title: 'Şirket araması', found: 'Bulunan yeni şirket', withEmail: 'e-postalı', skipped: 'atlandı (e-posta yok)', spent: 'Google isteği', none: 'Bugün profile uyan yeni şirket bulunamadı — uygun olanların hepsi zaten veri tabanında. Profile şehir veya iş türü ekleyin.', quota: 'Aylık kota doldu — arama gelecek ay ya da kota artırılınca devam eder.', cap: 'Platformun günlük arama limiti doldu — yarın devam edeceğim.', noProfile: 'Arama profili boş: ülke, şehir ve iş türlerini belirtin.' },
};

/**
 * ИИ-агент поиска лидов (роль lead_finder, md/prospecting_plan.md этап 2): раз в день в час из профиля
 * проходит по кругу комбинации страна × город × тип и ищет новые компании до дневного лимита,
 * отсекая неподходящие по профилю. Пишет отчёт и запись в журнал сотрудника.
 */
@Injectable()
export class ProspectingAgentService {
  private readonly log = new Logger(ProspectingAgentService.name);
  private readonly running = new Set<string>();

  constructor(
    private readonly ds: DataSource,
    private readonly prospecting: ProspectingService,
  ) {}

  private q = (sql: string, params?: unknown[]) => this.ds.query(sql, params);

  private async agent(tenantId: string, agentId: string) {
    const [a] = await this.q(
      `SELECT "id", "tenant_id" AS "tenantId", "name", "role", "status", "settings" FROM ai_agents WHERE "id" = $1 AND "tenant_id" = $2`,
      [agentId, tenantId],
    );
    if (!a) throw new NotFoundException('AI employee not found');
    if (a.role !== 'lead_finder') throw new BadRequestException('This AI employee is not a lead finder');
    return a;
  }

  private profileOf(a: any): LeadFinderProfile {
    return sanitizeLeadFinderProfile(a?.settings?.prospecting);
  }

  private stateOf(a: any): LeadFinderState {
    const s = a?.settings?.prospectingState;
    return s && typeof s === 'object' ? (s as LeadFinderState) : {};
  }

  async getProfile(tenantId: string, agentId: string) {
    const a = await this.agent(tenantId, agentId);
    const st = this.stateOf(a);
    const p = this.profileOf(a);
    return {
      profile: p,
      today: { spent: st.date === today() ? Number(st.spent || 0) : 0, limit: p.dailyLimit },
      lastRunAt: st.lastRunAt || null,
      last: st.last || null,
      running: this.running.has(agentId),
      usage: await this.prospecting.usage(tenantId),
    };
  }

  async saveProfile(tenantId: string, agentId: string, body: unknown) {
    await this.agent(tenantId, agentId);
    const p = sanitizeLeadFinderProfile(body);
    await this.q(
      `UPDATE ai_agents SET "settings" = COALESCE("settings", '{}'::jsonb) || jsonb_build_object('prospecting', $2::jsonb), "updated_at" = now()
        WHERE "id" = $1 AND "tenant_id" = $3`,
      [agentId, JSON.stringify(p), tenantId],
    );
    return this.getProfile(tenantId, agentId);
  }

  /** «Искать сейчас» — в фоне, в рамках того же дневного лимита. */
  async runNow(tenantId: string, agentId: string, userId?: string | null) {
    const a = await this.agent(tenantId, agentId);
    if (a.status !== 'active') throw new BadRequestException({ code: 'AI_EMPLOYEE_NOT_ACTIVE', message: 'Resume the AI employee first' });
    if (!this.profileOf(a).targets.length) throw new BadRequestException({ code: 'PROFILE_EMPTY', message: 'Fill in the search profile first' });
    if (!this.running.has(agentId)) void this.run(tenantId, agentId, false, userId).catch((e) => this.log.warn(`run ${agentId}: ${(e as Error).message}`));
    return { started: true };
  }

  @Cron('20 * * * *')
  async hourly() {
    let rows: any[] = [];
    try {
      rows = await this.q(
        `SELECT a."id", a."tenant_id" AS "tenantId", a."settings", t."status" AS "tStatus", t."plan", t."activeUntil", t."trial_ends_at" AS "trialEndsAt"
           FROM ai_agents a JOIN tenants t ON t."id" = a."tenant_id"
          WHERE a."role" = 'lead_finder' AND a."status" = 'active'
            AND (t."enabledComponents" ->> $1) = 'true'`,
        [PROSPECTING_COMPONENT],
      );
    } catch (e) {
      this.log.error(`lead finders: ${(e as Error).message}`);
      return;
    }
    const hour = new Date().getUTCHours();
    for (const r of rows) {
      const access = getTenantAccessState({ status: r.tStatus, plan: r.plan, activeUntil: r.activeUntil, trialEndsAt: r.trialEndsAt });
      if (access !== 'trial' && access !== 'active' && access !== 'grace') continue;
      const p = this.profileOf(r);
      const st = this.stateOf(r);
      if (!p.targets.length || hour < p.runHourUtc || st.autoDate === today()) continue;
      await this.run(r.tenantId, r.id, true).catch((e) => this.log.warn(`auto run ${r.id}: ${(e as Error).message}`));
    }
  }

  private async saveState(agentId: string, patch: LeadFinderState) {
    await this.q(
      `UPDATE ai_agents SET "settings" = COALESCE("settings", '{}'::jsonb)
          || jsonb_build_object('prospectingState', COALESCE("settings" -> 'prospectingState', '{}'::jsonb) || $2::jsonb)
        WHERE "id" = $1`,
      [agentId, JSON.stringify(patch)],
    );
  }

  private async run(tenantId: string, agentId: string, auto: boolean, userId?: string | null) {
    if (this.running.has(agentId)) return;
    this.running.add(agentId);
    try {
      await this.prospecting.assertOn(tenantId);
      const a = await this.agent(tenantId, agentId);
      const p = this.profileOf(a);
      const st = this.stateOf(a);
      const day = today();
      const spentToday = st.date === day ? Number(st.spent || 0) : 0;
      // автозапуск — раз в день: отмечаем сразу, чтобы следующий час не начал второй
      if (auto) await this.saveState(agentId, { autoDate: day });
      let remaining = Math.max(0, p.dailyLimit - spentToday);
      const combos = p.targets.flatMap((t) => t.cities.flatMap((city) => t.types.map((type) => ({ country: t.country, city, type }))));
      const summary: RunSummary = { added: 0, withEmail: 0, skipped: 0, spent: 0, folders: [], error: null };
      if (!combos.length) summary.error = 'no_profile';
      const filter: ProspectFilter = { minRating: p.minRating, minReviews: p.minReviews, requireEmail: p.requireEmail, excludeWords: p.excludeWords };
      let cursor = Number(st.cursor || 0) % Math.max(1, combos.length);
      let steps = 0;
      while (remaining > 0 && steps < combos.length && !summary.error) {
        const c = combos[(cursor + steps) % combos.length];
        steps++;
        const folder = await this.prospecting.ensureFolder(tenantId, c.country, c.city, c.type, null);
        await this.q(`UPDATE prospect_folders SET "searchStatus" = 'searching', "searchError" = NULL WHERE "id" = $1`, [folder.id]);
        const r: SearchResult = await this.prospecting.searchInto(tenantId, folder.id, c.country, c.city, c.type, remaining, { agentId, filter, userId });
        await this.prospecting.finishFolder(folder.id, r);
        remaining -= r.spent;
        summary.added += r.added;
        summary.withEmail += r.withEmail;
        summary.skipped += r.skipped;
        summary.spent += r.spent;
        if (r.added || r.skipped) summary.folders.push({ id: folder.id, label: `${c.country} / ${c.city} / ${c.type}`, added: r.added });
        if (r.error === 'quota' || r.error === 'daily_cap') summary.error = r.error;
      }
      cursor = combos.length ? (cursor + steps) % combos.length : 0;
      await this.saveState(agentId, { date: day, spent: spentToday + summary.spent, cursor, lastRunAt: new Date().toISOString(), last: summary });
      if (summary.spent || summary.error || !auto) await this.report(tenantId, agentId, summary);
    } finally {
      this.running.delete(agentId);
    }
  }

  private async report(tenantId: string, agentId: string, s: RunSummary) {
    const [t] = await this.q(`SELECT "uiLanguage" FROM tenants WHERE "id" = $1`, [tenantId]);
    const lang = String(t?.uiLanguage || 'ru').slice(0, 2);
    const L = COPY[(lang in COPY ? lang : 'en') as keyof typeof COPY];
    const lines: string[] = [];
    if (s.error === 'no_profile') lines.push(L.noProfile);
    else {
      lines.push(`**${L.found}: ${s.added}** · ${L.withEmail}: ${s.withEmail} · ${L.skipped}: ${s.skipped} · ${L.spent}: ${s.spent}`);
      for (const f of s.folders) lines.push(`- ${f.label}: +${f.added}`);
      if (!s.spent && !s.error) lines.push('', L.none);
      if (s.error === 'quota') lines.push('', L.quota);
      if (s.error === 'daily_cap') lines.push('', L.cap);
    }
    const title = `${L.title} · ${today()}`;
    const summaryLine = s.error === 'no_profile' ? L.noProfile : `${L.found}: ${s.added} (${L.withEmail}: ${s.withEmail})`;
    await this.q(
      `INSERT INTO ai_agent_reports ("tenant_id", "agent_id", "report_type", "title", "content_md", "content_json", "period_start", "period_end", "status")
       VALUES ($1, $2, 'prospecting_daily', $3, $4, $5::jsonb, date_trunc('day', now()), now(), 'generated')`,
      [tenantId, agentId, title, lines.join('\n'), JSON.stringify(s)],
    );
    await this.q(
      `INSERT INTO ai_agent_logs ("tenant_id", "agent_id", "event_type", "target_type", "output_summary", "status", "error_message")
       VALUES ($1, $2, 'prospecting.search', 'prospect_folder', $3, $4, $5)`,
      [tenantId, agentId, summaryLine, s.error && s.error !== 'quota' && s.error !== 'daily_cap' ? 'failed' : 'success', s.error],
    );
  }
}
