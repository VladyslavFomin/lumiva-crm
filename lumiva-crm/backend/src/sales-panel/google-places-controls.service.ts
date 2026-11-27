import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { NotificationsService } from '../notifications/notifications.service';
import { GooglePlacesBudget } from './google-places-budget.entity';
import { GooglePlacesUsageEvent } from './google-places-usage-event.entity';

export type GooglePlacesSource = 'prospecting' | 'sales_panel';
export type GooglePlacesMethod = 'search' | 'details';

export interface GooglePlacesRequestContext {
  tenantId: string | null;
  userId: string;
  source: GooglePlacesSource;
}

export interface GooglePlacesReservation {
  id: string;
  estimatedCostUsd: number;
  skuNames: string[];
}

interface SkuQuote {
  name: string;
  usdPer1000: number;
}

interface PlacesLimits {
  userSearchesPerDay: number;
  tenantSearchesPerDay: number;
  tenantDetailsPerDay: number;
  globalDetailsPerDay: number;
  monthlyBudgetUsd: number;
  warningFraction: number;
}

const LEGACY_TEXT_SEARCH_MASK = 'legacy Text Search returns all available fields';

@Injectable()
export class GooglePlacesControlsService {
  private readonly logger = new Logger(GooglePlacesControlsService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly config: ConfigService,
    @InjectRepository(GooglePlacesBudget)
    private readonly budgets: Repository<GooglePlacesBudget>,
    @InjectRepository(GooglePlacesUsageEvent)
    private readonly events: Repository<GooglePlacesUsageEvent>,
    private readonly notifications: NotificationsService,
  ) {}

  apiMode(): 'legacy' | 'new' {
    const mode = this.config.get<string>('GOOGLE_PLACES_API_MODE', 'legacy').trim().toLowerCase();
    if (mode !== 'legacy' && mode !== 'new') {
      throw new Error('GOOGLE_PLACES_API_MODE must be "legacy" or "new"');
    }
    return mode;
  }

  async reserve(
    context: GooglePlacesRequestContext,
    method: GooglePlacesMethod,
    apiVersion: 'legacy' | 'new',
    fieldMask: string,
  ): Promise<GooglePlacesReservation> {
    const scopeId = context.tenantId ? `tenant:${context.tenantId}` : 'platform';
    const limits = this.limits();
    const quote = this.quote(method, apiVersion, fieldMask);
    const estimatedCostUsd = quote.reduce((sum, sku) => sum + sku.usdPer1000 / 1000, 0);
    const now = new Date();
    const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
    const periodYm = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
    let warning = false;
    let reservation: GooglePlacesReservation;

    await this.dataSource.transaction(async (manager) => {
      const locks = [
        `places:scope:${scopeId}`,
        `places:user:${scopeId}:${context.userId}`,
        ...(method === 'details' ? ['places:global:details'] : []),
      ].sort();
      for (const lock of locks) {
        await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [lock]);
      }

      const eventRepo = manager.getRepository(GooglePlacesUsageEvent);
      const scopeCount = await eventRepo
        .createQueryBuilder('e')
        .where('e."scopeId" = :scopeId', { scopeId })
        .andWhere('e.method = :method', { method })
        .andWhere('e."createdAt" >= :dayStart AND e."createdAt" < :dayEnd', { dayStart, dayEnd })
        .getCount();

      if (method === 'search') {
        const userCount = await eventRepo
          .createQueryBuilder('e')
          .where('e."scopeId" = :scopeId AND e."userId" = :userId', {
            scopeId,
            userId: context.userId,
          })
          .andWhere('e.method = :method', { method })
          .andWhere('e."createdAt" >= :dayStart AND e."createdAt" < :dayEnd', { dayStart, dayEnd })
          .getCount();
        if (userCount >= limits.userSearchesPerDay) {
          throw new HttpException({
            code: 'GOOGLE_PLACES_USER_SEARCH_LIMIT',
            message: 'Daily Google Places search limit for this user has been reached',
          }, HttpStatus.TOO_MANY_REQUESTS);
        }
        if (scopeCount >= limits.tenantSearchesPerDay) {
          throw new HttpException({
            code: 'GOOGLE_PLACES_TENANT_SEARCH_LIMIT',
            message: 'Daily Google Places search limit for this tenant has been reached',
          }, HttpStatus.TOO_MANY_REQUESTS);
        }
      } else {
        if (context.tenantId && scopeCount >= limits.tenantDetailsPerDay) {
          throw new HttpException({
            code: 'GOOGLE_PLACES_TENANT_DETAILS_LIMIT',
            message: 'Daily Google Places details limit for this tenant has been reached',
          }, HttpStatus.TOO_MANY_REQUESTS);
        }
        const globalCount = await eventRepo
          .createQueryBuilder('e')
          .where('e.method = :method', { method })
          .andWhere('e."createdAt" >= :dayStart AND e."createdAt" < :dayEnd', { dayStart, dayEnd })
          .getCount();
        if (globalCount >= limits.globalDetailsPerDay) {
          throw new HttpException({
            code: 'GOOGLE_PLACES_GLOBAL_DETAILS_LIMIT',
            message: 'Global Google Places details limit has been reached',
          }, HttpStatus.TOO_MANY_REQUESTS);
        }
      }

      const budgetRepo = manager.getRepository(GooglePlacesBudget);
      let budget = await budgetRepo.findOne({
        where: { scopeId, periodYm },
        lock: { mode: 'pessimistic_write' },
      });
      if (!budget) {
        budget = await budgetRepo.save(budgetRepo.create({ scopeId, periodYm, spentUsd: '0' }));
        budget = await budgetRepo.findOne({
          where: { scopeId, periodYm },
          lock: { mode: 'pessimistic_write' },
        });
      }
      if (!budget) throw new Error('Unable to initialize Google Places budget row');

      const nextSpend = Number(budget.spentUsd) + estimatedCostUsd;
      if (nextSpend > limits.monthlyBudgetUsd + Number.EPSILON) {
        throw new ForbiddenException({
          code: 'GOOGLE_PLACES_BUDGET_EXCEEDED',
          message: 'Monthly Google Places budget for this tenant has been reached',
        });
      }
      if (!budget.warningSentAt && nextSpend >= limits.monthlyBudgetUsd * limits.warningFraction) {
        budget.warningSentAt = now;
        warning = true;
      }
      budget.spentUsd = nextSpend.toFixed(6);
      await budgetRepo.save(budget);

      const event = await eventRepo.save(
        eventRepo.create({
          scopeId,
          tenantId: context.tenantId,
          userId: context.userId,
          source: context.source,
          apiVersion,
          method,
          fieldMask,
          skuNames: quote.map((sku) => sku.name),
          estimatedCostUsd: estimatedCostUsd.toFixed(6),
          status: 'reserved',
        }),
      );
      reservation = {
        id: event.id,
        estimatedCostUsd,
        skuNames: quote.map((sku) => sku.name),
      };
    });

    if (warning && context.tenantId) {
      const notified = await this.warnTenantAdmins(
        context.tenantId,
        limits.monthlyBudgetUsd,
        estimatedCostUsd,
      );
      if (!notified) {
        await this.budgets.update(
          { scopeId, periodYm },
          { warningSentAt: null },
        );
      }
    } else if (warning) {
      this.logger.warn(`Google Places platform spend crossed ${limits.warningFraction * 100}% of its monthly budget`);
    }
    return reservation!;
  }

  async markResult(reservationId: string, success: boolean): Promise<void> {
    await this.events.update(
      { id: reservationId },
      { status: success ? 'succeeded' : 'failed' },
    );
  }

  async getTodayUsage(tenantId?: string | null): Promise<{
    searchRequests: number;
    detailsRequests: number;
    estimatedCostUsdThisMonth: number;
    monthlyBudgetUsd: number;
  }> {
    const scopeId = tenantId ? `tenant:${tenantId}` : 'platform';
    const now = new Date();
    const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
    const periodYm = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
    const [searchRequests, detailsRequests, budget] = await Promise.all([
      this.events
        .createQueryBuilder('e')
        .where('e."scopeId" = :scopeId AND e.method = :method', { scopeId, method: 'search' })
        .andWhere('e."createdAt" >= :dayStart AND e."createdAt" < :dayEnd', { dayStart, dayEnd })
        .getCount(),
      this.events
        .createQueryBuilder('e')
        .where('e."scopeId" = :scopeId AND e.method = :method', { scopeId, method: 'details' })
        .andWhere('e."createdAt" >= :dayStart AND e."createdAt" < :dayEnd', { dayStart, dayEnd })
        .getCount(),
      this.budgets.findOne({ where: { scopeId, periodYm } }),
    ]);

    return {
      searchRequests,
      detailsRequests,
      estimatedCostUsdThisMonth: Number(budget?.spentUsd || 0),
      monthlyBudgetUsd: this.limits().monthlyBudgetUsd,
    };
  }

  private limits(): PlacesLimits {
    const getPositiveNumber = (key: string, fallback: number): number => {
      const value = Number(this.config.get<string | number>(key, fallback));
      if (!Number.isFinite(value) || value <= 0) {
        throw new Error(`${key} must be a positive number`);
      }
      return value;
    };
    const warningFraction = getPositiveNumber('GOOGLE_PLACES_BUDGET_WARNING_FRACTION', 0.8);
    if (warningFraction > 1) {
      throw new Error('GOOGLE_PLACES_BUDGET_WARNING_FRACTION must not exceed 1');
    }
    return {
      userSearchesPerDay: getPositiveNumber('GOOGLE_PLACES_SEARCH_LIMIT_USER_DAILY', 50),
      tenantSearchesPerDay: getPositiveNumber('GOOGLE_PLACES_SEARCH_LIMIT_TENANT_DAILY', 200),
      tenantDetailsPerDay: getPositiveNumber('GOOGLE_PLACES_DETAILS_LIMIT_TENANT_DAILY', 100),
      globalDetailsPerDay: getPositiveNumber('GOOGLE_PLACES_DETAILS_LIMIT_GLOBAL_DAILY', 300),
      monthlyBudgetUsd: getPositiveNumber('GOOGLE_PLACES_TENANT_MONTHLY_BUDGET_USD', 20),
      warningFraction,
    };
  }

  private quote(method: GooglePlacesMethod, apiVersion: 'legacy' | 'new', fieldMask: string): SkuQuote[] {
    const mask = fieldMask.toLowerCase();
    // Gross first-tier list rates keep tenant budgets independent of billing-account-wide free caps.
    if (apiVersion === 'legacy') {
      if (method === 'search') {
        return [
          { name: 'Places - Text Search (Legacy)', usdPer1000: 32 },
          { name: 'Atmosphere Data (Legacy)', usdPer1000: 5 },
        ];
      }
      const quote: SkuQuote[] = [{ name: 'Places Details (Legacy)', usdPer1000: 17 }];
      if (/phone|website/.test(mask)) quote.push({ name: 'Contact Data (Legacy)', usdPer1000: 3 });
      if (/rating|reviews/.test(mask)) quote.push({ name: 'Atmosphere Data (Legacy)', usdPer1000: 5 });
      return quote;
    }

    if (method === 'search') {
      const enterprise = /places\.(rating|userratingcount|nationalphonenumber|internationalphonenumber|websiteuri)/.test(mask);
      const idsOnly = /^places\.id(,nextpagetoken)?$/.test(mask.replace(/\s/g, ''));
      if (idsOnly) return [{ name: 'Places API Text Search Essentials (IDs Only)', usdPer1000: 0 }];
      return [
        {
          name: enterprise
            ? 'Places API Text Search Enterprise'
            : 'Places API Text Search Pro',
          usdPer1000: enterprise ? 35 : 32,
        },
      ];
    }

    const enterprise =
      /nationalphonenumber|internationalphonenumber|websiteuri|places\.rating|places\.userratingcount/.test(mask) ||
      /(^|,)rating(,|$)|(^|,)userratingcount(,|$)/.test(mask);
    const photos = /photos/.test(mask);
    if (enterprise) return [{ name: 'Places API Place Details Enterprise', usdPer1000: 20 }];
    if (photos) return [{ name: 'Places API Place Details Photos', usdPer1000: 7 }];
    if (/displayname|formattedaddress|location/.test(mask)) {
      return [{ name: 'Places API Place Details Pro', usdPer1000: 17 }];
    }
    return [{ name: 'Places API Place Details Essentials', usdPer1000: 5 }];
  }

  private async warnTenantAdmins(
    tenantId: string,
    budgetUsd: number,
    requestCostUsd: number,
  ): Promise<boolean> {
    try {
      const rows = await this.dataSource.query(
        `SELECT id FROM users
          WHERE "tenantId" = $1 AND role IN ('owner', 'admin') AND status = 'active'`,
        [tenantId],
      );
      const userIds = rows.map((row: { id: string }) => row.id);
      if (!userIds.length) {
        this.logger.warn(`Google Places budget warning has no tenant admins to notify: ${tenantId}`);
        return false;
      }
      const spent = await this.budgets.findOne({
        where: { scopeId: `tenant:${tenantId}`, periodYm: `${new Date().getUTCFullYear()}-${String(new Date().getUTCMonth() + 1).padStart(2, '0')}` },
      });
      const notifications = await this.notifications.create(
        tenantId,
        userIds,
        'Google Places: достигнут порог бюджета',
        `Расходы Google Places за месяц достигли ${Math.round(this.limits().warningFraction * 100)}% бюджета. Учтено: $${Number(spent?.spentUsd || requestCostUsd).toFixed(2)} из $${budgetUsd.toFixed(2)}.`,
        {
          type: 'google_places.budget_threshold',
          spentUsd: Number(spent?.spentUsd || requestCostUsd),
          budgetUsd,
        },
      );
      return notifications.length > 0;
    } catch (error) {
      this.logger.error(`Failed to notify tenant admins about Google Places budget for ${tenantId}`, (error as Error).stack);
      return false;
    }
  }
}
