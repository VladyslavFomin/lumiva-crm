// src/crm-dictionaries/lead-intake.service.ts
import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';
import { Tenant } from '../tenants/tenant.entity';
import { StaffUser } from '../staff/staff-user.entity';
import { Department } from '../departments/department.entity';
import { CompanyTimeService } from '../company-time/company-time.service';
import { CrmDictionariesService } from './crm-dictionaries.service';
import { IMPORT_LEAD_SOURCES } from './lead-sources';

/**
 * Приём новых лидов (Настройки → «Настройка CRM» → Лид → Приём лидов): для каждого источника —
 * статус по умолчанию и кто становится ответственным. Применяется при вставке лида
 * (LeadIntakeSubscriber), поэтому работает для всех ~15 мест, где лиды создаются.
 * Явно переданные статус/ответственный не трогаются.
 */
export type AssignMode = 'none' | 'user' | 'round_robin' | 'least_loaded';
export interface IntakeAssign {
  mode: AssignMode;
  /** user — один сотрудник; round_robin/least_loaded — из кого выбирать (если не задан отдел). */
  userIds: string[];
  /** Выбирать из активных сотрудников отдела (вместо списка userIds). */
  departmentId: string | null;
}
export interface IntakeRule {
  /** Ключ источника (lead_source) или '*' — все остальные. */
  source: string;
  /** Статус нового лида (открытый статус компании) или null — как передал источник. */
  status: string | null;
  assign: IntakeAssign;
}
export interface LeadIntakeConfig {
  rules: IntakeRule[];
  /** Вне рабочих часов компании: распределять как обычно или отдавать дежурному. */
  offHours: { mode: 'same' | 'user'; userId: string | null };
}

export const DEFAULT_LEAD_INTAKE: LeadIntakeConfig = {
  rules: [{ source: '*', status: null, assign: { mode: 'none', userIds: [], departmentId: null } }],
  offHours: { mode: 'same', userId: null },
};

const MODES: AssignMode[] = ['none', 'user', 'round_robin', 'least_loaded'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CACHE_TTL_MS = 30_000;

function readAssign(raw: any): IntakeAssign {
  const mode = MODES.includes(raw?.mode) ? (raw.mode as AssignMode) : 'none';
  const userIds = Array.isArray(raw?.userIds) ? [...new Set(raw.userIds.map(String).filter((x: string) => UUID.test(x)))].slice(0, 100) as string[] : [];
  const departmentId = typeof raw?.departmentId === 'string' && UUID.test(raw.departmentId) ? raw.departmentId : null;
  return { mode, userIds, departmentId: mode === 'round_robin' || mode === 'least_loaded' ? departmentId : null };
}

export function readLeadIntake(raw: unknown): LeadIntakeConfig {
  const r = raw && typeof raw === 'object' ? (raw as any) : {};
  const seen = new Set<string>();
  const rules: IntakeRule[] = [];
  for (const x of Array.isArray(r.rules) ? r.rules : []) {
    const source = typeof x?.source === 'string' ? x.source.trim().slice(0, 64) : '';
    if (!source || seen.has(source)) continue;
    seen.add(source);
    rules.push({ source, status: typeof x?.status === 'string' && x.status ? x.status.slice(0, 32) : null, assign: readAssign(x?.assign) });
  }
  if (!seen.has('*')) rules.unshift({ ...DEFAULT_LEAD_INTAKE.rules[0], assign: { ...DEFAULT_LEAD_INTAKE.rules[0].assign } });
  // '*' всегда первым — так его показывает интерфейс
  rules.sort((a, b) => (a.source === '*' ? -1 : b.source === '*' ? 1 : 0));
  const oh = r.offHours || {};
  const offHours = {
    mode: oh.mode === 'user' ? ('user' as const) : ('same' as const),
    userId: typeof oh.userId === 'string' && UUID.test(oh.userId) ? oh.userId : null,
  };
  return { rules, offHours };
}

export interface IntakeDecision {
  status?: string;
  assignee?: { id: string; fullName: string };
  /** Чем объясняется выбор (для журнала и проверки). */
  reason?: string;
}

@Injectable()
export class LeadIntakeService {
  private readonly logger = new Logger(LeadIntakeService.name);
  private cache = new Map<string, { at: number; cfg: LeadIntakeConfig }>();

  constructor(
    @InjectRepository(Tenant) private readonly tenants: Repository<Tenant>,
    @InjectRepository(StaffUser) private readonly staff: Repository<StaffUser>,
    @InjectRepository(Department) private readonly departments: Repository<Department>,
    private readonly dictionaries: CrmDictionariesService,
    private readonly companyTime: CompanyTimeService,
  ) {}

  async getConfig(tenantId: string): Promise<LeadIntakeConfig> {
    const hit = this.cache.get(tenantId);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.cfg;
    const t = await this.tenants.findOne({ where: { id: tenantId }, select: ['id', 'leadIntake'] as any });
    const cfg = readLeadIntake((t as any)?.leadIntake);
    this.cache.set(tenantId, { at: Date.now(), cfg });
    return cfg;
  }

  /** Сохраняет настройки целиком. Проверяет, что статусы, источники, сотрудники и отделы — этой компании. */
  async saveConfig(tenantId: string, body: unknown): Promise<LeadIntakeConfig> {
    const cfg = readLeadIntake(body);
    const [outcomes, sources] = await Promise.all([
      this.dictionaries.leadOutcomes(tenantId),
      this.dictionaries.list(tenantId, 'lead_source'),
    ]);
    const sourceKeys = new Set(sources.map((s) => s.key));
    const userIds = new Set<string>();
    const deptIds = new Set<string>();
    for (const r of cfg.rules) {
      if (r.source !== '*' && !sourceKeys.has(r.source)) throw new BadRequestException(`Неизвестный источник: ${r.source}`);
      if (r.status) {
        if (!outcomes.keys.has(r.status)) throw new BadRequestException(`Неизвестный статус лида: ${r.status}`);
        if (outcomes.isClosed(r.status)) throw new BadRequestException('Новый лид нельзя сразу сделать выигранным или проигранным');
      }
      if (r.assign.mode === 'user') {
        if (!r.assign.userIds.length) throw new BadRequestException('Выберите сотрудника');
        r.assign.userIds = r.assign.userIds.slice(0, 1);
      }
      if ((r.assign.mode === 'round_robin' || r.assign.mode === 'least_loaded') && !r.assign.departmentId && !r.assign.userIds.length) {
        throw new BadRequestException('Выберите сотрудников или отдел, между которыми распределять');
      }
      if (r.assign.mode === 'none') r.assign = { mode: 'none', userIds: [], departmentId: null };
      if (r.assign.departmentId) r.assign.userIds = [];
      r.assign.userIds.forEach((id) => userIds.add(id));
      if (r.assign.departmentId) deptIds.add(r.assign.departmentId);
    }
    if (cfg.offHours.mode === 'user') {
      if (!cfg.offHours.userId) throw new BadRequestException('Выберите дежурного');
      userIds.add(cfg.offHours.userId);
    } else {
      cfg.offHours.userId = null;
    }
    if (userIds.size) {
      const found = await this.staff.count({ where: { tenantId, id: In([...userIds]) } });
      if (found !== userIds.size) throw new BadRequestException('Сотрудник не найден в компании');
    }
    if (deptIds.size) {
      const found = await this.departments.count({ where: { tenantId, id: In([...deptIds]) } as any });
      if (found !== deptIds.size) throw new BadRequestException('Отдел не найден в компании');
    }
    await this.tenants.update({ id: tenantId }, { leadIntake: cfg } as any);
    this.cache.delete(tenantId);
    return cfg;
  }

  /**
   * Что сделать с новым лидом. Вызывается из beforeInsert, manager — менеджер этой вставки.
   * Ничего не бросает: при любой ошибке лид создаётся как раньше.
   */
  async decide(
    manager: EntityManager,
    lead: { tenantId: string; source?: string | null; status?: string | null; hasAssignee: boolean },
  ): Promise<IntakeDecision> {
    try {
      const cfg = await this.getConfig(lead.tenantId);
      const key = await this.dictionaries.leadSourceKeyOf(lead.tenantId, lead.source);
      const rule =
        cfg.rules.find((r) => r.source === key) ??
        (IMPORT_LEAD_SOURCES.has(key) ? undefined : cfg.rules.find((r) => r.source === '*'));
      if (!rule) return {};
      const out: IntakeDecision = {};
      if (rule.status && (!lead.status || lead.status === 'new')) {
        const o = await this.dictionaries.leadOutcomes(lead.tenantId);
        if (o.keys.has(rule.status) && !o.isClosed(rule.status)) out.status = rule.status;
      }
      if (!lead.hasAssignee && rule.assign.mode !== 'none') {
        out.assignee = (await this.pickAssignee(manager, lead.tenantId, rule, cfg)) ?? undefined;
        if (out.assignee) out.reason = `${rule.source}:${rule.assign.mode}`;
      }
      return out;
    } catch (e: any) {
      this.logger.warn(`lead intake skipped for tenant ${lead.tenantId}: ${e?.message || e}`);
      return {};
    }
  }

  private async activeStaff(tenantId: string, where: { ids?: string[]; departmentId?: string }): Promise<StaffUser[]> {
    const qb = this.staff
      .createQueryBuilder('s')
      .select(['s.id', 's.fullName'])
      .where('s.tenantId = :tenantId AND s.isActive = true', { tenantId });
    if (where.departmentId) qb.andWhere('s.departmentId = :d', { d: where.departmentId });
    else if (where.ids?.length) qb.andWhere('s.id IN (:...ids)', { ids: where.ids });
    else return [];
    return qb.orderBy('s.createdAt', 'ASC').addOrderBy('s.id', 'ASC').getMany();
  }

  private async pickAssignee(
    manager: EntityManager,
    tenantId: string,
    rule: IntakeRule,
    cfg: LeadIntakeConfig,
  ): Promise<{ id: string; fullName: string } | null> {
    if (cfg.offHours.mode === 'user' && cfg.offHours.userId && !(await this.companyTime.isWorkingTime(tenantId))) {
      const [duty] = await this.activeStaff(tenantId, { ids: [cfg.offHours.userId] });
      if (duty) return { id: duty.id, fullName: duty.fullName };
      // дежурный уволен/выключен — распределяем как в рабочее время
    }
    if (rule.assign.mode === 'user') {
      const [u] = await this.activeStaff(tenantId, { ids: rule.assign.userIds });
      return u ? { id: u.id, fullName: u.fullName } : null;
    }
    const pool = await this.activeStaff(
      tenantId,
      rule.assign.departmentId ? { departmentId: rule.assign.departmentId } : { ids: rule.assign.userIds },
    );
    if (!pool.length) return null;
    if (pool.length === 1) return { id: pool[0].id, fullName: pool[0].fullName };

    let candidates = pool;
    if (rule.assign.mode === 'least_loaded') {
      const closed = (await this.dictionaries.leadOutcomes(tenantId)).closedKeys;
      const rows: Array<{ uid: string; n: string }> = await manager.query(
        `SELECT "assignedUserId" AS uid, COUNT(*)::int AS n FROM leads
          WHERE "tenantId" = $1 AND deleted_at IS NULL AND "assignedUserId" = ANY($2::uuid[])
            AND status <> ALL($3::text[])
            AND (meta->>'deleted') IS DISTINCT FROM 'true'
            AND (meta->>'archived') IS DISTINCT FROM 'true'
          GROUP BY "assignedUserId"`,
        [tenantId, pool.map((p) => p.id), closed],
      );
      const load = new Map(rows.map((r) => [r.uid, Number(r.n)]));
      const min = Math.min(...pool.map((p) => load.get(p.id) ?? 0));
      candidates = pool.filter((p) => (load.get(p.id) ?? 0) === min);
      if (candidates.length === 1) return { id: candidates[0].id, fullName: candidates[0].fullName };
    }
    // по кругу (и при равной загрузке): атомарный счётчик на правило
    const n = await this.nextTurn(tenantId, rule.source);
    const p = candidates[(n - 1) % candidates.length];
    return { id: p.id, fullName: p.fullName };
  }

  /** Отдельно от транзакции вставки лида — не держим блокировку строки компании, пока идёт вставка. */
  private async nextTurn(tenantId: string, ruleKey: string): Promise<number> {
    const rows = await this.tenants.query(
      `UPDATE tenants
          SET "leadIntakeTurns" = jsonb_set(COALESCE("leadIntakeTurns", '{}'::jsonb), ARRAY[$2::text],
                to_jsonb(COALESCE((COALESCE("leadIntakeTurns", '{}'::jsonb)->>$2)::bigint, 0) + 1))
        WHERE id = $1
        RETURNING ("leadIntakeTurns"->>$2)::bigint AS n`,
      [tenantId, ruleKey],
    );
    const v = Number(Array.isArray(rows) ? (Array.isArray(rows[0]) ? rows[0][0]?.n : rows[0]?.n) : 1);
    return Number.isFinite(v) && v > 0 ? v : 1;
  }
}
