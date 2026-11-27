import {
  BadRequestException,
  Injectable,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Tenant } from '../tenants/tenant.entity';
import { defaultMonthlyAiIncludedCents } from './ai-plan-quota';
import { AiUsageLog } from './ai-usage-log.entity';
import { currentCatalog, type AiUnit } from '../billing/price-catalog';
import { loadItems } from '../billing/billing-sync';
import { aiUnitLimits } from './ai-units.util';
import { getTenantAccessState } from '../tenants/tenant-status.util';
import { currentPeriodYm as billingPeriodYm } from '../billing/billing-apply';

function currentPeriodYm(): string {
  const d = new Date();
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

/** Ошибка «ИИ платформы отключён для компании» — общий код, чтобы очереди и UI узнавали её. */
export const AI_PLATFORM_DISABLED = 'AI_PLATFORM_DISABLED';
export function platformAiDisabledError() {
  return new BadRequestException({
    code: AI_PLATFORM_DISABLED,
    message: 'ИИ платформы для этой компании отключён администратором. Подключите свой ключ ИИ (Интеграции → OpenAI / LLM) или свяжитесь с поддержкой.',
  });
}
/** Компания в режиме «только чтение» (триал кончился / отсрочка оплаты прошла) — ИИ не работает. */
export const TENANT_READ_ONLY = 'TENANT_READ_ONLY';
export function tenantReadOnlyError() {
  return new BadRequestException({
    code: TENANT_READ_ONLY,
    message: 'Оплаченный период закончился — CRM работает только на просмотр. Оплатите тариф в разделе «Тарифы», чтобы продолжить.',
  });
}

/** Лимит ИИ месяца исчерпан (финмодель: блок до следующего месяца или пакет). */
export const AI_LIMIT_REACHED = 'AI_LIMIT_REACHED';

export const isPlatformAiDisabledError = (e: unknown) =>
  (e as any)?.response?.code === AI_PLATFORM_DISABLED || /AI_PLATFORM_DISABLED|ИИ платформы для этой компании отключён/.test(String((e as any)?.message ?? ''));

@Injectable()
export class AiQuotaService implements OnModuleInit {
  private readonly log = new Logger(AiQuotaService.name);
  /** tenantId → отключён ли ИИ платформы (кэш 30 с: проверка стоит перед каждым запросом к ИИ). */
  private accessCache = new Map<string, { at: number; disabled: boolean }>();

  constructor(
    @InjectRepository(Tenant)
    private readonly tenants: Repository<Tenant>,
    @InjectRepository(AiUsageLog)
    private readonly usageRepo: Repository<AiUsageLog>,
  ) {}

  /**
   * Доступ компании к ИИ платформы (ключ Lumiva). Отключает владелец платформы в pl1 — например,
   * чтобы очередь клиента не съела пополнение счёта OpenAI. Свой ключ клиента (BYOK) не трогается.
   * Отдельная таблица, а не колонка tenants: сущность Tenant читается везде, новая колонка
   * до ALTER ломала бы любые запросы к компаниям.
   */
  async onModuleInit() {
    await this.tenants
      .query(
        `CREATE TABLE IF NOT EXISTS "ai_tenant_access" (
          "tenant_id" uuid PRIMARY KEY REFERENCES "tenants"("id") ON DELETE CASCADE,
          "platform_disabled" boolean NOT NULL DEFAULT false,
          "reason" text,
          "updated_by" varchar(255),
          "updated_at" timestamptz NOT NULL DEFAULT now()
        )`,
      )
      .catch((e) => this.log.warn(`ai_tenant_access: ${(e as Error).message}`));
  }

  /** Для отчётов pl1 по доступу к ИИ (только чтение). */
  reportQuery<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
    return this.tenants.query(sql, params);
  }

  async isPlatformAiDisabled(tenantId: string | null | undefined): Promise<boolean> {
    if (!tenantId) return false;
    const hit = this.accessCache.get(tenantId);
    if (hit && Date.now() - hit.at < 30_000) return hit.disabled;
    const rows: Array<{ d: boolean }> = await this.tenants
      .query(`SELECT platform_disabled d FROM ai_tenant_access WHERE tenant_id = $1`, [tenantId])
      .catch(() => []);
    const disabled = rows[0]?.d === true;
    this.accessCache.set(tenantId, { at: Date.now(), disabled });
    return disabled;
  }

  /** tenantId → режим «только чтение» (кэш 30 с). */
  private readOnlyCache = new Map<string, { at: number; ro: boolean }>();

  async isTenantReadOnly(tenantId: string | null | undefined): Promise<boolean> {
    if (!tenantId) return false;
    const hit = this.readOnlyCache.get(tenantId);
    if (hit && Date.now() - hit.at < 30_000) return hit.ro;
    const t = await this.tenants.findOne({ where: { id: tenantId } }).catch(() => null);
    const st = getTenantAccessState(t);
    const ro = st === 'read_only' || st === 'blocked';
    this.readOnlyCache.set(tenantId, { at: Date.now(), ro });
    return ro;
  }

  /** Перед запросом на ключе платформы: отключён или компания не оплатила — ошибка, запрос не уходит. */
  async assertPlatformAi(tenantId: string | null | undefined) {
    if (await this.isPlatformAiDisabled(tenantId)) throw platformAiDisabledError();
    if (await this.isTenantReadOnly(tenantId)) throw tenantReadOnlyError();
  }

  /** Лимиты ИИ компании на текущий месяц (штуки) — для проверок и страницы «Тарифы». */
  async unitLimits(tenantId: string): Promise<Record<AiUnit, number>> {
    const q = (sql: string, p?: unknown[]) => this.tenants.query(sql, p);
    const [t] = await q(`SELECT plan FROM tenants WHERE id = $1`, [tenantId]);
    const [{ n }] = await q(`SELECT count(*)::int AS n FROM staff_users WHERE tenant_id = $1 AND is_active = true`, [tenantId]);
    return aiUnitLimits(currentCatalog(), await loadItems(q, tenantId), t?.plan, Number(n) || 0);
  }

  /** taskId задач ИИ-офиса, уже засчитанных в этом процессе (одна задача = одна единица, сколько бы шагов ни было). */
  private countedTasks = new Map<string, number>();

  /**
   * Засчитать единицу ИИ (диалог ИИ-сотрудника / задача ИИ-отдела / запрос ассистента). Атомарно:
   * если used уже достиг лимита + пакетов — ошибка AI_LIMIT_REACHED, единица не списывается.
   * Только для ключа платформы — со своим ключом (BYOK) компания платит провайдеру сама.
   */
  async consumeUnit(tenantId: string, unit: AiUnit, dedupeKey?: string | null): Promise<void> {
    if (!tenantId) return;
    if (await this.isTenantReadOnly(tenantId)) throw tenantReadOnlyError();
    if (dedupeKey) {
      const k = `${tenantId}:${unit}:${dedupeKey}`;
      if (this.countedTasks.has(k)) return;
      if (this.countedTasks.size > 5000) this.countedTasks.clear();
      this.countedTasks.set(k, Date.now());
    }
    const limit = (await this.unitLimits(tenantId))[unit];
    const ym = billingPeriodYm();
    await this.tenants.query(
      `INSERT INTO ai_unit_usage ("tenantId", "periodYm", "unit") VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
      [tenantId, ym, unit],
    );
    const rows = await this.tenants.query(
      `UPDATE ai_unit_usage SET "used" = "used" + 1
        WHERE "tenantId" = $1 AND "periodYm" = $2 AND "unit" = $3 AND "used" < $4 + "extra"
        RETURNING "used"`,
      [tenantId, ym, unit, limit],
    );
    const ok = Array.isArray(rows?.[0]) ? rows[0].length > 0 : (rows?.length ?? 0) > 0;
    if (!ok) {
      if (dedupeKey) this.countedTasks.delete(`${tenantId}:${unit}:${dedupeKey}`);
      throw new BadRequestException({
        code: AI_LIMIT_REACHED,
        unit,
        limit,
        message:
          unit === 'copilot_request'
            ? 'Лимит запросов ИИ-ассистента на этот месяц исчерпан. Подключите ассистента для большего числа пользователей в разделе «Тарифы».'
            : unit === 'employee_dialog'
              ? 'Лимит диалогов ИИ-сотрудников на этот месяц исчерпан. Купите пакет +1 000 диалогов в разделе «Тарифы».'
              : 'Лимит задач ИИ-отделов на этот месяц исчерпан. Купите пакет +1 000 задач в разделе «Тарифы».',
      });
    }
  }

  async platformAiAccess(tenantIds: string[]): Promise<Record<string, { disabled: boolean; reason: string | null; updatedBy: string | null; updatedAt: string | null }>> {
    if (!tenantIds.length) return {};
    const rows: any[] = await this.tenants
      .query(`SELECT tenant_id::text id, platform_disabled, reason, updated_by, updated_at FROM ai_tenant_access WHERE tenant_id = ANY($1::uuid[])`, [tenantIds])
      .catch(() => []);
    return Object.fromEntries(rows.map((r) => [r.id, { disabled: !!r.platform_disabled, reason: r.reason ?? null, updatedBy: r.updated_by ?? null, updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : null }]));
  }

  async setPlatformAiAccess(tenantId: string, disabled: boolean, reason: string | null, by: string | null) {
    await this.tenants.query(
      `INSERT INTO ai_tenant_access (tenant_id, platform_disabled, reason, updated_by, updated_at) VALUES ($1, $2, $3, $4, now())
       ON CONFLICT (tenant_id) DO UPDATE SET platform_disabled = EXCLUDED.platform_disabled, reason = EXCLUDED.reason, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [tenantId, disabled, reason ? reason.slice(0, 500) : null, by ? by.slice(0, 255) : null],
    );
    this.accessCache.set(tenantId, { at: Date.now(), disabled });
    this.log.log(`platform AI ${disabled ? 'DISABLED' : 'enabled'} for tenant ${tenantId} by ${by ?? '?'}`);
    return (await this.platformAiAccess([tenantId]))[tenantId] ?? { disabled, reason, updatedBy: by, updatedAt: new Date().toISOString() };
  }

  effectiveMonthlyIncludedCents(tenant: Tenant): number {
    // + API-бюджет купленного/подаренного ИИ (цена позиций / наценку, billing-sync.ts)
    const items = Number(tenant.aiItemsBudgetCents) || 0;
    if (tenant.aiMonthlyIncludedCents > 0) {
      return tenant.aiMonthlyIncludedCents + items;
    }
    return defaultMonthlyAiIncludedCents(tenant.plan) + items;
  }

  async ensurePeriod(tenant: Tenant): Promise<Tenant> {
    const ym = currentPeriodYm();
    if (tenant.aiPeriodYm === ym) return tenant;
    tenant.aiPeriodYm = ym;
    tenant.aiSpentIncludedCents = 0;
    await this.tenants.save(tenant);
    return tenant;
  }

  includedRemainingCents(tenant: Tenant): number {
    const cap = this.effectiveMonthlyIncludedCents(tenant);
    return Math.max(0, cap - (tenant.aiSpentIncludedCents || 0));
  }

  async getQuotaSnapshot(tenantId: string) {
    const tenant = await this.tenants.findOne({ where: { id: tenantId } });
    if (!tenant) throw new BadRequestException('Tenant not found');
    await this.ensurePeriod(tenant);
    const t = await this.tenants.findOne({ where: { id: tenantId } });
    if (!t) throw new BadRequestException('Tenant not found');
    const includedMonthly = this.effectiveMonthlyIncludedCents(t);
    const includedLeft = this.includedRemainingCents(t);
    const prepaid = t.aiPrepaidCents || 0;
    const storageExtra = BigInt(t.storageExtraBytes || '0');
    const storageUsed = BigInt(t.storageUsedBytes || '0');
    const quotaTotal = BigInt(512 * 1024 * 1024) + storageExtra;
    return {
      periodYm: t.aiPeriodYm,
      includedMonthlyCents: includedMonthly,
      includedRemainingCents: includedLeft,
      spentIncludedCents: t.aiSpentIncludedCents || 0,
      prepaidCents: prepaid,
      // ИИ платформы отключён — доступно 0 (проверки «хватает ли квоты» перед запросом тоже остановятся)
      platformAiDisabled: await this.isPlatformAiDisabled(tenantId),
      readOnly: await this.isTenantReadOnly(tenantId),
      totalAvailableCents: (await this.isPlatformAiDisabled(tenantId)) || (await this.isTenantReadOnly(tenantId)) ? 0 : includedLeft + prepaid,
      storageUsedBytes: storageUsed.toString(),
      storageQuotaBytes: quotaTotal.toString(),
    };
  }

  /**
   * Списать стоимость в центах: сначала из месячного пула, затем из prepaid.
   */
  async chargeCents(
    tenantId: string,
    costCents: number,
    meta: {
      userId?: string;
      kind: 'chat' | 'image' | 'embedding' | 'audio';
      model?: string | null;
      promptTokens?: number;
      completionTokens?: number;
      sessionId?: string | null;
      departmentId?: string | null;
      officeTaskId?: string | null;
    },
  ): Promise<void> {
    if (costCents <= 0) return;
    // второй рубеж: если какой-то путь всё же сходил в ИИ платформы — дальше этот поток не идёт
    if (await this.isTenantReadOnly(tenantId)) throw tenantReadOnlyError();
    if (await this.isPlatformAiDisabled(tenantId)) {
      this.log.warn(`platform AI used by disabled tenant ${tenantId} (${meta.kind}, ${costCents}¢) — blocking further calls`);
      throw platformAiDisabledError();
    }
    const tenant = await this.tenants.findOne({ where: { id: tenantId } });
    if (!tenant) throw new BadRequestException('Tenant not found');
    await this.ensurePeriod(tenant);
    let t = await this.tenants.findOne({ where: { id: tenantId } });
    if (!t) throw new BadRequestException('Tenant not found');

    let left = costCents;
    const includedLeft = this.includedRemainingCents(t);
    const fromIncluded = Math.min(left, includedLeft);
    t.aiSpentIncludedCents = (t.aiSpentIncludedCents || 0) + fromIncluded;
    left -= fromIncluded;

    if (left > 0) {
      const prepaid = t.aiPrepaidCents || 0;
      if (prepaid < left) {
        this.log.warn(
          `AI quota exceeded tenant=${tenantId} need=${costCents} prepaid=${prepaid} includedLeft=${includedLeft}`,
        );
        throw new BadRequestException({
          code: 'AI_QUOTA_EXCEEDED',
          message:
            'Недостаточно AI-квоты. Включённый лимит месяца и баланс докупки исчерпаны. Пополните квоту в разделе оплаты.',
          includedRemainingCents: this.includedRemainingCents(t),
          prepaidCents: prepaid,
        });
      }
      t.aiPrepaidCents = prepaid - left;
      left = 0;
    }

    await this.tenants.save(t);
    await this.usageRepo.save(
      this.usageRepo.create({
        tenantId,
        userId: meta.userId ?? null,
        kind: meta.kind,
        model: meta.model ?? null,
        promptTokens: meta.promptTokens ?? 0,
        completionTokens: meta.completionTokens ?? 0,
        costCents,
        sessionId: meta.sessionId ?? null,
        departmentId: meta.departmentId ?? null,
        officeTaskId: meta.officeTaskId ?? null,
      }),
    );
  }

  async addPrepaidCents(tenantId: string, cents: number) {
    if (cents <= 0) return;
    await this.tenants.increment({ id: tenantId }, 'aiPrepaidCents', cents);
  }

  async addStorageExtraBytes(tenantId: string, bytes: bigint) {
    if (bytes <= 0n) return;
    const tenant = await this.tenants.findOne({ where: { id: tenantId } });
    if (!tenant) return;
    const cur = BigInt(tenant.storageExtraBytes || '0');
    tenant.storageExtraBytes = (cur + bytes).toString();
    await this.tenants.save(tenant);
  }

  /** Учёт «памяти» в объёме хранилища тенанта */
  async addStorageUsedBytes(tenantId: string, bytes: bigint) {
    if (bytes <= 0n) return;
    const tenant = await this.tenants.findOne({ where: { id: tenantId } });
    if (!tenant) return;
    const cur = BigInt(tenant.storageUsedBytes || '0');
    tenant.storageUsedBytes = (cur + bytes).toString();
    await this.tenants.save(tenant);
  }

  async subtractStorageUsedBytes(tenantId: string, bytes: bigint) {
    if (bytes <= 0n) return;
    const tenant = await this.tenants.findOne({ where: { id: tenantId } });
    if (!tenant) return;
    const used = BigInt(tenant.storageUsedBytes || '0');
    const next = used > bytes ? used - bytes : 0n;
    tenant.storageUsedBytes = next.toString();
    await this.tenants.save(tenant);
  }

  async assertStorageHeadroom(tenantId: string, addBytes: bigint) {
    const tenant = await this.tenants.findOne({ where: { id: tenantId } });
    if (!tenant) throw new BadRequestException('Tenant not found');
    const used = BigInt(tenant.storageUsedBytes || '0');
    const extra = BigInt(tenant.storageExtraBytes || '0');
    const base = BigInt(512 * 1024 * 1024);
    const quota = base + extra;
    if (used + addBytes > quota) {
      throw new BadRequestException({
        code: 'AI_STORAGE_FULL',
        message:
          'Превышена квота хранилища для контекста AI. Докупите объём или удалите фрагменты памяти.',
      });
    }
  }
}
