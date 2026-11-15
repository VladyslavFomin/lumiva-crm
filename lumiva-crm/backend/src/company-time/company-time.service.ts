import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Tenant } from '../tenants/tenant.entity';
import { companyTimezone, DEFAULT_WORKING_HOURS, isWithinWorkingHours, type WorkingHours } from './company-time';

const TTL_MS = 60_000;

/** Часовой пояс и рабочие часы компании — одна точка для всех модулей (кэш на минуту). */
@Injectable()
export class CompanyTimeService {
  private cache = new Map<string, { at: number; tz: string; hours: WorkingHours }>();

  constructor(@InjectRepository(Tenant) private readonly tenants: Repository<Tenant>) {}

  private async load(tenantId: string) {
    const hit = this.cache.get(tenantId);
    if (hit && Date.now() - hit.at < TTL_MS) return hit;
    const t = await this.tenants.findOne({ where: { id: tenantId }, select: ['id', 'timezone', 'uiLanguage', 'workingHours'] as any });
    const v = { at: Date.now(), tz: companyTimezone(t), hours: ((t as any)?.workingHours as WorkingHours | null) ?? DEFAULT_WORKING_HOURS };
    this.cache.set(tenantId, v);
    return v;
  }

  invalidate(tenantId: string) {
    this.cache.delete(tenantId);
  }

  async timezone(tenantId: string): Promise<string> {
    return (await this.load(tenantId)).tz;
  }

  async workingHours(tenantId: string): Promise<WorkingHours> {
    return (await this.load(tenantId)).hours;
  }

  async isWorkingTime(tenantId: string, at: Date = new Date()): Promise<boolean> {
    const v = await this.load(tenantId);
    return isWithinWorkingHours(v.hours, v.tz, at);
  }
}
