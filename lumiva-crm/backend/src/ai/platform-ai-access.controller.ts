import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Req, UseGuards } from '@nestjs/common';
import { PlatformAdminGuard } from '../platform-admin/platform-admin.guard';
import { AiQuotaService } from './ai-quota.service';

/**
 * pl1 → компании: доступ к ИИ платформы (ключ Lumiva). Отключённой компании запросы на ключе
 * платформы не уходят вовсе (AiOpenAiService.resolveConfig), очереди её пропускают; свой ключ
 * клиента продолжает работать.
 */
@Controller('platform/ai-access')
@UseGuards(PlatformAdminGuard)
export class PlatformAiAccessController {
  constructor(private readonly quota: AiQuotaService) {}

  /** Все компании с записью о доступе + расход ИИ платформы за текущий месяц (по всем компаниям). */
  @Get()
  async list() {
    const rows: any[] = await this.quota.reportQuery(
      `SELECT t.id::text id, t.name, COALESCE(a.platform_disabled, false) disabled, a.reason, a.updated_by, a.updated_at,
              COALESCE(u.cents, 0)::int month_cents, COALESCE(u.calls, 0)::int month_calls
         FROM tenants t
         LEFT JOIN ai_tenant_access a ON a.tenant_id = t.id
         LEFT JOIN (SELECT "tenantId" tid, SUM("costCents") cents, count(*) calls FROM ai_usage_logs
                     WHERE "createdAt" >= date_trunc('month', now()) AND connection_id IS NULL GROUP BY 1) u ON u.tid = t.id
        WHERE a.tenant_id IS NOT NULL OR u.cents > 0
        ORDER BY COALESCE(u.cents, 0) DESC`,
    );
    return rows.map((r) => ({ tenantId: r.id, name: r.name, disabled: r.disabled, reason: r.reason, updatedBy: r.updated_by, updatedAt: r.updated_at, monthCents: r.month_cents, monthCalls: r.month_calls }));
  }

  @Get(':tenantId')
  async one(@Param('tenantId', ParseUUIDPipe) tenantId: string) {
    const a = (await this.quota.platformAiAccess([tenantId]))[tenantId];
    const [u]: any[] = await this.quota.reportQuery(
      `SELECT COALESCE(SUM("costCents"), 0)::int cents, count(*)::int calls FROM ai_usage_logs
        WHERE "tenantId" = $1 AND "createdAt" >= date_trunc('month', now()) AND connection_id IS NULL`,
      [tenantId],
    );
    return { tenantId, disabled: a?.disabled ?? false, reason: a?.reason ?? null, updatedBy: a?.updatedBy ?? null, updatedAt: a?.updatedAt ?? null, monthCents: u?.cents ?? 0, monthCalls: u?.calls ?? 0 };
  }

  @Patch(':tenantId')
  async set(@Param('tenantId', ParseUUIDPipe) tenantId: string, @Body() body: { disabled?: boolean; reason?: string | null }, @Req() req: any) {
    const by = req?.user?.email || req?.user?.id || null;
    await this.quota.setPlatformAiAccess(tenantId, body?.disabled === true, body?.reason ? String(body.reason) : null, by);
    return this.one(tenantId);
  }
}
