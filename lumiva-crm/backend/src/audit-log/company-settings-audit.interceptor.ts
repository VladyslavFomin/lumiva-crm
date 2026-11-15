// src/audit-log/company-settings-audit.interceptor.ts
import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable, tap } from 'rxjs';
import { AuditLogService } from './audit-log.service';
import { AUDIT_SETTINGS_AREA } from './audit-settings.decorator';
import type { AuditLogAction, AuditLogChange } from './audit-log.entity';

const MAX_VALUE = 300;
/** Поля, которые в журнал не пишем (большие или служебные). */
const SKIP_FIELDS = new Set(['logo', 'logoUrl', 'file', 'password', 'token', 'apiKey', 'secret']);

const short = (v: unknown): string | null => {
  if (v === undefined || v === null) return null;
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s.length > MAX_VALUE ? `${s.slice(0, MAX_VALUE)}…` : s;
};

/** Пишет в журнал изменения настроек компании для обработчиков с @AuditSettings. Ошибки журнала не мешают ответу. */
@Injectable()
export class CompanySettingsAuditInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector, private readonly audit: AuditLogService) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (ctx.getType() !== 'http') return next.handle();
    const area0 = this.reflector.get<string | undefined>(AUDIT_SETTINGS_AREA, ctx.getHandler());
    if (!area0) return next.handle();
    const req = ctx.switchToHttp().getRequest();
    return next.handle().pipe(
      tap((res: any) => {
        void this.write(req, area0, res).catch(() => undefined);
      }),
    );
  }

  private async write(req: any, area0: string, res: any): Promise<void> {
    const user = req.user || {};
    if (!user.tenantId) return;
    const params = req.params || {};
    const query = req.query || {};
    const area = area0 === ':dict' ? `dict_${String(params.dict || 'unknown')}` : area0;
    const method = String(req.method || '').toUpperCase();
    const action: AuditLogAction = method === 'DELETE' ? 'delete' : method === 'POST' && !/reorder|logo/.test(req.path || '') ? 'create' : 'update';

    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const changes: AuditLogChange[] = [];
    for (const [k, v] of Object.entries(body)) {
      if (SKIP_FIELDS.has(k)) continue;
      if (k === 'orderedIds') {
        changes.push({ field: 'order', oldValue: null, newValue: `${Array.isArray(v) ? v.length : 0}` });
        continue;
      }
      changes.push({ field: k, oldValue: null, newValue: short(v) });
    }
    if (params.key) changes.unshift({ field: 'key', oldValue: null, newValue: String(params.key) });
    if (query.kind) changes.unshift({ field: 'kind', oldValue: null, newValue: String(query.kind) });
    if (query.moveTo) changes.push({ field: 'moveTo', oldValue: null, newValue: String(query.moveTo) });

    // что именно поменяли: название записи из ответа/запроса, иначе id
    const r = res && typeof res === 'object' && !Array.isArray(res) ? res : {};
    const item = String(r.label || r.name || r.code || body.label || body.name || body.code || params.key || params.id || '').slice(0, 120);

    await this.audit.log({
      tenantId: user.tenantId,
      entityType: 'company_settings',
      entityId: user.tenantId,
      entityLabel: area,
      action,
      summary: item || null,
      changes: changes.length ? changes.slice(0, 40) : null,
      actorUserId: user.staffUserId || user.userId || user.id || user.sub || null,
      actorName: user.name || user.email || null,
    });
  }
}
