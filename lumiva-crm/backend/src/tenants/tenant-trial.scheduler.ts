// backend/src/tenants/tenant-trial.scheduler.ts
import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { Tenant } from './tenant.entity';
import { TenantLogsService } from './tenant-logs.service';
import { pgRows } from '../common/pg-rows.util';

/**
 * Жёсткое завершение 14-дневного Enterprise-триала (см. AuthService.signup): раз в час находит
 * тенантов, у которых закончился и trialEndsAt, и activeUntil, и переводит их на free_locked —
 * так же, как самостоятельно зарегистрированный, но ещё не оплативший тенант.
 *
 * Проверяем ОБА поля, а не только trialEndsAt: если тенант успел оплатить (billing.service.ts
 * продлевает activeUntil и обнуляет trialEndsAt) или админ вручную назначил тариф из pl1
 * (tenants.service.ts тоже обнуляет trialEndsAt) — trialEndsAt уже null и запись сюда не попадёт.
 * Двойная проверка activeUntil — просто дополнительная страховка на случай рассинхронизации.
 */
@Injectable()
export class TenantTrialSchedulerService {
  private readonly logger = new Logger(TenantTrialSchedulerService.name);

  constructor(
    @InjectRepository(Tenant)
    private readonly tenantRepo: Repository<Tenant>,
    private readonly tenantLogs: TenantLogsService,
  ) {}

  /**
   * Финмодель 2026-11-22: по окончании триала компания НЕ переводится на free_locked — она переходит в режим
   * «только чтение» (getTenantAccessState → read_only) с тем же тарифом, чтобы после оплаты всё вернулось как было.
   * Здесь только отметка в журнале компании (один раз). Письма триала — billing-renewal.scheduler.ts.
   */
  @Cron('0 * * * *')
  async downgradeExpiredTrials(): Promise<void> {
    const rows = pgRows<{ id: string; plan: string }>(await this.tenantRepo.query(
      `UPDATE tenants SET trial_emails_sent = trial_emails_sent | 64
        WHERE trial_ends_at <= now() AND ("activeUntil" IS NULL OR "activeUntil" <= now()) AND (trial_emails_sent & 64) = 0
        RETURNING id, plan`,
    ));
    for (const r of rows) {
      this.logger.log(`Trial expired for tenant ${r.id} → read-only until payment`);
      await this.tenantLogs.record({
        tenantId: r.id,
        type: 'trial_expired',
        message: '14-day trial expired, CRM is read-only until payment',
        meta: { plan: r.plan },
      });
    }
  }
}
