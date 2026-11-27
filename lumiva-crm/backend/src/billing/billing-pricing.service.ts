import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Interval } from '@nestjs/schedule';
import { Tenant } from '../tenants/tenant.entity';
import { mergePriceCatalog, setCurrentCatalog, currentCatalog, DEFAULT_PRICE_CATALOG, type PriceCatalog } from './price-catalog';

/**
 * Прайс платформы: значения по умолчанию из финмодели + переопределения из pl1 (billing_price_catalog).
 * Держит актуальный прайс в памяти процесса (currentCatalog), чтобы синхронные проверки видели правки pl1.
 */
@Injectable()
export class BillingPricingService implements OnModuleInit {
  private readonly log = new Logger(BillingPricingService.name);
  private monoAutopay = false;

  constructor(@InjectRepository(Tenant) private readonly tenants: Repository<Tenant>) {}

  async onModuleInit() {
    await this.reload().catch((e) => this.log.warn(`price catalog: ${(e as Error).message}`));
  }

  @Interval(5 * 60_000)
  async reload(): Promise<PriceCatalog> {
    const [row] = await this.tenants.query(`SELECT "overrides", "monoAutopay" FROM billing_price_catalog WHERE id = 1`).catch(() => []);
    const cat = mergePriceCatalog(row?.overrides || {});
    this.monoAutopay = row?.monoAutopay === true;
    setCurrentCatalog(cat);
    return cat;
  }

  catalog(): PriceCatalog {
    return currentCatalog();
  }

  isMonoAutopayEnabled(): boolean {
    return this.monoAutopay;
  }

  /** Для pl1: действующий прайс, значения по умолчанию и сохранённые переопределения. */
  async adminView() {
    const [row] = await this.tenants.query(`SELECT "overrides", "monoAutopay", "updatedBy", "updatedAt" FROM billing_price_catalog WHERE id = 1`).catch(() => []);
    return {
      catalog: await this.reload(),
      defaults: DEFAULT_PRICE_CATALOG,
      overrides: row?.overrides || {},
      monoAutopay: row?.monoAutopay === true,
      updatedBy: row?.updatedBy ?? null,
      updatedAt: row?.updatedAt ?? null,
    };
  }

  async save(overrides: unknown, monoAutopay: boolean | undefined, by: string | null) {
    // сохраняем только то, что прошло проверку mergePriceCatalog (мусор из формы не попадает в БД)
    const merged = mergePriceCatalog(overrides);
    const clean = {
      yearlyDiscountPct: merged.yearlyDiscountPct,
      trialDays: merged.trialDays,
      trialMaxUsers: merged.trialMaxUsers,
      graceDays: merged.graceDays,
      reminderDaysBefore: merged.reminderDaysBefore,
      aiMarkup: merged.aiMarkup,
      plans: Object.fromEntries(Object.entries(merged.plans).map(([k, p]) => [k, { monthEur: p.monthEur, includedUsers: p.includedUsers, extraUserMonthEur: p.extraUserMonthEur, includedAiEmployees: p.includedAiEmployees }])),
      items: Object.fromEntries(Object.entries(merged.items).map(([k, i]) => [k, { monthEur: i.monthEur, yearMonthEur: i.yearMonthEur, minMonthEur: i.minMonthEur, limitPerQty: i.limit?.perQty }])),
      oneOff: Object.fromEntries(Object.entries(merged.oneOff).map(([k, i]) => [k, { eur: i.eur, packUnits: i.pack?.units, byPlan: i.byPlan }])),
    };
    await this.tenants.query(
      `INSERT INTO billing_price_catalog (id, "overrides", "monoAutopay", "updatedBy", "updatedAt") VALUES (1, $1::jsonb, COALESCE($2::boolean, false), $3, now())
       ON CONFLICT (id) DO UPDATE SET "overrides" = EXCLUDED."overrides",
         "monoAutopay" = COALESCE($2::boolean, billing_price_catalog."monoAutopay"), "updatedBy" = EXCLUDED."updatedBy", "updatedAt" = now()`,
      [JSON.stringify(clean), monoAutopay ?? null, by],
    );
    this.log.log(`price catalog saved by ${by ?? '?'}`);
    return this.adminView();
  }
}
